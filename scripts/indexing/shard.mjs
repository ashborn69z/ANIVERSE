/**
 * Shard the catalogue by id so the browser can stream it in pieces instead of
 * parsing one tens-of-megabytes JSON blob after first paint. Buckets are by id
 * modulo the shard count, so a record always lands in the same shard and adding
 * titles upstream never reshuffles the files the client already cached.
 */
export const SHARD_COUNT = 8;

export function shardBy(records, count = SHARD_COUNT) {
  const shards = Array.from({ length: count }, () => []);
  for (const record of records) {
    const id = Number(record?.id);
    const bucket = Number.isFinite(id) ? Math.abs(Math.trunc(id)) % count : 0;
    shards[bucket].push(record);
  }
  return shards;
}

export function manifestFor(shards, count = SHARD_COUNT) {
  return {
    count,
    total: shards.reduce((sum, s) => sum + s.length, 0),
    shards: shards.map((records, index) => ({
      file: `catalog-${index}.json`,
      count: records.length,
    })),
  };
}
