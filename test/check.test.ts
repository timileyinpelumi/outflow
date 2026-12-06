import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { check, withoutPoolVault } from '../src/check';
import { parsePool, parseTrades } from '../src/coingecko-parse';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const MINT = '5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump';
const POOL = '2kL8RRToQjbs1n4oWzELA7G359Fmq4ADiMBrnzA8v8vj';
const env = { COINGECKO_API_KEY: 'test', SOLANA_RPC_URL: 'https://rpc.test' };

function mockFetch(rpcDown = false) {
  const fetchMock = vi.fn(async (input: any, init?: any) => {
    const url = String(input);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.startsWith('https://rpc.test')) {
      if (rpcDown) return json({ error: { message: 'blocked' } });
      const method = JSON.parse(init.body).method;
      return json(fx(method === 'getTokenLargestAccounts' ? 'fepe-largest' : 'fepe-owned'));
    }
    if (url.includes(`/tokens/${MINT}/info`)) return json(fx('fepe-info'));
    if (url.includes(`/tokens/${MINT}`)) return json(fx('fepe-token'));
    if (url.includes(`/pools/${POOL}/trades`)) return json(fx('fepe-trades'));
    if (url.includes(`/pools/${POOL}`)) return json(fx('fepe-pool'));
    return json({ errors: [{ status: '404' }] }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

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

describe('withoutPoolVault', () => {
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
});

describe('check (recorded FEPE data)', () => {
  it('builds the card with the exact holder queue', async () => {
    mockFetch();
    const r = await check(env, { address: MINT, spend: 5, limit: 0.1 });
    expect(r.pool.address).toBe(POOL);
    expect(r.model.fitted).toBe(true);
    expect(r.entry.entryImpact).toBeGreaterThan(0);
    expect(r.entry.chartGap).toBeGreaterThan(0);
    expect(r.maxSize).toBeGreaterThan(5);
    expect(r.queue.exact).toBe(true);
    expect(r.queue.error).toBeNull();
    // The pool's vault is not a seller ahead of you.
    const losses = r.queue.scenarios.map((s) => s.loss);
    expect(losses[0]!).toBeLessThan(losses[1]!);
    expect(losses[1]!).toBeLessThan(losses[2]!);
    expect(r.crossCheck.predicted).toBeLessThan(5);
  });

  it('falls back to CoinGecko top-10 share when RPC is unavailable', async () => {
    mockFetch(true);
    const r = await check(env, { address: MINT, spend: 5, limit: 0.1 });
    expect(r.queue.exact).toBe(false);
    expect(r.queue.error).toMatch(/blocked/);
    expect(r.queue.top10Amount).toBeGreaterThan(0);
    expect(r.sources.rpc).toBe(false);
  });
});
