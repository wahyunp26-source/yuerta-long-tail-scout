// Solana read-only verification via raw JSON-RPC. No wallet, no signing,
// no transactions — only public account state anyone can inspect.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isSolanaAddress = (s) => typeof s === 'string' && BASE58.test(s);

export class SolanaRpc {
  constructor(url, fetchFn = fetch) {
    this.url = url;
    this.fetchFn = fetchFn;
    this.calls = 0;
  }

  async call(method, params, { maxAttempts = 4 } = {}) {
    let lastErr;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      this.calls++;
      try {
        const res = await this.fetchFn(this.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(20_000),
        });
        if (res.status === 429) throw Object.assign(new Error('Solana RPC HTTP 429'), { retryable: true });
        if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status} on ${method}`);
        const json = await res.json();
        if (json.error) {
          // Public RPC rate-limits getTokenLargestAccounts aggressively.
          const retryable = json.error.code === 429 || /too many/i.test(json.error.message || '');
          throw Object.assign(new Error(`Solana RPC ${method}: ${json.error.message}`), { retryable });
        }
        return json.result;
      } catch (e) {
        lastErr = e;
        if (!e.retryable && attempt > 0) break;
        await sleep(1_500 * (attempt + 1));
      }
    }
    throw lastErr;
  }

  getAccountInfo(address) {
    return this.call('getAccountInfo', [address, { encoding: 'jsonParsed' }]);
  }
  getTokenSupply(mint) { return this.call('getTokenSupply', [mint]); }
  // The public RPC rate-limits this method hard; one honest attempt, then the
  // check is reported unknown — never retried into a storm, never assumed safe.
  getTokenLargestAccounts(mint) { return this.call('getTokenLargestAccounts', [mint], { maxAttempts: 1 }); }
}

// Parse a jsonParsed mint account into the safety-relevant fields.
// Returns null when the account is not an SPL mint at all (mismatch / scam
// address) — the caller treats that as a hard veto.
export function parseMintAccount(accountInfoResult) {
  const value = accountInfoResult?.value;
  if (!value) return null;
  const parsed = value.data?.parsed;
  if (!parsed || parsed.type !== 'mint') return null;
  if (value.owner !== TOKEN_PROGRAM && value.owner !== TOKEN_2022_PROGRAM) return null;
  const info = parsed.info || {};
  return {
    ownerProgram: value.owner,
    token2022: value.owner === TOKEN_2022_PROGRAM,
    decimals: info.decimals,
    supplyRaw: info.supply,
    mintAuthority: info.mintAuthority ?? null,   // non-null = supply can be inflated
    freezeAuthority: info.freezeAuthority ?? null, // non-null = holder funds can be frozen
    isInitialized: info.isInitialized === true,
  };
}

// Share of supply held by the largest accounts (0..1), or null if unknown.
export function topHolderConcentration(largestResult, supplyUiAmount, topN = 10) {
  const accounts = largestResult?.value;
  if (!Array.isArray(accounts) || !accounts.length || !(supplyUiAmount > 0)) return null;
  const held = accounts.slice(0, topN).reduce((s, a) => s + (a.uiAmount || 0), 0);
  return held / supplyUiAmount;
}
