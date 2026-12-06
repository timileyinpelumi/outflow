// Client-side constant-product pool math — mirrors src/curve.ts so size and limit
// adjustments recompute at 0ms with zero extra API calls.

export const spot = (p) => p.quote / p.base;

export function sell(p, amount) {
  const k = p.base * p.quote;
  const gross = p.quote - k / (p.base + amount);
  const out = gross * (1 - p.fee);
  return { out, pool: { base: p.base + amount, quote: p.quote - out, fee: p.fee } };
}

export function buy(p, amount) {
  const inAfterFee = amount * (1 - p.fee);
  const k = p.base * p.quote;
  const quote = p.quote + inAfterFee;
  const out = p.base - k / quote;
  return { out, pool: { base: p.base - out, quote: p.quote + amount, fee: p.fee } };
}

export function entry(p, spend) {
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

export function maxSize(p, limit) {
  const worst = (s) => {
    const e = entry(p, s);
    return Math.max(e.entryImpact, e.chartGap);
  };
  if (worst(p.quote * 1e-9) > limit) return 0;
  let lo = 0;
  let hi = p.quote * 100;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (worst(mid) <= limit) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function queue(p, spend, ahead) {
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

export function targets(p, spend, multiples = [1, 2, 5]) {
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

/** Recompute all size- and limit-dependent numbers locally from a fetched curve-mode check. */
export function recompute(d, spend, limit) {
  if (!d?.curve || d.mode !== 'curve') return d;
  const p = d.curve;
  const e = entry(p, spend);
  const max = maxSize(p, limit);
  const capped = entry(p, Math.min(spend, max));
  const exact = Boolean(d.queue?.exact);
  const holders = (d.queue?.holders ?? []).map((h) => {
    const solo = queue(p, spend, [h.amount]);
    return { ...h, soloBack: solo.back, soloLoss: solo.loss };
  });
  const aheadOf = (share) => (exact ? holders.map((h) => h.amount * share) : [(d.queue?.top10Amount ?? 0) * share]);
  const scenarios = [0.1, 0.25, 1].map((share) => {
    const q = queue(p, spend, aheadOf(share));
    return { share, ahead: q.ahead, back: q.back, loss: q.loss };
  });
  return {
    ...d,
    input: { ...d.input, spend, limit },
    entry: e,
    maxSize: max,
    capped,
    queue: { ...d.queue, holders, scenarios },
  };
}
