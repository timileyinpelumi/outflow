# Outflow

Before you buy a Solana token, Outflow shows what selling returns right away, what's left if the top 10 wallets dump first, and the biggest size you can still exit.

**Live app:** https://outflow.keelr.xyz

Paste a Solana token mint, a Pump.fun / DexScreener URL, or search by ticker, and set your buy size (SOL or USD). Outflow reads the pool and the wallets that can sell before you, then shows:

- a one-line exit verdict (`Clean exit`, `Thin exit`, or `Exit trap`) with risk tags
- what selling straight back returns, and what is left if the top 10 holders sell 10%, 25% or all of their tokens first
- exact net SOL inflows and market cap needed to cash out 1× (break even), 2×, or 5× after your own exit slippage
- the exact 10 largest wallets ahead of you (excluding the pool vault and burn addresses, with the developer wallet tagged and each wallet's solo exit impact)
- the biggest buy that keeps your loss within a limit you choose, with instant 0ms size/limit adjustments and a `SOL / USD` toggle

You can then buy through Jupiter with the amount capped at that size, save a 1200×630 PNG verdict card, or track the position as a paper trade comparing what charts show against what selling into the pool returns.

![A check for FEPE: 5 SOL in, 4.98 back selling now, 2.39 if the top 10 holders sell 10% first](docs/screens/check.png)

## Why

Charts show a price and a liquidity figure. Neither tells you what *your* position sells for.

Take FEPE on 6 Dec 2026. Its PumpSwap pool held about 250 SOL. A 5 SOL buy would have sold straight back for 4.98 SOL, as long as nobody else sold first. The ten largest wallets, though, held 4.4 times as many tokens as the pool. If they sold a tenth of their tokens before you, your 5 SOL came back as 2.39. Outflow shows you that number before you buy.

## Run it

You need [Bun](https://bun.sh) (or Node 20+) and a free [CoinGecko Demo API key](https://www.coingecko.com/en/api/pricing).

```sh
bun install
cp .env.example .dev.vars        # then put your CoinGecko key in .dev.vars
bun run dev                      # http://localhost:8787
```

Tests: `bun run test`. Deploy to Cloudflare Workers: `bun run deploy`, after setting the same values as Worker secrets (`wrangler secret put COINGECKO_API_KEY`).

| Variable | Required | What it is for |
|---|---|---|
| `COINGECKO_API_KEY` | yes | CoinGecko onchain data |
| `COINGECKO_PLAN` | no | `demo` (default) or `pro` for a paid key |
| `SOLANA_RPC_URL` | no | An RPC that serves `getTokenLargestAccounts` (Helius, Alchemy, QuickNode free tiers do). Without it, the holder queue is estimated from CoinGecko's top-10 share. |

## How the CoinGecko API is used

Every figure Outflow shows starts from CoinGecko's onchain endpoints. A check makes four calls, or five when you paste a pool address instead of a mint. Responses are cached at both the CoinGecko client (15 s to 10 min) and Cloudflare edge Cache API layers, and calls are throttled to stay inside the Demo plan's limits.

| Endpoint | Used for |
|---|---|
| `/onchain/networks/solana/tokens/{mint}?include=top_pools` | Find the token's deepest constant-product (PumpSwap / Raydium) or active pool |
| `/onchain/networks/solana/pools/{pool}?include_composition=true` | Exact token and SOL balances of the pool, the displayed price, volume, trade counts, locked liquidity |
| `/onchain/networks/solana/pools/{pool}/trades` | The last 300 trades: replayed to fit the pool's fee and pricing depth, to score accuracy, and to show how the pool's SOL moved over the window and who was trading |
| `/onchain/networks/solana/tokens/{mint}/info` | Mint and freeze authority, holder count, top-10 share (the queue fallback), developer address & holding, graduation time |
| `/onchain/networks/solana/trending_pools` | Live one-click trending tokens on the home screen and the pool set for the accuracy run (`scripts/accuracy.ts`) |
| `/onchain/search/pools` | Instant search by ticker or token name |
| `/onchain/networks/solana/tokens/{mint}/top_traders` | Optional realized PnL of top traders when running with a CoinGecko Pro/Analyst key (`COINGECKO_PLAN=pro`) |

The pool balances from `include_composition` match the chain to within about 0.1%. The price CoinGecko displays can sit slightly above what the pool actually pays, so every check shows both.

## How Solana is used

- **Holders ahead of you.** `getTokenLargestAccounts` returns the 20 largest token accounts, `getTokenAccountsByOwner` finds the pool's own vault so it can be left out, and `getMultipleAccounts` resolves wallet owners so burn sinks can be excluded and the developer wallet tagged.
- **Buying.** The [Jupiter plugin](https://dev.jup.ag/tool-kits/plugin) handles wallet connection and the swap. It opens with the token fixed and the amount locked at your size, cut down to the biggest buy within your limit.
- **A live second opinion.** Every check asks Jupiter's quote API what selling the same tokens returns now, and shows how far that is from Outflow's figure.

## How the numbers are worked out

PumpSwap pools are constant-product pools with the fee taken on the SOL side. Two things make raw balances inaccurate:

1. The pool prices with less than its full token balance. In the latest run the share was 87% to 99.6%, depending on the pool.
2. The total fee differs between pools.

Outflow fits both for each pool from its own recent trades. It starts from the pool's current balances and walks back through each trade to get the exact state just before it. It then picks the depth share and fee that best predict what those trades actually paid out.

With the fitted pool:

- **Selling right away**: buy with your size, then sell all the tokens back into the pool as it is after your buy.
- **Holders sell first**: the top 10 wallets (minus the pool's vault) each sell 10%, 25% or all of their tokens, then you sell.
- **Biggest buy within your limit**: the largest size where both the premium you pay over the price you saw and the gap between what the chart shows and what a sale returns stay within your limit.

The math is in [`src/curve.ts`](src/curve.ts) and the fitting in [`src/replay.ts`](src/replay.ts). Both are covered by tests that run against recorded CoinGecko data.

## Accuracy

The accuracy page (`/accuracy` in the app) is generated by [`scripts/accuracy.ts`](scripts/accuracy.ts). For each trending PumpSwap pool, the model is fitted on the older half of the pool's last 300 trades and predicts the newer half, which it never saw. On 6 Dec 2026 that came to 677 trades on 12 pools, with these results:

- The median pool's median error was **0.50%**.
- **87%** of trades were within 2%.
- Pricing from raw balances instead missed by more than 2% on 8 of the 12 pools.

Two pools missed by more than 2%, and the page shows them along with the rest. The raw CoinGecko responses behind each run are committed under [`data/accuracy/`](data/accuracy/).

![Accuracy page](docs/screens/accuracy.png)

## Scope

- **Constant-product pools (PumpSwap, Raydium AMM/CPMM):** full fitted exit curve, sell-queue simulation, capped max size, and live Jupiter cross-check.
- **Concentrated-liquidity pools (Orca, Raydium CLMM, Meteora DLMM):** priced live via Jupiter buy and sell quotes and clearly labelled, alongside pool health, token facts, and the top-10 wallet inspector.
- **Nothing is custodied.** Swaps go through Jupiter in your own wallet. Paper trades (open and closed journal) are stored in your browser.

## Layout

```
src/index.ts        Worker: /api/check, /api/featured, /api/exit, /api/trending, /api/search, edge cache, link previews
src/check.ts        One check: resolve pool, fit/Jupiter fallback, queue, health, facts
src/curve.ts        Constant-product math (mirrored in public/curve.js for 0ms sizing)
src/replay.ts       Walk back through trades; fit fee and depth
src/holdout.ts      Out-of-sample scoring
src/health.ts       Pool SOL trend, selling share, busiest wallets
src/coingecko*.ts   CoinGecko client (cache, throttle) and parsers
src/rpc.ts          Solana RPC reads (largest accounts, pool vault, wallet owners)
public/             The page, live curve math, PNG card renderer, accuracy page, fonts
scripts/            Accuracy run; preview image source
```

<img src="docs/screens/check-phone.png" alt="A check on a phone" width="300">

Data from [CoinGecko](https://www.coingecko.com/en/api). Font: Schibsted Grotesk (SIL Open Font License).
