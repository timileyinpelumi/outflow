import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePool, parseTrades } from '../src/coingecko-parse';
import { accuracy, fitPool, score, statesBefore } from '../src/replay';

// FEPE / SOL on Pump AMM, CoinGecko pool (with composition) and its last 300 trades, 6 Dec 2026 ~06:52 UTC.
const pool = parsePool(JSON.parse(readFileSync(new URL('./fixtures/fepe-pool.json', import.meta.url), 'utf8')));
const trades = parseTrades(JSON.parse(readFileSync(new URL('./fixtures/fepe-trades.json', import.meta.url), 'utf8')), pool.baseMint);

describe('replay', () => {
  it('parses direction from the base mint', () => {
    expect(trades).toHaveLength(300);
    expect(new Set(trades.map((t) => t.kind))).toEqual(new Set(['buy', 'sell']));
    expect(trades.every((t) => t.base > 0 && t.quote > 0)).toBe(true);
  });

  it('walking back undoes each trade exactly', () => {
    const states = statesBefore(pool, trades);
    const t = trades[0]!;
    const b = states[0]!.before;
    expect(b.base).toBeCloseTo(pool.base + (t.kind === 'sell' ? -t.base : t.base), 6);
    expect(b.quote).toBeCloseTo(pool.quote + (t.kind === 'sell' ? t.quote : -t.quote), 6);
  });

  it('raw vault balances miss real fills by several percent', () => {
    expect(accuracy(score(pool, trades, 0.0095), 0.0095).medianError).toBeGreaterThan(0.03);
  });

  it('a pool fitted on older trades predicts newer, unseen fills to within 1.5% median', () => {
    const newer = trades.slice(0, 150);
    const older = trades.slice(150);
    const atSplit = statesBefore(pool, newer).at(-1)!.before;
    const fit = fitPool(atSplit, older);
    const curve = { base: pool.base - pool.base * (1 - fit.baseScale), quote: pool.quote };
    const unseen = accuracy(score(curve, newer, fit.fee), fit.fee);
    expect(unseen.trades).toBeGreaterThan(30);
    expect(unseen.medianError).toBeLessThan(0.015);
    expect(unseen.within2).toBeGreaterThan(0.85);
  });
});
