// Constant-product pool math. Amounts are plain numbers in whole units (tokens, SOL).
// base = the token being checked, quote = what you pay with (SOL or USDC).

export interface Pool {
  base: number; // base reserve
  quote: number; // quote reserve
  fee: number; // total swap fee as a fraction of the input, e.g. 0.0125
}

/** Reserves implied by a spot price (quote per base) and the quote side of the pool. */
export function poolFromPrice(price: number, quoteReserve: number, fee: number): Pool {
  if (!(price > 0) || !(quoteReserve > 0)) throw new Error('price and quote reserve must be positive');
  return { base: quoteReserve / price, quote: quoteReserve, fee };
}

export const spot = (p: Pool) => p.quote / p.base;

// Fees are charged on the quote side, as Pump AMM does: taken from what you pay on a buy, from what you
// receive on a sell. The fee stays in the pool here; the part that leaves (protocol, creator) is small.

/** Sell `amount` base into the pool. Returns quote received and the pool after. */
export function sell(p: Pool, amount: number): { out: number; pool: Pool } {
  const k = p.base * p.quote;
  const gross = p.quote - k / (p.base + amount);
  const out = gross * (1 - p.fee);
  return { out, pool: { base: p.base + amount, quote: p.quote - out, fee: p.fee } };
}

/** Buy with `amount` quote. Returns base received and the pool after. */
export function buy(p: Pool, amount: number): { out: number; pool: Pool } {
  const inAfterFee = amount * (1 - p.fee);
  const k = p.base * p.quote;
  const quote = p.quote + inAfterFee;
  const out = p.base - k / quote;
  return { out, pool: { base: p.base - out, quote: p.quote + amount, fee: p.fee } };
}

export interface Entry {
  spend: number; // quote in
  tokens: number; // base received
  entryImpact: number; // average fill above the spot you saw, fraction
  chartValue: number; // tokens x spot after your buy: what the chart says you hold
  exitValue: number; // what selling every token into the pool returns right after
  chartGap: number; // 1 - exitValue / chartValue: how far the chart overstates your position
  roundTripLoss: number; // 1 - exitValue / spend: with nobody else trading this is fees only
}

/** Buy with `spend` quote and look at the position straight after. */
export function entry(p: Pool, spend: number): Entry {
  const b = buy(p, spend);
  const after = spot(b.pool);
  const exitValue = sell(b.pool, b.out).out;
  const chartValue = b.out * after;
  return {
    spend,
    tokens: b.out,
    entryImpact: spend / b.out / spot(p) - 1,
    chartValue,
    exitValue,
    chartGap: 1 - exitValue / chartValue,
    roundTripLoss: 1 - exitValue / spend,
  };
}

/** Largest spend whose entry impact and chart gap both stay within `limit` (fraction). */
export function maxSize(p: Pool, limit: number): number {
  const worst = (s: number) => {
    const e = entry(p, s);
    return Math.max(e.entryImpact, e.chartGap);
  };
  if (worst(p.quote * 1e-9) > limit) return 0; // fees alone exceed the limit
  let lo = 0;
  let hi = p.quote * 100;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (worst(mid) <= limit) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface QueueResult {
  ahead: number; // base sold before you
  back: number; // what your tokens return after them
  loss: number; // vs your spend
}

/** Your position is bought now; `ahead` (base amounts) sell before you do. */
export function queue(p: Pool, spend: number, ahead: number[]): QueueResult {
  const b = buy(p, spend);
  let pool = b.pool;
  let total = 0;
  for (const a of ahead) {
    if (!(a > 0)) continue;
    pool = sell(pool, a).pool;
    total += a;
  }
  const back = sell(pool, b.out).out;
  return { ahead: total, back, loss: 1 - back / spend };
}

export interface Target {
  multiple: number; // real cash-out multiple vs spend (e.g. 1 = break even, 2 = real 2x)
  cashOut: number; // exact quote received on exit
  netBuys: number; // net quote inflows needed into the pool after your buy
  spotPrice: number; // pool spot price required at exit
  chartMultiple: number; // spotPrice / initial spot (always > multiple on thin pools)
}

/** Exact net pool inflows & price needed to cash out `multiple * spend` after your own exit slippage. */
export function targets(p: Pool, spend: number, multiples: readonly number[] = [1, 2, 5]): Target[] {
  const p0 = spot(p);
  const b = buy(p, spend);
  const afterBuy = b.pool;
  const tokens = b.out;

  return multiples.map((multiple) => {
    const want = spend * multiple;
    if (sell(afterBuy, tokens).out >= want) {
      return { multiple, cashOut: want, netBuys: 0, spotPrice: spot(afterBuy), chartMultiple: spot(afterBuy) / p0 };
    }
    let lo = 0;
    let hi = Math.max(afterBuy.quote, spend) * Math.max(2, multiple * 4);
    while (sell(buy(afterBuy, hi).pool, tokens).out < want && hi < 1e12) hi *= 2;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (sell(buy(afterBuy, mid).pool, tokens).out >= want) hi = mid;
      else lo = mid;
    }
    const atExit = buy(afterBuy, hi).pool;
    const sp = spot(atExit);
    return { multiple, cashOut: want, netBuys: hi, spotPrice: sp, chartMultiple: sp / p0 };
  });
}
