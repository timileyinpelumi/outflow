# Research notes (5 Dec 2026)

## Competition and prior art
- Trading track had 124 submissions on 5 Dec (Analytics 142, AI Agents 164, Consumer 105, Seeker 14). Judges not named.
- Official Builder Kit Trading reference build: screener + decision log using top_holders, top_traders, megafilter, wallet pnl, token info, GT score, AVOID/WATCH gates. Our hard-facts and top-traders panels must stay secondary to size and exit math, or we read as "kit recipe with a new skin" (disqualifier).
- Prior art for exit cost: EgorShavrin/solana-memecoin-risk-analyzer (round-trip quotes, bands, no max size/backtest/execution), DeFade (paid exit-liquidity calculator), DexRabbit (per-pool slippage tiers with max tradeable amounts), Ghostbag/FOMO calculators, Birdeye exit_liquidity (Base only). Jupiter shows price impact at swap time only.
- Gap: one pre-trade check combining entry impact + chart gap at size, max size under a loss limit, the sell queue ahead of you, a swap capped at max size, and a published backtested accuracy number. Nobody publishes accuracy.
- Note: round-trip "buy then sell back" on a constant-product pool costs only fees at any size; tools that headline round-trip cost understate the real risk (other sellers). Our card says this plainly.

## Accuracy risk
- Constant-product math is wrong for Meteora DLMM and Orca/Raydium CLMM. For those pools use Jupiter quotes as the number and label it.

## Past winners pattern
- Demos open with a measured number (YieldCompass: realised vs advertised APY; MetEngine: real volume; Agent Arc: onchain-verified PnL). Our measured number: model error vs real fills.

## User pain quotes (verify each link is live before using in the video)
1. r/solana 2024-11-23: "Could not sell it due to "HIGH IMPACT" at like 95%" https://www.reddit.com/r/solana/comments/1gxnk4u/teach_me_like_im_8_years_old/
2. r/solana 2025-01-18 (TRUMP): "ended up selling my $7k worth of tokens (now worth $60,000) for $44" https://www.reddit.com/r/solana/comments/1i4ev19/did_anyone_fuck_up_as_bad_as_me_last_night/
3. r/solana 2026-09-14: "couldn't sell without losing a third of it" https://www.reddit.com/r/solana/comments/1wg4dvo/what_do_you_wish_you_knew_before_your_first/
4. r/memecoins 2026-11-10: "The 3x on the screen is one number. The amount you can actually get out is another." https://www.reddit.com/r/memecoins/comments/1xsjall/your_meme_coin_is_up_3x_good_luck_selling_the/
5. r/pumpfun 2025-11-19: "constantly said no liquidity… balance still shows in my wallet" https://www.reddit.com/r/pumpfun/comments/1p1i729/mayhem_mode_scam_aware/
6. r/solana 2026-01-09: "2-3% on a $100 order… The platform does not explain why." https://www.reddit.com/r/solana/comments/1q7xn1a/why_is_there_a_huge_loss_on_market_orders_on_jupag/

## CoinGecko endpoints by plan
- Keyless/Demo: pool (incl. base/quote_token_balance = exact reserves, locked_liquidity_percentage), token pools, pool trades (last 300 / 24h), pool OHLCV (minute+), token info (mint/freeze authority, honeypot, gt_score, holder count, top-10/11-20/21-40 distribution, developer holding %).
- Analyst only: top_holders (max 40), holders_chart, top_traders (PnL), wallet pnl/trades, liquidity_events, megafilter, 30-day paged trades and time-range trades, second OHLCV, token trades/OHLCV.
- Limits: keyless ~5/min per IP; Demo 100/min, 10k/month; Analyst 500/min, 500k/month (hackathon key free until 31 Dec, claim by 12 Dec).
- Backtest over days needs Analyst trades history: pull and freeze the dataset before 31 Dec, commit it so the accuracy number is reproducible.
- Judges must be able to run from README: core flow must work on a Demo key.
