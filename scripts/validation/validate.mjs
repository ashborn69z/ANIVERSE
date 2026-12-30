/** Data quality validation for the ANIVERSE dataset. */
export function validateDataset(catalog, indexes, details) {
  const errors = [];
  const warnings = [];
  const ids = new Set();
  const slugs = new Set();
  let duplicateIds = 0, duplicateSlugs = 0, invalidDates = 0, missingTitles = 0, missingCovers = 0, invalidUrls = 0;

  for (const a of catalog) {
    if (ids.has(a.id)) duplicateIds++;
    ids.add(a.id);
    if (slugs.has(a.slug)) duplicateSlugs++;
    slugs.add(a.slug);
    if (!a.title) missingTitles++;
    if (!a.cover) missingCovers++;
    if (a.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(a.startDate)) invalidDates++;
    if (a.endDate && !/^\d{4}-\d{2}-\d{2}$/.test(a.endDate)) invalidDates++;
    if (a.siteUrl && !/^https:\/\//.test(a.siteUrl)) invalidUrls++;
    if (a.cover && !/^https:\/\//.test(a.cover)) invalidUrls++;
    if (a.banner && !/^https:\/\//.test(a.banner)) invalidUrls++;
    if (a.averageScore != null && (a.averageScore < 0 || a.averageScore > 100)) {
      errors.push(`Out-of-range score on ${a.id}: ${a.averageScore}`);
    }
  }
  if (duplicateIds) errors.push(`${duplicateIds} duplicate AniList IDs`);
  if (duplicateSlugs) errors.push(`${duplicateSlugs} duplicate slugs`);
  if (invalidUrls) errors.push(`${invalidUrls} invalid external URLs`);
  if (catalog.length < 500) errors.push(`Catalog too small: ${catalog.length}`);
  if (missingTitles) warnings.push(`${missingTitles} records without a display title`);
  if (missingCovers) warnings.push(`${missingCovers} records without cover artwork (placeholder will be used)`);
  if (invalidDates) warnings.push(`${invalidDates} malformed dates`);

  // Confirm every relation in franchise indexes points at a real catalog ID.
  for (const f of indexes.franchises) {
    for (const e of f.entries) if (!ids.has(e.id)) errors.push(`Unknown franchise entry ${e.id}`);
    for (const o of Object.values(f.orders)) {
      for (const id of o) if (!ids.has(id)) errors.push(`Unknown watch-order entry ${id}`);
    }
  }
  for (const [id, d] of Object.entries(details)) {
    if (!ids.has(Number(id))) errors.push(`Orphan detail record ${id}`);
    if (!Array.isArray(d.characters) || !Array.isArray(d.staff)) errors.push(`Malformed detail record ${id}`);
  }

  return {
    errors, warnings,
    summary: {
      records: catalog.length,
      duplicateIds, duplicateSlugs, invalidDates, missingTitles,
      missingCovers, invalidUrls,
      enriched: Object.keys(details).length,
      franchises: indexes.franchises.length,
      studios: indexes.studios.length,
    },
  };
}

const isMain = process.argv[1]?.endsWith('validate.mjs');
if (isMain) {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const dir = path.resolve('public/data');
  const read = async (f) => JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
  const catalog = await read('catalog.json');
  const meta = await read('meta.json');
  const franchises = await read('franchises.json');
  const studios = await read('studios.json');
  const seasons = await read('seasons.json');
  const editorial = await read('editorial.json');
  const details = {};
  for (const file of await fs.readdir(path.join(dir, 'details'))) {
    details[file.replace('.json', '')] = JSON.parse(await fs.readFile(path.join(dir, 'details', file), 'utf8'));
  }
  const report = validateDataset(catalog, { meta, franchises, studios, seasons, editorial }, details);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.errors.length ? 1 : 0);
}
