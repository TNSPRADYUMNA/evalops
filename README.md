# EvalOps — Model Evaluation and Release Gating

**Compare versioned models, identify regressions, and explain whether a candidate meets a release policy.** EvalOps combines a Python evaluation worker, durable SQL records, a FastAPI API and a React/TypeScript monitoring interface.

The included application is a complete, single-operator local evaluation workflow. A passing gate qualifies a candidate; it does not deploy it. The monitoring interface tracks saved evaluation runs over time, not live production traffic.

## What it does

1. Register an immutable model version and train it on the fixed training partition.
2. Evaluate a reference model using a versioned dataset split and explicit scenario.
3. Evaluate a candidate against that qualified reference.
4. Measure effective accuracy, reliability, latency, throughput and estimated CPU cost.
5. Apply absolute thresholds and baseline regression checks; every applicable rule must pass.
6. Inspect history, gate explanations, fingerprints, raw per-request CSV and full JSON reports.

```mermaid
flowchart LR
  A[Real Kaggle dataset] --> B[Verified and duplicate-aware split]
  B --> C[Immutable model registry]
  C --> D[Queued evaluation worker]
  D --> E[Metrics and raw samples]
  E --> F[Absolute and regression gates]
  F --> G[Release eligibility and dashboard history]
```

## Run on Windows — no Docker or Node required

The built React interface is included in `web/dist`, so ordinary use needs only Python 3.11 and the backend dependencies. Open PowerShell **inside this repository**:

```powershell
uv python install 3.11
uv venv --python 3.11 .venv
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
.\.venv\Scripts\python.exe -m evalops serve
```

Open **http://127.0.0.1:8075** and click **Load demonstration**. Keep the terminal open. The demonstration trains three model versions and creates four real evaluation records. It is idempotent: selecting it again does not manufacture a new history or overwrite measurements.

Alternatively, run `./Start-EvalOps.ps1`; the script creates the environment, installs dependencies and starts the server. It uses an available `uv` or Python launcher and stops on setup errors. If your PowerShell execution policy blocks scripts, use the individual commands above.

Linux/macOS: create a Python 3.11 virtual environment, install `requirements.txt`, then run `python -m evalops serve`. The command binds to loopback and uses one worker. Default SQLite records and locally generated model artifacts are stored under ignored `runtime/current/`. No external API, Kaggle account or LLM key is required at runtime.

## Walkthrough

- **Overview:** see actual evaluation counts, eligible candidates, blocked evaluations and chronological effective accuracy. No chart values are fabricated when history is empty.
- **Inspect a blocked run:** open the weak control or injected-fault evaluation. Each rule shows the measured value, threshold, pass/fail and explanation.
- **New evaluation:** choose a registered version and clean, noisy or fault-injection scenario. Select a matching qualified reference, or leave it empty for reference qualification. Customize release thresholds if needed.
- **Model registry:** register another version using one of the supported server-side training definitions. A version cannot be overwritten with a different definition.
- **Run history:** filter decisions and download per-attempt latency, label, prediction, probability, success and error records.
- **Release policy:** inspect the standard thresholds. Every run stores its actual policy snapshot, including a content fingerprint, so later changes do not rewrite earlier decisions.

Only qualified references with matching scenario names are listed by the interface. The backend additionally checks the complete scenario, dataset, split, runtime/host environment and CPU-hour price. If a reference no longer matches the environment, create a new reference run rather than bypassing the check.

## Real dataset and experiment design

