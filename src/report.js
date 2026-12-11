// Rendering: terminal report + self-contained HTML dashboard.
// Both are generated from the live run data only. If discovery failed, the
// dashboard says so — it never falls back to sample numbers.
export const usd = (v) => v == null ? 'n/a' : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : v >= 1 ? `$${v.toFixed(2)}` : `$${Number(v).toPrecision(3)}`;
export const pct = (v) => v == null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const ICON = { PASS: '✅', WATCH: '👀', VETO: '⛔' };
const CHECK_ICON = { pass: '✓', warn: '⚠', fail: '✗', unknown: '?' };

export function renderCli(run) {
  const L = [];
  L.push('🦎 Yuerta Long-Tail Scout — autonomous Solana long-tail discovery + on-chain veto');
  L.push(`   run ${run.startedAt} · CoinGecko mode: ${run.mode} · ${run.stats.cgCalls} API calls (${run.stats.cacheHits} cached) · ${run.stats.rpcCalls} Solana RPC calls`);
  L.push(`   universe: ${run.stats.universe} long-tail candidates → shortlisted ${run.results.length} (cap ${run.stats.cap})`);
  L.push('   read-only agent: no wallet, no trading, no custody. Paper watchlist only.');
  L.push('');
  if (run.error) { L.push(`❌ RUN FAILED: ${run.error}`); L.push('   No data was fabricated to fill this report.'); return L.join('\n'); }
  run.results.forEach((r, i) => {
    const c = r.candidate;
    L.push(`${ICON[r.verification.decision]} #${i + 1} ${c.symbol} — ${c.name}  ·  score ${r.scoring.score}/10  ·  ${r.verification.decision}`);
    L.push(`   price ${usd(c.priceUsd)} · mcap ${usd(c.marketCapUsd)} · vol24h ${usd(c.volume24hUsd)} · 24h ${pct(c.change24h)} · 7d ${pct(c.change7d)}${c.rank ? ` · rank #${c.rank}` : ''} · via ${c.source}`);
    if (c.mint) L.push(`   mint ${c.mint}`);
    for (const p of r.scoring.parts) L.push(`   · ${p.label} ${p.points}/${p.max} — ${p.reason}`);
    for (const p of r.scoring.penalties) L.push(`   · PENALTY ${p.label} ${p.points} — ${p.reason}`);
    for (const ch of r.verification.checks) L.push(`   ${CHECK_ICON[ch.status]} [solana] ${ch.label}: ${ch.detail}`);
    L.push('');
  });
  const vetoed = run.results.filter((r) => r.verification.decision === 'VETO').length;
  L.push(`🧾 verdicts: ${run.results.length - vetoed} kept (PASS/WATCH), ${vetoed} vetoed on-chain. Audit: output/audit.jsonl`);
  L.push('Data by Coingecko API · Solana mainnet read-only JSON-RPC');
  return L.join('\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

function sparkSvg(prices, w = 160, h = 40) {
  if (!prices?.length) return '<span class="muted">no sparkline</span>';
  const min = Math.min(...prices), max = Math.max(...prices), span = max - min || 1;
  const pts = prices.map((p, i) => `${(i / (prices.length - 1)) * w},${h - 3 - ((p - min) / span) * (h - 6)}`).join(' ');
  const up = prices[prices.length - 1] >= prices[0];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${up ? '#2ecc71' : '#e74c3c'}" stroke-width="2" points="${pts}"/></svg>`;
}

export function renderDashboard(run) {
  const cards = run.results.map((r, i) => {
    const c = r.candidate, d = r.verification.decision;
    const bar = (p) => `<div class="part"><span>${esc(p.label)}</span><div class="bar"><i style="width:${(p.points / p.max) * 100}%"></i></div><b>${p.points}/${p.max}</b><small>${esc(p.reason)}</small></div>`;
    const checks = r.verification.checks.map((ch) =>
      `<li class="${ch.status}">${CHECK_ICON[ch.status]} <b>${esc(ch.label)}</b> — ${esc(ch.detail)}</li>`).join('');
    return `<article class="card ${d.toLowerCase()}">
      <header><h2>${ICON[d]} #${i + 1} ${esc(c.symbol)} <small>${esc(c.name)}</small></h2>
      <div class="score">${r.scoring.score}<small>/10</small></div></header>
      <p class="meta">price <b>${usd(c.priceUsd)}</b> · mcap <b>${usd(c.marketCapUsd)}</b> · vol24h <b>${usd(c.volume24hUsd)}</b>
      · 24h <b>${pct(c.change24h)}</b> · 7d <b>${pct(c.change7d)}</b>${c.rank ? ` · rank #${c.rank}` : ''} · via ${esc(c.source)}</p>
      ${sparkSvg(c.sparkline)}
      ${c.mint ? `<p class="mint">mint <code>${esc(c.mint)}</code></p>` : ''}
      <div class="parts">${r.scoring.parts.map(bar).join('')}</div>
      ${r.scoring.penalties.map((p) => `<p class="penalty">PENALTY ${esc(p.label)} ${p.points} — ${esc(p.reason)}</p>`).join('')}
      <h3>Solana on-chain verification → ${d}</h3><ul class="checks">${checks}</ul>
    </article>`;
  }).join('\n');

  const watch = (run.watchlist || []).slice(0, 10).map((w) =>
    `<tr><td>${esc(w.symbol)}</td><td>${esc(w.lastDecision)}</td><td>${w.lastScore}/10</td><td>${usd(w.firstPriceUsd)}</td><td>${usd(w.lastPriceUsd)}</td><td>${pct(w.changeSinceFirstPct)}</td><td>${w.timesSeen}</td></tr>`).join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Yuerta Long-Tail Scout</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#0b1020;color:#e8ecf8}
main{max-width:1080px;margin:0 auto;padding:28px 18px 48px}
h1{font-size:30px;margin:0 0 4px}.sub{color:#9aa7c7;margin:0 0 6px}
.badge{display:inline-block;background:#16204a;border:1px solid #2b3a7a;border-radius:999px;padding:2px 10px;margin:2px 4px 2px 0;font-size:13px}
.card{background:#121a33;border:1px solid #24305c;border-left:6px solid #f1c40f;border-radius:14px;padding:18px;margin:16px 0}
.card.pass{border-left-color:#2ecc71}.card.veto{border-left-color:#e74c3c;opacity:.92}
.card header{display:flex;justify-content:space-between;align-items:start;gap:12px}
.card h2{margin:0;font-size:21px}.card h2 small{color:#9aa7c7;font-weight:400}
.score{font-size:30px;font-weight:800}.score small{font-size:14px;color:#9aa7c7}
.meta{color:#c6cfe8}.mint code{font-size:12px;word-break:break-all;color:#8fd3ff}
.parts{margin:10px 0}.part{display:grid;grid-template-columns:86px 140px 52px 1fr;gap:10px;align-items:center;padding:3px 0}
.part small{color:#9aa7c7}.bar{background:#0b1020;border-radius:6px;height:10px;overflow:hidden}
.bar i{display:block;height:100%;background:linear-gradient(90deg,#14f195,#9945ff)}
.checks{list-style:none;padding:0;margin:6px 0}.checks li{padding:2px 0;color:#c6cfe8}
.checks .fail{color:#ff8a80}.checks .warn{color:#ffd54f}.checks .unknown{color:#9aa7c7}
.penalty{color:#ff8a80}table{border-collapse:collapse;width:100%;margin:10px 0}
td,th{border-bottom:1px solid #24305c;padding:6px 8px;text-align:left}
footer{color:#9aa7c7;margin-top:28px;border-top:1px solid #24305c;padding-top:14px}
.muted{color:#9aa7c7}.error{background:#3a1220;border:1px solid #e74c3c;border-radius:12px;padding:16px}
@media(max-width:640px){.part{grid-template-columns:76px 90px 48px 1fr}}
</style></head><body><main>
<h1>🦎 Yuerta Long-Tail Scout</h1>
<p class="sub">Autonomous agent that discovers long-tail Solana tokens with CoinGecko data — then tries to veto them on-chain before you ever see them.</p>
<p><span class="badge">run ${esc(run.startedAt)}</span><span class="badge">CoinGecko: ${esc(run.mode)}</span>
<span class="badge">${run.stats.universe} candidates → ${run.results.length} shortlisted</span>
<span class="badge">read-only · no wallet · no trading · no custody</span></p>
${run.error ? `<div class="error"><b>Run failed:</b> ${esc(run.error)}<br>No sample data is shown in place of a failed live run.</div>` : cards}
${watch ? `<h2>📒 Paper watchlist (scoreboard)</h2><table><tr><th>token</th><th>verdict</th><th>score</th><th>first seen</th><th>latest</th><th>change</th><th>seen</th></tr>${watch}</table>` : ''}
<footer>Data by Coingecko API · Solana mainnet read-only JSON-RPC (${esc(run.rpcUrl)}) ·
Every figure above traces to a logged API/RPC call in <code>output/audit.jsonl</code>. Not financial advice.</footer>
</main></body></html>`;
}
