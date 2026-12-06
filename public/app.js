// exitq front end.
import { renderCardPng } from './card.js';
import { recompute } from './curve.js';

const $ = (s, el = document) => el.querySelector(s);
const form = $('#form');
const addrInput = $('#address');
const sizeInput = $('#size');
const limitInput = $('#limit');
const searchList = $('#searchList');
const result = $('#result');
const go = $('#go');

const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ADDR_IN_TEXT = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function amt(x) {
  if (!Number.isFinite(x)) return '–';
  const a = Math.abs(x);
  const d = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 5;
  return x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
const compact = (x) => (Number.isFinite(x) ? x.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }) : '–');
const usd = (x) =>
  Number.isFinite(x)
    ? (x < 0 ? '−$' : '$') +
      (Math.abs(x) >= 10000
        ? compact(Math.abs(x))
        : Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: Math.abs(x) >= 100 ? 0 : 2 }))
    : '–';
const pct = (f, d = 1) => (Number.isFinite(f) ? (f * 100).toFixed(d) + '%' : '–');
const signed = (f, d = 1) => (Number.isFinite(f) ? (f >= 0 ? '+' : '−') + (Math.abs(f) * 100).toFixed(d) + '%' : '–');
const shortAddr = (a) => (a && a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a || '–');

function price(x) {
  if (!Number.isFinite(x) || x <= 0) return '–';
  if (x >= 0.01) return amt(x);
  return x.toFixed(Math.floor(-Math.log10(x)) + 3);
}
function age(iso) {
  if (!iso) return '–';
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  if (h < 1) return Math.max(1, Math.round(h * 60)) + ' min';
  if (h < 48) return Math.round(h) + ' h';
  return Math.round(h / 24) + ' days';
}
const dexName = (id) =>
  ({
    pumpswap: 'PumpSwap',
    raydium: 'Raydium',
    'raydium-cp': 'Raydium CPMM',
    'raydium-clmm': 'Raydium CLMM',
    'raydium-launchlab': 'LaunchLab',
    meteora: 'Meteora',
    'meteora-dlmm': 'Meteora DLMM',
    'meteora-damm-v2': 'Meteora DAMM v2',
    orca: 'Orca',
  })[id] ?? id;
const unitOf = (d) => (d.pool.quoteIsSol ? 'SOL' : (d.pool.name.split('/')[1] || 'USDC').trim());

/** Extract a Solana address from a raw paste or a Pump.fun / DexScreener / Birdeye / Solscan URL. */
function extractAddress(raw) {
  const s = raw.trim();
  if (ADDR.test(s)) return s;
  if (/^https?:\/\//i.test(s) || s.includes('/')) {
    const matches = s.match(ADDR_IN_TEXT);
    if (matches?.length) {
      // Prefer a mint ending in 'pump' if present, else the last base58 segment in the URL.
      return matches.find((m) => m.endsWith('pump')) ?? matches[matches.length - 1];
    }
  }
  return null;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('on'), 2600);
}

