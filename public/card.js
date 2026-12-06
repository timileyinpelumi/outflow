// Renders a crisp 1200x630 shareable PNG of the verdict card in the browser.

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderCardPng(d, helpers) {
  const { amt, usd, pct, signed, unitOf, dexName } = helpers;
  if (document.fonts?.ready) await document.fonts.ready;

  const W = 1200;
  const H = 630;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const font = (weight, size) => `${weight} ${size}px "Schibsted Grotesk", system-ui, sans-serif`;

  const q = unitOf(d);
  const spend = d.input.spend;
  const e = d.entry;
  const isCurve = d.mode === 'curve' && d.queue?.scenarios?.length === 3;

  // Canvas background
  ctx.fillStyle = '#f2f3f5';
  ctx.fillRect(0, 0, W, H);

  // Main white sheet
  ctx.save();
  ctx.shadowColor = 'rgba(18, 24, 40, 0.10)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 40, 36, W - 80, H - 72, 20);
  ctx.fill();
  ctx.restore();

  // Header
  ctx.fillStyle = '#121828';
  ctx.font = font(700, 28);
  ctx.fillText(`${d.token.name}`, 80, 96);
  const nameW = ctx.measureText(d.token.name).width;
  ctx.fillStyle = '#8a91a1';
  ctx.font = font(500, 24);
  ctx.fillText(` ${d.token.symbol}`, 80 + nameW + 4, 96);

  ctx.fillStyle = '#586176';
  ctx.font = font(400, 17);
  ctx.fillText(`${dexName(d.pool.dex)} pool · ${usd(d.pool.reserveUsd)} liquidity`, 80, 124);

  // Brand mark top right
  ctx.fillStyle = '#121828';
  roundRect(ctx, W - 208, 72, 28, 28, 7);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, W - 202, 79, 4, 14, 1.5);
  ctx.fill();
  ctx.fillStyle = '#34d399';
  roundRect(ctx, W - 196, 83, 4, 10, 1.5);
  ctx.fill();
  ctx.fillStyle = '#f87171';
  roundRect(ctx, W - 190, 87.5, 4, 5.5, 1.5);
  ctx.fill();

  ctx.fillStyle = '#121828';
  ctx.font = font(700, 22);
  ctx.textAlign = 'right';
  ctx.fillText('Outflow', W - 80, 94);
  ctx.fillStyle = '#8a91a1';
  ctx.font = font(400, 15);
  ctx.fillText(new Date(d.at).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }), W - 80, 122);
  ctx.textAlign = 'left';

  // Header divider
  ctx.strokeStyle = '#e3e6eb';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(40, 148);
  ctx.lineTo(W - 40, 148);
  ctx.stroke();

  // Right decision column divider
  const splitX = 815;
  ctx.beginPath();
  ctx.moveTo(splitX, 148);
  ctx.lineTo(splitX, H - 90);
  ctx.stroke();

  // Left: lead + big outcomes
  ctx.fillStyle = '#586176';
  ctx.font = font(500, 19);
  ctx.fillText(`${amt(spend)} ${q} in`, 80, 192);

  ctx.fillStyle = '#121828';
  ctx.font = font(500, 62);
  const sellNowStr = amt(e.exitValue);
  ctx.fillText(sellNowStr, 80, 260);
  const sellW = ctx.measureText(sellNowStr).width;
  ctx.fillStyle = '#586176';
  ctx.font = font(500, 24);
  ctx.fillText(q, 80 + sellW + 8, 258);
  ctx.font = font(400, 16);
  ctx.fillText('Instant exit', 80, 286);

  if (isCurve) {
    const s10 = d.queue.scenarios[0];
    ctx.fillStyle = '#c2412d';
    ctx.font = font(500, 62);
    const qStr = amt(s10.back);
    ctx.fillText(qStr, 390, 260);
    const qW = ctx.measureText(qStr).width;
    ctx.fillStyle = '#586176';
    ctx.font = font(500, 24);
    ctx.fillText(q, 390 + qW + 8, 258);
    ctx.font = font(400, 16);
    ctx.fillText('If top 10 dump 10%', 390, 286);
  } else {
    ctx.fillStyle = '#586176';
    ctx.font = font(500, 52);
    ctx.fillText(pct(e.entryImpact, 1), 390, 256);
    ctx.font = font(400, 16);
    ctx.fillText('Price impact', 390, 286);
  }

  // Staircase bars
  const steps = isCurve
    ? [
        { pay: true, v: spend, cap: 'Entry', sub: usd(spend * d.pool.quoteUsd) },
        { v: e.exitValue, cap: 'Exit now' },
        { v: d.queue.scenarios[0].back, cap: 'Top 10 -10%' },
        { v: d.queue.scenarios[1].back, cap: 'Top 10 -25%' },
        { v: d.queue.scenarios[2].back, cap: 'Top 10 dump' },
      ]
    : [
        { pay: true, v: spend, cap: 'Entry', sub: usd(spend * d.pool.quoteUsd) },
        { v: e.chartValue, cap: 'Spot value' },
        { v: e.exitValue, cap: 'Jupiter exit' },
      ];

  const barBaseY = 486;
  const barMaxH = 128;
  const colGap = isCurve ? 138 : 200;
  const barW = isCurve ? 86 : 116;

  steps.forEach((s, i) => {
    const x = 80 + i * colGap;
    const ratio = Math.max(0.02, Math.min(1, s.v / spend));
    const h = ratio * barMaxH;

    // Value + % change above bar
    ctx.fillStyle = '#121828';
    ctx.font = font(600, 19);
    ctx.fillText(amt(s.v), x, 336);
    const chg = s.v / spend - 1;
    ctx.fillStyle = s.pay ? '#8a91a1' : chg < -0.001 ? '#c2412d' : '#0e7a62';
    ctx.font = font(500, 14);
    ctx.fillText(s.sub ?? signed(chg, Math.abs(chg) < 0.1 ? 1 : 0), x, 355);

    // Background (lost portion)
    if (!s.pay) {
      ctx.fillStyle = '#f8e7e3';
      roundRect(ctx, x, barBaseY - barMaxH, barW, barMaxH, 8);
      ctx.fill();
    }
    // Foreground (kept portion)
    ctx.fillStyle = s.pay ? '#121828' : '#0e7a62';
    roundRect(ctx, x, barBaseY - h, barW, h, 8);
    ctx.fill();

    // Caption
    ctx.fillStyle = '#586176';
    ctx.font = font(400, 14);
    ctx.fillText(s.cap, x, barBaseY + 24);
  });

  // Right column: Max size & verdict pill
  const rx = splitX + 36;
  ctx.fillStyle = '#586176';
  ctx.font = font(400, 17);
  if (isCurve && d.maxSize != null) {
    ctx.fillText(`Max size (${pct(d.input.limit, 0)} cap)`, rx, 196);
    ctx.fillStyle = '#121828';
    ctx.font = font(500, 50);
    const mStr = amt(d.maxSize);
    ctx.fillText(mStr, rx, 264);
    const mW = ctx.measureText(mStr).width;
    ctx.fillStyle = '#586176';
    ctx.font = font(500, 22);
    ctx.fillText(q, rx + mW + 8, 262);

    const over = spend > d.maxSize;
    ctx.fillStyle = over ? '#f8e7e3' : '#e2f1ec';
    roundRect(ctx, rx, 294, 288, 62, 10);
    ctx.fill();
    ctx.fillStyle = over ? '#8e2a1a' : '#0b5f4c';
    ctx.font = font(500, 16);
    ctx.fillText(over ? `Over ${pct(d.input.limit, 0)} cap.` : `Within ${pct(d.input.limit, 0)} cap.`, rx + 16, 321);
    ctx.fillText(over ? `Capped to ${amt(d.maxSize)} ${q}.` : `Top 10 hold ${d.queue.top10VsPool.toFixed(1)}× pool.`, rx + 16, 343);
  } else {
    ctx.fillText('Concentrated liquidity', rx, 192);
    ctx.fillStyle = '#121828';
    ctx.font = font(500, 26);
    ctx.fillText('Live Jupiter Quote', rx, 232);
    ctx.fillStyle = '#586176';
    ctx.font = font(400, 15);
    ctx.fillText(`Chart gap: ${pct(e.chartGap, 1)}`, rx, 274);
    ctx.fillText(`Round-trip loss: ${pct(e.roundTripLoss, 1)}`, rx, 300);
  }

  // Right column bottom stats
  ctx.fillStyle = '#586176';
  ctx.font = font(400, 15);
  const mintStatus = d.facts.mintAuthority === 'no' ? 'Revoked' : 'Enabled';
  const freezeStatus = d.facts.freezeAuthority === 'no' ? 'Revoked' : 'Enabled';
  ctx.fillText(`Mint: ${mintStatus} · Freeze: ${freezeStatus}`, rx, 424);
  if (Number.isFinite(d.facts.top10Pct)) {
    ctx.fillText(`Top 10: ${pct(d.facts.top10Pct / 100, 1)} · Dev: ${pct(d.facts.developerPct / 100, 1)}`, rx, 450);
  }
  if (d.model?.fitted) {
    ctx.fillText(`Fit: ${d.model.trades} trades (${pct(d.model.medianError, 2)} err)`, rx, 476);
  }

  // Footer strip
  ctx.strokeStyle = '#e3e6eb';
  ctx.beginPath();
  ctx.moveTo(40, H - 90);
  ctx.lineTo(W - 40, H - 90);
  ctx.stroke();

  ctx.fillStyle = '#8a91a1';
  ctx.font = font(400, 15);
  ctx.fillText('Data: CoinGecko · Holders: Solana RPC · Swaps: Jupiter', 80, H - 56);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#586176';
  ctx.font = font(600, 15);
  ctx.fillText('Outflow · outflow.keelr.xyz', W - 80, H - 56);

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}
