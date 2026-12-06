// exitq front end.
const $ = (s, el = document) => el.querySelector(s);
const form = $('#form');
const result = $('#result');
const go = $('#go');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function amt(x) {
  if (!Number.isFinite(x)) return '–';
  const a = Math.abs(x);
  const d = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 5;
  return x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
const compact = (x) => (Number.isFinite(x) ? x.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }) : '–');
const usd = (x) => (Number.isFinite(x) ? '$' + (x >= 10000 ? compact(x) : x.toLocaleString('en-US', { maximumFractionDigits: x >= 100 ? 0 : 2 })) : '–');
const pct = (f, d = 1) => (Number.isFinite(f) ? (f * 100).toFixed(d) + '%' : '–');
const signed = (f, d = 1) => (Number.isFinite(f) ? (f >= 0 ? '+' : '−') + (Math.abs(f) * 100).toFixed(d) + '%' : '–');
function price(x) {
  if (!Number.isFinite(x)) return '–';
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
const dexName = (id) => ({ pumpswap: 'PumpSwap', raydium: 'Raydium', 'raydium-clmm': 'Raydium CLMM', 'raydium-launchlab': 'LaunchLab', meteora: 'Meteora', 'meteora-damm-v2': 'Meteora DAMM v2', orca: 'Orca' })[id] ?? id;
const unitOf = (d) => (d.pool.quoteIsSol ? 'SOL' : (d.pool.name.split('/')[1] || 'USDC').trim());

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('on'), 2600);
}

function spark(series) {
  if (!series || series.length < 2) return '';
  const w = 300, h = 56;
  const xs = series.map((p) => p.at), ys = series.map((p) => p.quote);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const lo = Math.min(...ys), hi = Math.max(...ys);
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
  const [s10, s25, sAll] = d.queue.scenarios;
  const steps = [
    { cls: 'pay', v: spend, cap: 'You pay' },
    { v: e.exitValue, cap: 'Sell now' },
    { v: s10.back, cap: 'Top 10 sell 10%' },
    { v: s25.back, cap: 'Top 10 sell 25%' },
    { v: sAll.back, cap: 'Top 10 sell all' },
  ];
  const stairs = steps
    .map((s, i) => {
      const h = Math.max(0.6, Math.min(100, (s.v / spend) * 100));
      const chg = s.v / spend - 1;
      const sub = i === 0 ? `<small class="ok">${usd(spend * d.pool.quoteUsd)}</small>` : `<small>${signed(chg, Math.abs(chg) < 0.1 ? 1 : 0)}</small>`;
      return `<div class="step ${s.cls ?? ''}"><div class="val">${amt(s.v)}${sub}</div><div class="col"><i style="height:${h.toFixed(2)}%"></i></div><div class="cap">${s.cap}</div></div>`;
    })
    .join('');
  return { steps, stairs };
}

let current = null;

