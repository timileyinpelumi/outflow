// One check: everything the verdict card needs for a token, a size and a loss limit.
import { cg, NotFound, type CgEnv } from './coingecko';

/** The token trades only on pool types the model does not cover. */
export class Unsupported extends Error {}

const DEX_NAMES: Record<string, string> = { orca: 'Orca', raydium: 'Raydium', 'raydium-clmm': 'Raydium CLMM', 'raydium-cp': 'Raydium CPMM', 'raydium-launchlab': 'LaunchLab', meteora: 'Meteora', 'meteora-damm-v2': 'Meteora DAMM v2', 'pump-fun': 'the Pump.fun bonding curve' };
import { parsePool, parseTrades, type PoolSnapshot } from './coingecko-parse';
import { entry, maxSize, queue, sell, spot, type Pool } from './curve';
import { fitPool } from './replay';
import { health } from './health';
import { accountsOwnedBy, largestAccounts, type RpcEnv } from './rpc';

export type Env = CgEnv & RpcEnv;

const SOL = 'So11111111111111111111111111111111111111112';
const NET = '/networks/solana';

export interface CheckInput {
  address: string;
  spend: number; // in the pool's quote token (SOL for SOL pools)
  limit: number; // fraction
}

const n = (v: unknown) => (v == null ? NaN : Number(v));

async function resolve(env: Env, address: string): Promise<{ token: any; poolAddress: string }> {
  try {
    const token = await cg(env, 'token', `${NET}/tokens/${address}?include=top_pools`);
    const pools = ((token.included ?? []) as any[]).filter((p) => p.type === 'pool');
    if (!pools.length) throw new NotFound('No pools for that token on Solana');
    // A PumpSwap pool first (the pool type the model is built and tested on), then SOL-quoted, then deepest.
    const score = (p: any) => (p.relationships?.dex?.data?.id === 'pumpswap' ? 2 : 0) + (p.relationships?.quote_token?.data?.id?.endsWith(SOL) ? 1 : 0);
    pools.sort((a, b) => score(b) - score(a) || n(b.attributes.reserve_in_usd) - n(a.attributes.reserve_in_usd));
    return { token, poolAddress: pools[0].attributes.address };
  } catch (e) {
    if (!(e instanceof NotFound)) throw e;
    // Maybe it is a pool address.
    const pool = await cg(env, 'pool', `${NET}/pools/${address}?include_composition=true`);
    const mint = pool.data.relationships.base_token.data.id.split('_').slice(1).join('_');
    const token = await cg(env, 'token', `${NET}/tokens/${mint}?include=top_pools`);
    return { token, poolAddress: address };
  }
}

/** Drop the pool's own vault from the largest accounts: by owner when the pool owns it (Pump AMM), otherwise
 * the one account whose balance is within 5% of the pool's base reserve (Raydium-style vault authorities). */
export function withoutPoolVault(largest: { address: string; amount: number }[], owned: string[], poolBase: number) {
  if (largest.some((h) => owned.includes(h.address))) return largest.filter((h) => !owned.includes(h.address));
  let best = -1;
  let bestDiff = 0.05;
  largest.forEach((h, i) => {
    const d = Math.abs(h.amount / poolBase - 1);
    if (d <= bestDiff) [best, bestDiff] = [i, d];
  });
  return largest.filter((_, i) => i !== best);
}

/** Pool, trades and token info for an address, and the curve fitted from the pool's own trades. */
async function load(env: Env, address: string) {
  const { token, poolAddress } = await resolve(env, address);
  const t = token.data.attributes;
  const [poolJson, tradesJson, infoJson] = await Promise.all([
    cg(env, 'pool', `${NET}/pools/${poolAddress}?include_composition=true`),
    cg(env, 'trades', `${NET}/pools/${poolAddress}/trades`),
    cg(env, 'info', `${NET}/tokens/${t.address}/info`),
  ]);
  const snap: PoolSnapshot = parsePool(poolJson);
  if (snap.dex !== 'pumpswap') {
    throw new Unsupported(`exitq covers PumpSwap pools, where Pump.fun tokens trade after they graduate. ${t.symbol}'s main pool is on ${DEX_NAMES[snap.dex] ?? snap.dex}.`);
  }
  const trades = parseTrades(tradesJson, snap.baseMint);
  const info = infoJson.data.attributes;

  // The pool the curve really trades with, fitted from its own recent trades.
  const enough = trades.filter((x) => x.usd >= 20).length >= 20;
  const fit = enough ? fitPool(snap, trades) : null;
  const curve: Pool = {
    base: snap.base * (fit?.baseScale ?? 1),
    quote: snap.quote,
    fee: fit?.fee ?? 0.01,
  };
  return { t, snap, trades, info, fit, curve };
}

/** What selling a paper position returns now. A paper buy never reached the pool, so its quote is added
 * back and its tokens taken out first, as if the buy had happened; then the tokens are sold. */
