// On-chain safety verification — the veto layer.
// Discovery says "interesting"; this layer can still say NO. A token whose
// issuer can freeze holder funds or whose supply is concentrated in a few
// wallets is rejected no matter how good its CoinGecko momentum looks.
import { parseMintAccount, topHolderConcentration, isSolanaAddress } from './solana.js';

export async function verifyCandidate(c, rpc, g) {
  const checks = [];
  const add = (label, status, detail) => checks.push({ label, status, detail }); // pass|warn|fail|unknown

  if (!c.mint || !isSolanaAddress(c.mint)) {
    add('mint address', 'fail', 'no valid Solana mint from CoinGecko data — cannot verify, rejected');
    return verdict(checks, null);
  }

  let mintInfo = null;
  try {
    mintInfo = parseMintAccount(await rpc.getAccountInfo(c.mint));
  } catch (e) {
    add('mint account', 'unknown', `RPC error: ${e.message}`);
    return verdict(checks, null);
  }
  if (!mintInfo) {
    // CoinGecko pointed at an address that is not an SPL mint on-chain.
    add('mint account', 'fail', `${c.mint} is not an SPL mint account on Solana mainnet — data mismatch, rejected`);
    return verdict(checks, null);
  }
  add('mint account', 'pass',
    `SPL mint confirmed on-chain (${mintInfo.token2022 ? 'Token-2022' : 'Tokenkeg'} program, ${mintInfo.decimals} decimals)`);

  if (mintInfo.freezeAuthority) {
    add('freeze authority', g.vetoFreezeAuthority ? 'fail' : 'warn',
      `freeze authority still live (${short(mintInfo.freezeAuthority)}) — issuer can freeze holder funds`);
  } else {
    add('freeze authority', 'pass', 'renounced — nobody can freeze holder funds');
  }

  if (mintInfo.mintAuthority) {
    add('mint authority', 'warn',
      `mint authority still live (${short(mintInfo.mintAuthority)}) — supply can be inflated`);
  } else {
    add('mint authority', 'pass', 'renounced — supply is fixed');
  }

  // Supply cross-check: CoinGecko circulating vs on-chain total supply.
  let supplyUi = null;
  try {
    const s = await rpc.getTokenSupply(c.mint);
    supplyUi = s?.value?.uiAmount ?? null;
    if (supplyUi && c.circulatingSupply) {
      const ratio = c.circulatingSupply / supplyUi;
      if (ratio > 1.05) add('supply cross-check', 'warn', `CoinGecko circulating (${fmtNum(c.circulatingSupply)}) exceeds on-chain supply (${fmtNum(supplyUi)})`);
      else add('supply cross-check', 'pass', `on-chain supply ${fmtNum(supplyUi)}; CoinGecko circulating is ${(ratio * 100).toFixed(1)}% of it`);
    } else if (supplyUi) {
      add('supply cross-check', 'pass', `on-chain supply ${fmtNum(supplyUi)} (no CoinGecko circulating figure to compare)`);
    }
  } catch (e) {
    add('supply cross-check', 'unknown', `RPC error: ${e.message}`);
  }

  // Holder concentration: top-10 share of supply.
  let concentration = null;
  try {
    concentration = topHolderConcentration(await rpc.getTokenLargestAccounts(c.mint), supplyUi, 10);
  } catch (e) {
    add('holder concentration', 'unknown', `RPC limited (${e.message}) — not assumed safe`);
  }
  if (concentration !== null) {
    const pct = (concentration * 100).toFixed(1) + '%';
    if (concentration >= g.vetoTop10Concentration) {
      add('holder concentration', 'fail', `top-10 accounts hold ${pct} of supply — exit liquidity is an illusion`);
    } else if (concentration >= g.warnTop10Concentration) {
      add('holder concentration', 'warn', `top-10 accounts hold ${pct} of supply (note: may include pool/treasury accounts)`);
    } else {
      add('holder concentration', 'pass', `top-10 accounts hold ${pct} of supply`);
    }
  }

  return verdict(checks, { mintInfo, supplyUi, top10Concentration: concentration });
}

function verdict(checks, onchain) {
  const failed = checks.some((c) => c.status === 'fail');
  const warned = checks.some((c) => c.status === 'warn');
  const unknown = checks.some((c) => c.status === 'unknown');
  return {
    decision: failed ? 'VETO' : warned || unknown ? 'WATCH' : 'PASS',
    checks, onchain,
  };
}

const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const fmtNum = (v) => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : String(Math.round(v));
