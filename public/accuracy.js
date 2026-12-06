const pct = (f, d = 2) => (Number.isFinite(f) ? (f * 100).toFixed(d) + '%' : '–');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
try {
  const a = await (await fetch('/accuracy.json')).json();
  document.querySelector('#figs').innerHTML = `
    <div class="fig"><div class="num">${pct(a.medianOfPoolMedians)}</div><p>median error across pools</p></div>
    <div class="fig"><div class="num">${pct(a.within2, 0)}</div><p>of trades within 2%</p></div>
    <div class="fig"><div class="num">${a.tradesTested.toLocaleString('en-US')}</div><p>out-of-sample trades (${a.pools} pools)</p></div>`;
  const rows = [...a.rows].sort((x, y) => x.unseen.medianError - y.unseen.medianError);
  document.querySelector('#table tbody').innerHTML = rows
    .map((r) => `<tr><td><a href="/?t=${esc(r.pool)}&size=5&limit=10">${esc(r.name)}</a></td><td class="r">${r.unseen.trades}</td><td class="r">${pct(r.unseen.medianError)}</td><td class="r">${pct(r.unseen.within2, 0)}</td><td class="r">${pct(r.rawVault.medianError)}</td></tr>`)
    .join('');
  document.querySelector('#when').textContent = `Run on ${new Date(a.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, trending PumpSwap pools quoted in SOL.`;
} catch {
  document.querySelector('#figs').innerHTML = '<p>The latest results did not load. Refresh to try again.</p>';
}