function spark(series) {
  if (!series || series.length < 2) return '';
  const w = 300;
  const h = 56;
  const xs = series.map((p) => p.at);
  const ys = series.map((p) => p.quote);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const pad = (hi - lo) * 0.15 || hi * 0.01 || 1;
  const X = (v) => ((v - x0) / (x1 - x0 || 1)) * w;
  const Y = (v) => h - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * h;
  const pts = series.map((p) => `${X(p.at).toFixed(1)},${Y(p.quote).toFixed(1)}`);
  const line = 'M' + pts.join('L');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="SOL in the pool over the window">
    <path class="a" d="${line}L${w},${h}L0,${h}Z"/><path class="l" d="${line}" vector-effect="non-scaling-stroke"/>
</svg>`;
}

function staircase(d) {
  const spend = d.input.spend;
  const e = d.entry;
  const isCurve = d.mode !== 'jupiter' && d.queue?.scenarios?.length === 3;
  const steps = isCurve
    ? [
        { cls: 'pay', v: spend, cap: 'You pay' },
        { v: e.exitValue, cap: 'Sell now' },
        { v: d.queue.scenarios[0].back, cap: 'Top 10 sell 10%' },
        { v: d.queue.scenarios[1].back, cap: 'Top 10 sell 25%' },
        { v: d.queue.scenarios[2].back, cap: 'Top 10 sell all' },
      ]
    : [
        { cls: 'pay', v: spend, cap: 'You pay' },
        { v: e.chartValue, cap: 'Chart shows' },
        { v: e.exitValue, cap: 'Jupiter exit now' },
      ];
  const ref = Math.max(spend, ...steps.map((s) => s.v));
  const stairs = steps
    .map((s, i) => {
      const h = Math.max(0.6, Math.min(100, (s.v / (ref || 1)) * 100));
      const chg = s.v / spend - 1;
      const sub =
        i === 0
          ? `<small class="ok">${usd(spend * d.pool.quoteUsd)}</small>`
          : `<small class="${chg >= 0 ? 'ok' : ''}">${signed(chg, Math.abs(chg) < 0.1 ? 1 : 0)}</small>`;
      return `<div class="step ${s.cls ?? ''}"><div class="val">${amt(s.v)}${sub}</div><div class="col"><i style="height:${h.toFixed(2)}%"></i></div><div class="cap">${s.cap}</div></div>`;
    })
    .join('');
  return { steps, stairs, isCurve };
}

function sliderMaxFor(d) {
  const ref = d.maxSize && d.maxSize > 0 ? d.maxSize * 2 : d.pool.quoteReserve * 0.25;
  return Math.max(10, Math.ceil(Math.max(ref, d.input.spend * 1.5)));
}

function presetsFor(d) {
  const q = unitOf(d);
  const base = d.pool.quoteIsSol ? [1, 5, 10, 25] : [100, 500, 1000, 5000];
  const list = base.map((v) => ({ label: `${v} ${q}`, value: v, isMax: false }));
  if (d.maxSize && d.maxSize > 0) {
    list.push({ label: `Max (${amt(d.maxSize)})`, value: Number(d.maxSize.toFixed(2)), isMax: true });
  }
  return list;
}

let current = null;
let lastServerAddress = null;

function renderQueueRows(d) {
  const q = unitOf(d);
  const holders = d.queue?.holders ?? [];
  if (!holders.length) return '';
  const rows = holders
    .map((h, i) => {
      const target = h.owner || h.address;
      const dev = h.isDev ? `<span class="dev-tag">Dev</span>` : '';
      const solo =
        h.soloBack != null
          ? `<td class="r">${amt(h.soloBack)} ${q}</td><td class="r bad">${signed(h.soloBack / d.input.spend - 1, 0)}</td>`
          : `<td class="r">–</td><td class="r">–</td>`;
      return `<tr>
        <td>#${i + 1}</td>
        <td><a href="https://solscan.io/account/${esc(target)}" target="_blank" rel="noopener">${esc(shortAddr(target))}</a>${dev}</td>
        <td class="r">${compact(h.amount)}</td>
        <td class="r">${h.pctOfPool.toFixed(2)}× pool</td>
        ${solo}
      </tr>`;
    })
    .join('');
  const burnedNote =
    d.queue.burnedExcluded > 0
      ? `<p class="note">Excluded ${compact(d.queue.burnedExcluded)} ${esc(d.token.symbol)} sitting in burn addresses from the queue.</p>`
      : '';
  const lead = d.queue.holders[0]?.soloBack != null
    ? `#1 alone cuts your ${amt(d.input.spend)} ${q} to ${amt(d.queue.holders[0].soloBack)} ${q}`
    : `${holders.length} largest wallets excluding the pool`;
  return `
  <details class="queue-box" id="queueBox">
    <summary>
      <span>Inspect the ${holders.length} wallets ahead of you <small>· ${lead}</small></span>
      <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
    </summary>
    <div class="queue-body">
      <table class="q-table">
        <thead><tr><th>#</th><th>Wallet</th><th class="r">Tokens</th><th class="r">vs Pool</th><th class="r">If they exit first</th><th class="r">Impact</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${burnedNote}
    </div>
  </details>`;
}

function renderTopTraders(d) {
  if (!d.topTraders?.length) return '';
  const rows = d.topTraders
    .map(
      (tr) => `<tr>
        <td><a href="https://solscan.io/account/${esc(tr.wallet)}" target="_blank" rel="noopener">${esc(shortAddr(tr.wallet))}</a></td>
        <td class="r">${usd(tr.boughtUsd)}</td>
        <td class="r">${usd(tr.soldUsd)}</td>
        <td class="r ${tr.realizedPnlUsd >= 0 ? 'good' : 'bad'}">${usd(tr.realizedPnlUsd)}</td>
      </tr>`,
    )
    .join('');
  return `
  <section class="traders">
    <h3>Who you are trading against <small>top traders realised PnL</small></h3>
    <table class="q-table">
      <thead><tr><th>Wallet</th><th class="r">Bought</th><th class="r">Sold</th><th class="r">Realised PnL</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`;
}

function buildStoryBody(d) {
  const q = unitOf(d);
  const spend = d.input.spend;
  const e = d.entry;
  const isCurve = d.mode !== 'jupiter' && d.queue?.scenarios?.length === 3;
  const s10 = isCurve ? d.queue.scenarios[0] : null;
  const { steps, stairs } = staircase(d);
  const outcomesHtml = isCurve
    ? `<div class="outcome"><div class="num">${amt(e.exitValue)}<small>${q}</small></div><p>if you sell right away</p></div>
       <div class="outcome"><div class="num lost">${amt(s10.back)}<small>${q}</small></div><p>if the top 10 holders sell 10% first</p></div>`
    : `<div class="outcome"><div class="num">${amt(e.exitValue)}<small>${q}</small></div><p>live Jupiter exit right now</p></div>
       <div class="outcome"><div class="num ${e.roundTripLoss > d.input.limit ? 'lost' : ''}">${pct(e.roundTripLoss, 1)}</div><p>round-trip cost at this size</p></div>`;
  return `
    <p class="story-lead">Your <b>${amt(spend)} ${q}</b> buy comes back as</p>
    <div class="outcomes">${outcomesHtml}</div>
    <div class="stairs ${isCurve ? '' : 'jup-mode'}" role="img" aria-label="What ${amt(spend)} ${q} returns: ${steps.map((s) => `${s.cap} ${amt(s.v)}`).join(', ')}">${stairs}</div>
    <div class="legend"><span><i></i>Comes back</span><span><i class="l"></i>Lost against what you paid</span></div>`;
}

