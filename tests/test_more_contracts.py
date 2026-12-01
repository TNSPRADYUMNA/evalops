from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import os

from sqlalchemy import delete

from evalops.schemas import EvaluationRequest, Policy, RegisterModel, Scenario
from evalops.service import Service
from evalops.store import Evaluation, ModelVersion


def fresh(tmp_path):
    service = Service(os.getenv("TEST_DATABASE_URL"), tmp_path)
    with service.sessions.begin() as db:
        db.execute(delete(Evaluation))
        db.execute(delete(ModelVersion))
    service.register(RegisterModel(version="concurrent-linear",kind="linear"))
    return service


def test_concurrent_duplicate_requests_create_one_record(tmp_path):
    service = fresh(tmp_path)
    try:
        request = EvaluationRequest(model_version="concurrent-linear",request_key=uuid4().hex)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _:service.submit(request,background=False),range(2)))
        assert results[0]["id"] == results[1]["id"]
        assert len(service.runs()) == 1
        assert service.get(results[0]["id"])["status"] == "completed"
    finally:
        service.close()


def test_deadline_failures_are_retained_as_failures(tmp_path):
    service = fresh(tmp_path)
    try:
        request = EvaluationRequest(model_version="concurrent-linear",request_key=uuid4().hex,
                                    scenario=Scenario(name="deadline-test",delay_ms=1,deadline_ms=.01,repeats=1))
        result = service.submit(request,background=False)
        assert result["metrics"]["reliability"] == 0
        assert result["gates"]["decision"] == "FAIL"
        assert all(sample["error"] == "deadline_exceeded" for sample in service.samples(result["id"]))
    finally:
        service.close()


def test_new_policy_keeps_old_snapshot_unchanged(tmp_path):
    service = fresh(tmp_path)
    try:
        first = service.submit(EvaluationRequest(model_version="concurrent-linear",request_key=uuid4().hex),background=False)
        second = service.submit(EvaluationRequest(model_version="concurrent-linear",request_key=uuid4().hex,
                                                  policy=Policy(name="stricter-v2",min_effective_accuracy=.99)),background=False)
        assert first["snapshot"]["policy_sha256"] != second["snapshot"]["policy_sha256"]
        assert service.get(first["id"])["request"]["policy"]["min_effective_accuracy"] == .68
        assert second["gates"]["decision"] == "FAIL"
    finally:
        service.close()
