import { describe, expect, it } from 'vitest';
import { buy, entry, maxSize, poolFromPrice, queue, sell, spot, targets } from '../src/curve';

// FEPE / SOL on Pump AMM, 5 Dec 2026 ~21:50 UTC: CoinGecko pool reserve $23,612.21, SOL $57.4198,
// price 0.000002470082146 SOL. Jupiter quotes taken the same minute.
const fepe = poolFromPrice(0.000002470082146, 23612.2091 / 2 / 57.419766507930428, 0.0095);

describe('constant product', () => {
  it('matches Jupiter quotes for sells of 1M, 10M and 50M FEPE within 1.5%', () => {
    for (const [tokens, jup] of [[1e6, 2.386696177], [1e7, 21.65957398], [5e7, 76.749622884]] as const) {
      expect(Math.abs(sell(fepe, tokens).out / jup - 1)).toBeLessThan(0.015);
    }
  });

  it('keeps k from falling and moves price the right way', () => {
    const s = sell(fepe, 1e7);
    expect(s.pool.base * s.pool.quote).toBeGreaterThanOrEqual(fepe.base * fepe.quote);
    expect(spot(s.pool)).toBeLessThan(spot(fepe));
    const b = buy(fepe, 5);
    expect(spot(b.pool)).toBeGreaterThan(spot(fepe));
  });

  it('selling straight back costs only fees, at any size', () => {
    const twoFees = 1 - (1 - 0.0095) ** 2;
    expect(entry(fepe, 1e-6).roundTripLoss).toBeCloseTo(twoFees, 6);
    // At size the fee you paid sits in the pool and part of it comes back on the sell.
    const big = entry(fepe, 50).roundTripLoss;
    expect(big).toBeLessThanOrEqual(twoFees);
    expect(big).toBeGreaterThan(0.0095);
  });

  it('entry impact and chart gap grow with size', () => {
    const small = entry(fepe, 1);
    const big = entry(fepe, 20);
    expect(big.entryImpact).toBeGreaterThan(small.entryImpact);
    expect(big.chartGap).toBeGreaterThan(small.chartGap);
    expect(big.chartValue).toBeGreaterThan(big.spend);
  });

  it('max size sits at the loss limit', () => {
    const m = maxSize(fepe, 0.1);
    const e = entry(fepe, m);
    expect(Math.max(e.entryImpact, e.chartGap)).toBeCloseTo(0.1, 6);
    const over = entry(fepe, m * 1.01);
    expect(Math.max(over.entryImpact, over.chartGap)).toBeGreaterThan(0.1);
  });

  it('max size is zero when fees alone exceed the limit', () => {
    expect(maxSize(fepe, 0.005)).toBe(0);
  });

  it('holders selling ahead of you make your exit worse', () => {
    const alone = queue(fepe, 5, []);
    const behind = queue(fepe, 5, [2e7, 1e7]);
    expect(alone.back).toBeCloseTo(entry(fepe, 5).exitValue, 9);
    expect(behind.back).toBeLessThan(alone.back);
    expect(behind.ahead).toBe(3e7);
  });
});

describe('paper position value', () => {
  it('equals the immediate exit when the pool has not moved', async () => {
    const { buy, sell } = await import('../src/curve');
    const p = { base: 1_000_000, quote: 100, fee: 0.01 };
    const b = buy(p, 5);
    const real = sell(b.pool, b.out).out; // the buy really happened
    const paper = sell({ base: p.base - b.out, quote: p.quote + 5 * (1 - p.fee), fee: p.fee }, b.out).out;
    expect(paper / real - 1).toBeLessThan(0.002);
  });
});

describe('cash-out targets', () => {
  it('computes exact net inflows to cash out 1x, 2x, 5x after exit slippage', () => {
    const ts = targets(fepe, 10, [1, 2, 5]);
    const b = buy(fepe, 10);
    for (const t of ts) {
      const afterInflow = buy(b.pool, t.netBuys).pool;
      const realOut = sell(afterInflow, b.out).out;
      expect(realOut).toBeCloseTo(10 * t.multiple, 4);
      expect(t.chartMultiple).toBeGreaterThan(t.multiple);
    }
    expect(ts[0]!.netBuys).toBeLessThan(ts[1]!.netBuys);
    expect(ts[1]!.netBuys).toBeLessThan(ts[2]!.netBuys);
  });
});

describe('client curve.js parity', () => {
  it('matches src/curve.ts exactly for entry, maxSize, queue and targets', async () => {
    // @ts-expect-error plain browser ES module
    const client = await import('../public/curve.js');
    expect(client.entry(fepe, 12).exitValue).toBeCloseTo(entry(fepe, 12).exitValue, 12);
    expect(client.maxSize(fepe, 0.1)).toBeCloseTo(maxSize(fepe, 0.1), 12);
    expect(client.queue(fepe, 5, [2e7, 1e7]).back).toBeCloseTo(queue(fepe, 5, [2e7, 1e7]).back, 12);
    expect(client.targets(fepe, 10)[1].netBuys).toBeCloseTo(targets(fepe, 10)[1]!.netBuys, 9);
  });
});
