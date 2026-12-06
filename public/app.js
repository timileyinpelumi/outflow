// exitq front end: one form, one receipt.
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
function compact(x) {
  if (!Number.isFinite(x)) return '–';
  return x.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: x >= 1e9 ? 2 : 1 });
}
const usd = (x) => (Number.isFinite(x) ? '$' + (x >= 1000 ? compact(x) : x.toLocaleString('en-US', { maximumFractionDigits: 2 })) : '–');
const pct = (f, d = 1) => (Number.isFinite(f) ? (f * 100).toFixed(d) + '%' : '–');
function price(x) {
  if (!Number.isFinite(x)) return '–';
  if (x >= 0.01) return amt(x);
  const z = Math.floor(-Math.log10(x));
  return x.toFixed(z + 3);
}
function age(iso) {
  if (!iso) return '–';
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  if (h < 1) return Math.max(1, Math.round(h * 60)) + ' min';
  if (h < 48) return Math.round(h) + ' h';
  return Math.round(h / 24) + ' days';
}
const shares = { 0.1: '10%', 0.25: '25%', 1: 'everything' };

function receipt(d) {
  const q = d.pool.quoteIsSol ? 'SOL' : (d.pool.name.split('/')[1] || 'USDC').trim();
  const spend = d.input.spend;
  const e = d.entry;
  const first = d.queue.scenarios[0];
  const over = spend > d.maxSize;
  const toUsd = (x) => usd(x * d.pool.quoteUsd);
  const when = new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const queueRows = d.queue.scenarios
    .map((s) => {
      const w = Math.max(0, Math.min(100, (s.back / spend) * 100));
      return `<div class="q"><div class="q-row"><span>They sell ${shares[s.share] ?? pct(s.share, 0)}</span><span class="v">${amt(s.back)} ${q}<small>−${pct(s.loss, 0)}</small></span></div><div class="bar" role="img" aria-label="${amt(s.back)} of ${amt(spend)} ${q} back"><i style="width:${w.toFixed(1)}%"></i></div></div>`;
    })
    .join('');

  const queueNote = d.queue.exact
    ? `The 10 largest wallets, pool excluded, hold ${compact(d.queue.top10Amount)} ${esc(d.token.symbol)}: ${d.queue.top10VsPool.toFixed(1)}× what the pool holds.`
    : `Estimated from CoinGecko's top-10 share of supply, ${pct(d.facts.top10Pct / 100)}. The holder list could not be read.`;

  const jup = d.jupiter?.diff;
  const jupLine = Number.isFinite(jup)
    ? `<p>Jupiter quotes the same sale <b>${pct(Math.abs(jup), 2)}</b> ${jup > 0 ? 'below' : 'above'} this model.</p>`
    : '';
  const model = d.model.fitted
    ? `<p>Fitted to this pool's last <b>${d.model.trades}</b> trades: median error <b>${pct(d.model.medianError, 2)}</b>.</p>`
    : `<p>Too few recent trades to fit this pool; using a 1% fee.</p>`;

  const swap = `https://jup.ag/swap/${d.pool.quoteMint}-${d.token.mint}`;
  const buyAmt = over ? d.maxSize : spend;

  return `
  <div class="feed"><div class="slot" aria-hidden="true"></div><div class="paper"><article class="slip">
    <div class="head">
      ${d.token.image ? `<img src="${esc(d.token.image)}" alt="" width="42" height="42" referrerpolicy="no-referrer">` : '<img alt="">'}
      <div><h2>${esc(d.token.name)} <span style="color:var(--muted);font-weight:600">${esc(d.token.symbol)}</span></h2><p>${esc(d.pool.name)} on ${esc(prettyDex(d.pool.dex))}</p></div>
      <div class="when">${when}</div>
    </div>

    <p class="verdict"><span class="n">${amt(spend)} ${q}</span> in. <span class="n">${amt(e.exitValue)}</span> back if you sell now, <span class="n bad">${amt(first.back)}</span> if the top holders sell a tenth first.</p>
    ${over ? `<p class="limit-warn">That is over your ${pct(d.input.limit, 0)} limit. The biggest buy within it is ${amt(d.maxSize)} ${q}.</p>` : ''}

    <dl class="lines">
      <div class="line"><dt>You pay</dt><dd class="v">${amt(spend)} ${q} <span style="color:var(--muted);font-weight:500">${toUsd(spend)}</span></dd></div>
      <div class="line"><dt>You receive</dt><dd class="v">${compact(e.tokens)} ${esc(d.token.symbol)}</dd><dd class="sub">Average fill ${pct(e.entryImpact)} above the price you saw.</dd></div>
      <div class="line"><dt>The chart then values them at</dt><dd class="v">${amt(e.chartValue)} ${q}</dd></div>
      <div class="line total"><dt>Selling them right away returns</dt><dd class="v">${amt(e.exitValue)} ${q}</dd><dd class="sub">${pct(e.chartGap)} less than the chart shows.</dd></div>
    </dl>

    <h3 class="section-title">If the top 10 holders sell before you</h3>
    <p class="section-note">${queueNote}</p>
    ${queueRows}

    <div class="max">
      <div class="q-row"><span class="k">Biggest buy within your ${pct(d.input.limit, 0)} limit</span><span class="hl">${amt(d.maxSize)} ${q}</span></div>
      <p>Past this, your fill or the gap between chart and sale goes over ${pct(d.input.limit, 0)}.${over ? ` <span class="over">Your ${amt(spend)} ${q} is over it.</span>` : ''}</p>
    </div>

    <div class="actions">
      <a class="btn" href="${swap}" target="_blank" rel="noopener">Buy ${amt(buyAmt)} ${q} on Jupiter</a>
      <button type="button" class="btn ghosted" id="copy">Copy link</button>
    </div>

    <div class="proof">
      <p>Screens show ${price(d.price.shown)} ${q}; the pool pays ${price(d.price.pool)} ${q}${Math.abs(d.price.gap) > 0.002 ? `, ${pct(Math.abs(d.price.gap))} ${d.price.gap > 0 ? 'less' : 'more'}` : ''}.</p>
      ${model}
      ${jupLine}
    </div>
  </article></div></div>
  <aside class="side">
    <h3>Pool</h3>
    <dl>
      <div class="row"><dt>Liquidity</dt><dd>${usd(d.pool.reserveUsd)}</dd></div>
      <div class="row"><dt>${q} in the pool</dt><dd>${amt(d.pool.quoteReserve)}</dd></div>
      <div class="row"><dt>Pool age</dt><dd>${age(d.pool.createdAt)}</dd></div>
      <div class="row"><dt>24h volume</dt><dd>${usd(d.pool.vol24Usd)}</dd></div>
      <div class="row"><dt>24h trades</dt><dd>${d.pool.tx24 ? (d.pool.tx24.buys + d.pool.tx24.sells).toLocaleString('en-US') : '–'}</dd></div>
      <div class="row"><dt>24h sellers</dt><dd>${d.pool.tx24 ? d.pool.tx24.sellers.toLocaleString('en-US') : '–'}</dd></div>
      <div class="row"><dt>Liquidity locked</dt><dd>${Number.isFinite(d.pool.lockedPct) ? pct(d.pool.lockedPct / 100, 0) : '–'}</dd></div>
    </dl>
    <h3>Token</h3>
    <dl>
      <div class="row"><dt>Mint authority</dt><dd class="${d.facts.mintAuthority === 'no' ? '' : 'warn'}">${d.facts.mintAuthority === 'no' ? 'Renounced' : 'Can mint more'}</dd></div>
      <div class="row"><dt>Freeze authority</dt><dd class="${d.facts.freezeAuthority === 'no' ? '' : 'warn'}">${d.facts.freezeAuthority === 'no' ? 'Renounced' : 'Can freeze wallets'}</dd></div>
      <div class="row"><dt>Holders</dt><dd>${d.facts.holderCount?.toLocaleString('en-US') ?? '–'}</dd></div>
      <div class="row"><dt>Top 10 hold</dt><dd>${pct(d.facts.top10Pct / 100)}</dd></div>
      <div class="row"><dt>Developer holds</dt><dd>${pct(d.facts.developerPct / 100)}</dd></div>
      <div class="row"><dt>Graduated</dt><dd>${d.facts.graduatedAt ? age(d.facts.graduatedAt) + ' ago' : '–'}</dd></div>
    </dl>
  </aside>`;
}