function buildDecideBody(d) {
  const q = unitOf(d);
  const spend = d.input.spend;
  const e = d.entry;
  const isCurve = d.mode !== 'jupiter' && d.queue?.scenarios?.length === 3;
  const lim = pct(d.input.limit, 0);
  const maxZero = isCurve && d.maxSize === 0;
  const over = isCurve && d.maxSize != null && spend > d.maxSize;
  const buyAmt = isCurve && d.maxSize != null ? Math.min(spend, d.maxSize) : spend;
  const shaky = isCurve && (!d.model.fitted || d.model.trades < 30 || d.model.medianError > 0.02);
  const shakyMsg = !d.model.fitted
    ? 'Too few recent trades to fit this pool. Treat these figures as rough.'
    : d.model.medianError > 0.02
      ? `This pool's recent trades fit the model loosely (median error ${pct(d.model.medianError, 1)}). Treat these figures as rough.`
      : `Fitted on only ${d.model.trades} recent trades. Treat these figures as rough.`;

  const decideTop = isCurve
    ? `<p class="k">Biggest buy within your ${lim} loss limit</p>
       <div class="max" data-max>${amt(d.maxSize)}<small>${q}</small></div>
       <p class="why">Past this size, the price you pay or the gap between the chart and a sale goes over ${lim}.</p>
       ${shaky ? `<p class="flag">${shakyMsg}</p>` : ''}
       ${
         maxZero
           ? `<p class="flag">Pool fees alone exceed your ${lim} limit. Raise your loss limit to buy.</p>`
           : over
             ? `<p class="flag">${amt(spend)} ${q} is over your limit. The buy below is capped at ${amt(buyAmt)} ${q}.</p>`
             : `<p class="flag ok">${amt(spend)} ${q} is within your limit.</p>`
       }`
    : `<p class="k">Concentrated liquidity</p>
       <div class="max">${esc(dexName(d.pool.dex))}</div>
       <p class="why">Concentrated-liquidity pools do not follow a constant-product curve. Exit figures on the left are live Jupiter quotes at ${amt(spend)} ${q}.</p>
       <p class="flag neutral">Round-trip loss right now: ${pct(e.roundTripLoss, 1)}.</p>`;

  return `${decideTop}
    <div class="btns">
      <button type="button" class="btn" id="buy" ${maxZero ? 'disabled' : ''}>${maxZero ? 'Over fee limit' : `Buy ${amt(buyAmt)} ${q} with Jupiter`}</button>
      <button type="button" class="btn quiet" id="paperAdd" ${maxZero ? 'disabled' : ''}>Paper trade ${amt(buyAmt)} ${q}</button>
      <div class="share-row">
        <button type="button" class="share" id="share">Copy link</button>
        <button type="button" class="share" id="saveCard">Save card PNG</button>
      </div>
    </div>`;
}

function buildPositionRows(d) {
  const q = unitOf(d);
  const e = d.entry;
  return `
    <div><dt>You receive</dt><dd>${compact(e.tokens)} ${esc(d.token.symbol)}</dd></div>
    <div><dt>Average price above what you saw</dt><dd>${pct(e.entryImpact)}</dd></div>
    <div><dt>The chart then shows</dt><dd>${amt(e.chartValue)} ${q}</dd></div>
    <div><dt>A sale returns</dt><dd>${amt(e.exitValue)} ${q}</dd></div>
    <div><dt>Chart above a sale by</dt><dd>${pct(e.chartGap)}</dd></div>`;
}

function buildPresetsHtml(d) {
  const spend = d.input.spend;
  return presetsFor(d)
    .map((p) => {
      const on = Math.abs(p.value - spend) / Math.max(spend, 0.001) < 0.02;
      return `<button type="button" class="preset ${on ? 'on' : ''}" data-size="${p.value}">${p.label}</button>`;
    })
    .join('');
}

