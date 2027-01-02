/**
 * Partition planning for the full-catalogue sweep.
 *
 * AniList caps `Page.pageInfo.total` at 5,000 and `lastPage` at 100 pages of 50,
 * so a single id-sorted walk can never see past the first 5,000 ids. The
 * catalogue is therefore enumerated as a set of *disjoint partitions*: one per
 * format (formats are disjoint and also catch records with no air date), and —
 * for any format that reaches the cap — one per seasonYear inside that format.
 * Every partition is counted before it is walked, so the plan costs exactly the
 * pages it needs. The sum of the partition totals is the honest size of the
 * catalogue.
 */

// AniList's real clamp. Overridable so the split path can be exercised offline
// against a mock that clamps lower (no 5,000-record fake universe needed).
export const CAP = Number(process.env.ANIVERSE_ANILIST_CAP) || 5000;
export const FORMATS = ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC'];
export const YEAR_SPAN = [1940, 2035];
export const STATUSES = ['FINISHED', 'RELEASING', 'NOT_YET_RELEASED', 'CANCELLED', 'HIATUS'];
export const PER_PAGE = 50;
// AniList serves at most 100 pages of 50 — a flat property of the API, not of
// the clamp above (deriving it from CAP made a lowered test cap shrink the
// ceiling too, silently truncating every partition).
export const PAGE_CEILING = 100;

/**
 * @param {(filter: object) => Promise<number>} countOf  count a partition
 * @param {(job: {label: string, variables: object}) => void} add  append a page job
 * @param {{canContinue?: () => boolean, log?: (...a: unknown[]) => void}} [opts]
 */
export async function planUniverse(countOf, add, opts = {}) {
  const { canContinue = () => true, log = () => {} } = opts;
  const stats = { announced: 0, partitions: 0, pages: 0, capped: [], undated: 0 };

  const addPartition = (label, filter, count) => {
    const pages = Math.min(Math.ceil(count / PER_PAGE), PAGE_CEILING);
    for (let page = 1; page <= pages; page += 1) {
      add({ label: `${label}#${page}`, variables: { ...filter, sort: ['ID'], page, perPage: PER_PAGE } });
    }
    stats.partitions += 1;
    stats.pages += pages;
    return pages;
  };

  for (const format of FORMATS) {
    if (!canContinue()) { log('  out of budget while counting partitions'); break; }
    const total = await countOf({ format });
    stats.announced += total;
    if (total >= CAP) {
      stats.capped.push(format);
      let dated = 0;
      for (let year = YEAR_SPAN[0]; year <= YEAR_SPAN[1]; year += 1) {
        if (!canContinue()) { log(`  out of budget inside ${format} year split`); break; }
        const count = await countOf({ format, seasonYear: year });
        dated += count;
        if (count <= 0) continue;
        if (count >= CAP) {
          // A single year that big would still be truncated: split it by status.
          stats.capped.push(`${format}:${year}`);
          let yearDated = 0;
          for (const status of STATUSES) {
            const sub = await countOf({ format, seasonYear: year, status });
            yearDated += sub;
            if (sub > 0) addPartition(`year:${format}:${year}:${status}`, { format, seasonYear: year, status }, sub);
          }
          log(`  ${format} ${year}: at the ceiling even by year — split by status (${yearDated})`);
          continue;
        }
        addPartition(`year:${format}:${year}`, { format, seasonYear: year }, count);
      }
      const undated = Math.max(0, total - dated);
      stats.undated += undated;
      log(`  ${format}: at AniList's ceiling — split by year (${dated} dated, ~${undated} with no air date)`);
    } else {
      addPartition(`format:${format}`, { format }, total);
      log(`  ${format}: ${total} entries`);
    }
  }
  return stats;
}
