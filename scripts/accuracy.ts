// Build the accuracy dataset: busy PumpSwap pools, their last 300 trades, and an out-of-sample score for each.
// Raw responses are saved under data/accuracy/<date>/ so anyone can re-run the scoring without an API key.
// Usage: bun scripts/accuracy.ts [pools=12]        (reads COINGECKO_API_KEY from the environment or .dev.vars)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parsePool, parseTrades } from '../src/coingecko-parse';
import { holdout } from '../src/holdout';

const vars = existsSync('.dev.vars') ? Object.fromEntries(readFileSync('.dev.vars', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) : {};
const key = process.env.COINGECKO_API_KEY ?? vars.COINGECKO_API_KEY;
const pro = (process.env.COINGECKO_PLAN ?? vars.COINGECKO_PLAN) === 'pro';
const want = Number(process.argv[2] ?? 12);
const base = `https://${pro ? 'pro-api' : 'api'}.coingecko.com/api/v3/onchain`;
const day = new Date().toISOString().slice(0, 10);
const dir = `data/accuracy/${day}`;
mkdirSync(dir, { recursive: true });

async function get(path: string) {
  await Bun.sleep(2500); // about 24 calls a minute, under the Demo limit
  const r = await fetch(base + path, { headers: { [pro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: key!, accept: 'application/json' } });
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
}

if (!key) throw new Error('COINGECKO_API_KEY missing');
// Trending Solana pools on PumpSwap (real tokens people are trading), plus the two tokens the README uses.
const lists: any[] = [];
for (const page of [1, 2, 3]) lists.push(await get(`/networks/solana/trending_pools?duration=24h&page=${page}`));
writeFileSync(`${dir}/pools.json`, JSON.stringify(lists));
const pinned = ['2kL8RRToQjbs1n4oWzELA7G359Fmq4ADiMBrnzA8v8vj']; // FEPE / SOL
const avgTrade = (p: any) => Number(p.attributes.volume_usd.h24) / Math.max(1, p.attributes.transactions.h24.buys + p.attributes.transactions.h24.sells);
const seen = new Set<string>();
const picks = [
  ...pinned.map((address) => ({ attributes: { address } })),
  ...lists
    .flatMap((l) => l.data as any[])
    .filter((p) => p.relationships.dex.data.id === 'pumpswap')
    .filter((p) => p.relationships.quote_token.data.id.endsWith('So11111111111111111111111111111111111111112'))
    .filter((p) => { const r = Number(p.attributes.reserve_in_usd); return r > 10_000 && r < 5_000_000; })
    .filter((p) => avgTrade(p) >= 10),
].filter((p) => !seen.has(p.attributes.address) && seen.add(p.attributes.address)).slice(0, want);
console.log('candidates', picks.length);

const rows = [];
for (const p of picks) {
  const addr = p.attributes.address;
  try {
    const poolJson = await get(`/networks/solana/pools/${addr}?include_composition=true`);
    const tradesJson = await get(`/networks/solana/pools/${addr}/trades`);
    writeFileSync(`${dir}/${addr}.pool.json`, JSON.stringify(poolJson));
    writeFileSync(`${dir}/${addr}.trades.json`, JSON.stringify(tradesJson));
    const snap = parsePool(poolJson);
    if (!(snap.base > 0 && snap.quote > 0)) { console.log('skip (no reserve balances)', snap.name); continue; }
    const h = holdout(snap, parseTrades(tradesJson, snap.baseMint));
    if (!h) { console.log('skip (too few trades)', snap.name); continue; }
    rows.push({ pool: addr, name: snap.name, reserveUsd: snap.reserveUsd, ...h });
    console.log(snap.name.padEnd(20), 'unseen', h.unseen.trades, 'median', (h.unseen.medianError * 100).toFixed(2) + '%', 'within2', (h.unseen.within2 * 100).toFixed(0) + '%', '| raw', (h.rawVault.medianError * 100).toFixed(2) + '%');
  } catch (e) {
    console.log('skip', addr, (e as Error).message);
  }
}

const all = rows.flatMap((r) => [r]);
const tested = all.reduce((a, r) => a + r.unseen.trades, 0);
const w = (f: (r: (typeof rows)[number]) => number) => all.reduce((a, r) => a + f(r) * r.unseen.trades, 0) / (tested || 1);
const sortedMedians = all.map((r) => r.unseen.medianError).sort((a, b) => a - b);
const summary = {
  at: new Date().toISOString(),
  dex: 'pumpswap',
  pools: all.length,
  tradesTested: tested,
  medianOfPoolMedians: sortedMedians[Math.floor(sortedMedians.length / 2)] ?? null,
  within1: w((r) => r.unseen.within1),
  within2: w((r) => r.unseen.within2),
  rawVaultMedianOfMedians: all.map((r) => r.rawVault.medianError).sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? null,
  rows,
};
writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 1));
writeFileSync('public/accuracy.json', JSON.stringify(summary));
console.log('\npools', summary.pools, 'trades', tested, 'median of medians', ((summary.medianOfPoolMedians ?? 0) * 100).toFixed(2) + '%', 'within 2%', (summary.within2 * 100).toFixed(0) + '%');
