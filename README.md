# 🦎 Yuerta Long-Tail Scout

**An autonomous agent that discovers long-tail Solana tokens with CoinGecko data — then tries to veto them on-chain before you ever see them.**

Built for the Superteam × CoinGecko **Long Tail Hackathon** (AI Agents track), December 2026.

![dashboard](docs/dashboard.png)

## The problem

The long tail is where the upside lives — and where the rugs live. Thousands of small Solana tokens trade every day; nobody can manually check momentum, liquidity, *and* contract safety for all of them. Price bots and screeners rank tokens by hype, but a token can look great on a chart while its issuer can still **freeze your funds**, **inflate supply**, or **dump from a wallet holding 80% of supply**. Discovery without a safety veto is how people get rekt.

## The solution

Yuerta Long-Tail Scout runs one autonomous loop, end to end, with no human in the middle:

1. **Discover** — builds the long-tail universe from CoinGecko: Solana-ecosystem coins outside the top ranks with real volume, plus live trending/new DEX pools on Solana.
2. **Score** — every candidate gets an explainable score /10. Each point names the signal and the exact figure behind it (momentum, liquidity, size, demand breadth, age, data quality), with penalties for vertical pumps and wash-trading smell.
3. **Verify / veto** — the shortlist is checked against Solana mainnet itself: is the mint real, is the freeze authority renounced, can supply still be inflated, does CoinGecko's circulating supply match on-chain supply, and how concentrated are the top-10 holders? **A live freeze authority or ≥65% top-10 concentration is a hard veto, no matter the score.**
4. **Report** — CLI report, a self-contained HTML dashboard, a JSON report, an append-only audit log of every decision with its evidence, and a paper watchlist that tracks how past picks actually performed.

**Read-only by design.** There is no wallet, no signing code, and no trading path in this codebase. The agent never holds funds and never sends a transaction. It scouts and vetoes; a human decides.

## How Coingecko API is used

CoinGecko is the discovery engine — remove it and there is no product. Per run the agent calls:

