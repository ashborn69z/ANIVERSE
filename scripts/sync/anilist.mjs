/**
 * AniList GraphQL client with conservative retries, rate-limit backoff,
 * and batched aliased queries. Public API — no credentials required.
 * Respects AniList API terms: https://anilist.co/api/v2/docs
 */
// Overridable so the pipeline can be exercised against a mock server offline.
const ENDPOINT = process.env.ANIVERSE_ANILIST_ENDPOINT || 'https://graphql.anilist.co';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** AniList allows ~90 requests/minute. Serialize request starts with a small
 *  pacing interval so parallel workers stay comfortably under the limit. */
let paceChain = Promise.resolve();
let lastStart = 0;
function pace(minIntervalMs = 750) {
  const task = paceChain.then(async () => {
    const wait = Math.max(0, lastStart + minIntervalMs - Date.now());
    if (wait > 0) await sleep(wait);
    lastStart = Date.now();
  });
  paceChain = task.catch(() => undefined);
  return task;
}

let requestCount = 0;
let retryCount = 0;

export function getRequestStats() {
  return { requestCount, retryCount };
}

export async function anilistQuery(query, variables = {}, { retries = 5, signal, timeoutMs = 30000 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    requestCount++;
    await pace();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'ANIVERSE-Encyclopedia/1.0 (static metadata aggregator)',
        },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        retryCount++;
        const retryAfter = Number(res.headers.get('retry-after')) || 0;
        const wait = Math.max(retryAfter * 1000, 1500 * Math.pow(1.6, attempt));
        await sleep(Math.min(wait, 20000));
        continue;
      }
      if (res.status >= 500 || res.status === 408) {
        retryCount++;
        await sleep(600 * Math.pow(1.8, attempt));
        continue;
      }
      if (!res.ok) {
        const err = new Error(`AniList HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        err.status = res.status;
        err.nonRetriable = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
        throw err;
      }
      const json = await res.json();
      if (json.errors?.length) {
        const msg = json.errors.map((e) => e.message).join('; ');
        if (/rate limit|too many/i.test(msg)) {
          retryCount++;
          await sleep(2500 * Math.pow(1.5, attempt));
          continue;
        }
        const gqlErr = new Error(`AniList GraphQL error: ${msg}`);
        gqlErr.nonRetriable = true;
        throw gqlErr;
      }
      return json.data;
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err.nonRetriable) throw err;
      if (attempt === retries) throw err;
      retryCount++;
      await sleep(700 * Math.pow(1.7, attempt));
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }
  throw new Error('AniList request failed after retries');
}

export async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = await worker(items[index], index);
      } catch (err) {
        results[index] = { __error: err.message, item: items[index] };
      }
    }
  });
  await Promise.all(runners);
  return results;
}

/** Execute several independent GraphQL selections in one HTTP request using aliases. */
export async function aliasedQuery(entries, buildSelection) {
  if (!entries.length) return {};
  const parts = entries.map((entry, i) => `a${i}: ${buildSelection(entry, i)}`);
  const query = `query { ${parts.join('\n')} }`;
  const data = await anilistQuery(query);
  const out = {};
  entries.forEach((entry, i) => {
    out[entry.id ?? i] = data[`a${i}`] ?? null;
  });
  return out;
}