export async function exitNow(env: Env, address: string, tokens: number, spend = 0) {
  const { t, snap, curve } = await load(env, address);
  const withBuy: Pool = spend > 0 && tokens < curve.base
    ? { base: curve.base - tokens, quote: curve.quote + spend * (1 - curve.fee), fee: curve.fee }
    : curve;
  return {
    mint: snap.baseMint,
    symbol: t.symbol,
    tokens,
    back: sell(withBuy, tokens).out,
    quoteUsd: snap.quoteUsd,
    quoteIsSol: snap.quoteMint === SOL,
    at: new Date().toISOString(),
  };
}

export async function check(env: Env, input: CheckInput) {
  const { t, snap, trades, info, fit, curve } = await load(env, input.address);

  const e = entry(curve, input.spend);
  const max = maxSize(curve, input.limit);

  // Holders ahead of you: the largest accounts minus the pool's own vault.
  let holders: { address: string; amount: number }[] = [];
  let holdersError: string | null = null;
  try {
    const [largest, vaults] = await Promise.all([largestAccounts(env, snap.baseMint), accountsOwnedBy(env, snap.address, snap.baseMint)]);
    holders = withoutPoolVault(largest, vaults, snap.base);
  } catch (err) {
    holdersError = (err as Error).message;
  }
  // Without RPC, estimate from CoinGecko's top-10 share of supply, minus the pool's own tokens
  // (the pool vault is normally one of the ten).
  const exact = holders.length >= 10;
  const top10 = holders.slice(0, 10);
  const supply = n(t.normalized_total_supply);
  const top10Pct = n(info.holders?.distribution_percentage?.top_10);
  const top10Amount = exact
    ? top10.reduce((s, h) => s + h.amount, 0)
    : Math.max(0, (top10Pct / 100) * supply - snap.base);
  const aheadOf = (share: number) => (exact ? top10.map((h) => h.amount * share) : [top10Amount * share]);
  const scenarios = [0.1, 0.25, 1].map((share) => {
    const q = queue(curve, input.spend, aheadOf(share));
    return { share, ahead: q.ahead, back: q.back, loss: q.loss };
  });

  const quoteUsd = snap.quoteUsd;
  const poolPrice = spot(curve);
  return {
    token: {
      mint: snap.baseMint,
      name: t.name,
      symbol: t.symbol,
      decimals: t.decimals,
      image: t.image_url ?? null,
      supply: n(t.normalized_total_supply),
    },
    pool: {
      address: snap.address,
      name: snap.name,
      dex: snap.dex,
      quoteMint: snap.quoteMint,
      quoteIsSol: snap.quoteMint === SOL,
      quoteUsd,
      createdAt: snap.createdAt,
      reserveUsd: snap.reserveUsd,
      baseVault: snap.base,
      baseInCurve: curve.base,
      quoteReserve: snap.quote,
      lockedPct: snap.lockedPct,
      tx1h: snap.tx1h,
      tx24: snap.tx24,
      vol1hUsd: snap.vol1hUsd,
      vol24Usd: snap.vol24Usd,
    },
    price: {
      shown: snap.priceQuote, // what CoinGecko and most screens display
      pool: poolPrice, // what the pool pays for a tiny sell, before fee
      gap: snap.priceQuote / poolPrice - 1,
    },
    input,
    entry: e,
    maxSize: max,
    capped: entry(curve, Math.min(input.spend, max)), // the buy the page offers: your size, cut to the limit
    queue: {
      exact,
      holdersCounted: exact ? top10.length : 10,
      top10Amount,
      top10VsPool: top10Amount / curve.base,
      scenarios,
      error: holdersError,
    },
    health: health(snap, trades),
    facts: {
      mintAuthority: info.mint_authority,
      freezeAuthority: info.freeze_authority,
      honeypot: info.is_honeypot,
      holderCount: info.holders?.count ?? null,
      top10Pct: n(info.holders?.distribution_percentage?.top_10),
      developerPct: n(info.developer_holding_percentage),
      gtScore: n(info.gt_score),
      graduatedAt: info.launchpad_details?.completed_at ?? null,
    },
    // Selling the same number of tokens into the pool as it is now: Jupiter can quote exactly this.
    crossCheck: { tokens: e.tokens, predicted: sell(curve, e.tokens).out },
    model: fit
      ? { fitted: true, trades: fit.trades, medianError: fit.medianError, within2: fit.within2, baseScale: fit.baseScale }
      : { fitted: false, trades: trades.length },
    sources: { coingecko: true, rpc: !holdersError },
    at: new Date().toISOString(),
  };
}

/** Jupiter's quote for selling `tokens` straight back, to compare with the curve. */
export async function jupiterSell(mint: string, outMint: string, tokens: number, decimals: number, outDecimals: number) {
  const amount = BigInt(Math.floor(tokens * 10 ** decimals));
  const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${outMint}&amount=${amount}&slippageBps=5000&onlyDirectRoutes=true`;
  const r: any = await (await fetch(url)).json();
  if (!r.outAmount) return null;
  return Number(r.outAmount) / 10 ** outDecimals;
}

