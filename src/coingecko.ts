// CoinGecko onchain client. Every call goes through one throttle and one cache, so repeat checks cost nothing
// and we stay well under the plan's limit.
export interface CgEnv {
  COINGECKO_API_KEY: string;
  COINGECKO_PLAN?: 'demo' | 'pro';
}

const TTL: Record<string, number> = { pool: 15, trades: 30, token: 300, info: 600, trending: 300, search: 60, traders: 120 };
const DEMO_PER_MINUTE = 20; // Demo allows 30; keep headroom.
const PRO_PER_MINUTE = 200; // Analyst allows 500; keep headroom.

const memo = new Map<string, { at: number; body: unknown }>();
let stamps: number[] = [];

export class RateLimited extends Error {}

export function resetCgState() {
  memo.clear();
  stamps = [];
}

async function throttle(pro: boolean) {
  const now = Date.now();
  stamps = stamps.filter((t) => now - t < 60_000);
  if (stamps.length >= (pro ? PRO_PER_MINUTE : DEMO_PER_MINUTE)) throw new RateLimited('busy, try again in a few seconds');
  stamps.push(now);
}

export async function cg(env: CgEnv, kind: keyof typeof TTL, path: string): Promise<any> {
  const pro = env.COINGECKO_PLAN === 'pro';
  const url = `https://${pro ? 'pro-api' : 'api'}.coingecko.com/api/v3/onchain${path}`;
  const ttl = TTL[kind]!;
  const hit = memo.get(url);
  if (hit && Date.now() - hit.at < ttl * 1000) return hit.body;

  const cacheKey = new Request(url);
  const cache = (globalThis as any).caches?.default as Cache | undefined;
  const cached = await cache?.match(cacheKey);
  if (cached) {
    const body = await cached.json();
    memo.set(url, { at: Date.now(), body });
    return body;
  }

  await throttle(pro);
  const res = await fetch(url, {
    headers: { [pro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: env.COINGECKO_API_KEY, accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (res.status === 429) throw new RateLimited('CoinGecko is rate limiting, try again in a minute');
  if (res.status === 404) throw new NotFound('CoinGecko has no data for that address on Solana');
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  const body = await res.json();
  memo.set(url, { at: Date.now(), body });
  await cache?.put(cacheKey, new Response(JSON.stringify(body), { headers: { 'cache-control': `max-age=${ttl}`, 'content-type': 'application/json' } }));
  return body;
}

export class NotFound extends Error {}
