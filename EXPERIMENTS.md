# Measured real-data release study

EvalOps was run on real Kaggle Red Wine Quality data using Python 3.11 on a Windows CPU. The unmodified source contains 1,599 observations. Duplicate-aware preparation retained **1,359 unique feature rows**, partitioned into **951 training rows and 408 test rows** using a fixed stratified split. The binary target is `quality >= 6`.

Each evaluation made two passes over the 408 held-out rows, producing **816 measured attempts**. Repeated attempts provide latency/reliability observations; they are not treated as 816 independent accuracy examples. Training and warm-up calls are excluded from measured request timing.

## Demonstration-v2 measurements

| Evaluation | Effective accuracy | p95 request latency | Gate decision |
| --- | ---: | ---: | --- |
| Linear reference | 72.30% | 0.235 ms | PASS / qualified reference |
| Forest candidate | 70.59% | 8.302 ms | PASS / eligible candidate |
| Majority-class control | 52.94% | 0.062 ms | FAIL / blocked |
| Forest with every tenth call failed | 63.36% | 12.194 ms | FAIL / blocked |

The forest candidate's accuracy was **1.72 percentage points below** the reference. It passed because this was within the saved three-point regression allowance and all other applicable gates passed. A pass is not a claim that the candidate improved every metric.

The fault run used **explicit injected connector failures** on real held-out examples. Those failures reduced effective accuracy and reliability. They are not observations of an external service outage.

## Actual latency regression retained

An earlier standard-policy forest run recorded **12.345 ms p95** against a reference at **1.142 ms**. Its 11.203 ms increase exceeded the standard 10 ms allowance, so the gate correctly blocked it. That evaluation remains in [the raw evidence](results/demo.json); it was not overwritten or relabeled as a success.

The separately named `demonstration-v2` policy uses 250 ms absolute p95 and 200 ms allowed p95 increase to make the functional examples useful across local CPUs. Other thresholds match the standard policy. The ordinary new-evaluation form defaults to the standard 25 ms / 10 ms limits. Actual policy values and configuration hashes are preserved in every record.

## Cost and reliability interpretation

Estimated CPU cost is derived from measured evaluation-thread CPU seconds at a configured **$0.06 per CPU hour**. It excludes training, provisioning, storage, network, queue wait and the rest of the service. It is not an actual cloud bill. Request reliability includes invalid responses and responses exceeding the configured deadline; the deadline is checked after the model returns, rather than forcefully preempting execution.

All candidate comparisons require matching scenario definitions, data fingerprints, split fingerprints, host/runtime environment and CPU-hour pricing. This controls experimental compatibility, but cannot eliminate host load, scheduling, thermal behavior or timing noise. Rerun a fresh reference when the environment changes.

## Verification

- 13 backend tests passed locally, including concurrent idempotency, artifact corruption, deadline failures, restart recovery, baseline compatibility and evidence exports.
- Four frontend tests passed, including the distinction between reference qualification and candidate eligibility and the percentage-point regression display.
- TypeScript validation and production frontend build passed.
- GitHub Actions runs backend tests against SQLite and PostgreSQL, frontend checks and a full Docker Compose verification. The Actions tab contains results for the published source revision.

The CSV and exact Kaggle fingerprint are committed under `data/`. The complete measured history, dataset row partition, model artifact fingerprints, model definitions, metrics, policy/scenario snapshots and environment are committed in [results/demo.json](results/demo.json). Model binaries and the application database remain in ignored `runtime/`.

This is a bounded, single-operator evaluation system. Its saved history is not production traffic monitoring. It does not automatically promote or deploy a model, offer arbitrary uploaded-model execution, or establish generalization beyond the wine dataset.
