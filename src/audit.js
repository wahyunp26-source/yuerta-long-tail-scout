// Audit log + paper watchlist state. Every decision the agent makes is
// appended as one JSON line with its evidence, so a run can be replayed and
// audited after the fact. Watchlist is paper only — no funds ever move.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

export class AuditLog {
  constructor(path) {
    this.path = path;
    mkdirSync(dirname(path), { recursive: true });
  }
  log(event, data) {
    appendFileSync(this.path, JSON.stringify({ ts: new Date().toISOString(), event, ...data }) + '\n');
  }
}

export function loadState(path) {
  if (!existsSync(path)) return { watchlist: {}, runs: 0 };
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch { return { watchlist: {}, runs: 0 }; }
}

export function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state, null, 2));
}

// Paper-track PASS/WATCH candidates: record first-seen price so later runs
// can report how the scout's picks actually performed (honest scoreboard).
export function updateWatchlist(state, results, now = new Date().toISOString()) {
  for (const r of results) {
    if (r.verification.decision === 'VETO') continue;
    const key = r.candidate.mint || r.candidate.key;
    const prev = state.watchlist[key];
    state.watchlist[key] = {
      symbol: r.candidate.symbol, name: r.candidate.name,
      firstSeenAt: prev?.firstSeenAt ?? now,
      firstPriceUsd: prev?.firstPriceUsd ?? r.candidate.priceUsd,
      lastSeenAt: now, lastPriceUsd: r.candidate.priceUsd,
      lastScore: r.scoring.score, lastDecision: r.verification.decision,
      timesSeen: (prev?.timesSeen ?? 0) + 1,
    };
  }
  return state;
}

export function watchlistPerformance(state) {
  return Object.entries(state.watchlist).map(([key, w]) => ({
    key, ...w,
    changeSinceFirstPct: w.firstPriceUsd > 0 && w.lastPriceUsd != null
      ? ((w.lastPriceUsd - w.firstPriceUsd) / w.firstPriceUsd) * 100 : null,
  })).sort((a, b) => (b.changeSinceFirstPct ?? -1e9) - (a.changeSinceFirstPct ?? -1e9));
}
