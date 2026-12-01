from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from importlib.metadata import version as package_version
import json
import platform
import time
from uuid import uuid4

import joblib
import numpy as np
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, balanced_accuracy_score, confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from threadpoolctl import threadpool_limits

from .data import dataset, file_sha, fingerprint
from .gates import decide
from .schemas import EvaluationRequest, RegisterModel
from .store import Evaluation, ModelVersion, canonical, create_store


def now():
    return datetime.now(timezone.utc).isoformat()


def environment():
    return {"python": platform.python_version(), "platform": platform.platform(), "processor": platform.processor(), "host": platform.node(),
            "packages": {name: package_version(name) for name in ("scikit-learn", "numpy", "pandas", "joblib")}}


def wilson(correct, total):
    if not total:
        return None
    z, p = 1.96, correct/total
    center = (p+z*z/(2*total))/(1+z*z/total)
    radius = z*np.sqrt(p*(1-p)/total+z*z/(4*total*total))/(1+z*z/total)
    return [max(0., float(center-radius)), min(1., float(center+radius))]


class Conflict(ValueError):
    pass


class Service:
    def __init__(self, database_url=None, runtime=None):
        self.engine, self.sessions, self.runtime = create_store(database_url, runtime)
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="evalops")
        self.data = dataset()
        with self.sessions.begin() as db:
            for row in db.scalars(select(Evaluation).where(Evaluation.status.in_(["queued", "running"]))):
                row.status = "failed"
                row.error = "Worker interrupted by process restart. Submit a new request key to rerun."
                row.finished_at = now()

    def close(self):
        self.pool.shutdown(wait=True)
        self.engine.dispose()

    def register(self, request: RegisterModel):
        definition = request.model_dump()
        with self.sessions() as db:
            existing = db.get(ModelVersion, request.version)
            if existing:
                if json.loads(existing.definition_json) == definition:
                    return self.model_view(existing)
                raise Conflict("Model versions are immutable; choose a new version name")
        if request.kind == "linear":
            model = make_pipeline(StandardScaler(), LogisticRegression(C=request.regularization, max_iter=1000, random_state=request.seed))
        elif request.kind == "forest":
            model = RandomForestClassifier(n_estimators=request.trees, max_depth=10, min_samples_leaf=2, n_jobs=1, random_state=request.seed)
        else:
            model = DummyClassifier(strategy="most_frequent")
        model.fit(self.data["x_train"], self.data["y_train"])
        artifact = uuid4().hex + ".joblib"
        path = self.runtime / artifact
        joblib.dump(model, path)
        record = ModelVersion(version=request.version, created_at=now(), definition_json=canonical(definition), artifact_name=artifact,
                              artifact_sha256=file_sha(path), dataset_sha256=self.data["dataset_sha256"], split_sha256=self.data["split_sha256"],
                              environment_json=canonical(environment()))
        try:
            with self.sessions.begin() as db:
                db.add(record)
        except IntegrityError:
            path.unlink(missing_ok=True)
            raise Conflict("Version was registered concurrently; reload the registry")
        return self.model_view(record)

    @staticmethod
    def model_view(row):
        return {"version": row.version, "created_at": row.created_at, "definition": json.loads(row.definition_json),
                "artifact_sha256": row.artifact_sha256, "dataset_sha256": row.dataset_sha256, "split_sha256": row.split_sha256,
                "environment": json.loads(row.environment_json)}

    def models(self):
        with self.sessions() as db:
            return [self.model_view(row) for row in db.scalars(select(ModelVersion).order_by(ModelVersion.created_at))]

    def submit(self, request: EvaluationRequest, background=True):
        payload = request.model_dump()
        request_hash = fingerprint(payload)
        with self.sessions.begin() as db:
            existing = db.scalar(select(Evaluation).where(Evaluation.request_key == request.request_key))
            if existing:
                if existing.request_sha256 != request_hash:
                    raise Conflict("Request key already belongs to a different evaluation")
                return self.run_view(existing)
            model = db.get(ModelVersion, request.model_version)
            if not model:
                raise LookupError("Model version not found")
            if model.dataset_sha256 != self.data["dataset_sha256"] or model.split_sha256 != self.data["split_sha256"]:
                raise Conflict("Dataset changed since training; register a new model version")
            baseline_metrics = None
            if request.baseline_run_id:
                baseline = db.get(Evaluation, request.baseline_run_id)
                if not baseline or baseline.status != "completed":
                    raise Conflict("Baseline must be a completed evaluation")
                if json.loads(baseline.gates_json)["decision"] != "PASS":
                    raise Conflict("Baseline must pass its qualification gates")
                previous = json.loads(baseline.request_json)
                snapshot = json.loads(baseline.snapshot_json)
                if previous["scenario"] != payload["scenario"] or snapshot["split_sha256"] != self.data["split_sha256"]:
                    raise Conflict("Baseline must use the identical scenario and data split")
                if snapshot["dataset_sha256"] != self.data["dataset_sha256"] or snapshot["environment"] != environment():
                    raise Conflict("Baseline data or runtime environment differs; rerun the reference")
                if previous["policy"]["cpu_hour_usd"] != request.policy.cpu_hour_usd:
                    raise Conflict("Baseline and candidate must use the same CPU-hour pricing")
                baseline_metrics = json.loads(baseline.metrics_json)
            identifier = uuid4().hex
            snapshot = {"artifact_sha256": model.artifact_sha256, "dataset_sha256": model.dataset_sha256, "split_sha256": model.split_sha256,
                        "scenario_sha256": fingerprint(payload["scenario"]), "policy_sha256": fingerprint(payload["policy"]),
                        "environment": environment(), "baseline_metrics": baseline_metrics, "dataset": self.data["manifest"]}
            row = Evaluation(id=identifier, request_key=request.request_key, request_sha256=request_hash, model_version=request.model_version,
                             baseline_run_id=request.baseline_run_id, status="queued", created_at=now(), request_json=canonical(payload),
                             snapshot_json=canonical(snapshot))
            db.add(row)
            try:
                db.flush()
            except IntegrityError:
                db.rollback()
                with self.sessions() as retry:
                    existing = retry.scalar(select(Evaluation).where(Evaluation.request_key == request.request_key))
                    if existing and existing.request_sha256 == request_hash:
                        return self.run_view(existing)
                raise Conflict("Request key was submitted concurrently with different content")
            response = self.run_view(row)
        if background:
            self.pool.submit(self.execute, identifier)
        else:
            self.execute(identifier)
            response = self.get(identifier)
        return response

    def execute(self, identifier):
        try:
            with self.sessions.begin() as db:
                row = db.get(Evaluation, identifier)
                if not row or row.status != "queued":
                    return
                row.status = "running"
                request = json.loads(row.request_json)
                snapshot = json.loads(row.snapshot_json)
                model = db.get(ModelVersion, row.model_version)
                path = self.runtime / model.artifact_name
            if file_sha(path) != snapshot["artifact_sha256"]:
                raise ValueError("Model artifact checksum mismatch")
            # Only server-generated registry artifacts are loaded. No uploaded pickle or arbitrary paths are accepted.
            predictor = joblib.load(path)
            with threadpool_limits(limits=1):
                metrics, samples = self.measure(predictor, request["scenario"], request["policy"])
            gates = decide(metrics, request["policy"], snapshot["baseline_metrics"])
            with self.sessions.begin() as db:
                row = db.get(Evaluation, identifier)
                row.status, row.finished_at = "completed", now()
                row.metrics_json, row.samples_json, row.gates_json = canonical(metrics), canonical(samples), canonical(gates)
        except Exception as exc:
            with self.sessions.begin() as db:
                row = db.get(Evaluation, identifier)
                if row:
                    row.status, row.finished_at, row.error = "failed", now(), str(exc)[:500]

    def measure(self, model, scenario, policy):
        x, y = self.data["x_test"], self.data["y_test"]
        rng = np.random.default_rng(scenario["seed"])
        inputs = np.tile(x, (scenario["repeats"], 1))
        if scenario["noise_std"]:
            inputs += rng.normal(0, scenario["noise_std"], inputs.shape) * self.data["scale"]
        targets = np.tile(y, scenario["repeats"])
        identifiers = np.tile(self.data["row_ids"], scenario["repeats"])
        for image in x[:20]:
            model.predict_proba(image[None])
        samples = []
        cpu_start = time.thread_time()
        wall_start = time.perf_counter()
        for i, (image, target) in enumerate(zip(inputs, targets)):
            start = time.perf_counter_ns()
            error, predicted, probability = None, None, None
            try:
                if scenario["delay_ms"]:
                    time.sleep(scenario["delay_ms"]/1000)
                if scenario["failure_every"] and (i+1) % scenario["failure_every"] == 0:
                    raise RuntimeError("injected_connector_failure")
                scores = model.predict_proba(image[None])[0]
                if len(scores) != 2 or not np.isfinite(scores).all() or np.any(scores < 0) or np.any(scores > 1) or not np.isclose(scores.sum(), 1):
                    raise ValueError("invalid_model_response")
                predicted, probability = int(np.argmax(scores)), float(scores[1])
            except Exception as exc:
                error = str(exc)[:100]
            duration = (time.perf_counter_ns()-start)/1e6
            if error is None and duration > scenario["deadline_ms"]:
                error = "deadline_exceeded"
            samples.append({"attempt": i, "row_id": int(identifiers[i]), "target": int(target), "prediction": predicted,
                            "probability": probability, "latency_ms": duration, "success": error is None, "error": error})
        wall_seconds, cpu_seconds = time.perf_counter()-wall_start, time.thread_time()-cpu_start
        successful = [row for row in samples if row["success"]]
        truth = [row["target"] for row in successful]
        predicted = [row["prediction"] for row in successful]
        correct = sum(row["prediction"] == row["target"] and row["success"] for row in samples)
        # Repeated rows provide timing samples, not independent accuracy observations.
        first = samples[:len(y)]
        first_correct = sum(row["prediction"] == row["target"] and row["success"] for row in first)
        latency = [row["latency_ms"] for row in samples]
        return {"attempts": len(samples), "unique_test_rows": len(y), "successful": len(successful), "failed": len(samples)-len(successful),
                "accuracy": float(accuracy_score(truth, predicted)) if successful else None,
                "effective_accuracy": correct/len(samples), "effective_accuracy_95ci_first_repeat": wilson(first_correct, len(first)),
                "balanced_accuracy": float(balanced_accuracy_score(truth, predicted)) if successful else None,
                "f1": float(f1_score(truth, predicted, zero_division=0)) if successful else None,
                "precision": float(precision_score(truth, predicted, zero_division=0)) if successful else None,
                "recall": float(recall_score(truth, predicted, zero_division=0)) if successful else None,
                "roc_auc": float(roc_auc_score(truth, [row["probability"] for row in successful])) if len(set(truth)) == 2 else None,
                "confusion_matrix": confusion_matrix(truth, predicted, labels=[0,1]).tolist() if successful else [[0,0],[0,0]],
                "reliability": len(successful)/len(samples), "p50_ms": float(np.median(latency)), "p95_ms": float(np.quantile(latency,.95)),
                "p99_ms": float(np.quantile(latency,.99)), "throughput_per_second": len(samples)/wall_seconds,
                "wall_seconds": wall_seconds, "thread_cpu_seconds": cpu_seconds,
                "cost_per_1000_usd": cpu_seconds/3600*policy["cpu_hour_usd"]/len(samples)*1000,
                "cost_basis": "Estimated one-thread CPU time × configured hourly price; not billed or full-service cost",
                "injected_failures": sum(row["error"] == "injected_connector_failure" for row in samples)}, samples

    def run_view(self, row, detail=False):
        result = {"id": row.id, "model_version": row.model_version, "baseline_run_id": row.baseline_run_id, "status": row.status,
                  "created_at": row.created_at, "finished_at": row.finished_at, "request": json.loads(row.request_json),
                  "metrics": json.loads(row.metrics_json) if row.metrics_json else None,
                  "gates": json.loads(row.gates_json) if row.gates_json else None, "error": row.error}
        if detail:
            result["snapshot"] = json.loads(row.snapshot_json)
        return result

    def get(self, identifier):
        with self.sessions() as db:
            row = db.get(Evaluation, identifier)
            if not row:
                raise LookupError("Evaluation not found")
            return self.run_view(row, detail=True)

    def runs(self):
        with self.sessions() as db:
            return [self.run_view(row) for row in db.scalars(select(Evaluation).order_by(Evaluation.created_at.desc()).limit(200))]

    def samples(self, identifier):
        with self.sessions() as db:
            row = db.get(Evaluation, identifier)
            if not row:
                raise LookupError("Evaluation not found")
            return json.loads(row.samples_json or "[]")

    def demo(self):
        for model in [RegisterModel(version="wine-linear-v1", kind="linear"), RegisterModel(version="wine-forest-v2", kind="forest"),
                      RegisterModel(version="wine-control-v0", kind="control")]:
            self.register(model)
        from .schemas import Policy
        demonstration_policy = Policy(name="demonstration-v2", max_p95_ms=250, max_p95_increase_ms=200)
        baseline = self.submit(EvaluationRequest(model_version="wine-linear-v1", policy=demonstration_policy, request_key="demo-baseline-v2"), background=False)
        if baseline["status"] != "completed":
            raise RuntimeError("Reference evaluation failed; inspect its error")
        candidate = self.submit(EvaluationRequest(model_version="wine-forest-v2", policy=demonstration_policy, baseline_run_id=baseline["id"], request_key="demo-candidate-v2"), background=False)
        control = self.submit(EvaluationRequest(model_version="wine-control-v0", policy=demonstration_policy, baseline_run_id=baseline["id"], request_key="demo-control-v2"), background=False)
        from .schemas import Scenario
        fault = self.submit(EvaluationRequest(model_version="wine-forest-v2", policy=demonstration_policy, scenario=Scenario(name="faults-v1", failure_every=10), request_key="demo-fault-v2"), background=False)
        return {"baseline": baseline, "candidate": candidate, "control": control, "fault": fault}
