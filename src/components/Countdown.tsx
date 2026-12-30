import { useEffect, useState } from 'react';
import { countdownParts, pad2 } from '../utils/format';

export function CountdownTimer({ targetIso, compact = false }: { targetIso: string; compact?: boolean }) {
  const target = new Date(`${targetIso}T00:00:00`);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const c = countdownParts(target);
  if (c.done) return <span className="text-sm font-semibold text-emerald-300">Released</span>;
  const cells = [
    { v: c.days, l: 'Days' },
    { v: c.hours, l: 'Hours' },
    { v: c.mins, l: 'Mins' },
    { v: c.secs, l: 'Secs' },
  ];
  if (compact) {
    return <span className="font-display text-xs font-bold tabular-nums text-electric" aria-label={`Premiering in ${c.days} days`}>{c.days}d {pad2(c.hours)}h {pad2(c.mins)}m</span>;
  }
  return (
    <div className="flex gap-2" role="timer" aria-label={`Countdown: ${c.days} days, ${c.hours} hours remaining`}>
      {cells.map((cell) => (
        <div key={cell.l} className="min-w-[64px] rounded-2xl border border-line bg-black/50 px-3 py-2 text-center backdrop-blur">
          <p className="font-display text-2xl font-black tabular-nums text-mist">{pad2(cell.v)}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">{cell.l}</p>
        </div>
      ))}
    </div>
  );
}
