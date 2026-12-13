# Trading Intelligence — V0.38 LiveBridge 08.7 checkpoint

Goal: personal human-in-the-loop analyst, not execution software. Top-down BTC/SOL market interpretation, concise chart overlays, independent context and auditable forecasts. No trading account access or orders.

## Accepted implementation, 2026-12-13
- User confirmed gap-free timeframe switching and good mobile gestures/zoom in 08.2. Earlier releases remain in git.
- PR 4: optional history extension and contiguous merge; fresh REST overrides overlap. No fabricated bars.
- PR 5: paced depth requests; first production probes revealed rate limiting.
- PR 6: optional direct depth disabled; explicit health/version endpoint.
- PR 7: independent hourly same-venue GitHub historical prefix, published to market-data, 800 1m and 600 5m for both markets; Cloudflare only fresh history. Browser merges validated overlap; if unavailable retains short fresh history. Config commit 61688115e4bd95bb4d850d7a9d10a0fd33f5217b.
- PR 8: confirmed Bitunix 10006 request-rate error; per-closed-interval frame cache, sequential fetches and one bounded retry; structure evidence, confirmed RSI/MACD divergence candidates, actual event candle-close times. Numerical independent reference: 144/144 values on 16 frames (run 49110242403). Tests use matching first-value EMA seed and Wilder initialization, not TradingView parity.
- PR 9: inspect zone labels, persist selected candle, avoid misleading current overlays in historical view, reduce axis label collisions. Mobile browser test 49110501931 succeeded (390px, real REST history, simulated WS and transport).
- Production acceptance run 49110522308 succeeded: Cloudflare version 06.5, 6/6 repeated live history requests, combined 800/600 for both symbols; 16 frames, 144 numerical comparisons, causal structure event tests. Cold/uncached rounds 4043/2592ms, warm 22/33ms, later 499/480ms. Small sample, not SLA.
- 08.7 merged 2aabbee97462becdb309cbd306afbac3ac00476b. No original research engine replaced.

## Known limitations and gate before V0.39
- Long-term live reliability is not proven. Shared egress rate limiting can recur; fallback remains GitHub and freshness/loss is explicitly displayed. Optional direct Worker depth remains off.
- Exchange OHLC anomalies: original 114/2800 diagnostic; bounds are minimally expanded for calculations, original values retained and flags propagated to derived frames. No claim that corrected extrema equal actual trade extrema. Profiles approximate using candle VWAP/HLC3, not trade-level VAP.
- Higher native frames still 200 rows; derived 3m/10m ~266/299 when full prefix. EMA200 short warmup flagged. Relevance ranking/structure/divergences are descriptive heuristics; no prediction accuracy claim. WS near-close observations remain provisional.
- User-device acceptance of 08.7 zone interaction and longer live WS/REST parity remain open. No V0.39 work initiated.
- Next: mobile acceptance and prospective longer monitoring of freshness, rate errors, reconciliation. V0.39 only after agreed gate; connect original private research engines, analyst annotations and external context, not a trading bot. V0.40 timestamped learning/evaluation records; V0.41 independent quality; V1.0 only after acceptance.

## Final V0.38 milestone — 08.8
- User accepted 08.7 mobile dashboard and reported no observed missing data during practical check on 2026-12-13. This is a practical acceptance, not a long-term reliability guarantee.
- Added candle interval countdown directly under price, all eight timeframes, device clock UTC boundaries, hours/minutes/seconds, last ten seconds highlighted. Not a REST close confirmation. Hidden in historical view and when feed unavailable. No additional network traffic.
- Browser regression 49112499764 passed including exact boundary math, time frame switching, timer updates and historical visibility. Earlier 49112312771 failed obsolete text assertion; 49112401226 failed one-second display sampling assertion. Updated the test to allow <=1s display sampling while preserving exact boundary checks.
- LiveBridge 06/07/08 milestone accepted; prior data-quality and long-term monitoring limitations remain. V0.39 private research integration now begins separately, never publish original private research or account fee data to this public site. No live trading release.
