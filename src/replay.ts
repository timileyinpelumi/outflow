// Replay a pool's recent trades from its current reserves to get the exact state before each trade,
// then score how well the curve predicts each fill and fit the pool's fee.
import { buy, sell, type Pool } from './curve';

export interface Trade {
  kind: 'buy' | 'sell';
  block: number;
  base: number; // tokens in (sell) or out (buy)
  quote: number; // quote out (sell) or in (buy)
  usd: number;
  tx: string;
  at?: number; // ms since epoch
  from?: string; // wallet that sent the transaction
}

export interface Scored {
  trade: Trade;
  before: { base: number; quote: number };
  predicted: number; // quote out for a sell, base out for a buy
  actual: number;
  error: number; // predicted / actual - 1
}

/** Trades newest first, as CoinGecko returns them. */
export function statesBefore(now: { base: number; quote: number }, newestFirst: Trade[]) {
  let { base, quote } = now;
  return newestFirst.map((t) => {
    if (t.kind === 'sell') {
      base -= t.base;
      quote += t.quote;
    } else {
      base += t.base;
      quote -= t.quote;
    }
    return { trade: t, before: { base, quote } };
  });
}

export function score(now: { base: number; quote: number }, newestFirst: Trade[], fee: number, minUsd = 20): Scored[] {
  const out: Scored[] = [];
  for (const { trade, before } of statesBefore(now, newestFirst)) {
    if (before.base <= 0 || before.quote <= 0) break; // walked past a liquidity event; stop
    if (trade.usd < minUsd) continue;
    const pool: Pool = { ...before, fee };
    const predicted = trade.kind === 'sell' ? sell(pool, trade.base).out : buy(pool, trade.quote).out;
    const actual = trade.kind === 'sell' ? trade.quote : trade.base;
    if (actual > 0) out.push({ trade, before, predicted, actual, error: predicted / actual - 1 });
  }
  return out;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
};

export interface Accuracy {
  fee: number;
  trades: number;
  medianError: number; // of |error|
  within1: number; // share of trades within 1%
  within2: number;
  bias: number; // median signed error
}

export function accuracy(scored: Scored[], fee: number): Accuracy {
  const abs = scored.map((s) => Math.abs(s.error));
  return {
    fee,
    trades: scored.length,
    medianError: median(abs),
    within1: abs.filter((e) => e < 0.01).length / (abs.length || 1),
    within2: abs.filter((e) => e < 0.02).length / (abs.length || 1),
    bias: median(scored.map((s) => s.error)),
  };
}

/** Fee (0..5% in 0.05% steps) that brings the median signed error closest to zero. */
export function fitFee(now: { base: number; quote: number }, newestFirst: Trade[]): Accuracy {
  let best: Accuracy | undefined;
  for (let bp = 0; bp <= 500; bp += 5) {
    const fee = bp / 10000;
    const a = accuracy(score(now, newestFirst, fee), fee);
    if (!best || Math.abs(a.bias) < Math.abs(best.bias)) best = a;
  }
  return best!;
}

export interface Fit extends Accuracy {
  baseScale: number; // share of the base vault the curve actually prices with
}

/**
 * Fit the pool the curve really trades with: fee and the share of the base vault in the curve.
 * Pump AMM prices with less than its vault balance; raw balances overstate depth.
 * Minimises squared fill error over the replayed trades.
 */
export function fitPool(now: { base: number; quote: number }, newestFirst: Trade[]): Fit {
  const states = statesBefore(now, newestFirst).filter((s) => s.trade.usd >= 20 && s.before.base > 0 && s.before.quote > 0);
  const sse = (scale: number, fee: number) => {
    let e = 0;
    for (const { trade, before } of states) {
      // Tokens outside the curve stay outside: only the curve part moves with trades.
      const pool: Pool = { base: before.base - now.base * (1 - scale), quote: before.quote, fee };
      if (pool.base <= 0) return Infinity;
      const p = trade.kind === 'sell' ? sell(pool, trade.base).out : buy(pool, trade.quote).out;
      const a = trade.kind === 'sell' ? trade.quote : trade.base;
      e += (p / a - 1) ** 2;
    }
    return e;
  };
  let best = { scale: 1, fee: 0, e: Infinity };
  for (let s = 800; s <= 1100; s += 4) for (let f = 0; f <= 300; f += 5) {
    const e = sse(s / 1000, f / 10000);
    if (e < best.e) best = { scale: s / 1000, fee: f / 10000, e };
  }
  // refine
  const c = best;
  for (let s = c.scale - 0.004; s <= c.scale + 0.004; s += 0.0005) for (let f = Math.max(0, c.fee - 0.0005); f <= c.fee + 0.0005; f += 0.0001) {
    const e = sse(s, f);
    if (e < best.e) best = { scale: s, fee: f, e };
  }
  const outside = now.base * (1 - best.scale);
  const scored = score({ base: now.base - outside, quote: now.quote }, newestFirst, best.fee).map((x) => x);
  // score() walks from the curve part directly, which is equivalent since the outside part never moves.
  return { ...accuracy(scored, best.fee), baseScale: best.scale };
}
