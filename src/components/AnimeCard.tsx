import { memo } from 'react';
import { Link } from 'react-router-dom';
import { Star, CalendarDays } from 'lucide-react';
import type { Anime } from '../types/aniverse';
import { Artwork } from './Artwork';
import { fmtScore, statusColor } from '../utils/format';
import { dataStore } from '../services/dataService';

export function RatingBadge({ score, className = '' }: { score: number | null; className?: string }) {
  if (score == null) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300 backdrop-blur ${className}`} aria-label={`Rating ${fmtScore(score)} out of 10`}>
      <Star className="h-3 w-3 fill-amber-300" aria-hidden /> {fmtScore(score)}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  return <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusColor(status)}`}>{status}</span>;
}

function AnimeCardBase({ anime, rank }: { anime: Anime; rank?: number }) {
  return (
    <Link
      to={`/anime/${anime.slug}`}
      onMouseEnter={() => dataStore.prefetchDetail(anime.id)}
      onFocus={() => dataStore.prefetchDetail(anime.id)}
      className="cv-auto group relative block w-[152px] shrink-0 snap-start sm:w-[176px] lg:w-[196px]"
      aria-label={`${anime.title} — view details`}
    >
      <div className="card-hover relative overflow-hidden rounded-2xl shadow-poster ring-1 ring-white/10">
        <div className="relative aspect-[2/3] overflow-hidden bg-panel">
          <Artwork src={anime.cover} title={anime.title} color={anime.coverColor} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.06]" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/10 opacity-80" aria-hidden />
          <div className="absolute left-2 top-2 flex flex-col gap-1">
            <RatingBadge score={anime.averageScore} />
          </div>
          {rank != null && (
            <span className="font-display absolute right-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-white backdrop-blur">#{rank}</span>
          )}
          <div className="absolute bottom-2 left-2 right-2">
            <StatusPill status={anime.status} />
          </div>
        </div>
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-semibold text-mist transition-colors group-hover:text-electric" title={anime.title}>{anime.title}</h3>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
          <CalendarDays className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">{anime.year || 'TBA'} · {anime.format}{anime.genres[0] ? ` · ${anime.genres[0]}` : ''}</span>
        </p>
      </div>
    </Link>
  );
}

function AnimeGridCardBase({ anime }: { anime: Anime }) {
  return (
    <Link
      to={`/anime/${anime.slug}`}
      onMouseEnter={() => dataStore.prefetchDetail(anime.id)}
      onFocus={() => dataStore.prefetchDetail(anime.id)}
      className="cv-auto group block"
      aria-label={`${anime.title} — view details`}
    >
      <div className="card-hover relative overflow-hidden rounded-2xl shadow-poster ring-1 ring-white/10">
        <div className="relative aspect-[2/3] overflow-hidden bg-panel">
          <Artwork src={anime.cover} title={anime.title} color={anime.coverColor} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.06]" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" aria-hidden />
          <div className="absolute left-2 top-2"><RatingBadge score={anime.averageScore} /></div>
          <div className="absolute bottom-2 left-2"><StatusPill status={anime.status} /></div>
        </div>
      </div>
      <h3 className="mt-2 truncate px-0.5 text-sm font-semibold text-mist group-hover:text-electric" title={anime.title}>{anime.title}</h3>
      <p className="truncate px-0.5 text-xs text-muted">{anime.year || 'TBA'} · {anime.format}</p>
    </Link>
  );
}

// Catalogue objects are immutable once indexed, so memoising on identity avoids
// re-rendering every card whenever a filter or the streaming catalogue updates.
export const AnimeCard = memo(AnimeCardBase);
export const AnimeGridCard = memo(AnimeGridCardBase);
