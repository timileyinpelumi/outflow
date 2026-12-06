# Outflow — 2:30 Demo & Explainer Video Script

**Target length:** 2 min 30 sec (hard hackathon cap: 3 min)  
**URL:** `https://outflow.keelr.xyz`  
**Repo:** `https://github.com/timileyinpelumi/outflow`  
**Goal:** Lead with the pain, prove the numbers are right, show real execution (Jupiter + Paper trading), and close on the backtest.

---

## Shot-by-Shot Script

### 0:00 – 0:20 · Hook (The Exit Liquidity Trap)
- **Visual:** Start on a real Solana chart or the live `https://outflow.keelr.xyz` home screen showing a trending token's exit staircase dropping from `5.00 SOL` → `2.53 SOL` → `0.20 SOL`.
- **Voiceover:**
  > "Every Solana chart shows you a price and a liquidity number. Neither tells you what *your* position actually sells for. Traders regularly see a 2× or 3× on screen, try to sell, and lose half of it to slippage—or get trapped behind ten wallets holding four times the entire pool. I built **Outflow** to show your real exit before you ever click buy."

### 0:20 – 0:50 · Live Check + Verdict + 0ms Size Slider
- **Visual:** Click a live trending token (e.g., FEPE or the #1 trending PumpSwap token) → the full verdict card loads.
  - Hover over the **Verdict bar** (`Exit trap`, `Dev is #1 (1.1× pool)`, `Pool SOL −5.4%`, `Authorities revoked`).
  - Toggle **`SOL` → `USD`** in the Size input, then drag the **Size slider** smoothly from `5 SOL` → `25 SOL` → `Max`, watching the staircase bars and max-size cap react instantly.
- **Voiceover:**
  > "Paste any Solana mint, Pump.fun or DexScreener link, or search by ticker. Outflow reads the pool's exact token and SOL balances from CoinGecko, fits its real depth and fee from recent onchain trades, and gives you an instant verdict. Here, a 5 SOL buy exits at 4.94 SOL if nobody else moves—but if the top 10 wallets sell just 10% first, you're down to 2.39 SOL. Drag the size slider or switch to USD, and everything recomputes locally in under 5 milliseconds."

### 0:50 – 1:20 · Real Cash-Out Targets + Top-10 Wallet Queue
- **Visual:**
  - Scroll slightly to **What it takes to cash out** (`Break even`, `Real 2×`, `Real 5×`).
  - Expand **Top 10 wallets** — point to `#1` tagged `Dev` holding `1.1× pool` and its solo dump column (`1.09 SOL`).
- **Voiceover:**
  > "Traders always think 'if it 2×s, I double my money.' Not on thin pools. Outflow calculates the exact net SOL buying and market cap needed to actually cash out 1×, 2×, or 5× after your own exit slippage—here, a real 2× needs 2.13× on the chart and over 100 SOL of net buys. Open the Top 10 wallets table and you can see who's ahead of you in line, with the pool vault and burn sinks stripped out and the dev wallet tagged."

### 1:20 – 1:50 · Execution: Capped Jupiter Swap + Paper Trading + Share Card
- **Visual:**
  - Slide size *above* Max Size so the red warning appears (`Over 10% cap — swap capped to 22.85 SOL`), click **Buy on Jupiter** to show the Jupiter modal opening with the token and capped amount locked.
  - Close modal, click **Paper trade**, open the **Paper** drawer showing `Spot vs Real exit` side by side (`Spot 10.35 SOL (+3.5%) · Real exit 9.88 SOL`).
  - Click **Save PNG** to show the 1200×630 share card.
- **Voiceover:**
  > "When you're ready to act, Outflow caps your Jupiter swap to the largest size inside your loss limit so you can't accidentally oversize. Or log a paper trade—our journal tracks both what charts claim you're worth and what selling into the pool actually returns right now. You can also export a PNG verdict card or copy a shareable link."

### 1:50 – 2:20 · Proof: Live Jupiter Cross-Check + `/accuracy` Backtest
- **Visual:**
  - Point to the bottom line: `Verified within 0.42% of live Jupiter quote`.
  - Click **Backtest** (`/accuracy`) to show the live table: **0.50% median error**, **87% within 2%**, **677 out-of-sample trades across 12 pools**, contrasting the fitted error (`0.20%–0.50%`) against raw vault balances (`5%–7%`).
- **Voiceover:**
  > "How do you know the numbers are right? Every check cross-checks against a live Jupiter sell quote, typically within half a percent. And on the Backtest page, we fit each pool on the older half of its last 300 trades and score it on the newer half it never saw: 0.50% median error across 677 real trades on 12 pools, compared to 5–7% error from raw balances. For concentrated-liquidity pools like Meteora or Orca, Outflow falls back to live Jupiter quotes and labels them clearly."

### 2:20 – 2:30 · Close
- **Visual:** Return to `https://outflow.keelr.xyz` home screen.
- **Voiceover:**
  > "Outflow is live at outflow.keelr.xyz, open source on GitHub, and runs locally in two commands with a free CoinGecko Demo key. Check your exit before you buy."

---

## Recording Checklist
- [ ] Record at **1920×1080** (or 1440×900) in Chrome with bookmarks bar hidden and zoom at 100%.
- [ ] Pre-load `https://outflow.keelr.xyz` once so edge caches are warm and transitions are instant.
- [ ] Clear any old test paper trades before recording so the drawer starts clean.
- [ ] Keep pace brisk — no dead air, under 2:45 total.
