// Pool health from the same replay: how the quote side of the pool moved over the recent trades,
// who was selling, and how concentrated the trading was.
import { statesBefore, type Trade } from './replay';

export interface Health {
  windowMinutes: number;
  quoteNow: number;
  quoteThen: number;
  quoteChange: number; // fraction over the window
  series: { at: number; quote: number }[]; // oldest first, for a sparkline
  sellShare: number; // share of quote volume that was selling
  topWalletsShare: number; // share of quote volume from the 3 busiest wallets
  trades: number;
}

export function health(now: { base: number; quote: number }, newestFirst: Trade[], at = Date.now()): Health | null {
  const states = statesBefore(now, newestFirst).filter((s) => s.before.quote > 0 && s.before.base > 0);
  if (states.length < 10) return null;
  const oldest = states.at(-1)!;
  const start = oldest.trade.at ?? at;

  const pts = [...states].reverse().map((s) => ({ at: s.trade.at ?? at, quote: s.before.quote }));
  pts.push({ at, quote: now.quote });
  const step = Math.max(1, Math.floor(pts.length / 40));
  const series = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);

  const used = states.map((s) => s.trade);
  const total = used.reduce((a, t) => a + t.quote, 0);
  const sells = used.filter((t) => t.kind === 'sell').reduce((a, t) => a + t.quote, 0);
  const byWallet = new Map<string, number>();
  for (const t of used) if (t.from) byWallet.set(t.from, (byWallet.get(t.from) ?? 0) + t.quote);
  const top3 = [...byWallet.values()].sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);

  return {
    windowMinutes: Math.max(1, Math.round((at - start) / 60000)),
    quoteNow: now.quote,
    quoteThen: oldest.before.quote,
    quoteChange: now.quote / oldest.before.quote - 1,
    series,
    sellShare: total ? sells / total : 0,
    topWalletsShare: total ? top3 / total : 0,
    trades: used.length,
  };
}
