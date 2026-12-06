// One check: everything the verdict card needs for a token, a size and a loss limit.
import { cg, NotFound, type CgEnv } from './coingecko';
import { parsePool, parseTrades, type PoolSnapshot } from './coingecko-parse';
import { entry, maxSize, queue, sell, spot, type Entry, type Pool } from './curve';
import { health } from './health';
import { fitPool } from './replay';
import { accountsOwnedBy, largestAccounts, tokenAccountOwners, type RpcEnv } from './rpc';

/** The token trades only on pool types we cannot price. */
export class Unsupported extends Error {}

export type Env = CgEnv & RpcEnv;

const SOL = 'So11111111111111111111111111111111111111112';
const NET = '/networks/solana';

const CPMM_DEXES = new Set(['pumpswap', 'raydium', 'raydium-cp']);
const DEX_NAMES: Record<string, string> = {
  pumpswap: 'PumpSwap',
  orca: 'Orca',
  raydium: 'Raydium',
  'raydium-clmm': 'Raydium CLMM',
  'raydium-cp': 'Raydium CPMM',
  'raydium-launchlab': 'LaunchLab',
  meteora: 'Meteora',
  'meteora-dlmm': 'Meteora DLMM',
  'meteora-damm-v2': 'Meteora DAMM v2',
  'pump-fun': 'the Pump.fun bonding curve',
};

const BURN_OWNERS = new Set([
  '1nc1nerator11111111111111111111111111111111',
  '11111111111111111111111111111111',
]);

export function isBurnOwner(owner: string | null | undefined): boolean {
  if (!owner) return false;
  if (BURN_OWNERS.has(owner)) return true;
  const low = owner.toLowerCase();
  return low.startsWith('1nc1nerator') || low.startsWith('deaddead');
}

export interface CheckInput {
  address: string;
  spend: number; // in the pool's quote token (SOL for SOL pools)
  limit: number; // fraction
}

export interface HolderEntry {
  address: string;
  owner: string | null;
  amount: number;
  pctOfPool: number;
  pctOfSupply: number;
  isDev: boolean;
  soloBack: number | null;
  soloLoss: number | null;
}

export interface TopTrader {
  wallet: string;
  boughtUsd: number;
  soldUsd: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
}

const n = (v: unknown) => (v == null ? NaN : Number(v));
const tail = (id: string) => id.slice(id.indexOf('_') + 1);