function render(d, animate = true) {
  current = d;
  const q = unitOf(d);
  const spend = d.input.spend;
  const e = d.entry;
  const isCurve = d.mode !== 'jupiter' && d.queue?.scenarios?.length === 3;
  const checked = new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const hl = d.health;
  const pool = hl
    ? `${spark(hl.series)}
      <dl class="rows">
        <div><dt>${q} in the pool</dt><dd>${amt(hl.quoteNow)} <span class="${hl.quoteChange < -0.02 ? 'bad' : hl.quoteChange > 0.02 ? 'good' : ''}">${signed(hl.quoteChange)}</span></dd></div>
        <div><dt>Volume that was selling</dt><dd>${pct(hl.sellShare, 0)}</dd></div>
        <div><dt>Volume from the 3 busiest wallets</dt><dd class="${hl.topWalletsShare > 0.5 ? 'bad' : ''}">${pct(hl.topWalletsShare, 0)}</dd></div>
        <div><dt>Liquidity</dt><dd>${usd(d.pool.reserveUsd)}</dd></div>
        <div><dt>24h volume</dt><dd>${usd(d.pool.vol24Usd)}</dd></div>
        <div><dt>Liquidity locked or burned</dt><dd>${Number.isFinite(d.pool.lockedPct) ? pct(d.pool.lockedPct / 100, 0) : '–'}</dd></div>
      </dl>`
    : `<dl class="rows"><div><dt>Liquidity</dt><dd>${usd(d.pool.reserveUsd)}</dd></div><div><dt>24h volume</dt><dd>${usd(d.pool.vol24Usd)}</dd></div></dl><p class="note">Too few recent trades to show a trend.</p>`;

  const holdersNote = d.queue.exact
    ? `The ${d.queue.holdersCounted} largest wallets, leaving out the pool${d.queue.burnedExcluded > 0 ? ' and burn sinks' : ''}, hold ${compact(d.queue.top10Amount)} ${esc(d.token.symbol)}, ${d.queue.top10VsPool.toFixed(1)}× what the pool holds.`
    : `Estimated from CoinGecko's top-10 share of supply; the wallet list could not be read.`;

  const jup = d.jupiter?.diff;
  const auth = (v, yes) => (v === 'no' ? 'Renounced' : `<span class="bad">${yes}</span>`);

  const sliderMax = sliderMaxFor(d);
  const sizerHtml = isCurve
    ? `<div class="sizer" aria-label="Adjust buy size live">
        <span class="sizer-label">Try size</span>
        <div class="presets" id="presetsBox">${buildPresetsHtml(d)}</div>
        <input type="range" id="sizeSlider" class="slider" min="0.5" max="${sliderMax}" step="${sliderMax > 100 ? 1 : 0.5}" value="${Math.min(sliderMax, spend)}" aria-label="Buy size in ${q}">
      </div>`
    : '';

  const proofHtml = isCurve
    ? `<span>Screens show ${price(d.price.shown)} ${q}; the pool pays ${price(d.price.pool)} ${q}.</span>
       ${d.model.fitted ? `<span>Fitted to this pool's last <b>${d.model.trades}</b> trades, median error <b>${pct(d.model.medianError, 2)}</b>.</span>` : `<span>Too few recent trades to fit this pool; using a 1% fee.</span>`}
       ${Number.isFinite(jup) ? `<span>Jupiter quotes the same sale within <b>${pct(Math.abs(jup), 2)}</b>.</span>` : ''}
       <a href="/accuracy">How accurate is this?</a>`
    : `<span>Priced live with Jupiter buy and sell quotes for ${amt(spend)} ${q} on ${esc(dexName(d.pool.dex))}.</span>
       <a href="/accuracy">Constant-product accuracy</a>`;

  const wasOpen = Boolean($('#queueBox')?.open);

  result.innerHTML = `
  <article class="sheet">
    <header class="who">
      ${d.token.image ? `<img src="${esc(d.token.image)}" alt="" width="40" height="40" referrerpolicy="no-referrer">` : '<img alt="">'}
      <div><h2>${esc(d.token.name)}<span>${esc(d.token.symbol)}</span></h2><p>${esc(dexName(d.pool.dex))} pool, ${age(d.pool.createdAt)} old</p></div>
      <time datetime="${esc(d.at)}">Checked ${checked}</time>
    </header>
    <div class="main">
      <div class="story">
        <div id="storyBody">${buildStoryBody(d)}</div>
        ${sizerHtml}
      </div>
      <aside class="decide" id="decideBox">${buildDecideBody(d)}</aside>
    </div>
  </article>

  <div id="queueSlot">${renderQueueRows(d)}</div>

  <div class="details">
    <section>
      <h3>Your position</h3>
      <dl class="rows" id="posRows">${buildPositionRows(d)}</dl>
      <p class="note">${holdersNote}</p>
    </section>
    <section>
      <h3>Pool${hl ? `<small>last ${hl.windowMinutes} min</small>` : ''}</h3>
      ${pool}
    </section>
    <section>
      <h3>Token</h3>
      <dl class="rows">
        <div><dt>Mint authority</dt><dd>${auth(d.facts.mintAuthority, 'Can mint more')}</dd></div>
        <div><dt>Freeze authority</dt><dd>${auth(d.facts.freezeAuthority, 'Can freeze wallets')}</dd></div>
        <div><dt>Holders</dt><dd>${d.facts.holderCount?.toLocaleString('en-US') ?? '–'}</dd></div>
        <div><dt>Top 10 hold</dt><dd>${pct(d.facts.top10Pct / 100)}</dd></div>
        <div><dt>Developer holds</dt><dd>${pct(d.facts.developerPct / 100)}</dd></div>
        <div><dt>Graduated</dt><dd>${d.facts.graduatedAt ? age(d.facts.graduatedAt) + ' ago' : '–'}</dd></div>
      </dl>
    </section>
  </div>

  ${renderTopTraders(d)}

  <div class="proof">${proofHtml}</div>`;

  if (wasOpen && $('#queueBox')) $('#queueBox').open = true;

  if (animate) {
    void result.offsetWidth;
    $('#storyBody', result).classList.add('grow');
  }
  document.title = `${d.token.symbol}: ${amt(spend)} ${q} in, ${amt(e.exitValue)} back | exitq`;
}

/** Update curve-mode UI locally in 0ms without tearing down the range slider mid-drag. */
function applyLocalChange(newSpend, newLimitPct, fromSlider = false) {
  if (!current || current.mode !== 'curve' || !current.curve) return false;
  const spend = Number(newSpend);
  const limit = Number(newLimitPct) / 100;
  if (!(spend > 0 && spend < 1e7) || !(limit > 0 && limit < 1)) return false;
  const next = recompute(current, spend, limit);
  current = next;
  sizeInput.value = String(Number(spend.toFixed(4)));
  limitInput.value = String(Math.round(limit * 100));
  const u = new URL(location.href);
  u.search = new URLSearchParams({ t: next.token.mint, size: sizeInput.value, limit: limitInput.value }).toString();
  history.replaceState(null, '', u);

  const storyBody = $('#storyBody');
  const decideBox = $('#decideBox');
  const posRows = $('#posRows');
  const presetsBox = $('#presetsBox');
  const queueSlot = $('#queueSlot');
  if (storyBody && decideBox && posRows) {
    storyBody.classList.remove('grow');
    storyBody.innerHTML = buildStoryBody(next);
    decideBox.innerHTML = buildDecideBody(next);
    posRows.innerHTML = buildPositionRows(next);
    if (presetsBox) presetsBox.innerHTML = buildPresetsHtml(next);
    if (queueSlot) {
      const wasOpen = Boolean($('#queueBox')?.open);
      queueSlot.innerHTML = renderQueueRows(next);
      if (wasOpen && $('#queueBox')) $('#queueBox').open = true;
    }
    const sl = $('#sizeSlider');
    if (sl && !fromSlider) {
      const max = sliderMaxFor(next);
      sl.max = String(max);
      sl.step = String(max > 100 ? 1 : 0.5);
      sl.value = String(Math.min(max, spend));
    }
    const q = unitOf(next);
    document.title = `${next.token.symbol}: ${amt(spend)} ${q} in, ${amt(next.entry.exitValue)} back | exitq`;
  } else {
    render(next, false);
  }
  return true;
}

async function sample() {
  try {
    const d = await (await fetch('/sample.json')).json();
    if (!document.body.classList.contains('idle')) return;
    const q = unitOf(d);
    const { steps, stairs } = staircase(d);
    const when = new Date(d.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    result.innerHTML = `
    <article class="sheet sample">
      <header class="who">
        ${d.token.image ? `<img src="${esc(d.token.image)}" alt="" width="40" height="40" referrerpolicy="no-referrer">` : '<img alt="">'}
        <div><h2>${esc(d.token.name)}<span>${esc(d.token.symbol)}</span></h2><p>A ${amt(d.input.spend)} ${q} check from ${when}</p></div>
        <button type="button" class="btn quiet run-live" data-t="${esc(d.token.mint)}">Check it now</button>
      </header>
      <div class="main">
        <div class="story">
          <p class="story-lead">A <b>${amt(d.input.spend)} ${q}</b> buy came back as</p>
          <div class="outcomes">
            <div class="outcome"><div class="num">${amt(d.entry.exitValue)}<small>${q}</small></div><p>selling right away</p></div>
            <div class="outcome"><div class="num lost">${amt(d.queue.scenarios[0].back)}<small>${q}</small></div><p>if the top 10 holders sold 10% first</p></div>
          </div>
          <div class="stairs" role="img" aria-label="${steps.map((s) => `${s.cap} ${amt(s.v)}`).join(', ')}">${stairs}</div>
          <div class="legend"><span><i></i>Comes back</span><span><i class="l"></i>Lost against what you paid</span></div>
        </div>
        <aside class="decide">
          <p class="k">Biggest buy within a ${pct(d.input.limit, 0)} loss limit</p>
          <div class="max">${amt(d.maxSize)}<small>${q}</small></div>
          <p class="why">Past this size, the price you pay or the gap between the chart and a sale goes over ${pct(d.input.limit, 0)}.</p>
        </aside>
      </div>
    </article>`;
    $('.stairs', result).parentElement.classList.add('grow');
  } catch {
    /* landing works without sample */
  }
}

async function loadTrending() {
  try {
    const r = await fetch('/api/trending');
    const d = await r.json();
    if (!d.pools?.length) return;
    const tries = $('#tries');
    const pills = d.pools
      .slice(0, 5)
      .map(
        (p) =>
          `<button type="button" class="try" data-t="${esc(p.mint)}">${esc(p.symbol)} <small>${usd(p.reserveUsd)}</small></button>`,
      )
      .join('');
    tries.innerHTML = `<span id="triesLabel">Trending now</span>${pills}`;
  } catch {
    /* keep static fallback chips */
  }
}

function waiting() {
  result.innerHTML = `<div class="sheet wait"><p>Reading the pool and the wallets ahead of you…</p><div class="shimmer s1"></div><div class="shimmer s2"></div><div class="shimmer s3"></div></div>`;
}

const hints = {
  400: 'Paste a Solana mint/pool address, a Pump.fun or DexScreener URL, or pick a token from search.',
  404: 'If it launched in the last few minutes, check again shortly.',
  422: 'That pool has no active route right now. Try a graduated token.',
  429: 'Too many checks at once. Wait a minute and check again.',
};
function failed(title, hint) {
  result.innerHTML = `<div class="sheet err"><h2>${esc(title)}</h2><p>${esc(hint)}</p></div>`;
}

function hideSuggest() {
  searchList.hidden = true;
  searchList.innerHTML = '';
}

async function run(rawAddress, size, limit, push = true) {
  hideSuggest();
  const extracted = extractAddress(rawAddress);
  const address = extracted ?? rawAddress.trim();

  // If the user typed a ticker instead of an address, resolve the top search hit automatically.
  if (!ADDR.test(address)) {
    if (address.length >= 2) {
      go.disabled = true;
      try {
        const sr = await fetch(`/api/search?${new URLSearchParams({ q: address })}`);
        const sd = await sr.json();
        if (sd.results?.length) {
          addrInput.value = sd.results[0].mint;
          go.disabled = false;
          return run(sd.results[0].mint, size, limit, push);
        }
      } catch {
        /* fall through to validation error */
      }
      go.disabled = false;
    }
    document.body.classList.remove('idle');
    return failed('Paste a Solana token or pool address, or search by ticker.', hints[400]);
  }

  addrInput.value = address;
  // If we already have this exact token loaded in curve mode, recompute locally at 0ms!
  if (current && current.mode === 'curve' && (address === current.token.mint || address === current.pool.address || address === lastServerAddress)) {
    if (applyLocalChange(size, limit)) return;
  }

  document.body.classList.remove('idle');
  go.disabled = true;
  waiting();
  if (push) {
    const u = new URL(location.href);
    u.search = new URLSearchParams({ t: address, size, limit }).toString();
    history.pushState(null, '', u);
  }
  try {
    const r = await fetch(`/api/check?${new URLSearchParams({ address, size, limit })}`);
    const d = await r.json().catch(() => ({ error: 'The check did not load.' }));
    if (!r.ok || d.error) return failed(d.error || 'The check did not load.', hints[r.status] ?? 'Check again in a moment.');
    lastServerAddress = address;
    $('#unit').textContent = unitOf(d);
    render(d, true);
  } catch {
    failed('Could not reach exitq.', 'Check your connection and try again.');
  } finally {
    go.disabled = false;
  }
}

/* Search suggestions when typing a ticker or name */
let searchTimer = null;
let searchSeq = 0;
addrInput.addEventListener('input', () => {
  const val = addrInput.value.trim();
  const extracted = extractAddress(val);
  if (extracted) {
    hideSuggest();
    if (extracted !== val) addrInput.value = extracted;
    return;
  }
  if (val.length < 2) return hideSuggest();
  clearTimeout(searchTimer);
  const seq = ++searchSeq;
  searchTimer = setTimeout(async () => {
    try {
      const r = await fetch(`/api/search?${new URLSearchParams({ q: val })}`);
      const d = await r.json();
      if (seq !== searchSeq) return;
      if (!d.results?.length) return hideSuggest();
      searchList.innerHTML = d.results
        .map(
          (item) => `<button type="button" role="option" data-mint="${esc(item.mint)}">
            <span class="s-left"><span class="s-sym">${esc(item.symbol)}</span><span class="s-pair">${esc(item.name)}</span></span>
            <span class="s-right"><span class="s-dex">${esc(dexName(item.dex))}</span><span>${usd(item.reserveUsd)}</span></span>
          </button>`,
        )
        .join('');
      searchList.hidden = false;
    } catch {
      hideSuggest();
    }
  }, 240);
});

searchList.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-mint]');
  if (!btn) return;
  addrInput.value = btn.dataset.mint;
  run(btn.dataset.mint, sizeInput.value, limitInput.value);
});
document.addEventListener('click', (ev) => {
  if (!ev.target.closest('.ask-wrap')) hideSuggest();
});
addrInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') hideSuggest();
});

/* Jupiter: the buy opens with the amount fixed at the capped size. */
let jupLoading = null;
function loadJupiter() {
  if (window.Jupiter) return Promise.resolve();
  jupLoading ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://plugin.jup.ag/plugin-v1.js';
    s.onload = ok;
    s.onerror = () => {
      jupLoading = null;
      fail(new Error('Jupiter did not load'));
    };
    document.head.append(s);
  });
  return jupLoading;
}
async function buy(d) {
  const amount = d.mode === 'curve' && d.maxSize != null ? Math.min(d.input.spend, d.maxSize) : d.input.spend;
  if (!(amount > 0)) return toast('Raise your loss limit before buying.');
  try {
    await loadJupiter();
  } catch {
    return toast('Jupiter did not load. Check your connection.');
  }
  window.Jupiter.init({
    displayMode: 'modal',
    formProps: {
      swapMode: 'ExactIn',
      initialInputMint: d.pool.quoteMint,
      initialOutputMint: d.token.mint,
      fixedMint: d.token.mint,
      initialAmount: String(Math.round((Math.floor(amount * 1e4) / 1e4) * 10 ** (d.pool.quoteIsSol ? 9 : 6))),
      fixedAmount: true,
    },
    onSuccess: () => toast(`Bought ${d.token.symbol}`),
  });
}

/* Paper trades journal (open & closed), kept in this browser. */
const KEY = 'exitq.paper.v1';
const paper = {
  all: () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]');
    } catch {
      return [];
    }
  },
  save: (xs) => {
    localStorage.setItem(KEY, JSON.stringify(xs));
    count();
  },
};
let paperTab = 'open';
const latestQuotes = new Map();

function count() {
  const xs = paper.all();
  const openN = xs.filter((p) => !p.closedAt).length;
  const closedN = xs.length - openN;
  const c = $('#paperCount');
  c.hidden = !openN;
  c.textContent = openN;
  const ot = $('#openTabCount');
  const ct = $('#closedTabCount');
  if (ot) ot.textContent = openN;
  if (ct) ct.textContent = closedN;
}

function paperAdd(d) {
  const spend = d.capped.spend;
  if (!(spend > 0)) return toast('Raise your loss limit to paper trade.');
  const xs = paper.all();
  xs.unshift({
    id: Date.now().toString(36),
    mint: d.token.mint,
    symbol: d.token.symbol,
    name: d.token.name,
    spend,
    tokens: d.capped.tokens,
    unit: unitOf(d),
    at: new Date().toISOString(),
  });
  paper.save(xs);
  toast(`Paper trade added: ${amt(spend)} ${unitOf(d)} of ${d.token.symbol}`);
}

function updatePaperSummary(items, quotes) {
  const el = $('#paperSummary');
  if (!items.length) {
    el.hidden = true;
    return;
  }
  const units = new Set(items.map((p) => p.unit));
  const unit = units.size === 1 ? items[0].unit : '';
  const totalIn = items.reduce((s, p) => s + p.spend, 0);
  let totalOut = 0;
  let priced = 0;
  for (const p of items) {
    const val = p.closedAt ? p.closedBack : quotes.get(p.id)?.back;
    if (Number.isFinite(val)) {
      totalOut += val;
      priced++;
    }
  }
  const pnl = priced === items.length && totalIn > 0 ? totalOut / totalIn - 1 : NaN;
  el.hidden = false;
  el.innerHTML = `
    <div><span>Invested</span><b>${amt(totalIn)} ${esc(unit)}</b></div>
    <div><span>${paperTab === 'open' ? 'Real exit now' : 'Realised'}</span><b>${priced ? `${amt(totalOut)} ${esc(unit)}` : '…'}</b></div>
    <div><span>Net PnL</span><b class="${Number.isFinite(pnl) ? (pnl >= 0 ? 'up' : 'down') : ''}">${Number.isFinite(pnl) ? signed(pnl) : '…'}</b></div>`;
}

async function paperShow() {
  const list = $('#paperList');
  const all = paper.all();
  const xs = all.filter((p) => (paperTab === 'open' ? !p.closedAt : Boolean(p.closedAt)));
  count();
  updatePaperSummary(xs, latestQuotes);

  if (!xs.length) {
    list.innerHTML =
      paperTab === 'open'
        ? `<p class="empty-paper">No open paper trades. Check a token and choose Paper trade to track chart value vs what selling into the pool actually returns.</p>`
        : `<p class="empty-paper">No closed paper trades yet.</p>`;
    return;
  }

  if (paperTab === 'closed') {
    list.innerHTML = xs
      .map((p) => {
        const chg = p.closedBack / p.spend - 1;
        return `<div class="pos" data-id="${p.id}">
          <div class="t"><a href="/?${new URLSearchParams({ t: p.mint, size: p.spend, limit: 10 })}">${esc(p.symbol)}</a></div>
          <div class="v">${amt(p.closedBack)} ${esc(p.unit)}</div>
          <div class="m">${amt(p.spend)} ${esc(p.unit)} in · closed ${age(p.closedAt)} ago</div>
          <div class="c ${chg >= 0 ? 'up' : 'down'}">${signed(chg)}</div>
          <div class="acts"><button type="button" class="rm" data-rm="${p.id}">Remove</button></div>
        </div>`;
      })
      .join('');
    return;
  }

  list.innerHTML = xs
    .map(
      (p) => `<div class="pos" data-id="${p.id}">
      <div class="t"><a href="/?${new URLSearchParams({ t: p.mint, size: p.spend, limit: 10 })}">${esc(p.symbol)}</a></div>
      <div class="v" data-v>…</div>
      <div class="m">${amt(p.spend)} ${esc(p.unit)} in, ${age(p.at)} ago</div>
      <div class="c" data-c></div>
      <div class="chart-cmp" data-cmp></div>
      <div class="acts">
        <button type="button" class="cl" data-cl="${p.id}" hidden>Close at exit</button>
        <button type="button" class="rm" data-rm="${p.id}">Remove</button>
      </div>
    </div>`,
    )
    .join('');

  for (const p of xs) {
    const row = list.querySelector(`[data-id="${p.id}"]`);
    if (!row) continue;
    try {
      const r = await fetch(`/api/exit?${new URLSearchParams({ address: p.mint, tokens: p.tokens, spend: p.spend })}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      latestQuotes.set(p.id, d);
      const chg = d.back / p.spend - 1;
      $('[data-v]', row).textContent = `${amt(d.back)} ${p.unit}`;
      const c = $('[data-c]', row);
      c.textContent = signed(chg);
      c.className = 'c ' + (chg >= 0 ? 'up' : 'down');
      if (Number.isFinite(d.chartValue)) {
        const chartChg = d.chartValue / p.spend - 1;
        $('[data-cmp]', row).textContent = `Chart says ${amt(d.chartValue)} ${p.unit} (${signed(chartChg)}) · real exit ${amt(d.back)} ${p.unit}`;
      }
      const closeBtn = $('[data-cl]', row);
      if (closeBtn) closeBtn.hidden = false;
      updatePaperSummary(xs, latestQuotes);
    } catch {
      $('[data-v]', row).textContent = 'Price unavailable';
    }
  }
}