function render(d) {
  current = d;
  const q = unitOf(d);
  const spend = d.input.spend;
  const e = d.entry;
  const [s10, s25, sAll] = d.queue.scenarios;
  const over = spend > d.maxSize;
  const buyAmt = Math.min(spend, d.maxSize);
  const lim = pct(d.input.limit, 0);
  const checked = new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const { steps, stairs } = staircase(d);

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
    ? `The 10 largest wallets, leaving out the pool, hold ${compact(d.queue.top10Amount)} ${esc(d.token.symbol)}, ${d.queue.top10VsPool.toFixed(1)}× what the pool holds.`
    : `Estimated from CoinGecko's top-10 share of supply; the wallet list could not be read.`;

  const jup = d.jupiter?.diff;
  const shaky = !d.model.fitted || d.model.trades < 30 || d.model.medianError > 0.02;
  const shakyMsg = !d.model.fitted
    ? 'Too few recent trades to fit this pool. Treat these figures as rough.'
    : d.model.medianError > 0.02
      ? `This pool's recent trades fit the model loosely (median error ${pct(d.model.medianError, 1)}). Treat these figures as rough.`
      : `Fitted on only ${d.model.trades} recent trades. Treat these figures as rough.`;
  const auth = (v, yes) => (v === 'no' ? 'Renounced' : `<span class="bad">${yes}</span>`);

  result.innerHTML = `
  <article class="sheet">
    <header class="who">
      ${d.token.image ? `<img src="${esc(d.token.image)}" alt="" width="40" height="40" referrerpolicy="no-referrer">` : '<img alt="">'}
      <div><h2>${esc(d.token.name)}<span>${esc(d.token.symbol)}</span></h2><p>${esc(dexName(d.pool.dex))} pool, ${age(d.pool.createdAt)} old</p></div>
      <time datetime="${esc(d.at)}">Checked ${checked}</time>
    </header>
    <div class="main">
      <div class="story">
        <p class="story-lead">Your <b>${amt(spend)} ${q}</b> buy comes back as</p>
        <div class="outcomes">
          <div class="outcome"><div class="num">${amt(e.exitValue)}<small>${q}</small></div><p>if you sell right away</p></div>
          <div class="outcome"><div class="num lost">${amt(s10.back)}<small>${q}</small></div><p>if the top 10 holders sell 10% first</p></div>
        </div>
        <div class="stairs" role="img" aria-label="What ${amt(spend)} ${q} returns: ${steps.map((s) => `${s.cap} ${amt(s.v)}`).join(', ')}">${stairs}</div>
        <div class="legend"><span><i></i>Comes back</span><span><i class="l"></i>Lost against what you paid</span></div>
      </div>
      <aside class="decide">
        <p class="k">Biggest buy within your ${lim} loss limit</p>
        <div class="max">${amt(d.maxSize)}<small>${q}</small></div>
        <p class="why">Past this size, the price you pay or the gap between the chart and a sale goes over ${lim}.</p>
        ${shaky ? `<p class="flag">${shakyMsg}</p>` : ''}
        ${over ? `<p class="flag">${amt(spend)} ${q} is over your limit. The buy below is capped at ${amt(buyAmt)} ${q}.</p>` : `<p class="flag ok">${amt(spend)} ${q} is within your limit.</p>`}
        <div class="btns">
          <button type="button" class="btn" id="buy">Buy ${amt(buyAmt)} ${q} with Jupiter</button>
          <button type="button" class="btn quiet" id="paperAdd">Paper trade ${amt(buyAmt)} ${q}</button>
          <button type="button" class="share" id="share">Copy link to this check</button>
        </div>
      </aside>
    </div>
  </article>

  <div class="details">
    <section>
      <h3>Your position</h3>
      <dl class="rows">
        <div><dt>You receive</dt><dd>${compact(e.tokens)} ${esc(d.token.symbol)}</dd></div>
        <div><dt>Average price above what you saw</dt><dd>${pct(e.entryImpact)}</dd></div>
        <div><dt>The chart then shows</dt><dd>${amt(e.chartValue)} ${q}</dd></div>
        <div><dt>A sale returns</dt><dd>${amt(e.exitValue)} ${q}</dd></div>
        <div><dt>Chart above a sale by</dt><dd>${pct(e.chartGap)}</dd></div>
      </dl>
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

  <div class="proof">
    <span>Screens show ${price(d.price.shown)} ${q}; the pool pays ${price(d.price.pool)} ${q}.</span>
    ${d.model.fitted ? `<span>Fitted to this pool's last <b>${d.model.trades}</b> trades, median error <b>${pct(d.model.medianError, 2)}</b>.</span>` : `<span>Too few recent trades to fit this pool; using a 1% fee.</span>`}
    ${Number.isFinite(jup) ? `<span>Jupiter quotes the same sale within <b>${pct(Math.abs(jup), 2)}</b>.</span>` : ''}
    <a href="/accuracy">How accurate is this?</a>
  </div>`;

  void result.offsetWidth;
  $('.stairs', result).parentElement.classList.add('grow');
  document.title = `${d.token.symbol}: ${amt(spend)} ${q} in, ${amt(e.exitValue)} back | exitq`;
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
    /* the landing works without it */
  }
}

function waiting() {
  result.innerHTML = `<div class="sheet wait"><p>Reading the pool and the wallets ahead of you…</p><div class="shimmer s1"></div><div class="shimmer s2"></div><div class="shimmer s3"></div></div>`;
}

const hints = {
  400: 'A Solana mint or pool address is 32 to 44 letters and digits.',
  404: 'If it launched in the last few minutes, check again shortly.',
  422: 'Paste a token that graduated from Pump.fun.',
  429: 'Too many checks at once. Wait a minute and check again.',
};
function failed(title, hint) {
  result.innerHTML = `<div class="sheet err"><h2>${esc(title)}</h2><p>${esc(hint)}</p></div>`;
}

async function run(address, size, limit, push = true) {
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
    $('#unit').textContent = unitOf(d);
    render(d);
  } catch {
    failed('Could not reach exitq.', 'Check your connection and try again.');
  } finally {
    go.disabled = false;
  }
}

/* Jupiter: the buy opens with the amount fixed at the capped size. */
let jupLoading = null;
function loadJupiter() {
  if (window.Jupiter) return Promise.resolve();
  jupLoading ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://plugin.jup.ag/plugin-v1.js';
    s.onload = ok;
    s.onerror = () => { jupLoading = null; fail(new Error('Jupiter did not load')); };
    document.head.append(s);
  });
  return jupLoading;
}
async function buy(d) {
  const amount = Math.min(d.input.spend, d.maxSize);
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
      initialAmount: String(Math.round((Math.floor(amount * 1e4) / 1e4) * 10 ** (d.pool.quoteIsSol ? 9 : 6))), // base units (lamports)
      fixedAmount: true,
    },
    onSuccess: () => toast(`Bought ${d.token.symbol}`),
  });
}

/* Paper trades, kept in this browser. */
const KEY = 'exitq.paper.v1';
const paper = {
  all: () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } },
  save: (xs) => { localStorage.setItem(KEY, JSON.stringify(xs)); count(); },
};
function count() {
  const n = paper.all().length;
  const c = $('#paperCount');
  c.hidden = !n;
  c.textContent = n;
}
function paperAdd(d) {
  const spend = d.capped.spend;
  const xs = paper.all();
  xs.unshift({ id: Date.now().toString(36), mint: d.token.mint, symbol: d.token.symbol, name: d.token.name, spend, tokens: d.capped.tokens, unit: unitOf(d), at: new Date().toISOString() });
  paper.save(xs);
  toast(`Paper trade added: ${amt(spend)} ${unitOf(d)} of ${d.token.symbol}`);
}
async function paperShow() {
  const list = $('#paperList');
  const xs = paper.all();
  if (!xs.length) {
    list.innerHTML = `<p class="empty-paper">No paper trades yet. Check a token and choose Paper trade to follow what your position would sell for.</p>`;
    return;
  }
  list.innerHTML = xs.map((p) => `<div class="pos" data-id="${p.id}">
      <div class="t"><a href="/?${new URLSearchParams({ t: p.mint, size: p.spend, limit: 10 })}">${esc(p.symbol)}</a></div>
      <div class="v" data-v>…</div>
      <div class="m">${amt(p.spend)} ${esc(p.unit)} in, ${age(p.at)} ago</div>
      <div class="c" data-c></div>
      <button type="button" class="rm" data-rm="${p.id}">Remove</button></div>`).join('');
  for (const p of xs) {
    const row = list.querySelector(`[data-id="${p.id}"]`);
    try {
      const r = await fetch(`/api/exit?${new URLSearchParams({ address: p.mint, tokens: p.tokens, spend: p.spend })}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const chg = d.back / p.spend - 1;
      $('[data-v]', row).textContent = `${amt(d.back)} ${p.unit}`;
      const c = $('[data-c]', row);
      c.textContent = signed(chg);
      c.className = 'c ' + (chg >= 0 ? 'up' : 'down');
    } catch {
      $('[data-v]', row).textContent = 'Price unavailable';
    }
  }
}