| Endpoint | What it drives |
|---|---|
| `GET /coins/markets?category=solana-ecosystem&sparkline=true&price_change_percentage=1h,24h,7d` | The listed long-tail universe: market cap, volume, rank, momentum, 7d sparkline shape |
| `GET /search/trending` | Attention signal in the demand-breadth score |
| `GET /onchain/networks/solana/trending_pools` | Live DEX pool activity: reserve depth, buyer/seller breadth, pool age, price change — and the **mint address** |
| `GET /onchain/networks/solana/new_pools` | Fresh pools (scored harshly on age — that's where rugs live) |
| `GET /coins/{id}` | Resolves `platforms.solana` mint address for listed coins so they can be verified on-chain |

Engineering details:

- **Runs keyless out of the box** (CoinGecko public API, ~5 calls/min): requests are throttled, cached on disk (5 min TTL, 24h for mint resolution), retried with backoff on 429, and capped by a per-run call budget guardrail.
- **Better with a key**: set `COINGECKO_API_KEY` (free Demo key, 100/min) or `COINGECKO_PRO_API_KEY` (Analyst/Pro) in `.env` and the agent automatically raises its cadence / switches host. Keys are read from the environment only — never committed.
- **Traceability**: every fetch (endpoint + timestamp) and every decision (score parts, figures, checks) is written to `output/audit.jsonl`. Any number in the report can be traced to the call that produced it. If a fetch fails, the run reports the failure — it never substitutes sample data.
- Attribution **"Data by Coingecko API"** appears in the CLI report, the dashboard footer, and this README.

## How Solana is used

Solana mainnet is the safety oracle. For each shortlisted candidate the agent makes **read-only JSON-RPC calls** (raw `fetch`, zero dependencies, public RPC by default, `SOLANA_RPC_URL` to override):

| RPC method | Check |
|---|---|
| `getAccountInfo` (jsonParsed) | The address CoinGecko claims is the mint really is an SPL mint (Tokenkeg or Token-2022 program); reads **mint authority** and **freeze authority** |
| `getTokenSupply` | On-chain total supply, cross-checked against CoinGecko circulating supply |
| `getTokenLargestAccounts` | Top-10 holder concentration — veto at ≥65%, warning at ≥40% |

Verdicts: **PASS** (all checks clean) · **WATCH** (warnings or unverifiable checks — unknown is never treated as safe) · **VETO** (live freeze authority, non-mint/mismatched address, or extreme concentration). Vetoed tokens stay visible in the report with the reason — the agent shows its rejections, not just its picks.

## Run it (judges: start here)

Requires Node.js ≥ 20. **Zero dependencies** — nothing to install.

```bash
git clone https://github.com/wahyunp26-source/yuerta-long-tail-scout
cd yuerta-long-tail-scout
node src/index.js scout          # keyless live run (~1–3 min at keyless rate)
open output/dashboard.html       # generated dashboard (or just open the file)
```

Optional configuration — copy `.env.example` to `.env`:

```bash
cp .env.example .env             # add a free CoinGecko Demo key for a faster run
node src/index.js scout --max 5  # shortlist size cap (guardrail, default 8)
node src/index.js watch --interval-minutes 60   # autonomous loop
npm test                         # 13 unit tests, no network needed
```

Outputs per run: terminal report · `output/dashboard.html` · `output/report.json` ·
`output/audit.jsonl` (decision evidence) · `output/state.json` (paper watchlist).

### Guardrails

Least-privilege, borrowed from hard lessons building agents that touch money — applied here to an agent that deliberately doesn't:

- **Kill switch**: `SCOUT_KILL=1` halts the agent immediately.
- **Caps**: max candidates per run, max CoinGecko calls per run, long-tail band (rank, market-cap, volume/mcap, pool-reserve floors).
- **Denylist**: stablecoins and wrapped majors that pollute the category are excluded.
- **Audit everything**: append-only JSONL; no decision without evidence.
- **No custody, no trading, no wallet** — stated in every report the agent prints.

## Sample live output

Real output from a keyless run (full text: [`docs/sample-run.txt`](docs/sample-run.txt)):

```text
🦎 Yuerta Long-Tail Scout — autonomous Solana long-tail discovery + on-chain veto
   run 2026-12-11T03:05:24.390Z · CoinGecko mode: keyless · 1 API calls (5 cached) · 24 Solana RPC calls
   universe: 176 long-tail candidates → shortlisted 8 (cap 8)
   read-only agent: no wallet, no trading, no custody. Paper watchlist only.

👀 #1 ETCHY — ETCHY / SOL  ·  score 8.58/10  ·  WATCH
   price $0.00611 · mcap $5.38M · vol24h $977.0K · 24h +54.1% · 7d n/a · via trending-pool
   mint GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH
   · momentum 2.25/2.5 — 24h +54.1%
   · liquidity 2.21/2.5 — 24h volume $977.0K = 18.1% of mcap, pool reserve $221.2K
   · size 1.48/1.5 — market cap $5.38M, unranked (true long tail)
   · demand 1.34/1.5 — 1577 buyers vs 1516 sellers (24h); on CoinGecko trending
   · age 0.8/1 — pool age 20.3d
   · data 0.5/1 — Solana mint known
   ✓ [solana] mint account: SPL mint confirmed on-chain (Tokenkeg program, 6 decimals)
   ✓ [solana] freeze authority: renounced — nobody can freeze holder funds
   ✓ [solana] mint authority: renounced — supply is fixed
   ✓ [solana] supply cross-check: on-chain supply 879.84M (no CoinGecko circulating figure to compare)
   ? [solana] holder concentration: RPC limited (Solana RPC HTTP 429) — not assumed safe

👀 #2 PUNCH — Punch / SOL  ·  score 8.26/10  ·  WATCH
   price $0.000415 · mcap $415.1K · vol24h $335.5K · 24h +45.3% · 7d n/a · via trending-pool
   … (full run in docs/sample-run.txt)
```

| Dashboard | CLI |
|---|---|
| ![dashboard](docs/dashboard.png) | ![cli](docs/cli.png) |

## Architecture

```text
                 ┌──────────────────────── CoinGecko API ────────────────────────┐
                 │ /coins/markets (solana-ecosystem)   /search/trending          │
                 │ /onchain/.../trending_pools + new_pools   /coins/{id} (mint)  │
                 └──────────────────────────┬────────────────────────────────────┘
                                            ▼
  discover.js ──► score.js ──► verify.js ──► report.js ──► CLI + dashboard.html
  long-tail       explainable   Solana RPC    audit.js ──► audit.jsonl + paper
  universe        score /10     veto layer                 watchlist state.json
                                            ▲
                 ┌──────────────────────────┴────────────────────────────────────┐
                 │ Solana mainnet JSON-RPC (read-only)                           │
                 │ getAccountInfo · getTokenSupply · getTokenLargestAccounts     │
                 └───────────────────────────────────────────────────────────────┘
```

```text
src/config.js     env, guardrails, denylist        src/verify.js   on-chain veto rules
src/coingecko.js  throttled/cached/budgeted client src/audit.js    audit log + watchlist
src/discover.js   candidate universe + merging     src/report.js   CLI + HTML dashboard
src/score.js      explainable scoring /10          src/index.js    agent loop / CLI
src/solana.js     raw JSON-RPC + mint parsing      test/           node:test suite
```

## What's new here

This is a **new product built during the hackathon window (from 1 Dec 2026)**, not a reskin of a starter kit. It reuses *patterns* from the author's earlier Yuerta agents (retry/timeout fetchers, score-with-reasons, risk caps, audit logs, least-privilege sessions) — the long-tail discovery universe, CoinGecko onchain-pool integration, Solana mint/freeze/concentration veto layer, and dashboard are all new code written for this hackathon.

## Honest limitations

- `getTokenLargestAccounts` on the public RPC is rate-limited; when it fails the check is reported as **unknown** (WATCH), never assumed safe. A dedicated RPC endpoint via `SOLANA_RPC_URL` removes most of this.
- Top-10 concentration can include pool/treasury accounts, so 40–65% is a warning to investigate, not proof of a rug.
- Scores are a triage aid, not financial advice. The paper watchlist exists so the agent's picks can be judged by outcomes, not claims.

## License

MIT. Data by Coingecko API.
