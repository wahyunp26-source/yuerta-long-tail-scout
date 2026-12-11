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


// ── Exchange-style dashboard (v3) ─────────────────────────────────────────
// Dark trading-terminal look (Binance/Gate.io class): dense markets table,
// ticker strip, tabular numerals, yellow accent, green/red market moves.
// Every figure still comes from the live run object only.

const YELLOW = '#F0B90B', GREEN = '#0ECB81', RED = '#F6465D';

function sparkSvg(prices, w = 96, h = 28) {
  if (!prices?.length || prices.length < 2) return '<span class="muted">—</span>';
  const min = Math.min(...prices), max = Math.max(...prices), span = max - min || 1;
  const pts = prices.map((p, i) =>
    `${((i / (prices.length - 1)) * w).toFixed(1)},${(h - 2 - ((p - min) / span) * (h - 4)).toFixed(1)}`).join(' ');
  const up = prices[prices.length - 1] >= prices[0];
  const col = up ? GREEN : RED;
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">`
    + `<polygon points="0,${h} ${pts} ${w},${h}" fill="${col}" opacity="0.12"/>`
    + `<polyline fill="none" stroke="${col}" stroke-width="1.6" points="${pts}"/></svg>`;
}

const VERDICT = {
  PASS: { label: 'PASS', cls: 'pass', note: 'Cleared every on-chain check' },
  WATCH: { label: 'WATCH', cls: 'watch', note: 'Kept, with open questions flagged' },
  VETO: { label: 'VETO', cls: 'veto', note: 'Rejected on-chain, regardless of score' },
};

function hueOf(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }

function fmtPrice(v) {
  if (v == null) return 'n/a';
  if (v >= 100) return '$' + v.toFixed(2);
  if (v >= 1) return '$' + v.toFixed(4);
  if (v >= 0.01) return '$' + v.toFixed(5);
  return '$' + v.toPrecision(4);
}

function chgCell(v) {
  if (v == null) return '<span class="muted">—</span>';
  const cls = v >= 0 ? 'up' : 'down';
  const arrow = v >= 0 ? '▲' : '▼';
  return `<span class="${cls}">${arrow} ${Math.abs(v).toFixed(2)}%</span>`;
}

function scoreRing(score, decision) {
  const r = 34, circ = 2 * Math.PI * r, filled = Math.max(0, Math.min(1, score / 10)) * circ;
  const color = decision === 'VETO' ? RED : decision === 'PASS' ? GREEN : YELLOW;
  return `<div class="ring" role="img" aria-label="Score ${score} out of 10">
    <svg width="88" height="88" viewBox="0 0 88 88">
      <circle cx="44" cy="44" r="${r}" fill="none" stroke="#2B3139" stroke-width="8"/>
      <circle cx="44" cy="44" r="${r}" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"
        stroke-dasharray="${filled.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 44 44)"/>
    </svg>
    <div class="ring-num">${score}<small>/10</small></div>
  </div>`;
}

