import json
import os
import time
from uuid import uuid4

from fastapi.testclient import TestClient
import numpy as np
import pytest
from sqlalchemy import delete, select

from evalops.api import create_app
from evalops.data import dataset
from evalops.gates import decide
from evalops.schemas import EvaluationRequest, Policy, RegisterModel, Scenario
from evalops.service import Conflict, Service
from evalops.store import Evaluation, ModelVersion


@pytest.fixture
def service(tmp_path):
    instance = Service(os.getenv("TEST_DATABASE_URL"), tmp_path)
    with instance.sessions.begin() as db:
        db.execute(delete(Evaluation))
        db.execute(delete(ModelVersion))
    yield instance
    instance.close()


def register(service, name="linear-test"):
    return service.register(RegisterModel(version=name, kind="linear"))


def request(version="linear-test", **kwargs):
    return EvaluationRequest(model_version=version, request_key=uuid4().hex, **kwargs)


def test_real_data_split_has_no_feature_overlap():
    data = dataset()
    assert data["manifest"]["raw_rows"] == 1599
    assert set(data["manifest"]["train_rows"]).isdisjoint(data["manifest"]["test_rows"])
    train = {row.tobytes() for row in data["x_train"]}
    assert all(row.tobytes() not in train for row in data["x_test"])
    assert set(data["y_test"]) == {0,1}


def test_gates_fail_closed_and_enforce_boundary():
    policy = Policy().model_dump()
    metrics = {"effective_accuracy":.68,"reliability":.99,"p95_ms":25.,"cost_per_1000_usd":.01}
    assert decide(metrics, policy)["decision"] == "PASS"
    assert decide({**metrics,"effective_accuracy":None}, policy)["decision"] == "FAIL"
    assert decide({**metrics,"p95_ms":float("nan")}, policy)["decision"] == "FAIL"
    baseline = {**metrics,"effective_accuracy":.8}
    assert decide(metrics, policy, baseline)["decision"] == "FAIL"


def test_model_version_is_immutable(service):
    first = register(service)
    assert register(service)["artifact_sha256"] == first["artifact_sha256"]
    with pytest.raises(Conflict):
        service.register(RegisterModel(version="linear-test",kind="control"))


def test_evaluation_is_idempotent_and_key_reuse_is_rejected(service):
    register(service)
    req = request()
    first = service.submit(req, background=False)
    second = service.submit(req, background=False)
    assert first["id"] == second["id"]
    assert len(service.runs()) == 1
    assert first["status"] == "completed"
    assert first["gates"]["decision"] == "PASS"
    changed = req.model_copy(update={"scenario":Scenario(name="noisy-v1",noise_std=.5)})
    with pytest.raises(Conflict):
        service.submit(changed, background=False)


def test_artifact_tamper_fails_without_replacement(service):
    register(service)
    with service.sessions() as db:
        model = db.get(ModelVersion,"linear-test")
        path = service.runtime / model.artifact_name
    path.write_bytes(b"invalid artifact")
    result = service.submit(request(),background=False)
    assert result["status"] == "failed"
    assert "checksum" in result["error"]
    assert result["metrics"] is None


def test_baseline_requires_matching_scenario_and_pricing(service):
    register(service)
    baseline = service.submit(request(),background=False)
    with pytest.raises(Conflict, match="scenario"):
        service.submit(request(baseline_run_id=baseline["id"],scenario=Scenario(name="faults-v1",failure_every=10)),background=False)
    with pytest.raises(Conflict, match="pricing"):
        service.submit(request(baseline_run_id=baseline["id"],policy=Policy(cpu_hour_usd=.08)),background=False)


def test_all_failed_calls_have_zero_effective_accuracy(service):
    register(service)
    result = service.submit(request(scenario=Scenario(name="all-fail-v1",failure_every=1)),background=False)
    assert result["metrics"]["accuracy"] is None
    assert result["metrics"]["effective_accuracy"] == 0
    assert result["metrics"]["reliability"] == 0
    assert result["metrics"]["successful"] == 0
    assert result["gates"]["decision"] == "FAIL"
    with pytest.raises(Conflict, match="qualification"):
        service.submit(request(baseline_run_id=result["id"],scenario=Scenario(name="all-fail-v1",failure_every=1)),background=False)


def test_demo_passes_candidate_and_blocks_regressions(service):
    demo = service.demo()
    assert {key:row["gates"]["decision"] for key,row in demo.items()} == {"baseline":"PASS","candidate":"PASS","control":"FAIL","fault":"FAIL"}
    assert demo["fault"]["metrics"]["injected_failures"] > 0
    assert demo["fault"]["metrics"]["reliability"] < .99
    assert demo["candidate"]["snapshot"]["baseline_metrics"] == demo["baseline"]["metrics"]
    for row in demo.values():
        metrics = row["metrics"]
        assert metrics["successful"] + metrics["failed"] == metrics["attempts"]
        assert sum(map(sum,metrics["confusion_matrix"])) == metrics["successful"]
        expected = metrics["thread_cpu_seconds"]/3600*.06/metrics["attempts"]*1000
        assert np.isclose(expected,metrics["cost_per_1000_usd"])


def test_restart_marks_unfinished_jobs_failed_and_retains_snapshots(service, monkeypatch):
    register(service)
    monkeypatch.setattr(service.pool,"submit",lambda *args:None)
    queued = service.submit(request())
    runtime, database_url = service.runtime, service.engine.url.render_as_string(hide_password=False)
    # The single-worker deployment contract permits a restart only after the old worker stops.
    service.pool.shutdown(wait=True)
    restarted = Service(database_url,runtime)
    try:
        restored = restarted.get(queued["id"])
        assert restored["status"] == "failed"
        assert "restart" in restored["error"]
        assert restored["snapshot"]["dataset_sha256"] == service.data["dataset_sha256"]
    finally:
        restarted.close()


def test_api_queue_validation_and_exports(tmp_path):
    app = create_app(database_url=os.getenv("TEST_DATABASE_URL"), runtime=tmp_path)
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
        assert client.post("/api/models",json={"version":"api-linear-v1","kind":"linear"}).status_code == 201
        bad = client.post("/api/models",json={"version":"../../bad","kind":"linear"})
        assert bad.status_code == 422
        assert client.get("/api/evaluations/does-not-exist").status_code == 404
        req = request("api-linear-v1").model_dump()
        response = client.post("/api/evaluations",json=req)
        assert response.status_code == 202
        identifier = response.json()["id"]
        deadline = time.monotonic()+20
        while time.monotonic() < deadline:
            run = client.get(f"/api/evaluations/{identifier}").json()
            if run["status"] not in {"queued","running"}:
                break
            time.sleep(.02)
        assert run["status"] == "completed"
        assert client.post("/api/evaluations",json=req).json()["id"] == identifier
        report = client.get(f"/api/evaluations/{identifier}/report.json").json()
        assert len(report["samples"]) == run["metrics"]["attempts"]
        csv = client.get(f"/api/evaluations/{identifier}/samples.csv")
        assert csv.status_code == 200 and "latency_ms" in csv.text
        assert client.get("/api/dashboard").json()["models"]
