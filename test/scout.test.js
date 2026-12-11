import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLongTailMarket, candidateFromPool, isLongTailPool, mergeCandidates } from '../src/discover.js';
import { scoreCandidate, sparklineUpRatio } from '../src/score.js';
import { parseMintAccount, topHolderConcentration, TOKEN_PROGRAM } from '../src/solana.js';
import { verifyCandidate } from '../src/verify.js';
import { loadConfig } from '../src/config.js';

const g = loadConfig({}).guardrails;
const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

test('long-tail filter keeps small active coins, rejects majors/stablecoins/illiquid', () => {
  const base = { id: 'x', market_cap: 5e6, total_volume: 5e5, market_cap_rank: 800, current_price: 0.5, price_change_percentage_7d_in_currency: 12 };
  assert.equal(isLongTailMarket(base, g), true);
  assert.equal(isLongTailMarket({ ...base, market_cap_rank: 3 }, g), false);          // major
  assert.equal(isLongTailMarket({ ...base, market_cap: 5e9 }, g), false);             // too big
  assert.equal(isLongTailMarket({ ...base, total_volume: 100 }, g), false);           // illiquid
  assert.equal(isLongTailMarket({ ...base, id: 'tether' }, g), false);                // denylist
  assert.equal(isLongTailMarket({ ...base, current_price: 1.0, price_change_percentage_7d_in_currency: 0.1 }, g), false); // stable smell
  assert.equal(isLongTailMarket({ ...base, market_cap_rank: null }, g), true);        // unranked = long tail
});

test('pool parser extracts mint, reserve, breadth from CoinGecko onchain shape', () => {
  const c = candidateFromPool({
    attributes: {
      name: 'TWO / SOL', address: 'PoolAddr', base_token_price_usd: '0.0017',
      market_cap_usd: '1685901', fdv_usd: '1685894', reserve_in_usd: '250000',
      volume_usd: { h24: '900000' }, price_change_percentage: { h1: '-2.3', h24: '214.7' },
      pool_created_at: '2026-12-09T12:10:13Z',
      transactions: { h24: { buys: 26180, sells: 21782, buyers: 9000, sellers: 7000 } },
    },
    relationships: { base_token: { data: { id: `solana_${MINT}` } }, dex: { data: { id: 'raydium' } } },
  }, 'trending-pool');
  assert.equal(c.mint, MINT);
  assert.equal(c.symbol, 'TWO');
  assert.equal(c.pool.reserveUsd, 250000);
  assert.equal(isLongTailPool(c, g), true);
  assert.equal(isLongTailPool({ ...c, pool: { ...c.pool, reserveUsd: 500 } }, g), false); // no exit liquidity
});

test('merge dedupes the same token found by both lenses', () => {
  const a = { key: 'cg:bonk', id: 'bonk', mint: MINT, source: 'markets', pool: null, trending: false };
  const b = { key: `mint:${MINT}`, id: null, mint: MINT, source: 'trending-pool', pool: { reserveUsd: 1 }, trending: true };
  const merged = mergeCandidates([a, b]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'bonk');
  assert.ok(merged[0].pool);
  assert.equal(merged[0].trending, true);
});

test('scoring is explainable, bounded, and penalizes vertical pumps', () => {
  const healthy = scoreCandidate({
    change7d: 35, change24h: 8, sparkline: Array.from({ length: 50 }, (_, i) => 1 + i * 0.01),
    marketCapUsd: 5e6, volume24hUsd: 1.5e6, rank: 900, mint: MINT, id: 'x',
    pool: { reserveUsd: 400_000, buyers24h: 900, sellers24h: 600, createdAt: new Date(Date.now() - 40 * 864e5).toISOString() },
    trending: true,
  });
  assert.ok(healthy.score > 7 && healthy.score <= 10, `score ${healthy.score}`);
  assert.equal(healthy.parts.length, 6);
  assert.ok(healthy.parts.every((p) => p.reason.length > 5 && p.points <= p.max));

  const pumped = scoreCandidate({
    change7d: 900, change24h: 650, sparkline: [], marketCapUsd: 5e6,
    volume24hUsd: 4e7, rank: null, mint: MINT, id: null, pool: null, trending: false,
  });
  assert.ok(pumped.penalties.length >= 2);
  assert.ok(pumped.score < healthy.score);
  assert.equal(sparklineUpRatio([1, 2, 3, 4, 5, 6, 7, 8, 9]), 1);
  assert.equal(sparklineUpRatio([1, 2]), null);
});

test('mint parser accepts real mints, rejects non-mint accounts', () => {
  const ok = parseMintAccount({ value: { owner: TOKEN_PROGRAM, data: { parsed: { type: 'mint', info: { decimals: 5, supply: '1000', mintAuthority: null, freezeAuthority: null, isInitialized: true } } } } });
  assert.equal(ok.decimals, 5);
  assert.equal(ok.freezeAuthority, null);
  assert.equal(parseMintAccount({ value: null }), null);
  assert.equal(parseMintAccount({ value: { owner: TOKEN_PROGRAM, data: { parsed: { type: 'account', info: {} } } } }), null);
  assert.equal(parseMintAccount({ value: { owner: 'SomeOtherProgram1111111111111111111111111', data: { parsed: { type: 'mint', info: {} } } } }), null);
});

