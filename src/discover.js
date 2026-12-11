// Discovery: build the long-tail candidate universe from CoinGecko data.
// Two independent lenses, merged by mint/id:
//  A) /coins/markets?category=solana-ecosystem — listed long-tail coins
//  B) /onchain/networks/solana/{trending,new}_pools — live DEX pool activity
//     (this lens carries the mint address directly, no extra call needed)
import { DENYLIST_IDS } from './config.js';
import { isSolanaAddress } from './solana.js';

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export function isLongTailMarket(coin, g) {
  if (!coin || DENYLIST_IDS.has(coin.id)) return false;
  const mcap = coin.market_cap, vol = coin.total_volume;
  if (!(mcap >= g.minMarketCapUsd && mcap <= g.maxMarketCapUsd)) return false;
  if (coin.market_cap_rank !== null && coin.market_cap_rank <= g.minRank) return false;
  if (!(vol > 0) || vol / mcap < g.minVolumeToMcap) return false;
  // Stablecoin smell: price pinned at $1 with a flat sparkline.
  if (Math.abs((coin.current_price ?? 0) - 1) < 0.02 && Math.abs(coin.price_change_percentage_7d_in_currency ?? 0) < 1) return false;
  return true;
}

export function candidateFromMarket(coin, trendingIds) {
  return {
    key: `cg:${coin.id}`,
    id: coin.id, symbol: (coin.symbol || '').toUpperCase(), name: coin.name,
    source: 'markets', mint: null, // resolved later via /coins/{id} platforms
    priceUsd: coin.current_price, marketCapUsd: coin.market_cap,
    volume24hUsd: coin.total_volume, rank: coin.market_cap_rank,
    change1h: coin.price_change_percentage_1h_in_currency ?? null,
    change24h: coin.price_change_percentage_24h_in_currency ?? coin.price_change_percentage_24h ?? null,
    change7d: coin.price_change_percentage_7d_in_currency ?? sparklineChangePct(coin.sparkline_in_7d?.price),
    athChangePct: coin.ath_change_percentage ?? null,
    sparkline: coin.sparkline_in_7d?.price ?? [],
    circulatingSupply: coin.circulating_supply ?? null,
    trending: trendingIds.has(coin.id),
    pool: null,
  };
}

export function candidateFromPool(pool, kind) {
  const a = pool.attributes || {};
  const baseId = pool.relationships?.base_token?.data?.id || '';
  const mint = baseId.startsWith('solana_') ? baseId.slice('solana_'.length) : null;
  const tx = a.transactions?.h24 || {};
  const [sym] = (a.name || '').split('/').map((s) => s.trim());
  return {
    key: `mint:${mint}`,
    id: null, symbol: (sym || '?').toUpperCase(), name: a.name || sym || 'unknown pool',
    source: kind, mint: isSolanaAddress(mint) ? mint : null,
    priceUsd: num(a.base_token_price_usd),
    marketCapUsd: num(a.market_cap_usd) ?? num(a.fdv_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    rank: null,
    change1h: num(a.price_change_percentage?.h1),
    change24h: num(a.price_change_percentage?.h24),
    change7d: null, athChangePct: null, sparkline: [],
    circulatingSupply: null, trending: kind === 'trending-pool',
    pool: {
      address: a.address, dex: pool.relationships?.dex?.data?.id ?? null,
      reserveUsd: num(a.reserve_in_usd), createdAt: a.pool_created_at ?? null,
      buys24h: tx.buys ?? null, sells24h: tx.sells ?? null,
      buyers24h: tx.buyers ?? null, sellers24h: tx.sellers ?? null,
    },
  };
}

export function isLongTailPool(c, g) {
  if (!c.mint) return false;
  if (!(c.marketCapUsd >= g.minMarketCapUsd && c.marketCapUsd <= g.maxMarketCapUsd)) return false;
  if (!(c.pool?.reserveUsd >= 10_000)) return false; // exit liquidity floor
  if (!(c.volume24hUsd > 0)) return false;
  return true;
}

// Merge lenses: a markets coin whose mint matches a pool candidate keeps the
// richer markets data and gains the pool evidence (and vice versa).
export function mergeCandidates(list) {
  const byKey = new Map();
  for (const c of list) {
    const existing = byKey.get(c.key) || (c.mint && [...byKey.values()].find((x) => x.mint === c.mint));
    if (!existing) { byKey.set(c.key, c); continue; }
    existing.pool = existing.pool || c.pool;
    existing.mint = existing.mint || c.mint;
    existing.id = existing.id || c.id;
    existing.trending = existing.trending || c.trending;
    existing.source = existing.source === c.source ? c.source : `${existing.source}+${c.source}`;
  }
  return [...byKey.values()];
}

// 7d change derived from the sparkline endpoints when CoinGecko leaves the
// field null (common for newly listed long-tail coins).
export function sparklineChangePct(prices) {
  if (!Array.isArray(prices) || prices.length < 2 || !(prices[0] > 0)) return null;
  return ((prices[prices.length - 1] - prices[0]) / prices[0]) * 100;
}