function prettyDex(id) {
  const names = { pumpswap: 'PumpSwap', 'raydium': 'Raydium', 'raydium-clmm': 'Raydium CLMM', 'meteora': 'Meteora', 'meteora-damm-v2': 'Meteora DAMM', orca: 'Orca' };
  return names[id] ?? id;
}

const feed = (slip) => `<div class="feed"><div class="slot" aria-hidden="true"></div><div class="paper">${slip}</div></div>`;

function show(html, side = false, printing = true) {
  result.classList.toggle('has-side', side);
  result.classList.remove('printing');
  result.innerHTML = side ? html : feed(html);
  if (printing) {
    void result.offsetWidth;
    result.classList.add('printing');
  }
}

const hints = {
  400: 'Check the address: a Solana mint or pool address is 32 to 44 letters and digits.',
  404: 'If it launched in the last few minutes, check again shortly.',
  429: 'Too many checks at once. Wait a minute and check again.',
};

async function run(address, size, limit, push = true) {
  go.disabled = true;
  show($('#tpl-loading').innerHTML, false, false);
  if (push) {
    const u = new URL(location.href);
    u.search = new URLSearchParams({ t: address, size, limit }).toString();
    history.pushState(null, '', u);
  }
  try {
    const r = await fetch(`/api/check?${new URLSearchParams({ address, size, limit })}`);
    const d = await r.json().catch(() => ({ error: 'The check failed to load.' }));
    if (!r.ok || d.error) {
      const el = document.createElement('div');
      el.innerHTML = $('#tpl-error').innerHTML;
      $('.err-title', el).textContent = d.error || 'The check failed.';
      $('.err-hint', el).textContent = hints[r.status] ?? 'Check again in a moment.';
      show(el.innerHTML);
      return;
    }
    if (!d.pool.quoteIsSol) $('#unit').textContent = (d.pool.name.split('/')[1] || 'USDC').trim();
    show(receipt(d), true);
    document.title = `${d.token.symbol}: ${amt(d.input.spend)} in, ${amt(d.entry.exitValue)} back | exitq`;
  } catch {
    const el = document.createElement('div');
    el.innerHTML = $('#tpl-error').innerHTML;
    $('.err-title', el).textContent = 'Could not reach exitq.';
    $('.err-hint', el).textContent = 'Check your connection and try again.';
    show(el.innerHTML);
  } finally {
    go.disabled = false;
  }
}

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  run($('#address').value.trim(), $('#size').value, $('#limit').value);
});

result.addEventListener('click', async (ev) => {
  const t = ev.target.closest('.try');
  if (t) {
    $('#address').value = t.dataset.t;
    run(t.dataset.t, $('#size').value, $('#limit').value);
    return;
  }
  if (ev.target.id === 'copy') {
    await navigator.clipboard?.writeText(location.href);
    ev.target.textContent = 'Link copied';
  }
});

function fromUrl() {
  const p = new URLSearchParams(location.search);
  const t = p.get('t');
  if (p.get('size')) $('#size').value = p.get('size');
  if (p.get('limit')) $('#limit').value = p.get('limit');
  if (t) {
    $('#address').value = t;
    run(t, $('#size').value, $('#limit').value, false);
  }
}
window.addEventListener('popstate', fromUrl);
fromUrl();
