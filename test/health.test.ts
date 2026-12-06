import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePool, parseTrades } from '../src/coingecko-parse';
import { health } from '../src/health';
import type { Trade } from '../src/replay';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));

describe('health', () => {
  it('walks the quote reserve back over the window', () => {
    const t = (kind: 'buy' | 'sell', quote: number, from: string, at: number): Trade => ({ kind, block: 0, base: 1, quote, usd: 1, tx: '', from, at });
    const newestFirst = Array.from({ length: 12 }, (_, i) => t('sell', 1, i < 6 ? 'A' : `W${i}`, 1_000_000 - i * 60_000));
    const h = health({ base: 1000, quote: 100 }, newestFirst, 1_000_000)!;
    expect(h.quoteThen).toBe(112); // twelve sells of 1 took the pool from 112 to 100
    expect(h.quoteChange).toBeCloseTo(100 / 112 - 1);
    expect(h.sellShare).toBe(1);
    expect(h.topWalletsShare).toBeCloseTo(8 / 12); // A (6) + two wallets with 1 each
    expect(h.windowMinutes).toBe(11);
    expect(h.series.at(-1)!.quote).toBe(100);
  });

  it('reads the recorded FEPE window', () => {
    const snap = parsePool(fx('fepe-pool'));
    const trades = parseTrades(fx('fepe-trades'), snap.baseMint);
    const h = health(snap, trades, Date.parse('2026-12-06T06:52:30Z'))!;
    expect(h.trades).toBeGreaterThan(200);
    expect(h.windowMinutes).toBeGreaterThan(30);
    expect(h.sellShare).toBeGreaterThan(0);
    expect(h.sellShare).toBeLessThan(1);
    expect(h.series.length).toBeGreaterThan(10);
  });

  it('needs at least ten trades', () => {
    expect(health({ base: 1, quote: 1 }, [])).toBeNull();
  });
});
