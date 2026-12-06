import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetJupiterCache } from '../src/check';
import { resetCgState } from '../src/coingecko';
import worker from '../src/index';
import { resetRpcCache } from '../src/rpc';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const MINT = '5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump';
const POOL = '2kL8RRToQjbs1n4oWzELA7G359Fmq4ADiMBrnzA8v8vj';
const env = { COINGECKO_API_KEY: 'test', SOLANA_RPC_URL: 'https://rpc.test' };

const realFetch = globalThis.fetch;

function mockAll() {
  globalThis.fetch = vi.fn(async (input: any, init?: any) => {
    const url = String(input);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.startsWith('https://rpc.test')) {
      const m = JSON.parse(init.body).method;
      if (m === 'getTokenLargestAccounts') return json(fx('fepe-largest'));
      if (m === 'getTokenAccountsByOwner') return json(fx('fepe-owned'));
      return json({ jsonrpc: '2.0', id: 1, result: { value: [] } });
    }
    if (url.startsWith('https://lite-api.jup.ag')) return json({ outAmount: String(Math.round(4.95 * 1e9)) });
    if (url.includes('/trending_pools')) return json({ data: [] });
    if (url.includes('/search/pools')) return json({ data: [] });
    if (url.includes(`/tokens/${MINT}/info`)) return json(fx('fepe-info'));
    if (url.includes(`/tokens/${MINT}`)) return json(fx('fepe-token'));
    if (url.includes(`/pools/${POOL}/trades`)) return json(fx('fepe-trades'));
    if (url.includes(`/pools/${POOL}`)) return json(fx('fepe-pool'));
    return json({ errors: [{ status: '404' }] }, 404);
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  resetCgState();
  resetRpcCache();
  resetJupiterCache();
});

describe('worker routes', () => {
  it('validates /api/check query params', async () => {
    const r1 = await worker.fetch(new Request('https://exitq.test/api/check?address=bad&size=5&limit=10'), env);
    expect(r1.status).toBe(400);
    const r2 = await worker.fetch(new Request(`https://exitq.test/api/check?address=${MINT}&size=-1&limit=10`), env);
    expect(r2.status).toBe(400);
    const r3 = await worker.fetch(new Request(`https://exitq.test/api/check?address=${MINT}&size=5&limit=150`), env);
    expect(r3.status).toBe(400);
  });

  it('serves /api/check with Jupiter cross-check', async () => {
    mockAll();
    const res = await worker.fetch(new Request(`https://exitq.test/api/check?address=${MINT}&size=5&limit=10`), env);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.token.symbol).toBe('FEPE');
    expect(body.jupiter.back).toBeCloseTo(4.95, 2);
    expect(body.curve.base).toBeGreaterThan(0);
  });

  it('serves /api/exit and validates tokens', async () => {
    mockAll();
    const bad = await worker.fetch(new Request(`https://exitq.test/api/exit?address=${MINT}&tokens=0`), env);
    expect(bad.status).toBe(400);
    const ok = await worker.fetch(new Request(`https://exitq.test/api/exit?address=${MINT}&tokens=1000000&spend=5`), env);
    expect(ok.status).toBe(200);
    const body: any = await ok.json();
    expect(body.back).toBeGreaterThan(0);
    expect(body.chartValue).toBeGreaterThan(body.back);
  });

  it('serves /api/trending and /api/search safely', async () => {
    mockAll();
    const t = await worker.fetch(new Request('https://exitq.test/api/trending'), env);
    expect(t.status).toBe(200);
    expect((await t.json() as any).pools).toEqual([]);
    const s = await worker.fetch(new Request('https://exitq.test/api/search?q=fepe'), env);
    expect(s.status).toBe(200);
    expect((await s.json() as any).results).toEqual([]);
  });
});
