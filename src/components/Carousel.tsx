import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';

interface CarouselProps {
  title: string;
  subtitle?: string;
  viewAllTo?: string;
  children: ReactNode;
}

export function Carousel({ title, subtitle, viewAllTo, children }: CarouselProps) {
  const ref = useRef<HTMLDivElement>(null);
  const scrollBy = (dir: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.min(el.clientWidth * 0.85, 900), behavior: 'smooth' });
  };
  return (
    <motion.section
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.5 }}
      className="relative mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8"
      aria-label={title}
    >
      <div className="mb-3 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-mist sm:text-2xl">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {viewAllTo && (
            <Link to={viewAllTo} className="hidden items-center gap-1 text-sm font-medium text-electric hover:underline sm:inline-flex">
              View all <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          )}
          <button type="button" onClick={() => scrollBy(-1)} aria-label={`Scroll ${title} left`} className="hidden h-9 w-9 items-center justify-center rounded-full border border-line bg-panel/80 text-mist transition hover:border-brand hover:text-electric md:flex">
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <button type="button" onClick={() => scrollBy(1)} aria-label={`Scroll ${title} right`} className="hidden h-9 w-9 items-center justify-center rounded-full border border-line bg-panel/80 text-mist transition hover:border-brand hover:text-electric md:flex">
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>
      <div ref={ref} className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        {children}
      </div>
    </motion.section>
  );
}

export function SectionSkeleton({ title }: { title?: string }) {
  return (
    <section className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-busy="true" aria-label="Loading">
      {title && <div className="skeleton mb-3 h-6 w-48 rounded-md" />}
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="w-[160px] shrink-0">
            <div className="skeleton aspect-[2/3] rounded-2xl" />
            <div className="skeleton mt-2 h-4 w-4/5 rounded" />
            <div className="skeleton mt-1 h-3 w-3/5 rounded" />
          </div>
        ))}
      </div>
    </section>
  );
}
