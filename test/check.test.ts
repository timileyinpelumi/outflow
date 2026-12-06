import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { check, exitNow, featuredCheck, featuredSlot, isBurnOwner, resetJupiterCache, searchTokens, trendingPools, withoutPoolVault } from '../src/check';
import { resetCgState } from '../src/coingecko';
import { parsePool, parseTrades } from '../src/coingecko-parse';
import { resetRpcCache } from '../src/rpc';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const MINT = '5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump';
const POOL = '2kL8RRToQjbs1n4oWzELA7G359Fmq4ADiMBrnzA8v8vj';
const DEV = 'EyjaajvTyS2TEaqSmHpQfTCGmmrVa4wL6Zk4kHd2MRuz';
const BURN = '1nc1nerator11111111111111111111111111111111';
const env = { COINGECKO_API_KEY: 'test', SOLANA_RPC_URL: 'https://rpc.test' };

const realFetch = globalThis.fetch;

function stubFetch(fn: typeof fetch) {
  globalThis.fetch = fn;
}

function mockFetch(opts: { rpcDown?: boolean; dex?: string; includeBurn?: boolean } = {}) {
  const fetchMock = vi.fn(async (input: any, init?: any) => {
    const url = String(input);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.startsWith('https://rpc.test')) {
      if (opts.rpcDown) return json({ error: { message: 'blocked' } });
      const body = JSON.parse(init.body);
      if (body.method === 'getTokenLargestAccounts') return json(fx('fepe-largest'));
      if (body.method === 'getTokenAccountsByOwner') return json(fx('fepe-owned'));
      if (body.method === 'getMultipleAccounts') {
        const accounts = body.params[0] as string[];
        return json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            value: accounts.map((a, idx) => ({
              data: {
                parsed: {
                  info: {
                    owner:
                      opts.includeBurn && idx === 0
                        ? BURN
                        : idx === 1
                          ? DEV
                          : `OwnerWallet${idx}1111111111111111111111111111`,
                  },
                },
              },
            })),
          },
        });
      }
    }
    if (url.startsWith('https://lite-api.jup.ag/swap/v1/quote')) {
      const u = new URL(url);
      if (u.searchParams.get('outputMint') === MINT) {
        // Buying 5 SOL worth -> ~1.3M tokens (6 decimals)
        return json({ outAmount: String(1_300_000 * 1e6) });
      }
      // Selling back -> ~4.88 SOL (9 decimals)
      return json({ outAmount: String(Math.round(4.88 * 1e9)) });
    }
    if (url.includes('/trending_pools')) {
      return json({
        data: [
          {
            attributes: { address: POOL, name: 'FEPE / SOL', reserve_in_usd: '30000' },
            relationships: {
              dex: { data: { id: 'pumpswap' } },
              base_token: { data: { id: `solana_${MINT}` } },
              quote_token: { data: { id: 'solana_So11111111111111111111111111111111111111112' } },
            },
          },
          {
            attributes: { address: 'OrcaPool111', name: 'OTHER / SOL', reserve_in_usd: '90000' },
            relationships: {
              dex: { data: { id: 'orca' } },
              base_token: { data: { id: 'solana_OtherMint11111111111111111111111111111111' } },
              quote_token: { data: { id: 'solana_So11111111111111111111111111111111111111112' } },
            },
          },
        ],
      });
    }
    if (url.includes('/search/pools')) {
      return json({
        data: [
          {
            attributes: { address: POOL, name: 'FEPE / SOL', reserve_in_usd: '30000', base_token_price_usd: '0.00023' },
            relationships: {
              dex: { data: { id: 'pumpswap' } },
              base_token: { data: { id: `solana_${MINT}` } },
              quote_token: { data: { id: 'solana_So11111111111111111111111111111111111111112' } },
            },
          },
        ],
      });
    }
    if (url.includes(`/tokens/${MINT}/info`)) return json(fx('fepe-info'));
    if (url.includes(`/tokens/${MINT}`)) return json(fx('fepe-token'));
    if (url.includes(`/pools/${POOL}/trades`)) return json(fx('fepe-trades'));
    if (url.includes(`/pools/${POOL}`)) {
      const p = fx('fepe-pool');
      if (opts.dex) p.data.relationships.dex.data.id = opts.dex;
      return json(p);
    }
    return json({ errors: [{ status: '404' }] }, 404);
  });
  stubFetch(fetchMock as unknown as typeof fetch);
  return fetchMock;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  resetCgState();
  resetRpcCache();
  resetJupiterCache();
});

describe('parse', () => {
  it('reads exact reserves and trades from CoinGecko', () => {
    const snap = parsePool(fx('fepe-pool'));
    expect(snap.baseMint).toBe(MINT);
    expect(snap.base).toBeCloseTo(68627361.388206, 3);
    expect(snap.quote).toBeGreaterThan(100);
    const trades = parseTrades(fx('fepe-trades'), MINT);
    expect(trades.length).toBeGreaterThan(100);
    expect(trades[0]!.block).toBeGreaterThanOrEqual(trades.at(-1)!.block); // newest first
    expect(trades.every((t) => t.base > 0 && t.quote > 0)).toBe(true);
  });
});

