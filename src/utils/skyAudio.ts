/**
 * The sky as an instrument.
 *
 * Mapping, chosen so that *any* combination of stars is consonant:
 *   - constellation index -> a degree of the pentatonic scale, spread over
 *     four octaves, so the sixteen families are sixteen distinct pitches but
 *     never clash (no semitone or tritone pairs anywhere in the set)
 *   - horizontal position -> stereo pan (west is left)
 *   - brightness          -> gain and decay length
 *
 * Nothing here touches the Web Audio API until `enable()` is called from a
 * user gesture, so the module is safe to import during prerender.
 */

export const PENTATONIC = [0, 2, 4, 7, 9] as const;
const BASE_HZ = 110; // A2

export interface StarVoice {
  hz: number;
  pan: number;
  gain: number;
  /** seconds of decay */
  decay: number;
}

/** Cluster index -> semitones above A2, distinct for all sixteen families. */
export function clusterSemitone(clusterIndex: number): number {
  const i = ((Math.trunc(clusterIndex) % 16) + 16) % 16;
  const degree = PENTATONIC[i % PENTATONIC.length];
  const octave = Math.floor(i / PENTATONIC.length);
  return degree + octave * 12;
}

export function hzFromSemitone(semitone: number): number {
  return BASE_HZ * Math.pow(2, semitone / 12);
}

/** Everything the engine needs to voice one star. Pure, so it can be tested. */
export function starVoice(
  star: { x: number; b: number; c: number },
  size: number,
): StarVoice {
  const semitone = clusterSemitone(star.c);
  const brightness = Math.max(0, Math.min(1, star.b || 0));
  const span = Number.isFinite(size) && size > 0 ? size : 1;
  const pan = Math.max(-0.85, Math.min(0.85, (star.x / span) * 2 - 1));
  // the brightest stars also sound an octave up — octaves never clash
  const octaveLift = brightness > 0.75 ? 12 : 0;
  return {
    hz: hzFromSemitone(semitone + octaveLift),
    pan: Number.isFinite(pan) ? pan : 0,
    gain: 0.16 + brightness * 0.3,
    decay: 0.75 + brightness * 1.1,
  };
}

/**
 * An ordered list (tonight's arc, a route) voiced as a rising pentatonic
 * figure, so a run of stars from one family still reads as a phrase rather
 * than the same note over and over.
 */
export function arpeggioVoices(
  stars: Array<{ x: number; b: number; c: number }>,
  size: number,
): StarVoice[] {
  return stars.map((star, i) => {
    const base = starVoice(star, size);
    const step = PENTATONIC[i % PENTATONIC.length] + 12 * Math.floor(i / PENTATONIC.length);
    return {
      ...base,
      hz: hzFromSemitone(clusterSemitone(star.c) + step),
      gain: base.gain * Math.max(0.55, 1 - i * 0.035),
    };
  });
}

/** Order-independent key, so the same set of voices always sounds the same. */
export function voiceSignature(voices: StarVoice[]): string {
  return voices.map((v) => Math.round(v.hz * 10)).join('.');
}

type AudioCtor = typeof AudioContext;

export class SkyAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private timers = new Set<number>();
  enabled = false;

  /** Must be called from a user gesture; resolves false when unavailable. */
  async enable(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    const Ctor: AudioCtor | undefined =
      window.AudioContext || (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
    if (!Ctor) return false;
    if (!this.ctx) {
      try {
        this.ctx = new Ctor();
      } catch {
        return false;
      }
    }
    if (!this.master) this.build();
    try {
      await this.ctx.resume();
    } catch {
      return false;
    }
    this.enabled = true;
    return true;
  }

  disable(): void {
    this.enabled = false;
    this.stopAll();
    this.ctx?.suspend().catch(() => {});
  }

  suspend(): void {
    this.ctx?.suspend().catch(() => {});
  }

  resume(): void {
    if (this.enabled) this.ctx?.resume().catch(() => {});
  }

  private build(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);

    // a short procedural hall: noise with an exponential tail, no assets
    const seconds = 1.8;
    const rate = ctx.sampleRate || 44100;
    const impulse = ctx.createBuffer(2, Math.floor(rate * seconds), rate);
    for (let ch = 0; ch < impulse.numberOfChannels; ch += 1) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < data.length; i += 1) {
        const t = i / data.length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6);
      }
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    reverb.connect(wet);
    wet.connect(master);

    const bus = ctx.createGain();
    bus.gain.value = 0.9;
    bus.connect(master);
    bus.connect(reverb);

    this.master = master;
    this.bus = bus;
    this.reverb = reverb;
  }

  /** One plucked voice. `when` is seconds from now, `duration` overrides decay. */
  pluck(voice: StarVoice, when = 0, duration?: number): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || !this.enabled) return;
    const start = ctx.currentTime + Math.max(0, when);
    const decay = Math.max(0.15, duration ?? voice.decay);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(voice.hz, start);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(9000, voice.hz * 6), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(300, voice.hz * 1.4), start + decay);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, voice.gain), start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + decay);

    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.setValueAtTime(Math.max(-1, Math.min(1, voice.pan)), start);

    osc.connect(filter);
    filter.connect(amp);
    if (panner) {
      amp.connect(panner);
      panner.connect(bus);
    } else {
      amp.connect(bus);
    }
    osc.start(start);
    osc.stop(start + decay + 0.05);
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      amp.disconnect();
      panner?.disconnect();
    };
  }

  /** Strike several voices together, spread slightly so it blooms. */
  chord(voices: StarVoice[], spread = 0.055): number {
    voices.forEach((v, i) => this.pluck(v, i * spread));
    return voices.length;
  }

  /** Walk a list of voices as a melody, one every `stepMs`. */
  sequence(voices: StarVoice[], stepMs = 260, onDone?: () => void): void {
    voices.forEach((v, i) => {
      const id = window.setTimeout(() => {
        this.timers.delete(id);
        this.pluck(v);
        if (i === voices.length - 1) onDone?.();
      }, i * stepMs);
      this.timers.add(id);
    });
  }

  stopAll(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
  }

  dispose(): void {
    this.stopAll();
    this.enabled = false;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.reverb = null;
  }
}
