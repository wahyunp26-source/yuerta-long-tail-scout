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

const VERDICT = {
  PASS: { label: 'PASS', cls: 'pass', note: 'Cleared every on-chain check' },
  WATCH: { label: 'WATCH', cls: 'watch', note: 'Kept, with open questions flagged' },
  VETO: { label: 'VETO', cls: 'veto', note: 'Rejected on-chain, regardless of score' },
};

function hueOf(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }

function scoreRing(score, decision) {
  const r = 30, circ = 2 * Math.PI * r, filled = Math.max(0, Math.min(1, score / 10)) * circ;
  const color = decision === 'VETO' ? '#f87171' : decision === 'PASS' ? '#34d399' : '#fbbf24';
  return `<div class="ring" role="img" aria-label="Score ${score} out of 10">
    <svg width="76" height="76" viewBox="0 0 76 76">
      <circle cx="38" cy="38" r="${r}" fill="none" stroke="rgba(148,163,184,.18)" stroke-width="7"/>
      <circle cx="38" cy="38" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"
        stroke-dasharray="${filled.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 38 38)"/>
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

  const rows = results.map((r, i) => {
    const c = r.candidate, v = VERDICT[r.verification.decision] || VERDICT.WATCH;
    const chg = c.change24h == null ? '<span class="muted">n/a</span>'
      : `<span class="${c.change24h >= 0 ? 'up' : 'down'}">${pct(c.change24h)}</span>`;
    return `<tr>
      <td class="rank">${i + 1}</td>
      <td><div class="tok"><span class="avatar" style="--h:${hueOf(c.symbol)}">${esc(String(c.symbol || '?').slice(0, 1))}</span>
        <span><b>${esc(c.symbol)}</b><small>${esc(c.name)}</small></span></div></td>
      <td class="num">${usd(c.priceUsd)}</td>
      <td class="num">${usd(c.marketCapUsd)}</td>
      <td class="num">${usd(c.volume24hUsd)}</td>
      <td class="num">${chg}</td>
      <td class="num"><b>${r.scoring.score}</b><span class="muted">/10</span></td>
      <td><span class="pill ${v.cls}">${v.label}</span></td>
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
    return `<article class="card ${v.cls}" id="candidate-${i + 1}">
      <header>
        <div class="tok big">
          <span class="avatar lg" style="--h:${hueOf(c.symbol)}">${esc(String(c.symbol || '?').slice(0, 1))}</span>
          <span>
            <h3><span class="rank">#${i + 1}</span> ${esc(c.symbol)}</h3>
            <small>${esc(c.name)} · via ${esc(c.source)}${c.rank ? ` · CoinGecko rank #${c.rank}` : ''}</small>
          </span>
        </div>
        <div class="card-head-right">
          <span class="pill ${v.cls}">${v.label}</span>
          ${scoreRing(r.scoring.score, d)}
        </div>
      </header>
      <div class="metrics">
        <div><small>Price</small><b class="num">${usd(c.priceUsd)}</b></div>
        <div><small>Market cap</small><b class="num">${usd(c.marketCapUsd)}</b></div>
        <div><small>Volume 24h</small><b class="num">${usd(c.volume24hUsd)}</b></div>
        <div><small>Change 24h</small><b class="num ${c.change24h == null ? '' : c.change24h >= 0 ? 'up' : 'down'}">${pct(c.change24h)}</b></div>
      </div>
      ${c.sparkline?.length ? `<div class="spark">${sparkSvg(c.sparkline, 520, 56)}</div>` : ''}
      <h4>Score breakdown <span>every point names its figure</span></h4>
      <div class="parts">${r.scoring.parts.map(bar).join('')}</div>
      ${r.scoring.penalties.map((p) => `<p class="penalty">Penalty · ${esc(p.label)} ${p.points} — ${esc(p.reason)}</p>`).join('')}
      <h4>Solana on-chain verification <span>${v.note}</span></h4>
      <ul class="checks">${checks}</ul>
      ${c.mint ? `<p class="mint">Mint <code title="${esc(c.mint)}">${esc(mintShort)}</code></p>` : ''}
    </article>`;
  }).join('\n');

  const watch = (run.watchlist || []).slice(0, 10).map((w) => {
    const v = VERDICT[w.lastDecision] || VERDICT.WATCH;
    return `<tr><td><b>${esc(w.symbol)}</b></td><td><span class="pill ${v.cls}">${v.label}</span></td>
      <td class="num">${w.lastScore}/10</td><td class="num">${usd(w.firstPriceUsd)}</td>
      <td class="num">${usd(w.lastPriceUsd)}</td>
      <td class="num ${w.changeSinceFirstPct >= 0 ? 'up' : 'down'}">${pct(w.changeSinceFirstPct)}</td>
      <td class="num">${w.timesSeen}</td></tr>`;
  }).join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Yuerta Long-Tail Scout — Solana long-tail research agent</title>
<meta name="description" content="Autonomous agent that discovers long-tail Solana tokens with CoinGecko data, scores them explainably, then vetoes the dangerous ones on-chain. Read-only: no wallet, no trading, no custody.">
<style>
:root{
  color-scheme:dark;
  --bg:#070b14; --panel:#0d1424; --panel2:#101a30; --line:rgba(148,163,184,.16);
  --txt:#eef2fb; --mut:#94a3c4; --mut2:#64748f;
  --mint:#14f195; --violet:#9945ff; --cyan:#38bdf8;
  --green:#34d399; --amber:#fbbf24; --red:#f87171;
  --radius:18px;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;color:var(--txt);background:var(--bg);
  font:16px/1.6 "Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  -webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;
  background:
    radial-gradient(900px 480px at 15% -10%,rgba(20,241,149,.13),transparent 60%),
    radial-gradient(900px 520px at 90% -10%,rgba(153,69,255,.16),transparent 60%),
    linear-gradient(rgba(148,163,184,.045) 1px,transparent 1px),
    linear-gradient(90deg,rgba(148,163,184,.045) 1px,transparent 1px);
  background-size:auto,auto,56px 56px,56px 56px}
a{color:var(--cyan);text-decoration:none}a:hover{text-decoration:underline}
.num{font-variant-numeric:tabular-nums;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace}
.muted{color:var(--mut2)} .up{color:var(--green)} .down{color:var(--red)}
.wrap{position:relative;z-index:1;max-width:1180px;margin:0 auto;padding:0 22px 72px}

/* ── top bar ─────────────────────────────── */
.topbar{position:sticky;top:0;z-index:10;backdrop-filter:blur(14px);
  background:rgba(7,11,20,.78);border-bottom:1px solid var(--line)}
.topbar-in{max-width:1180px;margin:0 auto;padding:14px 22px;display:flex;align-items:center;gap:16px}
.brand{display:flex;align-items:center;gap:12px;color:var(--txt)}
.brand:hover{text-decoration:none}
.logo{width:42px;height:42px;border-radius:12px;flex:none;display:grid;place-items:center;
  background:linear-gradient(135deg,var(--mint),var(--violet));
  box-shadow:0 6px 22px rgba(20,241,149,.28)}
.brand b{font-size:17px;letter-spacing:-.01em;display:block;line-height:1.2}
.brand small{color:var(--mut);font-size:12.5px;display:block}
nav{margin-left:auto;display:flex;align-items:center;gap:26px;font-size:14.5px}
nav a{color:var(--mut);font-weight:550}nav a:hover{color:var(--txt);text-decoration:none}
.btn{display:inline-flex;align-items:center;gap:8px;padding:9px 16px;border-radius:11px;
  border:1px solid var(--line);background:var(--panel2);color:var(--txt)!important;font-weight:600}
.btn:hover{border-color:rgba(20,241,149,.5);text-decoration:none}
@media(max-width:760px){nav a:not(.btn){display:none}}

/* ── hero ────────────────────────────────── */
.hero{padding:64px 0 8px;max-width:820px}
.eyebrow{display:inline-flex;align-items:center;gap:9px;font-size:12.5px;font-weight:700;
  letter-spacing:.14em;color:var(--mint);text-transform:uppercase}
.eyebrow::before{content:"";width:26px;height:2px;background:linear-gradient(90deg,var(--mint),var(--violet));border-radius:2px}
h1{font-size:clamp(38px,6vw,60px);line-height:1.05;letter-spacing:-.025em;margin:18px 0 16px;font-weight:800}
h1 .grad{background:linear-gradient(92deg,var(--mint),var(--cyan) 55%,var(--violet));
  -webkit-background-clip:text;background-clip:text;color:transparent}
.lede{font-size:18.5px;color:var(--mut);margin:0;max-width:700px}
.lede b{color:var(--txt);font-weight:650}

/* ── stat cards ──────────────────────────── */
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:38px 0 14px}
.stat{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);
  border-radius:var(--radius);padding:20px 22px}
.stat small{display:block;color:var(--mut);font-size:12.5px;font-weight:650;letter-spacing:.09em;text-transform:uppercase}
.stat b{display:block;font-size:32px;letter-spacing:-.02em;margin:6px 0 2px;font-weight:800}
.stat span{color:var(--mut);font-size:13.5px}
@media(max-width:900px){.stats{grid-template-columns:repeat(2,1fr)}}
.snapshot{display:flex;flex-wrap:wrap;gap:8px 22px;color:var(--mut);font-size:13.5px;margin:6px 2px 0}
.snapshot b{color:var(--txt);font-weight:600}

/* ── trust strip ─────────────────────────── */
.trust{display:flex;flex-wrap:wrap;gap:10px;margin:26px 0 0}
.trust span{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;
  border:1px solid var(--line);background:rgba(13,20,36,.7);font-size:13.5px;font-weight:600;color:#cbd5f5}
.trust i{color:var(--mint);font-style:normal;font-weight:800}

/* ── sections ────────────────────────────── */
section{margin-top:64px}
.sec-head{display:flex;align-items:baseline;gap:14px;margin-bottom:20px;flex-wrap:wrap}
.sec-head h2{font-size:27px;letter-spacing:-.02em;margin:0;font-weight:780}
.sec-head p{color:var(--mut);margin:0;font-size:15px}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.step{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:24px;position:relative;overflow:hidden}
.step::before{content:"";position:absolute;inset:0 0 auto;height:3px;background:var(--accent,var(--mint))}
.step .n{font-size:13px;font-weight:800;letter-spacing:.12em;color:var(--accent,var(--mint))}
.step h3{margin:10px 0 8px;font-size:19px;letter-spacing:-.01em}
.step p{margin:0;color:var(--mut);font-size:14.5px}
@media(max-width:900px){.steps{grid-template-columns:1fr}}

/* ── table ───────────────────────────────── */
.table-card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);overflow-x:auto}
table{border-collapse:collapse;width:100%;min-width:760px}
th{text-align:left;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--mut2);
  padding:16px 18px 12px;border-bottom:1px solid var(--line);font-weight:700}
td{padding:14px 18px;border-bottom:1px solid rgba(148,163,184,.09);font-size:15px;vertical-align:middle}
tbody tr:last-child td{border-bottom:none}
tbody tr{transition:background .15s}tbody tr:hover{background:rgba(56,189,248,.045)}
.rank{color:var(--mut2);font-weight:700}
.tok{display:flex;align-items:center;gap:12px}
.tok small{display:block;color:var(--mut2);font-size:12.5px}
.avatar{width:36px;height:36px;border-radius:50%;flex:none;display:grid;place-items:center;
  font-weight:800;font-size:15px;color:#0b1020;
  background:linear-gradient(135deg,hsl(var(--h) 85% 72%),hsl(calc(var(--h) + 70) 85% 62%))}
.avatar.lg{width:48px;height:48px;font-size:19px}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;
  font-size:12px;font-weight:800;letter-spacing:.08em;border:1px solid}
.pill::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.pill.pass{color:var(--green);border-color:rgba(52,211,153,.45);background:rgba(52,211,153,.1)}
.pill.watch{color:var(--amber);border-color:rgba(251,191,36,.45);background:rgba(251,191,36,.1)}
.pill.veto{color:var(--red);border-color:rgba(248,113,113,.5);background:rgba(248,113,113,.1)}

/* ── candidate cards ─────────────────────── */
.cards{display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media(max-width:980px){.cards{grid-template-columns:1fr}}
.card{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);
  border-radius:20px;padding:24px;position:relative;overflow:hidden}
.card::before{content:"";position:absolute;inset:0 0 auto;height:3px}
.card.pass::before{background:var(--green)} .card.watch::before{background:var(--amber)} .card.veto::before{background:var(--red)}
.card header{display:flex;justify-content:space-between;align-items:flex-start;gap:14px}
.card h3{margin:0;font-size:21px;letter-spacing:-.01em}
.card h3 .rank{font-size:15px}
.tok.big small{color:var(--mut);font-size:13px}
.card-head-right{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.ring{position:relative;width:76px;height:76px;flex:none}
.ring-num{position:absolute;inset:0;display:grid;place-content:center;text-align:center;
  font-size:21px;font-weight:800;letter-spacing:-.02em;line-height:1}
.ring-num small{font-size:11px;color:var(--mut2);font-weight:600}
.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:20px 0 4px;
  background:rgba(7,11,20,.45);border:1px solid rgba(148,163,184,.1);border-radius:14px;padding:14px 16px}
.metrics small{display:block;color:var(--mut2);font-size:11.5px;font-weight:650;letter-spacing:.07em;text-transform:uppercase}
.metrics b{font-size:16.5px}
.spark{margin:12px 0 0}.spark svg{width:100%;height:56px}
.card h4{margin:22px 0 10px;font-size:13px;letter-spacing:.09em;text-transform:uppercase;color:var(--mut)}
.card h4 span{text-transform:none;letter-spacing:0;color:var(--mut2);font-weight:500;margin-left:6px}
.part{display:grid;grid-template-columns:82px 1fr 68px;gap:6px 12px;align-items:center;padding:5px 0}
.part>b{font-size:14.5px;text-align:right}
.part-label{font-weight:620;font-size:14px;text-transform:capitalize}
.part small{grid-column:2/4;color:var(--mut2);font-size:12.5px;margin-top:-4px}
.bar{background:rgba(148,163,184,.14);border-radius:999px;height:8px;overflow:hidden}
.bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--mint),var(--cyan) 60%,var(--violet))}
.penalty{color:#fca5a5;font-size:13.5px;margin:8px 0 0}
.checks{list-style:none;padding:0;margin:0;display:grid;gap:8px}
.check{display:flex;gap:11px;align-items:flex-start;background:rgba(7,11,20,.4);
  border:1px solid rgba(148,163,184,.1);border-radius:12px;padding:10px 13px;font-size:14px}
.check small{display:block;color:var(--mut);font-size:13px}
.check-icon{width:22px;height:22px;border-radius:50%;flex:none;display:grid;place-items:center;
  font-size:12px;font-weight:800;margin-top:1px}
.check.pass .check-icon{background:rgba(52,211,153,.16);color:var(--green)}
.check.warn .check-icon{background:rgba(251,191,36,.16);color:var(--amber)}
.check.fail .check-icon{background:rgba(248,113,113,.16);color:var(--red)}
.check.unknown .check-icon{background:rgba(148,163,184,.16);color:var(--mut)}
.mint{color:var(--mut2);font-size:13px;margin:16px 0 0}
.mint code{color:var(--cyan);font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px}

/* ── methodology ─────────────────────────── */
.rules{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}
@media(max-width:900px){.rules{grid-template-columns:1fr}}
.rule{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:22px 24px}
.rule h3{margin:0 0 8px;font-size:17px}
.rule p{margin:0;color:var(--mut);font-size:14.5px}
.rule .tag{font-size:12px;font-weight:800;letter-spacing:.1em}
.error{background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.45);
  border-radius:var(--radius);padding:22px 24px;margin-top:38px}

/* ── footer ──────────────────────────────── */
footer{margin-top:72px;border-top:1px solid var(--line);padding-top:28px;color:var(--mut);font-size:14px}
.foot-grid{display:flex;flex-wrap:wrap;gap:18px 48px;justify-content:space-between}
footer b{color:var(--txt)}
</style></head>
<body>
<header class="topbar"><div class="topbar-in">
  <a class="brand" href="#top" aria-label="Yuerta Long-Tail Scout home">
    <span class="logo" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#07130c" stroke-width="2.4" stroke-linecap="round">
        <circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/><path d="M8.2 11h5.6M11 8.2v5.6"/>
      </svg>
    </span>
    <span><b>Yuerta Long-Tail Scout</b><small>Autonomous research agent · Solana</small></span>
  </a>
  <nav>
    <a href="#shortlist">Shortlist</a>
    <a href="#candidates">Candidates</a>
    <a href="#methodology">Methodology</a>
    <a class="btn" href="https://github.com/wahyunp26-source/yuerta-long-tail-scout">GitHub ↗</a>
  </nav>
</div></header>

<div class="wrap" id="top">
  <div class="hero">
    <span class="eyebrow">CoinGecko discovery · Solana on-chain veto</span>
    <h1>Discover the long tail.<br><span class="grad">Veto the rugs.</span></h1>
    <p class="lede">An autonomous agent that scans long-tail Solana tokens with <b>CoinGecko data</b>,
    scores every candidate out of 10 with named reasons, then checks the shortlist <b>on Solana itself</b> —
    and vetoes anything whose issuer can still freeze, inflate, or dump on holders.</p>
  </div>

  ${run.error ? `<div class="error"><b>Run failed:</b> ${esc(run.error)}<br>No sample data is shown in place of a failed live run.</div>` : `
  <div class="stats">
    <div class="stat"><small>Candidates scanned</small><b class="num">${stats.universe ?? 'n/a'}</b><span>long-tail universe, one run</span></div>
    <div class="stat"><small>Shortlisted</small><b class="num">${results.length}</b><span>after scoring + on-chain checks</span></div>
    <div class="stat"><small>Score range</small><b class="num">${scoreRange}</b><span>explainable score, out of 10</span></div>
    <div class="stat"><small>Verdicts</small><b class="num">${counts.PASS} · ${counts.WATCH} · ${counts.VETO}</b><span>pass · watch · veto</span></div>
  </div>
  <p class="snapshot">
    <span>Snapshot <b>${fmtTime(run.startedAt)}</b></span>
    <span>CoinGecko mode <b>${esc(run.mode)}</b></span>
    <span>API calls <b class="num">${stats.cgCalls ?? 'n/a'}</b> (${stats.cacheHits ?? 0} cached)</span>
    <span>Solana RPC calls <b class="num">${stats.rpcCalls ?? 'n/a'}</b></span>
  </p>
  <div class="trust">
    <span><i>✓</i> Read-only agent</span>
    <span><i>✓</i> No wallet</span>
    <span><i>✓</i> No trading</span>
    <span><i>✓</i> No custody</span>
    <span><i>✓</i> Every decision audit-logged</span>
  </div>

  <section aria-label="How it works">
    <div class="sec-head"><h2>How it works</h2><p>One loop, three gates. A human makes the final call.</p></div>
    <div class="steps">
      <div class="step" style="--accent:var(--mint)"><span class="n">01 · DISCOVER</span>
        <h3>CoinGecko finds the tail</h3>
        <p>Solana-ecosystem markets, on-chain trending and new DEX pools build a long-tail universe most screeners never surface.</p></div>
      <div class="step" style="--accent:var(--cyan)"><span class="n">02 · SCORE /10</span>
        <h3>Every point is explained</h3>
        <p>Momentum, liquidity, size, demand breadth, age and data quality — each point names the exact figure behind it.</p></div>
      <div class="step" style="--accent:var(--red)"><span class="n">03 · VETO</span>
        <h3>Solana is the safety oracle</h3>
        <p>Freeze authority, mint authority, supply cross-check and holder concentration, read directly from mainnet. Dangerous means out — whatever the score.</p></div>
    </div>
  </section>

  <section id="shortlist" aria-label="Shortlist">
    <div class="sec-head"><h2>Shortlist</h2><p>${results.length} survivors from ${stats.universe ?? '—'} candidates, ranked by score.</p></div>
    <div class="table-card"><table>
      <thead><tr><th>#</th><th>Token</th><th>Price</th><th>Market cap</th><th>Volume 24h</th><th>24h</th><th>Score</th><th>Verdict</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
  </section>

  <section id="candidates" aria-label="Candidate detail">
    <div class="sec-head"><h2>Candidate evidence</h2><p>Score breakdown and on-chain checks, per token.</p></div>
    <div class="cards">${cards}</div>
  </section>

  <section id="methodology" aria-label="Methodology">
    <div class="sec-head"><h2>Methodology</h2><p>The rules are fixed before the run — not fitted to the results.</p></div>
    <div class="rules">
      <div class="rule"><span class="tag" style="color:var(--red)">HARD VETO</span>
        <h3>Rejected regardless of score</h3>
        <p>A live freeze authority, top-10 holders controlling 65% or more of supply, or a mint that does not match the CoinGecko record ends the discussion.</p></div>
      <div class="rule"><span class="tag" style="color:var(--amber)">WATCH, NOT PASS</span>
        <h3>Unknown is never “safe”</h3>
        <p>When an RPC limit hides holder data, the verdict drops to WATCH and says so. Missing evidence is flagged, never assumed away.</p></div>
      <div class="rule"><span class="tag" style="color:var(--cyan)">TRACEABILITY</span>
        <h3>Every figure has a receipt</h3>
        <p>Each score component cites its input figure, and every API/RPC call is written to an audit log a judge can replay.</p></div>
      <div class="rule"><span class="tag" style="color:var(--mint)">GUARDRAILS</span>
        <h3>Read-only by design</h3>
        <p>No wallet, no trading, no custody. Picks land on a paper watchlist with a scoreboard, and 13 unit tests cover the veto logic.</p></div>
    </div>
  </section>

  ${watch ? `<section aria-label="Paper watchlist">
    <div class="sec-head"><h2>Paper watchlist</h2><p>Scoreboard since first sighting. No real funds involved.</p></div>
    <div class="table-card"><table>
      <thead><tr><th>Token</th><th>Verdict</th><th>Score</th><th>First seen</th><th>Latest</th><th>Change</th><th>Seen</th></tr></thead>
      <tbody>${watch}</tbody>
    </table></div>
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
</body></html>`;
}