async function resolve(env: Env, address: string): Promise<{ token: any; poolAddress: string }> {
  try {
    const token = await cg(env, 'token', `${NET}/tokens/${address}?include=top_pools`);
    const pools = ((token.included ?? []) as any[]).filter((p) => p.type === 'pool');
    if (!pools.length) throw new NotFound('No pools for that token on Solana');
    // Prefer PumpSwap, then other constant-product pools, then SOL-quoted, then deepest.
    const score = (p: any) => {
      const dex = tail(p.relationships?.dex?.data?.id ?? '');
      const dexScore = dex === 'pumpswap' ? 4 : CPMM_DEXES.has(dex) ? 2 : 0;
      const solScore = p.relationships?.quote_token?.data?.id?.endsWith(SOL) ? 1 : 0;
      return dexScore + solScore;
    };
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

/** Pool, trades and token info for an address, and the curve fitted from the pool's own trades when CPMM. */
async function load(env: Env, address: string) {
  const { token, poolAddress } = await resolve(env, address);
  const t = token.data.attributes;
  const [poolJson, tradesJson, infoJson] = await Promise.all([
    cg(env, 'pool', `${NET}/pools/${poolAddress}?include_composition=true`),
    cg(env, 'trades', `${NET}/pools/${poolAddress}/trades`),
    cg(env, 'info', `${NET}/tokens/${t.address}/info`),
  ]);
  const snap: PoolSnapshot = parsePool(poolJson);
  const isCpmm = CPMM_DEXES.has(snap.dex);
  const trades = parseTrades(tradesJson, snap.baseMint);
  const info = infoJson.data.attributes;

  let fit: ReturnType<typeof fitPool> | null = null;
  let curve: Pool | null = null;
  if (isCpmm) {
    const enough = trades.filter((x) => x.usd >= 20).length >= 20;
    fit = enough ? fitPool(snap, trades) : null;
    curve = {
      base: snap.base * (fit?.baseScale ?? 1),
      quote: snap.quote,
      fee: fit?.fee ?? 0.01,
    };
  }
  return { t, snap, trades, info, fit, curve, isCpmm };
}

const jupMemo = new Map<string, { at: number; value: number | null }>();
export function resetJupiterCache() {
  jupMemo.clear();
}

/** Generic Jupiter quote (in whole token units), cached 10s. */
export async function jupiterQuote(
  inMint: string,
  outMint: string,
  amountWhole: number,
  inDecimals: number,
  outDecimals: number,
  onlyDirectRoutes = false,
): Promise<number | null> {
  const raw = BigInt(Math.floor(amountWhole * 10 ** inDecimals));
  if (raw <= 0n) return null;
  const direct = onlyDirectRoutes ? '&onlyDirectRoutes=true' : '';
  const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inMint}&outputMint=${outMint}&amount=${raw}&slippageBps=5000${direct}`;
  const hit = jupMemo.get(url);
  if (hit && Date.now() - hit.at < 10_000) return hit.value;
  const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
  if (!res.ok) return null;
  const r: any = await res.json();
  const value = r.outAmount ? Number(r.outAmount) / 10 ** outDecimals : null;
  jupMemo.set(url, { at: Date.now(), value });
  return value;
}

/** Jupiter's quote for selling `tokens` straight back, to compare with the curve. */
export async function jupiterSell(mint: string, outMint: string, tokens: number, decimals: number, outDecimals: number) {
  return jupiterQuote(mint, outMint, tokens, decimals, outDecimals, true);
}

/** What selling a paper position returns now, alongside what the chart values it at. */
export async function exitNow(env: Env, address: string, tokens: number, spend = 0) {
  const { t, snap, curve } = await load(env, address);
  const quoteIsSol = snap.quoteMint === SOL;
  const quoteDecimals = quoteIsSol ? 9 : 6;
  let back: number;
  let chartValue: number;

  if (curve) {
    const withBuy: Pool =
      spend > 0 && tokens < curve.base
        ? { base: curve.base - tokens, quote: curve.quote + spend * (1 - curve.fee), fee: curve.fee }
        : curve;
    back = sell(withBuy, tokens).out;
    chartValue = tokens * spot(withBuy);
  } else {
    const quoted = await jupiterQuote(snap.baseMint, snap.quoteMint, tokens, t.decimals, quoteDecimals, false);
    if (quoted == null) {
      throw new Unsupported(`Could not quote an exit for ${t.symbol} right now.`);
    }
    back = quoted;
    chartValue = tokens * snap.priceQuote;
  }

  return {
    mint: snap.baseMint,
    symbol: t.symbol,
    tokens,
    back,
    chartValue,
    quoteUsd: snap.quoteUsd,
    quoteIsSol,
    at: new Date().toISOString(),
  };
}

/** Top traders realised PnL (Analyst/Pro key only; omitted cleanly on Demo). */
async function loadTopTraders(env: Env, mint: string): Promise<TopTrader[] | null> {
  if (env.COINGECKO_PLAN !== 'pro') return null;
  try {
    const res = await cg(env, 'traders', `${NET}/tokens/${mint}/top_traders?traders=5`);
    const rows = (res?.data?.attributes?.traders ?? res?.data ?? []) as any[];
    if (!Array.isArray(rows) || !rows.length) return null;
    return rows.slice(0, 5).map((r) => {
      const a = r.attributes ?? r;
      return {
        wallet: String(a.address ?? a.wallet_address ?? ''),
        boughtUsd: n(a.total_buy_usd ?? a.bought_usd ?? 0),
        soldUsd: n(a.total_sell_usd ?? a.sold_usd ?? 0),
        realizedPnlUsd: n(a.realized_pnl_usd ?? 0),
        unrealizedPnlUsd: n(a.unrealized_pnl_usd ?? 0),
      };
    }).filter((r) => r.wallet);
  } catch {
    return null;
  }
}

export async function check(env: Env, input: CheckInput) {
  const { t, snap, trades, info, fit, curve, isCpmm } = await load(env, input.address);
  const quoteIsSol = snap.quoteMint === SOL;
  const quoteDecimals = quoteIsSol ? 9 : 6;
  const supply = n(t.normalized_total_supply);
  const devAddr: string | null = info.developer_address ?? null;

  let mode: 'curve' | 'jupiter' = isCpmm && curve ? 'curve' : 'jupiter';
  let e: Entry;
  let max: number | null;
  let cappedEntry: Entry;
  let crossCheck: { tokens: number; predicted: number } | null = null;

  if (mode === 'curve' && curve) {
    e = entry(curve, input.spend);
    max = maxSize(curve, input.limit);
    cappedEntry = entry(curve, Math.min(input.spend, max));
    crossCheck = { tokens: e.tokens, predicted: sell(curve, e.tokens).out };
  } else {
    // Concentrated liquidity or non-CPMM pool: price live via Jupiter quotes.
    const buyTokens = await jupiterQuote(snap.quoteMint, snap.baseMint, input.spend, quoteDecimals, t.decimals, false);
    if (!buyTokens || !(buyTokens > 0)) {
      throw new Unsupported(
        `Outflow could not get a live Jupiter route for ${t.symbol} on ${DEX_NAMES[snap.dex] ?? snap.dex}.`,
      );
    }
    const sellBack = await jupiterQuote(snap.baseMint, snap.quoteMint, buyTokens, t.decimals, quoteDecimals, false);
    if (!sellBack || !(sellBack > 0)) {
      throw new Unsupported(
        `${t.symbol} on ${DEX_NAMES[snap.dex] ?? snap.dex} could not be quoted for a sell exit.`,
      );
    }
    const chartValue = buyTokens * snap.priceQuote;
    const entryImpact = snap.priceQuote > 0 ? Math.max(0, input.spend / buyTokens / snap.priceQuote - 1) : 0;
    const chartGap = chartValue > 0 ? Math.max(0, 1 - sellBack / chartValue) : 0;
    e = {
      spend: input.spend,
      tokens: buyTokens,
      entryImpact,
      chartValue,
      exitValue: sellBack,
      chartGap,
      roundTripLoss: Math.max(0, 1 - sellBack / input.spend),
    };
    max = null;
    cappedEntry = e;
  }

  // Holders ahead of you: largest token accounts minus the pool's vault and known burn sinks.
  // Public mainnet RPC blocks or stalls getTokenLargestAccounts, so only query RPC when a dedicated URL is configured.
  let rawHolders: { address: string; amount: number }[] = [];
  let owners = new Map<string, string>();
  let holdersError: string | null = null;
  let burnedExcluded = 0;

  if (env.SOLANA_RPC_URL) {
    try {
      const [largest, vaults] = await Promise.all([
        largestAccounts(env, snap.baseMint),
        accountsOwnedBy(env, snap.address, snap.baseMint),
      ]);
      const withoutVault = withoutPoolVault(largest, vaults, snap.base);
      try {
        owners = await tokenAccountOwners(
          env,
          withoutVault.slice(0, 15).map((h) => h.address),
        );
      } catch {
        /* owner lookup is best-effort; keep raw token accounts if unavailable */
      }
      rawHolders = withoutVault.filter((h) => {
        const owner = owners.get(h.address);
        if (isBurnOwner(owner) || isBurnOwner(h.address)) {
          burnedExcluded += h.amount;
          return false;
        }
        return true;
      });
    } catch (err) {
      holdersError = (err as Error).message;
    }
  } else {
    holdersError = 'SOLANA_RPC_URL not configured';
  }

  const exact = rawHolders.length >= 10;
  const top10 = rawHolders.slice(0, 10);
  const top10Pct = n(info.holders?.distribution_percentage?.top_10);
  const poolBaseRef = curve ? curve.base : snap.base;
  const top10Amount = exact
    ? top10.reduce((s, h) => s + h.amount, 0)
    : Math.max(0, (top10Pct / 100) * supply - snap.base);

  const holderEntries: HolderEntry[] = top10.map((h) => {
    const owner = owners.get(h.address) ?? null;
    const isDev = Boolean(devAddr && (owner === devAddr || h.address === devAddr));
    const solo = curve ? queue(curve, input.spend, [h.amount]) : null;
    return {
      address: h.address,
      owner,
      amount: h.amount,
      pctOfPool: poolBaseRef > 0 ? h.amount / poolBaseRef : 0,
      pctOfSupply: supply > 0 ? h.amount / supply : 0,
      isDev,
      soloBack: solo ? solo.back : null,
      soloLoss: solo ? solo.loss : null,
    };
  });

  const aheadOf = (share: number) => (exact ? top10.map((h) => h.amount * share) : [top10Amount * share]);
  const scenarios = curve
    ? [0.1, 0.25, 1].map((share) => {
        const q = queue(curve, input.spend, aheadOf(share));
        return { share, ahead: q.ahead, back: q.back, loss: q.loss };
      })
    : [];

  const topTraders = await loadTopTraders(env, snap.baseMint);
  const poolPrice = curve ? spot(curve) : snap.priceQuote;

  return {
    mode,
    token: {
      mint: snap.baseMint,
      name: t.name,
      symbol: t.symbol,
      decimals: t.decimals,
      image: t.image_url ?? null,
      supply,
    },
    pool: {
      address: snap.address,
      name: snap.name,
      dex: snap.dex,
      quoteMint: snap.quoteMint,
      quoteIsSol,
      quoteUsd: snap.quoteUsd,
      createdAt: snap.createdAt,
      reserveUsd: snap.reserveUsd,
      baseVault: snap.base,
      baseInCurve: curve ? curve.base : snap.base,
      quoteReserve: snap.quote,
      lockedPct: snap.lockedPct,
      tx1h: snap.tx1h,
      tx24: snap.tx24,
      vol1hUsd: snap.vol1hUsd,
      vol24Usd: snap.vol24Usd,
    },
    curve: curve ? { base: curve.base, quote: curve.quote, fee: curve.fee } : null,
    price: {
      shown: snap.priceQuote,
      pool: poolPrice,
      gap: poolPrice > 0 ? snap.priceQuote / poolPrice - 1 : 0,
    },
    input,
    entry: e,
    maxSize: max,
    capped: cappedEntry,
    queue: {
      exact,
      holdersCounted: exact ? top10.length : 10,
      top10Amount,
      top10VsPool: poolBaseRef > 0 ? top10Amount / poolBaseRef : 0,
      burnedExcluded,
      holders: holderEntries,
      scenarios,
      error: holdersError,
    },
    health: health(snap, trades),
    facts: {
      mintAuthority: info.mint_authority,
      freezeAuthority: info.freeze_authority,
      honeypot: info.is_honeypot,
      holderCount: info.holders?.count ?? null,
      top10Pct,
      developerPct: n(info.developer_holding_percentage),
      developerAddress: devAddr,
      gtScore: n(info.gt_score),
      graduatedAt: info.launchpad_details?.completed_at ?? null,
    },
    topTraders,
    crossCheck,
    model:
      mode === 'jupiter'
        ? { fitted: false, trades: trades.length, via: 'jupiter' as const }
        : fit
          ? { fitted: true, trades: fit.trades, medianError: fit.medianError, within2: fit.within2, baseScale: fit.baseScale }
          : { fitted: false, trades: trades.length },
    sources: { coingecko: true, rpc: !holdersError },
    at: new Date().toISOString(),
  };
}

const SKIP_NSFW = /p[=e3]nis|fuck|shit|porn|cum|dick|cock|nigg|rape/i;

/** Active trending PumpSwap / Raydium CPMM pools on Solana for one-click discovery. */
export async function trendingPools(env: Env) {
  const res = await cg(env, 'trending', `${NET}/trending_pools?page=1`);
  const seen = new Set<string>();
  const out: { mint: string; symbol: string; name: string; dex: string; reserveUsd: number; poolAddress: string }[] = [];
  for (const p of (res?.data ?? []) as any[]) {
    const dex = tail(p.relationships?.dex?.data?.id ?? '');
    if (!CPMM_DEXES.has(dex)) continue;
    const quoteId = p.relationships?.quote_token?.data?.id ?? '';
    if (!quoteId.endsWith(SOL)) continue;
    const mint = tail(p.relationships?.base_token?.data?.id ?? '');
    if (!mint || seen.has(mint)) continue;
    const reserveUsd = n(p.attributes?.reserve_in_usd);
    if (!(reserveUsd >= 5000)) continue;
    const pairName = String(p.attributes?.name ?? '');
    const symbol = pairName.split('/')[0]?.trim() || mint.slice(0, 6);
    if (SKIP_NSFW.test(symbol) || SKIP_NSFW.test(pairName)) continue;
    seen.add(mint);
    out.push({
      mint,
      symbol,
      name: pairName,
      dex,
      reserveUsd,
      poolAddress: p.attributes?.address ?? '',
    });
    if (out.length >= 6) break;
  }
  return out;
}

const FEATURED_CYCLE_S = 420; // 1m + 1m + 5m = 7 min per 3-coin cycle (repeating 1m, 1m, 5m, 1m, 1m, 5m)

/** Deterministic rotation slot + remaining TTL in seconds for the 1m, 1m, 5m cadence. */
export function featuredSlot(nowMs = Date.now()): { index: number; ttlSeconds: number } {
  const sec = Math.floor(nowMs / 1000);
  const cycle = Math.floor(sec / FEATURED_CYCLE_S);
  const rem = sec % FEATURED_CYCLE_S;
  const step = rem < 60 ? 0 : rem < 120 ? 1 : 2;
  const nextBoundary = step === 0 ? 60 : step === 1 ? 120 : FEATURED_CYCLE_S;
  return { index: cycle * 3 + step, ttlSeconds: Math.max(5, nextBoundary - rem) };
}

/** Rotate through active trending pools on a 1m, 1m, 5m cadence so the homepage stays fresh without pinning one coin. */
export async function featuredCheck(env: Env, nowMs = Date.now()) {
  const pools = await trendingPools(env);
  if (!pools.length) throw new NotFound('No active trending pools available right now');
  const ranked = [...pools].sort((a, b) => b.reserveUsd - a.reserveUsd);
  const { index } = featuredSlot(nowMs);
  const pick = ranked[index % ranked.length]!;
  return check(env, { address: pick.mint, spend: 5, limit: 0.1 });
}

/** Search Solana tokens/pools by ticker or name via CoinGecko. */
export async function searchTokens(env: Env, query: string) {
  const q = query.trim();
  if (q.length < 2) return [];
  const res = await cg(env, 'search', `/search/pools?query=${encodeURIComponent(q)}&network=solana`);
  const bestByMint = new Map<
    string,
    { mint: string; symbol: string; name: string; dex: string; reserveUsd: number; priceUsd: number; score: number }
  >();
  for (const p of (res?.data ?? []) as any[]) {
    const mint = tail(p.relationships?.base_token?.data?.id ?? '');
    if (!mint || mint === SOL) continue;
    const dex = tail(p.relationships?.dex?.data?.id ?? '');
    const reserveUsd = n(p.attributes?.reserve_in_usd) || 0;
    const priceUsd = n(p.attributes?.base_token_price_usd) || 0;
    const isSol = (p.relationships?.quote_token?.data?.id ?? '').endsWith(SOL);
    const score = (dex === 'pumpswap' ? 4 : CPMM_DEXES.has(dex) ? 2 : 0) + (isSol ? 1 : 0);
    const pairName = String(p.attributes?.name ?? '');
    const symbol = pairName.split('/')[0]?.trim() || mint.slice(0, 6);
    const prev = bestByMint.get(mint);
    if (!prev || score > prev.score || (score === prev.score && reserveUsd > prev.reserveUsd)) {
      bestByMint.set(mint, { mint, symbol, name: pairName, dex, reserveUsd, priceUsd, score });
    }
  }
  return [...bestByMint.values()]
    .sort((a, b) => b.score - a.score || b.reserveUsd - a.reserveUsd)
    .slice(0, 6)
    .map(({ score: _s, ...item }) => item);
}