The bundled unmodified CSV comes from [Kaggle Red Wine Quality, version 2](https://www.kaggle.com/datasets/uciml/red-wine-quality-cortez-et-al-2009), originally published by Cortez et al. It contains 1,599 real wine observations, 11 physicochemical measurements and an expert quality score. See [data/NOTICE.md](data/NOTICE.md) for attribution and dataset licensing, and [data/source.json](data/source.json) for the exact CSV fingerprint.

The example task is binary classification: **quality score ≥ 6**. This is a deliberately bounded workload for evaluating the release framework, not a claim of state-of-the-art wine prediction.

The loader checks the CSV checksum, removes feature-identical duplicates, excludes feature groups with contradictory binary labels, and creates a seeded stratified 70/30 training/test split. Exact row indices and source fingerprints are saved in evaluation snapshots. All models use this same holdout. Training never reads test labels. Repeated evaluations use the test set for regression monitoring, so it should not be treated as an indefinitely untouched final exam for model development.

Supported training definitions:

| Kind | Implementation | Purpose |
| --- | --- | --- |
| `linear` | StandardScaler + logistic regression | Qualified reference |
| `forest` | 64-tree random forest, depth 10, minimum leaf size 2, one job | Candidate example |
| `control` | Majority-class DummyClassifier | Deliberately weak regression control |

Seed, tree count and regularization are bounded API settings. Artifacts are generated internally and SHA-256 checked before loading. No arbitrary model uploads, untrusted pickle loading, remote URL execution or silent model substitution is supported.

## Metrics and release rules

| Gate | Standard policy |
| --- | --- |
| Effective accuracy | At least 68% |
| Reliability | At least 99% |
| p95 request latency | At most 25 ms |
| Estimated CPU cost per 1,000 attempts | At most $0.01 |
| Accuracy decrease from reference | At most 3 percentage points |
| p95 increase from reference | At most 10 ms |

The last two rules apply only to candidate comparisons. Reference-only runs qualify against absolute rules and are labeled **Qualified**, rather than **Eligible**. Gate failures are labeled **Blocked**. A worker/infrastructure failure is a separate **Error** state. Missing or non-finite gate measurements fail closed.

The idempotent demonstration uses a separately named `demonstration-v2` policy with a **250 ms absolute p95 limit and 200 ms allowed p95 increase**, so its pass/fail examples remain useful on slower local computers. Its accuracy, reliability, cost and accuracy-regression thresholds match the standard policy. New evaluations default to the stricter standard policy shown above. The actual policy snapshot is always included in each evaluation's JSON evidence; prior strict-policy failures are retained rather than overwritten.

- **Effective accuracy:** correct successful responses / every attempt. Failures count against it.
- **Accuracy:** correctness among successful responses only; retained for diagnosis, not used to hide reliability failures.
- **Reliability:** successful valid responses completed within the deadline / every attempt.
- **Latency:** wall-clock time for a single `predict_proba` request including configured injected delay, after 20 warm-ups. It excludes training, worker queue wait, feature-noise construction, network and API transport. p50/p95/p99 and raw samples are retained.
- **Deadline:** checked after a call returns. It classifies an over-deadline response as a failure; it does not preempt or kill arbitrary model code.
- **Cost estimate:** measured evaluation-thread CPU seconds / 3,600 × configured USD per CPU hour, normalized to 1,000 attempts. Standard price is $0.06/hour. It excludes idle provisioning, training, storage, network, other service threads, and provider overhead. It is not an actual invoice or total deployment-cost measurement.
- **Uncertainty:** Wilson effective-accuracy interval for the first repeat only. Repeated rows are not presented as independent accuracy observations.

Precision, F1, balanced accuracy, ROC AUC and confusion matrices provide additional evidence where applicable. ROC AUC is unavailable when successful responses contain only one target class. Results describe this dataset, split, seed, host and software environment.

## Configurable scenarios

`clean-v1` uses the unmodified held-out data. `noisy-v1` adds deterministic Gaussian feature noise scaled by training-set standard deviations. `faults-v1` deliberately fails every tenth request. The API also supports bounded repeat counts, injected delay, failure frequency and a response deadline. These are explicit synthetic stress conditions applied to real labeled data; they are not observed external outages.

Each run retains exact scenario/policy JSON plus their hashes. Names are human-readable labels; **content hashes identify the actual configuration**, so changing thresholds is visible even if a label is reused. The dashboard assigns custom policy labels when a threshold is edited.

## Persistence and worker behavior

SQLAlchemy supports SQLite and PostgreSQL. An evaluation is first committed as queued, then processed by one background worker. Results are durable and read independently from the dashboard. Request keys prevent duplicate evaluation creation; reusing a key with a different payload is rejected.

This deployment uses **one application process and one evaluation worker**. Do not start multiple Uvicorn workers against the same runtime. On restart, unfinished records become explicit interrupted failures; they are never displayed as successful or automatically rerun under a different environment. Submit a new request key to rerun. Thread pools are limited for measurement, and the forest uses `n_jobs=1`.

Default schema creation is appropriate for this bounded prototype. It does not include rolling database migrations, a distributed durable task broker, multi-tenant access control or production deployment automation. Keep the app on loopback or place it behind appropriate authentication before exposing it to other users.

## PostgreSQL and optional Docker

The complete Compose stack builds the React frontend and Python backend, starts PostgreSQL and retains database and artifact volumes:

```sh
docker compose up -d --build --wait
docker compose exec -T app python -m evalops check
```

Then open http://127.0.0.1:8075. `docker compose down` stops services while retaining volumes. The Compose credentials are for local development. For PostgreSQL without Docker, configure `DATABASE_URL` with a `postgresql+psycopg://` connection URL and keep a durable `EVALOPS_RUNTIME` directory for artifacts.

## API and automation

Interactive API documentation is at `/docs`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/dashboard` | Registry, recent evaluation history and dataset metadata |
| `POST /api/models` | Train/register an immutable supported model version |
| `POST /api/evaluations` | Queue an evaluation with policy, scenario and optional reference |
| `GET /api/evaluations/{id}` | Inspect status, metrics, gate decisions and fingerprints |
| `GET /api/evaluations/{id}/samples.csv` | Download raw attempt records |
| `GET /api/evaluations/{id}/report.json` | Download complete evaluation evidence |
| `POST /api/demo` | Idempotently populate the real-data demonstration |

```sh
python -m evalops seed
python -m evalops check
python -m evalops export --output results/demo.json
```

`check` exits unsuccessfully if the expected qualification, candidate pass, weak-control rejection or fault rejection does not occur. This makes release-rule behavior reviewable in CI. It is not a production model promotion command.

## Develop and verify

Normal users can run the included frontend build. Frontend development requires Node 24 and pnpm 11:

```sh
pnpm --dir web install --frozen-lockfile
pnpm --dir web test
pnpm --dir web run build
python -m pytest -q
```

The Vite dev server (`pnpm --dir web dev`) proxies `/api` to port 8075. TypeScript compilation is part of the production build. The lockfile and explicit esbuild permission are committed.

Tests cover real-data split isolation, immutable model versions, idempotency, gate boundaries, missing measurements, artifact corruption, incompatible references, all-failed scenarios, interruption recovery, background API evaluation and evidence exports. Frontend tests cover decision labels, unavailable measurements and gate units. GitHub Actions tests SQLite and PostgreSQL, builds/tests the frontend, and verifies the complete Compose application.

See [EXPERIMENTS.md](EXPERIMENTS.md) and [results/demo.json](results/demo.json) for measured evidence. These are local measurements; timing and cost estimates will vary across hosts. Use a fresh reference after environment changes.

Tech stack: Python 3.11, FastAPI, PostgreSQL, SQLAlchemy, SQLite, pandas, NumPy, scikit-learn, React, TypeScript, Vite, pytest, Vitest, Docker, GitHub Actions.