/* Events */
form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  run(addrInput.value, sizeInput.value, limitInput.value);
});
limitInput.addEventListener('change', () => {
  if (current && current.mode === 'curve') applyLocalChange(sizeInput.value, limitInput.value);
});
$('#tries').addEventListener('click', (ev) => {
  const t = ev.target.closest('.try');
  if (!t) return;
  addrInput.value = t.dataset.t;
  run(t.dataset.t, sizeInput.value, limitInput.value);
});

result.addEventListener('input', (ev) => {
  if (ev.target.id !== 'sizeSlider') return;
  const v = Number(ev.target.value);
  if (!(v > 0) || !current || current.mode !== 'curve') return;
  applyLocalChange(v, limitInput.value, true);
});

result.addEventListener('click', async (ev) => {
  const live = ev.target.closest('.run-live');
  if (live) {
    addrInput.value = live.dataset.t;
    return run(live.dataset.t, sizeInput.value, limitInput.value);
  }
  const preset = ev.target.closest('.preset');
  if (preset && current) {
    return applyLocalChange(Number(preset.dataset.size), limitInput.value);
  }
  const btn = ev.target.closest('button');
  const id = btn?.id;
  if (!current || !id) return;
  if (id === 'buy') buy(current);
  if (id === 'paperAdd') paperAdd(current);
  if (id === 'share') {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link copied');
    } catch {
      toast(location.href);
    }
  }
  if (id === 'saveCard') {
    btn.disabled = true;
    try {
      const blob = await renderCardPng(current, { amt, usd, pct, signed, unitOf, dexName });
      if (!blob) throw new Error('no blob');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `exitq-${current.token.symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('Card image saved');
    } catch {
      toast('Could not render card image.');
    } finally {
      btn.disabled = false;
    }
  }
});

const drawer = $('#paper');
$('#paperOpen').addEventListener('click', () => {
  drawer.showModal();
  paperShow();
});
$('#paperClose').addEventListener('click', () => drawer.close());
$('#paperRefresh').addEventListener('click', () => {
  latestQuotes.clear();
  paperShow();
});
drawer.addEventListener('click', (ev) => {
  if (ev.target === drawer) drawer.close();
  const tab = ev.target.closest('.ptab');
  if (tab) {
    paperTab = tab.dataset.tab;
    drawer.querySelectorAll('.ptab').forEach((b) => {
      const on = b.dataset.tab === paperTab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    paperShow();
    return;
  }
  const cl = ev.target.closest('[data-cl]');
  if (cl) {
    const q = latestQuotes.get(cl.dataset.cl);
    if (!q) return;
    const xs = paper.all().map((p) =>
      p.id === cl.dataset.cl ? { ...p, closedAt: new Date().toISOString(), closedBack: q.back } : p,
    );
    paper.save(xs);
    toast('Paper trade closed');
    paperShow();
    return;
  }
  const rm = ev.target.closest('[data-rm]');
  if (rm) {
    paper.save(paper.all().filter((p) => p.id !== rm.dataset.rm));
    paperShow();
  }
});

function fromUrl() {
  const p = new URLSearchParams(location.search);
  if (p.get('size')) sizeInput.value = p.get('size');
  if (p.get('limit')) limitInput.value = p.get('limit');
  const t = p.get('t');
  if (t) {
    addrInput.value = t;
    run(t, sizeInput.value, limitInput.value, false);
  } else {
    document.body.classList.add('idle');
    result.innerHTML = '';
    current = null;
    lastServerAddress = null;
    sample();
  }
}
window.addEventListener('popstate', fromUrl);
count();
loadTrending();
fromUrl();
