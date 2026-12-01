from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class RegisterModel(StrictModel):
    version: str = Field(pattern=r"^[a-z][a-z0-9-]{2,59}$")
    kind: Literal["linear", "forest", "control"]
    seed: int = Field(default=23, ge=0, le=100000)
    trees: int = Field(default=64, ge=8, le=256)
    regularization: float = Field(default=1., gt=0, le=100)


class Policy(StrictModel):
    name: str = Field(default="standard-v1", pattern=r"^[a-z][a-z0-9-]{2,59}$")
    min_effective_accuracy: float = Field(default=.68, ge=0, le=1)
    max_accuracy_drop: float = Field(default=.03, ge=0, le=1)
    min_reliability: float = Field(default=.99, ge=0, le=1)
    max_p95_ms: float = Field(default=25., gt=0, le=10000)
    max_p95_increase_ms: float = Field(default=10., ge=0, le=10000)
    max_cost_per_1000_usd: float = Field(default=.01, gt=0, le=1000)
    cpu_hour_usd: float = Field(default=.06, gt=0, le=1000)


class Scenario(StrictModel):
    name: str = Field(default="clean-v1", pattern=r"^[a-z][a-z0-9-]{2,59}$")
    repeats: int = Field(default=2, ge=1, le=5)
    noise_std: float = Field(default=0., ge=0, le=2)
    failure_every: int = Field(default=0, ge=0, le=1000)
    delay_ms: float = Field(default=0., ge=0, le=10)
    deadline_ms: float = Field(default=100., gt=0, le=5000)
    seed: int = Field(default=23, ge=0, le=100000)


class EvaluationRequest(StrictModel):
    model_version: str = Field(pattern=r"^[a-z][a-z0-9-]{2,59}$")
    baseline_run_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    policy: Policy = Field(default_factory=Policy)
    scenario: Scenario = Field(default_factory=Scenario)
    request_key: str = Field(pattern=r"^[A-Za-z0-9_-]{8,80}$")
