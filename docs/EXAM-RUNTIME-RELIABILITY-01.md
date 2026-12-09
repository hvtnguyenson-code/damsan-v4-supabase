# EXAM-RUNTIME-RELIABILITY-01 (#218) — checkpoint and release gates

Baseline 889fd988: 31/31 unique receipts and 31 graded after the 12A6 exam; no open rooms at CP01. Personal identifiers intentionally omitted. The exact OS event on the affected device is unknown. Do not attribute a local power interruption to a server transport failure without evidence.

## Implemented candidate (091)
- Urgent detention uses immediate send after verified FINAL persistence; batch deadline jitter remains 0–7 seconds. Offline FINAL recovery and immutable attempt IDs remain unchanged.
- Runtime reset/deletion will not clear FINAL evidence when its archive cannot be verified. Different canonical attempt receipt cannot falsely acknowledge this device's answers. Existing server first-receipt-wins policy remains; if moving to a new device to restart, teacher must authorize a targeted reset BEFORE restarting so stale generations are rejected. Do not reset already graded sessions without decision.
- HEAD time probe includes legacy anon bearer and apikey, validates response and Date, bounded 3.5 seconds, local clock fallback. Must verify actual production HTTP/CORS Date exposure before claiming the clock incident resolved.
- Diagnostic ring: only allowlisted events, release, timestamps, at most 40 records / 24h on next write. No upload, names, tokens, answers or raw errors. No new polling. This is local instrumentation, not central telemetry.
- Anti-cheat policy, threshold, Part II and scoring unchanged. OS warnings are not reliably distinguishable from intentional focus changes in a browser. Do not weaken enforcement based on guessed battery status. Teacher review remains required.

## CP03 database design — approval / integration gate (not deployed)
The live legacy violation RPC only updates ket_qua and returns success even when zero rows changed. Do not fabricate ket_qua. Recommended new private or RLS-denied table keyed by (room_id, student_id, room_opened_at, reset_version), with max violation_count, bounded evidence category, updated_at. Token-bound RPC must resolve student, validate same school, room target, room state, supplied generation, reject stale generations; serialize with targeted and room resets, receipt/grade transactions (consistent lock order). No direct client table grants; explicit definer EXECUTE grants and search_path. Old RPC remains compatibility-only until rollout; it cannot infer old client's generation safely. Teacher read must use staff scope and current generation; grade synchronization must be monotonic, not turn violation evidence into a score row. Test with actual isolated PostgreSQL: pre-result write, duplicate, stale and cross-room attempts, concurrent reset/send, grade/read behavior, rollback. Migration and API contract require approval and independent review before production.
Do not deploy an incomplete schema or loosen Part II. Cross-device draft sync is deferred: requires authoritative attempt ownership, security/retention/load design and approval. No way to recover answers never persisted or sent from a lost device.

## CP04 remaining evidence
08:40–08:56 sample: 8 HEAD 401; 32 PostgREST timeout log records (not unique requests); no HTTP errors in sampled student RPC. Timeout attribution requires correlation, actual response latency and baseline; don't tune pool or increase polling on a log count alone. Browser hardware test: iPhone physical 089→090→091; Windows low battery/fullscreen; Android; offline submission, reconnect, shutdown, resume. CI mocks are not evidence of native OS notifications or actual network reliability.

## CP05 hold
One branch/PR; full CI and independent review, hardware verification and DB plan decision. No merge/deploy until release gates and current room status checked. Do not claim all of #218 complete.

## CP03 candidate implementation (not applied)
`docs/sql/exam_runtime_091_candidate.sql` implements generation-keyed evidence, room lock during targeted reset, legacy receipt wrapper, same-attempt receipt only, grading merge without changing arithmetic, and additive room-info server clock + protocol flag. The teacher dashboard merges evidence without inventing a DB score row. Mixed-client legacy violation RPC remains a known rollout limitation; do not assert all old clients are generation-safe. Verify fixture and independent review before migration. No automatic OS-warning exemption or cloud draft sync.
