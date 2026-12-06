// Shapes CoinGecko onchain JSON into the plain numbers the math uses.
import type { Trade } from './replay';

export interface PoolSnapshot {
  address: string;
  name: string;
  baseMint: string;
  quoteMint: string;
  base: number;
  quote: number;
  priceQuote: number; // CoinGecko's displayed price, quote per base
  quoteUsd: number;
  reserveUsd: number;
  lockedPct: number | null;
  dex: string;
  createdAt: string;
  tx24: { buys: number; sells: number; buyers: number; sellers: number };
  tx1h: { buys: number; sells: number; buyers: number; sellers: number };
  vol24Usd: number;
  vol1hUsd: number;
}

const num = (v: unknown) => (v == null ? NaN : Number(v));
const txs = (t: any) => ({ buys: num(t?.buys), sells: num(t?.sells), buyers: num(t?.buyers), sellers: num(t?.sellers) });
const tail = (id: string) => id.slice(id.indexOf('_') + 1);

export function parsePool(json: any): PoolSnapshot {
  const d = json.data;
  const a = d.attributes;
  return {
    address: a.address,
    name: a.name,
    baseMint: tail(d.relationships.base_token.data.id),
    quoteMint: tail(d.relationships.quote_token.data.id),
    base: num(a.base_token_balance),
    quote: num(a.quote_token_balance),
    priceQuote: num(a.base_token_price_quote_token),
    quoteUsd: num(a.quote_token_price_usd),
    reserveUsd: num(a.reserve_in_usd),
    lockedPct: a.locked_liquidity_percentage == null ? null : num(a.locked_liquidity_percentage),
    dex: tail(d.relationships.dex.data.id),
    createdAt: a.pool_created_at,
    tx24: txs(a.transactions?.h24),
    tx1h: txs(a.transactions?.h1),
    vol24Usd: num(a.volume_usd?.h24),
    vol1hUsd: num(a.volume_usd?.h1),
  };
}

/** Trades newest first; `baseMint` decides direction. */
export function parseTrades(json: any, baseMint: string): Trade[] {
  return (json.data as any[]).map((t) => {
    const a = t.attributes;
    const sell = a.from_token_address === baseMint;
    return {
      kind: sell ? 'sell' : 'buy',
      block: a.block_number,
      base: num(sell ? a.from_token_amount : a.to_token_amount),
      quote: num(sell ? a.to_token_amount : a.from_token_amount),
      usd: num(a.volume_in_usd),
      tx: a.tx_hash,
      at: Date.parse(a.block_timestamp),
      from: a.tx_from_address,
    } satisfies Trade;
  });
}
