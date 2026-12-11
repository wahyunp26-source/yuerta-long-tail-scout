// CoinGecko client: throttled, cached, retrying, and budgeted.
// Every response is traceable: callers record the endpoint + fetch time in
// the audit log, so each number in a report can be traced to its source call.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CoinGecko {
  constructor(cfg, fetchFn = fetch) {
    this.cfg = cfg.coingecko;
    this.cacheDir = cfg.paths.cacheDir;
    this.maxCalls = cfg.guardrails.maxCgCallsPerRun;
    this.fetchFn = fetchFn;
    this.calls = 0;
    this.cacheHits = 0;
    this.lastCallAt = 0;
    mkdirSync(this.cacheDir, { recursive: true });
  }

  cachePath(path) {
    return join(this.cacheDir, createHash('sha1').update(path).digest('hex') + '.json');
  }

  async get(path, { ttlMs = this.cfg.cacheTtlMs } = {}) {
    const file = this.cachePath(path);
    if (existsSync(file)) {
      try {
        const hit = JSON.parse(readFileSync(file, 'utf8'));
        if (Date.now() - hit.fetchedAt < ttlMs) {
          this.cacheHits++;
          return { data: hit.data, source: `cache:${path}`, fetchedAt: hit.fetchedAt };
        }
      } catch { /* corrupt cache -> refetch */ }
    }
    if (this.calls >= this.maxCalls) {
      throw new Error(`CoinGecko call budget exhausted (${this.maxCalls}/run guardrail) at ${path}`);
    }
    // Respect the rate budget of the active tier (keyless ≈ 5/min).
    const wait = this.lastCallAt + this.cfg.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);

    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      this.calls++;
      this.lastCallAt = Date.now();
      try {
        const res = await this.fetchFn(this.cfg.base + path, {
          headers: { accept: 'application/json', ...this.cfg.headers },
          signal: AbortSignal.timeout(20_000),
        });
        if (res.status === 429) { // rate limited: back off, never hammer
          lastErr = new Error(`CoinGecko 429 rate limit on ${path}`);
          await sleep(15_000 * (attempt + 1));
          continue;
        }
        if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status} on ${path}`);
        const data = await res.json();
        const fetchedAt = Date.now();
        writeFileSync(file, JSON.stringify({ fetchedAt, path, data }));
        return { data, source: `live:${path}`, fetchedAt };
      } catch (e) {
        lastErr = e;
        if (attempt < 2) await sleep(2_000 * (attempt + 1));
      }
    }
    throw lastErr;
  }

  // --- Endpoints used by the scout -------------------------------------------
  // Long-tail universe: Solana-ecosystem coins by volume, with sparklines.
  marketsPage(page = 1) {
    return this.get(`/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=250&page=${page}&sparkline=true&price_change_percentage=1h,24h,7d`);
  }
  trending() { return this.get('/search/trending'); }
  // On-chain DEX pools on Solana (GeckoTerminal data via CoinGecko API).
  trendingPools() { return this.get('/onchain/networks/solana/trending_pools?page=1'); }
  newPools() { return this.get('/onchain/networks/solana/new_pools?page=1'); }
  // Coin detail: resolves the Solana mint address (platforms.solana).
  coin(id) {
    return this.get(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`, { ttlMs: 24 * 3600_000 });
  }
}
