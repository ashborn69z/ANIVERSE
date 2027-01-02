import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * The audio mapping is pure TS, so bundle it once and assert on the maths.
 * (The Web Audio engine itself is exercised in a stubbed AudioContext by the
 * jsdom check in CI notes; here we only guarantee the music theory holds.)
 */
const outDir = mkdtempSync(path.join(tmpdir(), 'sky-audio-'));
const outFile = path.join(outDir, 'skyAudio.mjs');
execFileSync('node_modules/.bin/esbuild', [
  'src/utils/skyAudio.ts',
  '--bundle',
  '--format=esm',
  '--platform=neutral',
  `--outfile=${outFile}`,
], { stdio: 'pipe' });

const { PENTATONIC, clusterSemitone, hzFromSemitone, starVoice, voiceSignature, arpeggioVoices } =
  await import(pathToFileURL(outFile).href);

test('the sixteen families get sixteen distinct pitches', () => {
  const semis = Array.from({ length: 16 }, (_, i) => clusterSemitone(i));
  assert.equal(new Set(semis).size, 16);
  // low to high, and inside a singable range
  for (let i = 1; i < semis.length; i += 1) assert.ok(semis[i] > semis[i - 1]);
  assert.ok(semis[0] >= 0 && semis[15] <= 45);
});

test('any two families are consonant together', () => {
  const semis = Array.from({ length: 16 }, (_, i) => clusterSemitone(i));
  const dissonant = new Set([1, 6, 11]);
  for (let a = 0; a < semis.length; a += 1) {
    for (let b = a + 1; b < semis.length; b += 1) {
      const interval = Math.abs(semis[a] - semis[b]) % 12;
      assert.ok(!dissonant.has(interval), `clusters ${a} and ${b} clash at ${interval} semitones`);
    }
  }
});

test('pitch is exponential from A2', () => {
  assert.equal(hzFromSemitone(0), 110);
  assert.equal(hzFromSemitone(12), 220);
  assert.equal(hzFromSemitone(-12), 55);
  assert.ok(Math.abs(hzFromSemitone(7) - 164.81) < 0.05);
});

test('the pentatonic set is the source of the mapping', () => {
  assert.deepEqual([...PENTATONIC], [0, 2, 4, 7, 9]);
  for (let i = 0; i < 5; i += 1) assert.equal(clusterSemitone(i), PENTATONIC[i]);
  assert.equal(clusterSemitone(5), 12 + PENTATONIC[0]);
});

test('position becomes pan, brightness becomes loudness, nothing goes NaN', () => {
  const left = starVoice({ x: 0, b: 0, c: 0 }, 1000);
  const right = starVoice({ x: 1000, b: 1, c: 0 }, 1000);
  assert.equal(left.pan, -0.85);
  assert.equal(right.pan, 0.85);
  assert.ok(right.gain > left.gain, 'brighter stars are louder');
  assert.ok(right.decay > left.decay, 'brighter stars ring longer');

  const degenerate = starVoice({ x: 5, b: Number.NaN, c: 3 }, 0);
  assert.ok(Number.isFinite(degenerate.pan));
  assert.ok(Number.isFinite(degenerate.gain));
  assert.ok(Number.isFinite(degenerate.decay));
  assert.ok(degenerate.gain >= 0.16 && degenerate.gain <= 0.46);

  // cluster index must be safe for anything the data can throw at it
  assert.equal(clusterSemitone(-1), clusterSemitone(15));
  assert.equal(clusterSemitone(16), clusterSemitone(0));
  assert.equal(clusterSemitone(181.7), clusterSemitone(5));
});

test('loudness does not move the pitch, only the octave break does', () => {
  const quiet = starVoice({ x: 100, b: 0.1, c: 2 }, 1000);
  const loud = starVoice({ x: 100, b: 0.6, c: 2 }, 1000);
  assert.equal(voiceSignature([quiet]), voiceSignature([loud]), 'within an octave band the pitch holds');
  assert.ok(loud.gain > quiet.gain);

  // very bright stars sound an octave up, and exactly an octave
  const brightest = starVoice({ x: 100, b: 0.9, c: 2 }, 1000);
  assert.ok(Math.abs(brightest.hz / quiet.hz - 2) < 1e-9);
  assert.notEqual(voiceSignature([quiet]), voiceSignature([brightest]));

  // a different family is always a different pitch
  assert.notEqual(voiceSignature([quiet]), voiceSignature([starVoice({ x: 100, b: 0.1, c: 3 }, 1000)]));
});

test('a single-family arc still becomes a phrase, not one repeated note', () => {
  // tonight's arc: nine stars, all from the same constellation
  const arc = Array.from({ length: 9 }, (_, i) => ({ x: 100 + i * 40, b: 0.5 + i * 0.05, c: 4 }));
  const voices = arpeggioVoices(arc, 1000);
  assert.equal(voices.length, 9);
  const pitches = new Set(voices.map((v) => Math.round(v.hz * 100)));
  assert.equal(pitches.size, 9, 'every note in the arc is its own pitch');
  for (let i = 1; i < voices.length; i += 1) {
    assert.ok(voices[i].hz > voices[i - 1].hz, 'the figure rises');
  }
  // and it stays inside the consonant set relative to the family's own note
  const root = starVoice({ x: 0, b: 0, c: 4 }, 1000).hz;
  const dissonant = new Set([1, 6, 11]);
  for (const v of voices) {
    const semis = Math.round(12 * Math.log2(v.hz / root)) % 12;
    assert.ok(!dissonant.has(((semis % 12) + 12) % 12), `arc note clashes at ${semis}`);
  }
  assert.ok(voices[8].gain < voices[0].gain, 'later notes are quieter, so it fades');
});