function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function renderDashboard(run) {
  const results = run.results || [];
  const counts = { PASS: 0, WATCH: 0, VETO: 0 };
  for (const r of results) counts[r.verification.decision] = (counts[r.verification.decision] || 0) + 1;
  const scores = results.map((r) => r.scoring.score);
  const scoreRange = scores.length ? `${Math.min(...scores).toFixed(2)} – ${Math.max(...scores).toFixed(2)}` : 'n/a';
  const stats = run.stats || {};
  const top = results[0];
  const gainer = results.length
    ? [...results].sort((a, b) => (b.candidate.change24h ?? -1e9) - (a.candidate.change24h ?? -1e9))[0] : null;

  const tickerItems = results.map((r) => {
    const c = r.candidate;
    return `<span class="tick"><b>${esc(c.symbol)}/SOL</b><span class="num">${fmtPrice(c.priceUsd)}</span>${chgCell(c.change24h)}<span class="tick-score num">${r.scoring.score}/10</span></span>`;
  }).join('<span class="tick-sep">·</span>');

  const rows = results.map((r, i) => {
    const c = r.candidate, v = VERDICT[r.verification.decision] || VERDICT.WATCH;
    return `<tr data-verdict="${v.label}" data-search="${esc((c.symbol + ' ' + c.name).toLowerCase())}">
      <td class="rank num">${i + 1}</td>
      <td><div class="tok"><span class="avatar" style="--h:${hueOf(c.symbol)}">${esc(String(c.symbol || '?').slice(0, 1))}</span>
        <span class="pair"><b>${esc(c.symbol)}</b><span class="quote">/SOL</span><small>${esc(c.name)}</small></span></div></td>
      <td class="num r strong">${fmtPrice(c.priceUsd)}</td>
      <td class="num r">${chgCell(c.change1h)}</td>
      <td class="num r">${chgCell(c.change24h)}</td>
      <td class="num r">${usd(c.marketCapUsd)}</td>
      <td class="num r">${usd(c.volume24hUsd)}</td>
      <td class="trend">${sparkSvg(c.sparkline)}</td>
      <td class="score-cell"><span class="num strong">${r.scoring.score}</span><span class="score-bar"><i style="width:${r.scoring.score * 10}%"></i></span></td>
      <td><span class="pill ${v.cls}">${v.label}</span></td>
      <td class="r"><a class="detail-link" href="#candidate-${i + 1}">Detail</a></td>
    </tr>`;
  }).join('');

  const cards = results.map((r, i) => {
    const c = r.candidate, d = r.verification.decision, v = VERDICT[d] || VERDICT.WATCH;
    const bar = (p) => `<div class="part">
        <span class="part-label">${esc(p.label)}</span>
        <div class="bar"><i style="width:${Math.min(100, (p.points / p.max) * 100)}%"></i></div>
        <b class="num">${p.points}<span class="muted">/${p.max}</span></b>
        <small>${esc(p.reason)}</small>
      </div>`;
    const checks = r.verification.checks.map((ch) =>
      `<li class="check ${ch.status}"><span class="check-icon">${CHECK_ICON[ch.status]}</span>
         <span><b>${esc(ch.label)}</b><small>${esc(ch.detail)}</small></span></li>`).join('');
    const mintShort = c.mint ? `${c.mint.slice(0, 6)}…${c.mint.slice(-6)}` : '';
    const pool = c.pool
      ? `${esc(c.pool.dex || 'DEX')} pool · reserve ${usd(c.pool.reserveUsd)}`
      : `via ${esc(c.source)}${c.rank ? ` · CoinGecko rank #${c.rank}` : ''}`;
    return `<article class="card ${v.cls}" id="candidate-${i + 1}">
      <header>
        <div class="tok">
          <span class="avatar lg" style="--h:${hueOf(c.symbol)}">${esc(String(c.symbol || '?').slice(0, 1))}</span>
          <span class="pair">
            <h3>${esc(c.symbol)}<span class="quote">/SOL</span> <span class="rank">#${i + 1}</span></h3>
            <small>${esc(c.name)} · ${pool}</small>
          </span>
        </div>
        <div class="head-price">
          <b class="num">${fmtPrice(c.priceUsd)}</b>
          <span class="num">${chgCell(c.change24h)} <span class="muted">24h</span></span>
        </div>
        <span class="pill ${v.cls}">${v.label}</span>
      </header>
      <div class="card-body">
        <div class="card-left">
          ${scoreRing(r.scoring.score, d)}
          <div class="metrics">
            <div><small>Market cap</small><b class="num">${usd(c.marketCapUsd)}</b></div>
            <div><small>Volume 24h</small><b class="num">${usd(c.volume24hUsd)}</b></div>
            <div><small>Change 1h</small><b class="num">${chgCell(c.change1h)}</b></div>
            <div><small>Change 24h</small><b class="num">${chgCell(c.change24h)}</b></div>
          </div>
          ${c.sparkline?.length ? `<div class="spark-big">${sparkSvg(c.sparkline, 158, 52)}<small>7d price · CoinGecko sparkline</small></div>` : ''}
          ${c.mint ? `<p class="mint">Mint <code title="${esc(c.mint)}">${esc(mintShort)}</code></p>` : ''}
        </div>
        <div class="card-right">
          <h4>Score breakdown <span>every point names its figure</span></h4>
          <div class="parts">${r.scoring.parts.map(bar).join('')}</div>
          ${r.scoring.penalties.map((p) => `<p class="penalty">Penalty · ${esc(p.label)} ${p.points} — ${esc(p.reason)}</p>`).join('')}
          <h4>Solana on-chain verification <span>${v.note}</span></h4>
          <ul class="checks">${checks}</ul>
        </div>
      </div>
    </article>`;
  }).join('\n');

  const watch = (run.watchlist || []).slice(0, 10).map((w) => {
    const v = VERDICT[w.lastDecision] || VERDICT.WATCH;
    return `<tr><td><b>${esc(w.symbol)}</b><span class="quote">/SOL</span></td><td><span class="pill ${v.cls}">${v.label}</span></td>
      <td class="num r">${w.lastScore}/10</td><td class="num r">${fmtPrice(w.firstPriceUsd)}</td>
      <td class="num r">${fmtPrice(w.lastPriceUsd)}</td>
      <td class="num r">${chgCell(w.changeSinceFirstPct)}</td>
      <td class="num r">${w.timesSeen}</td></tr>`;
  }).join('');

  const topPanel = top ? `
      <aside class="hero-panel" aria-label="Highest scoring candidate">
        <div class="hp-head"><span>★ HIGHEST SCORE</span><span class="pill ${(VERDICT[top.verification.decision] || VERDICT.WATCH).cls}">${top.verification.decision}</span></div>
        <div class="hp-pair"><span class="avatar lg" style="--h:${hueOf(top.candidate.symbol)}">${esc(String(top.candidate.symbol).slice(0, 1))}</span>
          <span><b>${esc(top.candidate.symbol)}<span class="quote">/SOL</span></b><small>${esc(top.candidate.name)}</small></span>
          <span class="hp-score num">${top.scoring.score}<small>/10</small></span></div>
        <div class="hp-price num">${fmtPrice(top.candidate.priceUsd)} <span>${chgCell(top.candidate.change24h)}</span></div>
        <div class="hp-grid">
          <div><small>Market cap</small><b class="num">${usd(top.candidate.marketCapUsd)}</b></div>
          <div><small>Volume 24h</small><b class="num">${usd(top.candidate.volume24hUsd)}</b></div>
          <div><small>Change 1h</small><b class="num">${chgCell(top.candidate.change1h)}</b></div>
          <div><small>Verdict</small><b>${top.verification.decision}</b></div>
        </div>
        ${gainer && gainer !== top ? `<a class="hp-gainer" href="#markets">▲ Top 24h mover in shortlist: <b>${esc(gainer.candidate.symbol)}</b> <span class="num">${chgCell(gainer.candidate.change24h)}</span> · score ${gainer.scoring.score}/10</a>` : ''}
        <a class="btn-yellow" href="#candidate-1">View evidence →</a>
      </aside>` : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Yuerta Long-Tail Scout — Solana long-tail markets, scored &amp; vetoed on-chain</title>
<meta name="description" content="Autonomous agent that discovers long-tail Solana tokens with CoinGecko data, scores them explainably, then vetoes the dangerous ones on-chain. Read-only: no wallet, no trading, no custody.">
<style>
:root{
  color-scheme:dark;
  --bg:#0B0E11; --panel:#12161C; --panel2:#1E2329; --panel3:#2B3139;
  --line:#2B3139; --line2:#1E2329;
  --txt:#EAECEF; --mut:#848E9C; --mut2:#5E6673;
  --yellow:#F0B90B; --yellow-d:#C99400;
  --green:#0ECB81; --red:#F6465D;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;color:var(--txt);background:var(--bg);
  font:14px/1.5 "Inter",system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  -webkit-font-smoothing:antialiased}
a{color:var(--yellow);text-decoration:none}a:hover{text-decoration:underline}
.num{font-variant-numeric:tabular-nums}
.muted{color:var(--mut2)} .up{color:var(--green)} .down{color:var(--red)} .strong{font-weight:700}
.r{text-align:right!important}
.wrap{max-width:1280px;margin:0 auto;padding:0 24px 64px}

/* ── exchange top bar ────────────────────── */
.topbar{position:sticky;top:0;z-index:20;background:#0B0E11;border-bottom:1px solid var(--line2)}
.topbar-in{max-width:1280px;margin:0 auto;padding:0 24px;height:64px;display:flex;align-items:center;gap:28px}
.brand{display:flex;align-items:center;gap:11px;color:var(--txt);flex:none}
.brand:hover{text-decoration:none}
.logo{width:34px;height:34px;flex:none;background:var(--yellow);border-radius:6px;display:grid;place-items:center}
.brand b{font-size:17px;font-weight:800;letter-spacing:.01em}
.brand b span{color:var(--yellow)}
.brand small{display:block;color:var(--mut);font-size:11px;line-height:1.1}
nav{display:flex;align-items:center;gap:24px;font-size:14px;font-weight:550}
nav a{color:#B7BDC6}nav a:hover{color:var(--yellow);text-decoration:none}
.top-right{margin-left:auto;display:flex;align-items:center;gap:18px}
.clock{color:var(--mut);font-size:12.5px;text-align:right;line-height:1.25}
.clock b{color:var(--txt);display:block;font-size:13px}
.btn-yellow{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--yellow);
  color:#1E2329!important;font-weight:700;padding:10px 20px;border-radius:6px;font-size:14px;border:none;cursor:pointer}
.btn-yellow:hover{background:#F8D12F;text-decoration:none}
@media(max-width:900px){nav{display:none}.clock{display:none}}

/* ── ticker strip ────────────────────────── */
.ticker{background:var(--panel);border-bottom:1px solid var(--line2);overflow:hidden;white-space:nowrap}
.ticker-track{display:inline-flex;align-items:center;gap:14px;padding:8px 0;animation:tick 46s linear infinite;will-change:transform}
.ticker:hover .ticker-track{animation-play-state:paused}
@keyframes tick{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.tick{display:inline-flex;gap:9px;align-items:baseline;font-size:13px}
.tick b{font-weight:700}.tick .num{color:#B7BDC6}
.tick-score{color:var(--yellow);font-weight:700}
.tick-sep{color:var(--mut2)}
.ticker-label{position:relative;z-index:2;float:left;background:var(--yellow);color:#1E2329;font-weight:800;
  font-size:11.5px;letter-spacing:.08em;padding:9px 14px;margin-right:18px}

/* ── hero ────────────────────────────────── */
.hero{display:grid;grid-template-columns:1.12fr .88fr;gap:44px;padding:52px 0 36px;align-items:center}
@media(max-width:980px){.hero{grid-template-columns:1fr}}
.eyebrow{display:inline-flex;align-items:center;gap:8px;color:var(--yellow);font-size:12.5px;
  font-weight:800;letter-spacing:.14em;text-transform:uppercase}
.eyebrow::before{content:"";width:22px;height:3px;background:var(--yellow)}
h1{font-size:clamp(36px,4.6vw,54px);line-height:1.08;letter-spacing:-.02em;margin:16px 0 14px;font-weight:800}
h1 .y{color:var(--yellow)}
.lede{font-size:16.5px;color:var(--mut);margin:0 0 24px;max-width:600px}
.lede b{color:var(--txt)}
.hero-cta{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.btn-ghost{display:inline-flex;padding:10px 20px;border-radius:6px;border:1px solid var(--panel3);
  background:var(--panel2);color:var(--txt)!important;font-weight:650}
.btn-ghost:hover{border-color:var(--yellow);text-decoration:none}
.trust{display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:26px;color:#B7BDC6;font-size:13px;font-weight:600}
.trust i{color:var(--green);font-style:normal;font-weight:800;margin-right:6px}

/* hero market panel */
.hero-panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:22px;
  box-shadow:0 18px 50px rgba(0,0,0,.45)}
.hp-head{display:flex;justify-content:space-between;align-items:center;color:var(--yellow);
  font-size:12px;font-weight:800;letter-spacing:.12em;margin-bottom:18px}
.hp-pair{display:flex;align-items:center;gap:13px}
.hp-pair b{font-size:21px}.hp-pair small{display:block;color:var(--mut);font-size:13px}
.quote{color:var(--mut);font-weight:600}
.hp-score{margin-left:auto;font-size:34px;font-weight:800;color:var(--yellow)}
.hp-score small{display:inline;font-size:15px;color:var(--mut)}
.hp-price{font-size:30px;font-weight:750;margin:16px 0 4px}
.hp-price span{font-size:16px}
.hp-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;border-top:1px solid var(--line2);
  border-bottom:1px solid var(--line2);padding:16px 0;margin:14px 0}
.hp-grid small{display:block;color:var(--mut2);font-size:11.5px;margin-bottom:3px}
.hp-grid b{font-size:14.5px}
.hp-gainer{display:block;color:#B7BDC6;font-size:13.5px;margin-bottom:16px}
.hp-gainer:hover{color:var(--txt);text-decoration:none}
.hero-panel .btn-yellow{width:100%;padding:13px}

/* ── stat band ───────────────────────────── */
.stats{display:grid;grid-template-columns:repeat(4,1fr);background:var(--panel);
  border:1px solid var(--line);border-radius:12px;overflow:hidden}
.stat{padding:20px 24px;border-left:1px solid var(--line2)}
.stat:first-child{border-left:none}
.stat small{display:block;color:var(--mut);font-size:12px;font-weight:650;letter-spacing:.08em;text-transform:uppercase}
.stat b{display:block;font-size:32px;font-weight:800;letter-spacing:-.01em;margin:4px 0 1px}
.stat b .y{color:var(--yellow)}
.stat>span{color:var(--mut);font-size:13px}
@media(max-width:900px){.stats{grid-template-columns:repeat(2,1fr)}.stat{border-top:1px solid var(--line2)}}
.snapshot{display:flex;flex-wrap:wrap;gap:6px 26px;color:var(--mut);font-size:13px;margin:14px 2px 0}
.snapshot b{color:var(--txt)}

/* ── sections / markets ──────────────────── */
section{margin-top:52px}
.sec-head{display:flex;align-items:baseline;gap:14px;margin-bottom:16px;flex-wrap:wrap}
.sec-head h2{font-size:24px;font-weight:780;letter-spacing:-.01em;margin:0}
.sec-head p{color:var(--mut);margin:0;font-size:14px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.markets-bar{display:flex;align-items:center;gap:8px;padding:14px 18px;border-bottom:1px solid var(--line2);flex-wrap:wrap}
.tab{background:none;border:none;color:var(--mut);font:inherit;font-weight:650;font-size:14px;
  padding:7px 14px;border-radius:6px;cursor:pointer}
.tab:hover{color:var(--txt)}
.tab.active{background:var(--panel2);color:var(--yellow)}
.tab .cnt{color:var(--mut2);font-weight:600;margin-left:5px}
.search{margin-left:auto;background:var(--panel2);border:1px solid var(--line);border-radius:6px;
  color:var(--txt);padding:8px 13px;font:inherit;font-size:13.5px;width:210px;outline:none}
.search:focus{border-color:var(--yellow)}
.table-scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;min-width:1020px}
th{text-align:left;font-size:12px;color:var(--mut2);font-weight:600;padding:12px 16px;
  border-bottom:1px solid var(--line2);white-space:nowrap}
th.r{text-align:right}
td{padding:11px 16px;border-bottom:1px solid #171C23;font-size:14px;vertical-align:middle;white-space:nowrap}
tbody tr{transition:background .12s;cursor:default}
tbody tr:hover{background:var(--panel2)}
tbody tr:last-child td{border-bottom:none}
.rank{color:var(--mut2);font-weight:650}
.tok{display:flex;align-items:center;gap:11px}
.pair b{font-size:14.5px}
.pair small{display:block;color:var(--mut2);font-size:12px}
.avatar{width:32px;height:32px;border-radius:50%;flex:none;display:grid;place-items:center;
  font-weight:800;font-size:14px;color:#0B0E11;
  background:linear-gradient(135deg,hsl(var(--h) 85% 68%),hsl(calc(var(--h) + 70) 85% 56%))}
.avatar.lg{width:44px;height:44px;font-size:18px}
.score-cell{display:flex;align-items:center;gap:10px}
.score-bar{width:64px;height:5px;background:var(--panel3);border-radius:3px;overflow:hidden;display:inline-block}
.score-bar i{display:block;height:100%;background:var(--yellow);border-radius:3px}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:4px;
  font-size:11.5px;font-weight:800;letter-spacing:.07em}
.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.pill.pass{color:var(--green);background:rgba(14,203,129,.12)}
.pill.watch{color:var(--yellow);background:rgba(240,185,11,.13)}
.pill.veto{color:var(--red);background:rgba(246,70,93,.13)}
.detail-link{font-weight:650;font-size:13.5px}
.empty-row td{text-align:center;color:var(--mut);padding:34px}

/* ── how it works ────────────────────────── */
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
@media(max-width:900px){.steps{grid-template-columns:1fr}}
.step{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:22px}
.step .n{font-size:12.5px;font-weight:800;letter-spacing:.12em;color:var(--yellow)}
.step h3{margin:9px 0 7px;font-size:18px}
.step p{margin:0;color:var(--mut);font-size:14px}

/* ── candidate panels ────────────────────── */
.cards{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media(max-width:1080px){.cards{grid-template-columns:1fr}}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.card header{display:flex;align-items:center;gap:14px;padding:16px 20px;border-bottom:1px solid var(--line2);
  background:linear-gradient(180deg,#161C25,var(--panel))}
.card h3{margin:0;font-size:18px}
.card h3 .rank{color:var(--mut2);font-size:13px;font-weight:650}
.card header .pair small{color:var(--mut)}
.head-price{margin-left:auto;text-align:right}
.head-price b{display:block;font-size:17px}
.head-price span{font-size:12.5px}
.card-body{display:grid;grid-template-columns:196px 1fr;gap:0}
@media(max-width:640px){.card-body{grid-template-columns:1fr}}
.card-left{padding:20px;border-right:1px solid var(--line2);display:flex;flex-direction:column;align-items:center;gap:16px}
@media(max-width:640px){.card-left{border-right:none;border-bottom:1px solid var(--line2)}}
.ring{position:relative;width:88px;height:88px}
.ring-num{position:absolute;inset:0;display:grid;place-content:center;text-align:center;
  font-size:23px;font-weight:800;line-height:1}
.ring-num small{font-size:11px;color:var(--mut2)}
.metrics{display:grid;grid-template-columns:1fr 1fr;gap:13px 16px;width:100%}
.metrics small{display:block;color:var(--mut2);font-size:11.5px;margin-bottom:2px}
.metrics b{font-size:13.5px}
.spark-big{text-align:center}.spark-big small{display:block;color:var(--mut2);font-size:11px;margin-top:4px}
.mint{color:var(--mut2);font-size:12.5px;margin:0}
.mint code{color:#B7BDC6;font-family:ui-monospace,Menlo,Consolas,monospace}
.card-right{padding:18px 20px 20px;min-width:0}
.card h4{margin:14px 0 9px;font-size:12px;letter-spacing:.09em;text-transform:uppercase;color:var(--mut)}
.card h4:first-child{margin-top:0}
.card h4 span{text-transform:none;letter-spacing:0;color:var(--mut2);font-weight:500;margin-left:6px}
.part{display:grid;grid-template-columns:78px 1fr 62px;gap:4px 11px;align-items:center;padding:4px 0}
.part>b{font-size:13.5px;text-align:right}
.part-label{font-weight:620;font-size:13.5px;text-transform:capitalize}
.part small{grid-column:2/4;color:var(--mut2);font-size:12px;margin-top:-3px}
.bar{background:var(--panel3);border-radius:3px;height:6px;overflow:hidden}
.bar i{display:block;height:100%;background:var(--yellow)}
.penalty{color:#FF8A9A;font-size:13px;margin:7px 0 0}
.checks{list-style:none;padding:0;margin:0;display:grid;gap:6px}
.check{display:flex;gap:10px;align-items:flex-start;background:#0E1218;border:1px solid #171C23;
  border-radius:8px;padding:8px 12px;font-size:13.5px}
.check small{display:block;color:var(--mut);font-size:12.5px}
.check-icon{width:20px;height:20px;border-radius:50%;flex:none;display:grid;place-items:center;
  font-size:11px;font-weight:800;margin-top:1px}
.check.pass .check-icon{background:rgba(14,203,129,.15);color:var(--green)}
.check.warn .check-icon{background:rgba(240,185,11,.15);color:var(--yellow)}
.check.fail .check-icon{background:rgba(246,70,93,.15);color:var(--red)}
.check.unknown .check-icon{background:rgba(132,142,156,.18);color:var(--mut)}

/* ── methodology / footer ────────────────── */
.rules{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}
@media(max-width:900px){.rules{grid-template-columns:1fr}}
.rule{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px 22px}
.rule h3{margin:0 0 7px;font-size:16.5px}
.rule p{margin:0;color:var(--mut);font-size:14px}
.rule .tag{font-size:11.5px;font-weight:800;letter-spacing:.11em}
.error{background:rgba(246,70,93,.08);border:1px solid rgba(246,70,93,.45);
  border-radius:12px;padding:20px 22px;margin-top:30px}
footer{margin-top:60px;border-top:1px solid var(--line2);padding-top:26px;color:var(--mut);font-size:13.5px}
.foot-grid{display:flex;flex-wrap:wrap;gap:16px 48px;justify-content:space-between}
footer b{color:var(--txt)}
</style></head>
<body>
<header class="topbar"><div class="topbar-in">
  <a class="brand" href="#top" aria-label="Yuerta Long-Tail Scout home">
    <span class="logo" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1E2329" stroke-width="2.6" stroke-linecap="round">
        <circle cx="10.5" cy="10.5" r="6"/><path d="M15.2 15.2L20.5 20.5"/>
      </svg>
    </span>
    <span><b>YUERTA <span>SCOUT</span></b><small>Long-tail research agent</small></span>
  </a>
  <nav>
    <a href="#markets">Markets</a>
    <a href="#candidates">Scout</a>
    <a href="#methodology">Methodology</a>
    <a href="https://github.com/wahyunp26-source/yuerta-long-tail-scout">GitHub</a>
  </nav>
  <div class="top-right">
    <div class="clock"><b class="num" id="clock">--:--:-- UTC</b>snapshot ${fmtTime(run.startedAt)}</div>
    <a class="btn-yellow" href="https://github.com/wahyunp26-source/yuerta-long-tail-scout">Run the agent</a>
  </div>
</div></header>

${results.length ? `<div class="ticker" aria-label="Shortlist ticker">
  <span class="ticker-label">SCOUT&nbsp;SHORTLIST</span>
  <div class="ticker-track">${tickerItems}<span class="tick-sep">·</span>${tickerItems}<span class="tick-sep">·</span></div>
</div>` : ''}

<div class="wrap" id="top">
  <div class="hero">
    <div>
      <span class="eyebrow">CoinGecko discovery · Solana on-chain veto</span>
      <h1>Discover the long tail.<br><span class="y">Veto the rugs.</span></h1>
      <p class="lede">An autonomous agent that scans long-tail Solana tokens with <b>CoinGecko data</b>,
      scores every candidate out of 10 with named reasons, then checks the shortlist <b>on Solana itself</b> —
      and vetoes anything whose issuer can still freeze, inflate, or dump on holders.</p>
      <div class="hero-cta">
        <a class="btn-yellow" href="#markets">View shortlist markets</a>
        <a class="btn-ghost" href="#methodology">How the veto works</a>
      </div>
      <div class="trust">
        <span><i>✓</i>Read-only agent</span>
        <span><i>✓</i>No wallet</span>
        <span><i>✓</i>No trading</span>
        <span><i>✓</i>No custody</span>
        <span><i>✓</i>Audit-logged</span>
      </div>
    </div>
    ${topPanel}
  </div>

  ${run.error ? `<div class="error"><b>Run failed:</b> ${esc(run.error)}<br>No sample data is shown in place of a failed live run.</div>` : `
  <div class="stats">
    <div class="stat"><small>Candidates scanned</small><b class="num">${stats.universe ?? 'n/a'}</b><span>long-tail universe, one run</span></div>
    <div class="stat"><small>Shortlisted</small><b class="num"><span class="y">${results.length}</span></b><span>after scoring + on-chain checks</span></div>
    <div class="stat"><small>Score range</small><b class="num">${scoreRange}</b><span>explainable score, out of 10</span></div>
    <div class="stat"><small>Verdicts P · W · V</small><b class="num">${counts.PASS} · ${counts.WATCH} · ${counts.VETO}</b><span>pass · watch · veto</span></div>
  </div>
  <p class="snapshot">
    <span>Snapshot <b>${fmtTime(run.startedAt)}</b></span>
    <span>CoinGecko mode <b>${esc(run.mode)}</b></span>
    <span>API calls <b class="num">${stats.cgCalls ?? 'n/a'}</b> (${stats.cacheHits ?? 0} cached)</span>
    <span>Solana RPC calls <b class="num">${stats.rpcCalls ?? 'n/a'}</b></span>
  </p>

  <section id="markets" aria-label="Shortlist markets">
    <div class="sec-head"><h2>Markets</h2><p>${results.length} survivors from ${stats.universe ?? '—'} candidates, ranked by scout score. Prices from the snapshot run.</p></div>
    <div class="panel">
      <div class="markets-bar" role="tablist" aria-label="Filter by verdict">
        <button class="tab active" data-filter="ALL">All<span class="cnt">${results.length}</span></button>
        <button class="tab" data-filter="PASS">Pass<span class="cnt">${counts.PASS}</span></button>
        <button class="tab" data-filter="WATCH">Watch<span class="cnt">${counts.WATCH}</span></button>
        <button class="tab" data-filter="VETO">Veto<span class="cnt">${counts.VETO}</span></button>
        <input class="search" id="market-search" type="search" placeholder="Search token" aria-label="Search token">
      </div>
      <div class="table-scroll"><table>
        <thead><tr><th>#</th><th>Pair</th><th class="r">Price</th><th class="r">1h %</th><th class="r">24h %</th>
        <th class="r">Market cap</th><th class="r">Volume 24h</th><th>Trend 7d</th><th>Scout score</th><th>Verdict</th><th class="r"></th></tr></thead>
        <tbody id="market-rows">${rows}
        <tr class="empty-row" id="market-empty" hidden><td colspan="11">No tokens match this filter in the snapshot.</td></tr>
        </tbody>
      </table></div>
    </div>
  </section>

  <section aria-label="How it works">
    <div class="sec-head"><h2>How it works</h2><p>One loop, three gates. A human makes the final call.</p></div>
    <div class="steps">
      <div class="step"><span class="n">01 · DISCOVER</span>
        <h3>CoinGecko finds the tail</h3>
        <p>Solana-ecosystem markets, on-chain trending and new DEX pools build a long-tail universe most screeners never surface.</p></div>
      <div class="step"><span class="n">02 · SCORE /10</span>
        <h3>Every point is explained</h3>
        <p>Momentum, liquidity, size, demand breadth, age and data quality — each point names the exact figure behind it.</p></div>
      <div class="step"><span class="n" style="color:var(--red)">03 · VETO</span>
        <h3>Solana is the safety oracle</h3>
        <p>Freeze authority, mint authority, supply cross-check and holder concentration, read directly from mainnet. Dangerous means out — whatever the score.</p></div>
    </div>
  </section>

  <section id="candidates" aria-label="Candidate detail">
    <div class="sec-head"><h2>Scout evidence</h2><p>Score breakdown and on-chain checks, per token.</p></div>
    <div class="cards">${cards}</div>
  </section>

  <section id="methodology" aria-label="Methodology">
    <div class="sec-head"><h2>Methodology</h2><p>The rules are fixed before the run — not fitted to the results.</p></div>
    <div class="rules">
      <div class="rule"><span class="tag" style="color:var(--red)">HARD VETO</span>
        <h3>Rejected regardless of score</h3>
        <p>A live freeze authority, top-10 holders controlling 65% or more of supply, or a mint that does not match the CoinGecko record ends the discussion.</p></div>
      <div class="rule"><span class="tag" style="color:var(--yellow)">WATCH, NOT PASS</span>
        <h3>Unknown is never “safe”</h3>
        <p>When an RPC limit hides holder data, the verdict drops to WATCH and says so. Missing evidence is flagged, never assumed away.</p></div>
      <div class="rule"><span class="tag" style="color:#B7BDC6">TRACEABILITY</span>
        <h3>Every figure has a receipt</h3>
        <p>Each score component cites its input figure, and every API/RPC call is written to an audit log a judge can replay.</p></div>
      <div class="rule"><span class="tag" style="color:var(--green)">GUARDRAILS</span>
        <h3>Read-only by design</h3>
        <p>No wallet, no trading, no custody. Picks land on a paper watchlist with a scoreboard, and 13 unit tests cover the veto logic.</p></div>
    </div>
  </section>

  ${watch ? `<section aria-label="Paper watchlist">
    <div class="sec-head"><h2>Paper watchlist</h2><p>Scoreboard since first sighting. No real funds involved.</p></div>
    <div class="panel"><div class="table-scroll"><table style="min-width:760px">
      <thead><tr><th>Pair</th><th>Verdict</th><th class="r">Score</th><th class="r">First seen</th><th class="r">Latest</th><th class="r">Change</th><th class="r">Seen</th></tr></thead>
      <tbody>${watch}</tbody>
    </table></div></div>
  </section>` : ''}
  `}

  <footer>
    <div class="foot-grid">
      <div><b>Yuerta Long-Tail Scout</b><br>
      Data by Coingecko API · Solana mainnet read-only JSON-RPC (${esc(run.rpcUrl)})</div>
      <div>Snapshot of run ${fmtTime(run.startedAt)} — figures age, re-run the agent for fresh data.<br>
      <a href="https://github.com/wahyunp26-source/yuerta-long-tail-scout">github.com/wahyunp26-source/yuerta-long-tail-scout</a></div>
    </div>
    <p>Research tooling, not financial advice. The agent scouts and vetoes; a human decides.</p>
  </footer>
</div>
<script>
(function(){
  var clock=document.getElementById('clock');
  function tick(){if(clock)clock.textContent=new Date().toISOString().slice(11,19)+' UTC';}
  tick();setInterval(tick,1000);
  var tabs=[].slice.call(document.querySelectorAll('.tab[data-filter]'));
  var rows=[].slice.call(document.querySelectorAll('#market-rows tr[data-verdict]'));
  var empty=document.getElementById('market-empty');
  var search=document.getElementById('market-search');
  var filter='ALL';
  function apply(){
    var q=(search&&search.value||'').trim().toLowerCase(),shown=0;
    rows.forEach(function(r){
      var ok=(filter==='ALL'||r.getAttribute('data-verdict')===filter)
        &&(!q||r.getAttribute('data-search').indexOf(q)>-1);
      r.style.display=ok?'':'none';if(ok)shown++;
    });
    if(empty)empty.hidden=shown>0;
  }
  tabs.forEach(function(t){t.addEventListener('click',function(){
    tabs.forEach(function(x){x.classList.remove('active')});
    t.classList.add('active');filter=t.getAttribute('data-filter');apply();
  })});
  if(search)search.addEventListener('input',apply);
})();
</script>
</body></html>`;
}
