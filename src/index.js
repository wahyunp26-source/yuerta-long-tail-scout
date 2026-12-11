#!/usr/bin/env node
// Yuerta Long-Tail Scout — autonomous agent, one run:
//   discover (CoinGecko) → score (explainable) → verify/veto (Solana RPC)
//   → report (CLI + dashboard + audit log + paper watchlist)
// Usage: node src/index.js [scout|watch] [--max N] [--interval-minutes N]
import { writeFileSync, mkdirSync } from 'node:fs';
import { loadEnv, loadConfig } from './config.js';
import { CoinGecko } from './coingecko.js';
import { SolanaRpc, isSolanaAddress } from './solana.js';
import { isLongTailMarket, candidateFromMarket, candidateFromPool, isLongTailPool, mergeCandidates } from './discover.js';
import { scoreCandidate } from './score.js';
import { verifyCandidate } from './verify.js';
import { AuditLog, loadState, saveState, updateWatchlist, watchlistPerformance } from './audit.js';
import { renderCli, renderDashboard } from './report.js';

loadEnv();
const cfg = loadConfig();
const g = cfg.guardrails;
const args = process.argv.slice(2);
const maxArg = args.indexOf('--max');
if (maxArg >= 0) g.maxCandidates = Math.min(25, Math.max(1, parseInt(args[maxArg + 1], 10) || g.maxCandidates));

export async function runScout({ cg, rpc, audit } = {}) {
  cg ??= new CoinGecko(cfg);
  rpc ??= new SolanaRpc(cfg.solanaRpc);
  audit ??= new AuditLog(cfg.paths.auditLog);
  const run = {
    startedAt: new Date().toISOString(), mode: cfg.coingecko.mode, rpcUrl: cfg.solanaRpc,
    results: [], error: null,
    stats: { universe: 0, cap: g.maxCandidates, cgCalls: 0, cacheHits: 0, rpcCalls: 0 },
  };
  if (g.killSwitch) { run.error = 'kill switch SCOUT_KILL=1 is set — agent halted by operator'; return finish(run, cg, rpc, audit); }
  audit.log('run.start', { mode: run.mode, cap: g.maxCandidates });

  try {
    // --- 1. Discover -------------------------------------------------------
    const [markets, trending, trendingPools, newPools] = [
      await cg.marketsPage(1), await cg.trending(), await cg.trendingPools(), await cg.newPools(),
    ];
    for (const r of [markets, trending, trendingPools, newPools]) {
      audit.log('coingecko.fetch', { source: r.source, fetchedAt: new Date(r.fetchedAt).toISOString() });
    }
    const trendingIds = new Set((trending.data.coins || []).map((c) => c.item?.id));
    const fromMarkets = (markets.data || []).filter((c) => isLongTailMarket(c, g))
      .map((c) => candidateFromMarket(c, trendingIds));
    const fromPools = [
      ...(trendingPools.data.data || []).map((p) => candidateFromPool(p, 'trending-pool')),
      ...(newPools.data.data || []).map((p) => candidateFromPool(p, 'new-pool')),
    ].filter((c) => isLongTailPool(c, g));
    const universe = mergeCandidates([...fromMarkets, ...fromPools]);
    run.stats.universe = universe.length;
    audit.log('discover', { markets: fromMarkets.length, pools: fromPools.length, universe: universe.length });

    // --- 2. Score + shortlist (guardrail cap) ------------------------------
    const ranked = universe
      .map((candidate) => ({ candidate, scoring: scoreCandidate(candidate) }))
      .sort((a, b) => b.scoring.score - a.scoring.score);

    // --- 3. Resolve mints, dedupe by mint, verify on-chain -----------------
    // The same token can surface via both lenses (listed coin + its pool);
    // once mints are resolved we keep the higher-scored copy and backfill
    // from the ranked list so the shortlist is always `cap` unique tokens.
    const shortlist = [];
    const seenMints = new Set();
    for (const item of ranked) {
      if (shortlist.length >= g.maxCandidates) break;
      const c = item.candidate;
      if (!c.mint && c.id) {
        try {
          const detail = await cg.coin(c.id);
          audit.log('coingecko.fetch', { source: detail.source, for: c.id });
          const mint = detail.data.platforms?.solana;
          c.mint = isSolanaAddress(mint) ? mint : null;
          if (c.mint) { // re-score: data quality just improved
            item.scoring = scoreCandidate(c);
          }
        } catch (e) {
          audit.log('mint.resolve.failed', { id: c.id, error: e.message });
        }
      }
      if (c.mint && seenMints.has(c.mint)) {
        audit.log('dedupe', { symbol: c.symbol, mint: c.mint, kept: 'higher-scored copy' });
        continue;
      }
      if (c.mint) seenMints.add(c.mint);
      item.verification = await verifyCandidate(c, rpc, g);
      shortlist.push(item);
      audit.log('decision', {
        symbol: c.symbol, id: c.id, mint: c.mint, score: item.scoring.score,
        parts: item.scoring.parts, penalties: item.scoring.penalties,
        decision: item.verification.decision, checks: item.verification.checks,
        evidence: { priceUsd: c.priceUsd, marketCapUsd: c.marketCapUsd, volume24hUsd: c.volume24hUsd, source: c.source },
      });
    }
    // Final order: kept candidates first (by score), vetoes last — visible, not hidden.
    run.results = shortlist.sort((a, b) =>
      (a.verification.decision === 'VETO') - (b.verification.decision === 'VETO') ||
      b.scoring.score - a.scoring.score);
  } catch (e) {
    run.error = e.message;
    audit.log('run.failed', { error: e.message });
  }
  return finish(run, cg, rpc, audit);
}

function finish(run, cg, rpc, audit) {
  run.stats.cgCalls = cg.calls; run.stats.cacheHits = cg.cacheHits; run.stats.rpcCalls = rpc.calls;
  const state = loadState(cfg.paths.stateFile);
  if (!run.error) { state.runs++; updateWatchlist(state, run.results); saveState(cfg.paths.stateFile, state); }
  run.watchlist = watchlistPerformance(state);
  mkdirSync(cfg.paths.outputDir, { recursive: true });
  writeFileSync(cfg.paths.report, JSON.stringify(run, null, 2));
  writeFileSync(cfg.paths.dashboard, renderDashboard(run));
  audit.log('run.finish', { error: run.error, results: run.results.length, stats: run.stats });
  return run;
}

async function main() {
  if (args.includes('watch')) {
    const i = args.indexOf('--interval-minutes');
    const minutes = Math.max(5, parseInt(args[i + 1], 10) || 60);
    console.log(`👁 watch mode: scouting every ${minutes} min (Ctrl+C to stop). Kill switch: SCOUT_KILL=1`);
    for (;;) {
      console.log(renderCli(await runScout()));
      await new Promise((r) => setTimeout(r, minutes * 60_000));
    }
  } else {
    const run = await runScout();
    console.log(renderCli(run));
    console.log(`\n🖥 dashboard: output/dashboard.html · report: output/report.json`);
    if (run.error) process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
