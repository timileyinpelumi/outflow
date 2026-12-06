// Out-of-sample test: fit the pool on its older trades, then predict the newer ones it never saw.
import { accuracy, fitPool, score, statesBefore, type Accuracy, type Trade } from './replay';

export interface Holdout {
  fittedOn: number;
  fee: number;
  baseScale: number;
  unseen: Accuracy; // fitted curve, newer trades
  rawVault: Accuracy; // same newer trades priced from raw vault balances and a flat 1% fee
}

export function holdout(now: { base: number; quote: number }, newestFirst: Trade[]): Holdout | null {
  const half = Math.floor(newestFirst.length / 2);
  const newer = newestFirst.slice(0, half);
  const older = newestFirst.slice(half);
  if (older.filter((t) => t.usd >= 20).length < 20) return null;
  const atSplit = statesBefore(now, newer).at(-1)!.before;
  if (!(atSplit.base > 0 && atSplit.quote > 0)) return null;
  const fit = fitPool(atSplit, older);
  const curve = { base: now.base - now.base * (1 - fit.baseScale), quote: now.quote };
  return {
    fittedOn: fit.trades,
    fee: fit.fee,
    baseScale: fit.baseScale,
    unseen: accuracy(score(curve, newer, fit.fee), fit.fee),
    rawVault: accuracy(score(now, newer, 0.01), 0.01),
  };
}