test('holder concentration math', () => {
  const largest = { value: Array.from({ length: 20 }, () => ({ uiAmount: 10 })) };
  assert.equal(topHolderConcentration(largest, 1000, 10), 0.1);
  assert.equal(topHolderConcentration({ value: [] }, 1000), null);
  assert.equal(topHolderConcentration(largest, 0), null);
});

// Fake RPC: proves the veto logic without touching the network.
const fakeRpc = ({ freeze = null, mintAuth = null, top10Share = 0.2, isMint = true } = {}) => ({
  async getAccountInfo() {
    if (!isMint) return { value: null };
    return { value: { owner: TOKEN_PROGRAM, data: { parsed: { type: 'mint', info: { decimals: 6, supply: '1000000000000', mintAuthority: mintAuth, freezeAuthority: freeze, isInitialized: true } } } } };
  },
  async getTokenSupply() { return { value: { uiAmount: 1_000_000 } }; },
  async getTokenLargestAccounts() {
    return { value: Array.from({ length: 10 }, () => ({ uiAmount: (top10Share * 1_000_000) / 10 })) };
  },
});
const cand = { mint: MINT, circulatingSupply: 900_000 };

test('verifier: clean token PASSes', async () => {
  const v = await verifyCandidate(cand, fakeRpc(), g);
  assert.equal(v.decision, 'PASS');
});

test('verifier: live freeze authority is a hard VETO', async () => {
  const v = await verifyCandidate(cand, fakeRpc({ freeze: MINT }), g);
  assert.equal(v.decision, 'VETO');
  assert.ok(v.checks.some((c) => c.label === 'freeze authority' && c.status === 'fail'));
});

test('verifier: concentrated supply VETOes, live mint authority warns', async () => {
  assert.equal((await verifyCandidate(cand, fakeRpc({ top10Share: 0.8 }), g)).decision, 'VETO');
  assert.equal((await verifyCandidate(cand, fakeRpc({ mintAuth: MINT }), g)).decision, 'WATCH');
});

test('verifier: non-mint address and missing mint are rejected, never assumed safe', async () => {
  assert.equal((await verifyCandidate(cand, fakeRpc({ isMint: false }), g)).decision, 'VETO');
  assert.equal((await verifyCandidate({ mint: null }, fakeRpc(), g)).decision, 'VETO');
  const down = { async getAccountInfo() { throw new Error('RPC down'); } };
  const v = await verifyCandidate(cand, down, g);
  assert.equal(v.decision, 'WATCH'); // unknown != safe, and != fabricated pass
  assert.ok(v.checks.some((c) => c.status === 'unknown'));
});

test('config: keyless by default, guardrails clamp, kill switch', () => {
  const c = loadConfig({});
  assert.equal(c.coingecko.mode, 'keyless');
  assert.deepEqual(c.coingecko.headers, {});
  assert.equal(loadConfig({ COINGECKO_API_KEY: 'x' }).coingecko.mode, 'demo');
  assert.equal(loadConfig({ COINGECKO_PRO_API_KEY: 'x' }).coingecko.mode, 'pro');
  assert.equal(loadConfig({ SCOUT_MAX_CANDIDATES: '999' }).guardrails.maxCandidates, 25);
  assert.equal(loadConfig({ SCOUT_KILL: '1' }).guardrails.killSwitch, true);
});

import { sparklineChangePct } from '../src/discover.js';
test('sparkline-derived 7d change fills null API field', () => {
  assert.equal(sparklineChangePct([1, 1.5]), 50);
  assert.equal(sparklineChangePct([]), null);
  assert.equal(sparklineChangePct(null), null);
});

test('bot-activity smell and momentum taper', () => {
  const botty = scoreCandidate({
    change24h: 36, change7d: null, sparkline: [], marketCapUsd: 5e5, volume24hUsd: 78_600,
    rank: null, mint: MINT, id: null, trending: false,
    pool: { reserveUsd: 46_000, buys24h: 34_308, sells24h: 33_137, buyers24h: 34_308, sellers24h: 33_137, createdAt: new Date(Date.now() - 9 * 864e5).toISOString() },
  });
  assert.ok(botty.penalties.some((p) => p.label === 'bot-activity smell'));
  const sane = scoreCandidate({ change24h: 50, change7d: null, sparkline: [], marketCapUsd: 5e6, volume24hUsd: 1e6, rank: null, mint: MINT, id: null, pool: null, trending: false });
  const vertical = scoreCandidate({ change24h: 600, change7d: null, sparkline: [], marketCapUsd: 5e6, volume24hUsd: 1e6, rank: null, mint: MINT, id: null, pool: null, trending: false });
  assert.ok(vertical.parts[0].points < sane.parts[0].points, 'vertical pump must not outscore sane trend on momentum');
});
