import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePool, parseTrades } from '../src/coingecko-parse';
import { holdout } from '../src/holdout';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));

describe('holdout', () => {
  const snap = parsePool(fx('fepe-pool'));
  const trades = parseTrades(fx('fepe-trades'), snap.baseMint);

  it('beats raw vault balances on trades the fit never saw', () => {
    const h = holdout(snap, trades)!;
    expect(h.unseen.trades).toBeGreaterThan(30);
    expect(h.unseen.medianError).toBeLessThan(0.015);
    expect(h.rawVault.medianError).toBeGreaterThan(h.unseen.medianError * 2);
  });

  it('declines when there is too little to fit on', () => {
    expect(holdout(snap, trades.slice(0, 20))).toBeNull();
  });
});
