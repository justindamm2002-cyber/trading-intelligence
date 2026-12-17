# Trading Intelligence — continuation handoff (2026-12-17)

Continue the existing project; do not rebuild it. This handoff branch was created from chart-first-worker-integration. Before editing, compare the current branch and upstream preview ref, review git history and existing tests, and reconcile any newer changes. The last documented checkpoint below is from 2026-12-14, not a fresh live acceptance.

## Goal
Reliable chart-first BTC/SOL market visualization with 9 timeframes, native historical candles, live provisional updates, EMA21/50/200, RSI14, MACD, volume profile, support/resistance, FVG and order blocks. Preserve the existing working mobile UI and old routes. Quality and correctness before speed. No trading execution.

## Last documented checkpoint
- Preview UI source: edge/quality-depth-ui.mjs; tests include qa/test-depth-ui-freshness.mjs.
- Commit 0e98a014e18d95a60f94729f107cb5edc7a56079, GitHub Actions run 49361231135: documented success for 18/18 market/timeframe combinations, 25 additional checks, mobile browser fixture regression and 5 hosted routes. Verify actual logs when available. Fixture success does not establish real-time exchange parity.
- Follow-up commit 39b9294b7dedc732d10df2df633f08eed35c517c, run 49361733074: bounded Bitunix 1m live observation. SOL near-close WS and closed REST differed in high/close/volume; BTC REST returned HTTP 429/API 10006. No verified final WS parity. No repeated requests after rate limit.
- Existing UI changes preserve last computed historical overlays with explicit historical/stale markings; countdown and selected timeframe priority are implemented. The documented session budget was at most one native REST page per 15-second timer cycle, with persistent rate-limit pause and separate manual depth behavior. Verify current code before relying on these details.
- Data-quality investigation found native candles with open outside high/low; carried-forward previous close is a hypothesis, not a confirmed exchange definition. Preserve original values and explicitly distinguish display geometry from source values.

## First task
1. Inspect latest branch/history and existing workflows/tests read-only. Determine whether any checkpoint above is superseded. Do not rerun past live jobs.
2. Investigate remaining REST rate-limit handling, source freshness and candle continuity offline using existing fixtures and recorded data. Evaluate persistent selected-timeframe priority, Retry-After/cooldown and WS/REST reconciliation. REST closed candles remain authoritative; WS updates are provisional unless proven otherwise.
3. Make the smallest justified fix in an isolated worktree/branch and add regression tests. Verify old routes, 18 market/timeframe combinations, mobile chart/overlays/countdown, no artificial candles, and no market requests during fixture tests. Report exact commands and observed results; clearly distinguish missing access or unverified live results.
4. Provide a reviewable diff/PR and next-step handoff with commit, tests, limitations and remaining blockers. Do not merge or deploy without explicit approval.

## Boundaries
Do not overwrite existing working code, modify production refs, change hosting configuration, enable new live collectors, disclose secrets, make trading orders, create paid resources, upgrade plans or incur additional charges. No blind REST retries, no bypassing rate limits, no synthetic market data presented as real. Use no new live exchange requests for this initial task. Do not claim iPhone, continuous operation, exchange parity or live signal acceptance from offline tests. If the private engine or external project documentation is needed, request the specific authorized source rather than copying private material into this public repository.
