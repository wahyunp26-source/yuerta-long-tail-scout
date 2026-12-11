// Explainable scoring /10. Every point is earned by a named signal with the
// exact figure behind it, so a human (or judge) can trace each score back to
// the CoinGecko field it came from. No black box, no invented numbers.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmtUsd = (v) => v == null ? 'n/a' : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(2)}`;
const fmtPct = (v) => v == null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;

// Fraction of sparkline steps that move up — trend consistency, not just endpoints.
export function sparklineUpRatio(prices) {
  if (!Array.isArray(prices) || prices.length < 8) return null;
  let up = 0, steps = 0;
  for (let i = 1; i < prices.length; i++) {
    if (prices[i] === prices[i - 1]) continue;
    steps++; if (prices[i] > prices[i - 1]) up++;
  }
  return steps ? up / steps : null;
}

export function scoreCandidate(c) {
  const parts = [];
  const add = (label, points, max, reason) => parts.push({ label, points: +points.toFixed(2), max, reason });

  // 1) Momentum (2.5): 7d trend where available, else 24h; sparkline shape.
  const trend = c.change7d ?? c.change24h;
  // Peak reward for a strong-but-sane trend (+20..80%); taper beyond — a
  // vertical chart is a warning, not a bonus.
  let momentum = trend == null ? 0.6
    : trend <= 80 ? clamp(1.25 + trend / 40, 0, 2.25)
    : clamp(2.25 - (trend - 80) / 250, 1.2, 2.25);
  const upRatio = sparklineUpRatio(c.sparkline);
  if (upRatio !== null) momentum += clamp((upRatio - 0.5) * 0.6, -0.3, 0.3);
  add('momentum', clamp(momentum, 0, 2.5), 2.5,
    `${c.change7d != null ? '7d' : '24h'} ${fmtPct(trend)}${upRatio !== null ? `, sparkline rising in ${(upRatio * 100).toFixed(0)}% of steps` : ''}`);

  // 2) Liquidity / activity (2.5): volume vs market cap + pool reserve depth.
  const volRatio = c.marketCapUsd > 0 && c.volume24hUsd != null ? c.volume24hUsd / c.marketCapUsd : null;
  let liq = volRatio == null ? 0.5 : clamp(Math.log10(volRatio / 0.02 + 1) * 1.6, 0, 1.8);
  if (c.pool?.reserveUsd) liq += clamp(Math.log10(c.pool.reserveUsd / 10_000) * 0.45, 0, 0.7);
  add('liquidity', clamp(liq, 0, 2.5), 2.5,
    `24h volume ${fmtUsd(c.volume24hUsd)} = ${volRatio == null ? 'n/a' : (volRatio * 100).toFixed(1) + '% of mcap'}${c.pool?.reserveUsd ? `, pool reserve ${fmtUsd(c.pool.reserveUsd)}` : ''}`);

  // 3) Size sweet spot (1.5): big enough to be real, small enough to be long-tail.
  const mcap = c.marketCapUsd || 0;
  const size = mcap <= 0 ? 0 : clamp(1.5 - Math.abs(Math.log10(mcap) - 6.7) * 0.55, 0.2, 1.5); // peak ≈ $5M
  add('size', size, 1.5, `market cap ${fmtUsd(mcap)}${c.rank ? `, CoinGecko rank #${c.rank}` : ', unranked (true long tail)'}`);

  // 4) Demand breadth (1.5): more buyers than sellers / trending attention.
  let demand = 0.4; const demandBits = [];
  if (c.pool?.buyers24h != null && c.pool?.sellers24h) {
    const ratio = c.pool.buyers24h / Math.max(1, c.pool.sellers24h);
    demand = clamp(0.9 * ratio, 0.1, 1.4);
    demandBits.push(`${c.pool.buyers24h} buyers vs ${c.pool.sellers24h} sellers (24h)`);
  }
  if (c.trending) { demand = clamp(demand + 0.4, 0, 1.5); demandBits.push('on CoinGecko trending'); }
  add('demand', demand, 1.5, demandBits.join('; ') || 'no breadth signal in source data');

  // 5) Age / stability (1.0): survived pools and non-vertical charts score;
  //    brand-new pools are where rugs live.
  let age = 0.5; let ageReason = 'age unknown from source data';
  if (c.pool?.createdAt) {
    const days = (Date.now() - Date.parse(c.pool.createdAt)) / 86_400_000;
    age = days >= 30 ? 1 : days >= 7 ? 0.8 : days >= 1 ? 0.5 : 0.15;
    ageReason = `pool age ${days < 1 ? (days * 24).toFixed(1) + 'h' : days.toFixed(1) + 'd'}`;
  } else if (c.athChangePct != null) {
    age = c.athChangePct > -90 ? 0.8 : 0.35;
    ageReason = `${fmtPct(c.athChangePct)} from ATH (listed coin with history)`;
  }
  add('age', age, 1, ageReason);

  // 6) Data quality (1.0): can we verify it on-chain and trace it?
  let dq = 0; const dqBits = [];
  if (c.mint) { dq += 0.5; dqBits.push('Solana mint known'); }
  if (c.id) { dq += 0.3; dqBits.push('CoinGecko-listed'); }
  if (c.sparkline?.length) { dq += 0.2; dqBits.push('7d sparkline present'); }
  add('data', dq, 1, dqBits.join('; ') || 'thin source data');

  // Penalties: chasing a vertical pump and wash-trading smell.
  const penalties = [];
  if ((c.change24h ?? 0) > 300) penalties.push({ label: 'vertical pump', points: -1.5, reason: `24h ${fmtPct(c.change24h)} — chasing risk` });
  if (volRatio !== null && volRatio > 3) penalties.push({ label: 'wash smell', points: -1, reason: `volume is ${(volRatio * 100).toFixed(0)}% of mcap in 24h` });
  const trades = (c.pool?.buys24h ?? 0) + (c.pool?.sells24h ?? 0);
  if (trades > 1000 && c.volume24hUsd / trades < 5) {
    penalties.push({ label: 'bot-activity smell', points: -1, reason: `${trades} trades averaging $${(c.volume24hUsd / trades).toFixed(2)} — breadth is likely automated` });
  }

  const raw = parts.reduce((s, p) => s + p.points, 0) + penalties.reduce((s, p) => s + p.points, 0);
  return { score: +clamp(raw, 0, 10).toFixed(2), parts, penalties };
}