/* Events */
form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  run($('#address').value.trim(), $('#size').value, $('#limit').value);
});
$('#tries').addEventListener('click', (ev) => {
  const t = ev.target.closest('.try');
  if (!t) return;
  $('#address').value = t.dataset.t;
  run(t.dataset.t, $('#size').value, $('#limit').value);
});
result.addEventListener('click', async (ev) => {
  const live = ev.target.closest('.run-live');
  if (live) {
    $('#address').value = live.dataset.t;
    return run(live.dataset.t, $('#size').value, $('#limit').value);
  }
  const id = ev.target.closest('button')?.id;
  if (!current) return;
  if (id === 'buy') buy(current);
  if (id === 'paperAdd') paperAdd(current);
  if (id === 'share') {
    try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast(location.href); }
  }
});
const drawer = $('#paper');
$('#paperOpen').addEventListener('click', () => { drawer.showModal(); paperShow(); });
$('#paperClose').addEventListener('click', () => drawer.close());
drawer.addEventListener('click', (ev) => {
  if (ev.target === drawer) drawer.close();
  const rm = ev.target.closest('[data-rm]');
  if (rm) { paper.save(paper.all().filter((p) => p.id !== rm.dataset.rm)); paperShow(); }
});

function fromUrl() {
  const p = new URLSearchParams(location.search);
  if (p.get('size')) $('#size').value = p.get('size');
  if (p.get('limit')) $('#limit').value = p.get('limit');
  const t = p.get('t');
  if (t) {
    $('#address').value = t;
    run(t, $('#size').value, $('#limit').value, false);
  } else {
    document.body.classList.add('idle');
    result.innerHTML = '';
    current = null;
    sample();
  }
}
window.addEventListener('popstate', fromUrl);
count();
fromUrl();
