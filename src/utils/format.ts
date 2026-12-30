export const fmtScore = (score: number | null | undefined): string =>
  score == null ? '—' : (score / 10).toFixed(1);

export const fmtNumber = (n: number | null | undefined): string => {
  if (n == null) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
};

export const fmtDate = (iso: string | null | undefined): string => {
  if (!iso) return 'Unknown';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

export const fmtDateTime = (iso: string | null | undefined): string => {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

export const statusColor = (status: string): string => {
  switch (status) {
    case 'Airing': return 'bg-emerald-500/90 text-white';
    case 'Upcoming': return 'bg-sky-500/90 text-white';
    case 'Completed': return 'bg-violet-600/90 text-white';
    case 'Cancelled': return 'bg-rose-600/90 text-white';
    case 'On Hiatus': return 'bg-amber-500/90 text-black';
    default: return 'bg-slate-600/90 text-white';
  }
};

export const initials = (title: string): string =>
  title.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || 'A';

export function countdownParts(target: Date): { days: number; hours: number; mins: number; secs: number; done: boolean } {
  const diff = target.getTime() - Date.now();
  if (diff <= 0) return { days: 0, hours: 0, mins: 0, secs: 0, done: true };
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return { days, hours, mins, secs, done: false };
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

export function seasonOf(dateLike: Date): string {
  const m = dateLike.getMonth();
  if (m <= 2) return 'Winter';
  if (m <= 5) return 'Spring';
  if (m <= 8) return 'Summer';
  return 'Fall';
}

export function currentSeasonKey(offset = 0): string {
  const now = new Date();
  now.setMonth(now.getMonth() + offset * 3);
  return `${seasonOf(now).toLowerCase()}-${now.getFullYear()}`;
}
