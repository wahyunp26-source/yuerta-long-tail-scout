// Config + guardrails. Least-privilege by design: this agent can only READ
// public market data and public Solana chain state. There is no wallet, no
// signing code, and no trading path anywhere in this codebase.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (zero-dependency). Real environment variables win.
export function loadEnv(path = join(ROOT, '.env')) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

export function loadConfig(env = process.env) {
  const demoKey = env.COINGECKO_API_KEY || '';
  const proKey = env.COINGECKO_PRO_API_KEY || '';
  return {
    // Keyless public API works with no signup (~5 calls/min). A free Demo key
    // raises that to 100/min; a Pro/Analyst key switches host + header.
    coingecko: {
      base: proKey ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3',
      headers: proKey ? { 'x-cg-pro-api-key': proKey } : demoKey ? { 'x-cg-demo-api-key': demoKey } : {},
      mode: proKey ? 'pro' : demoKey ? 'demo' : 'keyless',
      // Stay polite under the keyless budget; keys allow a faster cadence.
      minIntervalMs: proKey || demoKey ? 700 : 13_000,
      cacheTtlMs: 5 * 60_000,
    },
    solanaRpc: env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
    guardrails: {
      killSwitch: env.SCOUT_KILL === '1',
      maxCandidates: clampInt(env.SCOUT_MAX_CANDIDATES, 8, 1, 25),
      maxCgCallsPerRun: clampInt(env.SCOUT_MAX_CG_CALLS, 14, 1, 100),
      // Long-tail band: outside the majors, small-to-mid market cap.
      minMarketCapUsd: 100_000,
      maxMarketCapUsd: 75_000_000,
      minRank: 100, // rank must be worse (higher number) than this, or unranked
      minVolumeToMcap: 0.02,
      // On-chain veto thresholds (see verify.js).
      vetoFreezeAuthority: true,
      vetoTop10Concentration: 0.65,
      warnTop10Concentration: 0.40,
    },
    paths: {
      cacheDir: join(ROOT, '.cache'),
      outputDir: join(ROOT, 'output'),
      auditLog: join(ROOT, 'output', 'audit.jsonl'),
      stateFile: join(ROOT, 'output', 'state.json'),
      dashboard: join(ROOT, 'output', 'dashboard.html'),
      report: join(ROOT, 'output', 'report.json'),
    },
  };
}

function clampInt(v, dflt, lo, hi) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

// Denylist: known stablecoins / wrapped majors that pollute the
// "solana-ecosystem" category but are not long-tail discoveries.
export const DENYLIST_IDS = new Set([
  'tether', 'usd-coin', 'dai', 'first-digital-usd', 'paypal-usd', 'usdd',
  'wrapped-bitcoin', 'wrapped-solana', 'solana', 'staked-sol', 'jito-staked-sol',
  'marinade-staked-sol', 'binance-peg-weth', 'weth', 'wrapped-ether',
  'coinbase-wrapped-btc', 'tbtc', 'ethena-usde', 'usds', 'sky-dollar',
]);
