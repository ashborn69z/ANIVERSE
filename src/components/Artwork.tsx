import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { initials } from '../utils/format';

interface ArtworkProps {
  src: string | null;
  title: string;
  color?: string;
  className?: string;
  eager?: boolean;
}

/** Poster/banner image with a branded gradient placeholder on failure — never a broken-image icon. */
export function Artwork({ src, title, color = '#8B5CF6', className = '', eager = false }: ArtworkProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 text-center ${className}`}
        style={{ background: `linear-gradient(150deg, ${color}55 0%, #10121C 55%, ${color}33 100%)` }}
        role="img"
        aria-label={`${title} artwork unavailable`}
      >
        <Sparkles className="h-6 w-6 text-white/50" aria-hidden />
        <span className="font-display text-2xl font-bold text-white/70">{initials(title)}</span>
        <span className="px-3 text-[11px] leading-snug text-white/50">Artwork unavailable</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={`${title} cover artwork`}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`${className} ${loaded ? 'opacity-100' : 'opacity-0'} transition-opacity duration-500`}
    />
  );
}
