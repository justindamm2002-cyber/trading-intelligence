# Trading Intelligence — development checkpoint 08

Goal: personal human-in-the-loop analyst, not execution software. Top-down BTC/SOL market interpretation, concise chart overlays, independent context and auditable forecasts. No trading account access or orders.

## Release state
- 05 is preserved in git history (blob ad3aaf14d4c30e6f8d730d78bc8e41d4c5279ed1).
- 06–08 merged in 1b22d154b58ed5a72c8efd7b6dcf0f46dd15e816; Pages deployment 49103107800 succeeded.
- Mobile browser test 49103021254 passed using real REST history and simulated WS: minute rollover, gap guard, contiguous provisional indicator update, eight timeframes, reload retention, dashboard freshness, gesture/expanded toggles.
- Actual cache validation 49103291149 passed 16 frames.
- Live WS parity 49103167488: two observed 1m candles, all eight OHLC fields matched official REST; BTC volume was 4.5774 versus 4.6845, SOL volume matched. Small diagnostic, not validation of all intervals.
- Stream timestamps are message timestamps, not explicit exchange close flags. Near-close observations (last 5s) remain provisional. Missing data prevents analytical extension; REST overrides.
- Edge endpoint source in edge/; not deployed. GitHub scheduled cache is still delayed and can expire.

## Next gates
1. Deploy restricted same-venue on-demand read-only history service; confirm reachability, latency, limits, and backfill on actual mobile browser. Keep fallback and explicit stale labels. No fabricated bars.
2. Broader live WS/REST parity across symbols, frames and market regimes; compare actual corrected indicators and isolate source OHLC issues.
3. Improve UI: actual gesture tests on iOS, readable labels, tap zone details, RSI/MACD subcharts; maintain focus caps.
4. V0.39: original engines stay in private research archive; map inputs and outputs without silently substituting missing data. Analyst annotation synchronization, fundamentals, derivatives, provenance; separate automatic monitoring from analyst judgment.
5. V0.40: pre-outcome timestamped analytical forecasts and immutable evaluation records; event logging with source/finality and correction status.
6. V0.41: independent prospective evaluation of direction, calibration, data integrity, relevance and usability; no guarantee of predictive edge.
7. V1.0: release only once acceptance criteria are met. Preserve all original research; no public upload of private materials or account details.