describe('withoutPoolVault & burn detection', () => {
  const largest = [
    { address: 'A', amount: 100 },
    { address: 'V', amount: 68 },
    { address: 'B', amount: 50 },
  ];
  it('drops the account the pool owns', () => {
    expect(withoutPoolVault(largest, ['V'], 1).map((h) => h.address)).toEqual(['A', 'B']);
  });
  it('falls back to the balance closest to the reserve', () => {
    expect(withoutPoolVault(largest, [], 70).map((h) => h.address)).toEqual(['A', 'B']);
  });
  it('keeps everyone when nothing matches', () => {
    expect(withoutPoolVault(largest, [], 10)).toHaveLength(3);
  });
  it('recognizes known Solana burn owners', () => {
    expect(isBurnOwner(BURN)).toBe(true);
    expect(isBurnOwner('11111111111111111111111111111111')).toBe(true);
    expect(isBurnOwner(DEV)).toBe(false);
  });
});

describe('check (recorded FEPE data)', () => {
  it('builds the card with exact holder queue, curve params, dev tag and burn exclusion', async () => {
    mockFetch({ includeBurn: true });
    const r = await check(env, { address: MINT, spend: 5, limit: 0.1 });
    expect(r.mode).toBe('curve');
    expect(r.pool.address).toBe(POOL);
    expect(r.model.fitted).toBe(true);
    expect(r.curve).not.toBeNull();
    expect(r.entry.entryImpact).toBeGreaterThan(0);
    expect(r.entry.chartGap).toBeGreaterThan(0);
    expect(r.maxSize).toBeGreaterThan(5);
    expect(r.queue.exact).toBe(true);
    expect(r.queue.error).toBeNull();
    expect(r.queue.burnedExcluded).toBeGreaterThan(0);
    expect(r.queue.holders).toHaveLength(10);
    expect(r.queue.holders.some((h) => h.isDev)).toBe(true);
    expect(r.queue.holders[0]!.soloBack).toBeLessThan(5);
    const losses = r.queue.scenarios.map((s) => s.loss);
    expect(losses[0]!).toBeLessThan(losses[1]!);
    expect(losses[1]!).toBeLessThan(losses[2]!);
    expect(r.crossCheck!.predicted).toBeLessThan(5);
  });

  it('falls back to CoinGecko top-10 share when RPC is unavailable', async () => {
    mockFetch({ rpcDown: true });
    const r = await check(env, { address: MINT, spend: 5, limit: 0.1 });
    expect(r.queue.exact).toBe(false);
    expect(r.queue.error).toMatch(/blocked/);
    expect(r.queue.top10Amount).toBeGreaterThan(0);
    expect(r.sources.rpc).toBe(false);
  });

  it('prices concentrated-liquidity pools live via Jupiter instead of failing', async () => {
    mockFetch({ dex: 'meteora-dlmm' });
    const r = await check(env, { address: MINT, spend: 5, limit: 0.1 });
    expect(r.mode).toBe('jupiter');
    expect(r.curve).toBeNull();
    expect(r.maxSize).toBeNull();
    expect(r.entry.exitValue).toBeCloseTo(4.88, 2);
    expect(r.entry.roundTripLoss).toBeCloseTo(1 - 4.88 / 5, 3);
  });

  it('exitNow returns both real exit value and chart value', async () => {
    mockFetch();
    const r = await exitNow(env, MINT, 1_300_000, 5);
    expect(r.back).toBeGreaterThan(0);
    expect(r.chartValue).toBeGreaterThan(r.back);
  });

  it('trendingPools filters to SOL-quoted constant-product pools', async () => {
    mockFetch();
    const pools = await trendingPools(env);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.symbol).toBe('FEPE');
  });

  it('searchTokens returns deduplicated Solana pool matches', async () => {
    mockFetch();
    const hits = await searchTokens(env, 'fepe');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.mint).toBe(MINT);
  });

  it('featuredCheck picks a live trending pool dynamically', async () => {
    mockFetch();
    const r = await featuredCheck(env);
    expect(r.token.mint).toBe(MINT);
    expect(r.input.spend).toBe(5);
  });

  it('featuredSlot follows the 1m, 1m, 5m, 1m, 1m, 5m cadence', () => {
    expect(featuredSlot(0)).toEqual({ index: 0, ttlSeconds: 60 });
    expect(featuredSlot(60_000)).toEqual({ index: 1, ttlSeconds: 60 });
    expect(featuredSlot(120_000)).toEqual({ index: 2, ttlSeconds: 300 });
    expect(featuredSlot(420_000)).toEqual({ index: 3, ttlSeconds: 60 });
    expect(featuredSlot(480_000)).toEqual({ index: 4, ttlSeconds: 60 });
    expect(featuredSlot(540_000)).toEqual({ index: 5, ttlSeconds: 300 });
  });
});
