# exitq: spec (draft 1, 2026-12-05)

Working name. Long Tail hackathon, Trading track. Deadline 15 Dec 2026 23:59 UTC.

## One sentence

Before you buy a fresh Solana token, exitq shows what it costs to get back out, and the biggest size you can still exit.

## Who and the pain

A memecoin trader looking at a token that graduated hours ago. Charts show price and "liquidity $23k", which says nothing about their own exit. They size by feel, buy, and find on the way out that a $7k position returns $4.4k, or that ten wallets ahead of them are trying to leave through the same pool. (Real quotes from traders: see research notes; the demo opens with one.)

## The verdict card (one paste, one card)

Input: token mint or pool address, a size (SOL or USD), a loss limit (default 10%).

1. **Entry and the chart gap.** At your size you pay X% above the price you saw, and the chart then values your tokens Y% above what selling them returns. "Buy 20 SOL: you pay 9.6% above spot; the chart will show $1,520, a sale returns $1,130."
   (Selling straight back with nobody else trading costs only fees, at any size: a constant-product pool gives the impact back. The card says so. The risk is everyone else, which is item 3.)
2. **Max size.** Largest buy whose entry impact and chart gap both stay within your loss limit.
3. **The queue ahead of you.** Top holders' balances (excluding the pool and burn). If they sell first, what is your exit worth? "If the top 10 holders sell before you, your 5 SOL position returns 0.9 SOL."
4. **Pool health.** Liquidity now vs 1h/24h ago (draining?), share of volume from repeat wallets (wash), locked or burned LP.
5. **Token facts.** Mint and freeze authority, burned supply, age, graduated from.
6. **Who you trade against (key needed).** Recent top traders' realised PnL on this token.

Then: **Buy within limit** via Jupiter (capped at max size), or **Paper trade** (records entry, tracks the real exit value of the position live).

## Proof: the numbers are right

- Every figure is computed from CoinGecko data (pool reserve, price, trades) with the pool's constant-product curve and fee.
- Live check on every card: our predicted sell output vs Jupiter's quote for the same size, shown as a difference.
- Accuracy page: replay real onchain trades for tracked pools, predict each fill from the pool state before it, publish median error and the share within 1% and 2%. First run (5 Dec, uncalibrated fee): FEPE 117 trades median 0.92%, SQI 97 trades median 1.06%.

## Rubric map

| Criterion | What answers it |
|---|---|
| Usefulness | One painful question, answered before the buy, with a hard cap on size |
| CoinGecko data at work | Pool reserves, price, OHLCV, trades, token info, top holders, top traders PnL; the product does not exist without them |
| Execution | Live app, judge runs it from README in 2 commands, tests for the math |
| Solana integration | Wallet connect, Jupiter swap capped at max size, onchain authority and holder reads |
| Design and demo | Verdict card in one paste; 3-min video opens with a real trapped trader |

## Architecture

- Cloudflare Worker (TypeScript): `/api/check?token=&size=&limit=` gathers CoinGecko data (cached in KV/Cache API: pool 15s, holders 60s, trades 30s), reads mint/holders via Solana RPC, returns the card as JSON. CoinGecko key is a Worker secret.
- Static frontend served by the same Worker. Wallet adapter + Jupiter for execution.
- Math in one pure module (`curve.ts`) with unit tests against recorded fills.
- Shareable result URLs (`/t/<mint>?size=5`), OG image of the verdict card for X.

## Data plan (from research)

- Exact reserves from the pool endpoint's base/quote_token_balance (keyless/Demo), not reserve_in_usd.
- Queue: keyless uses token info's top-10 / 11-20 / 21-40 distribution; with the Analyst key, top_holders gives each wallet.
- Per-pool fee fitted from the pool's recent trades.
- CLMM/DLMM pools: Jupiter quote is the number, labelled.
- Core flow must work on a Demo key (judges run it from the README); Analyst adds top traders, holders chart, liquidity events, and the long backtest dataset (frozen and committed before 31 Dec).
- Facts and top-traders panels stay secondary to size and exit math (Builder Kit overlap).

## Out of scope

Bonding-curve (pre-graduation) tokens unless time allows; CLMM pools (Orca/Raydium CLMM) shown with a "concentrated liquidity, estimate only" label; no custody, no keys.

## Milestones

- 6 Dec: curve module + accuracy harness + API endpoint on real data
- 7–8 Dec: verdict card UI, queue model, pool health, facts
- 9 Dec: Jupiter capped buy, paper trading
- 10 Dec: accuracy page, share links, OG image
- 11–12 Dec: polish, empty/error states, mobile; key-only features when key arrives
- 13 Dec: README, screenshots, deploy
- 14 Dec: demo video, X build-in-public post
- 15 Dec: submit (buffer)
