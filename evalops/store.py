import json
import os
from pathlib import Path

from sqlalchemy import Column, Float, ForeignKey, Integer, String, Text, create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

ROOT = Path(__file__).resolve().parents[1]


class Base(DeclarativeBase):
    pass


class ModelVersion(Base):
    __tablename__ = "model_versions"
    version = Column(String(60), primary_key=True)
    created_at = Column(String(40), nullable=False)
    definition_json = Column(Text, nullable=False)
    artifact_sha256 = Column(String(64), nullable=False)
    artifact_name = Column(String(100), nullable=False)
    dataset_sha256 = Column(String(64), nullable=False)
    split_sha256 = Column(String(64), nullable=False)
    environment_json = Column(Text, nullable=False)


class Evaluation(Base):
    __tablename__ = "evaluations"
    id = Column(String(32), primary_key=True)
    request_key = Column(String(80), nullable=False, unique=True)
    request_sha256 = Column(String(64), nullable=False)
    model_version = Column(String(60), ForeignKey("model_versions.version"), nullable=False)
    baseline_run_id = Column(String(32), ForeignKey("evaluations.id"), nullable=True)
    status = Column(String(20), nullable=False)
    created_at = Column(String(40), nullable=False)
    finished_at = Column(String(40), nullable=True)
    request_json = Column(Text, nullable=False)
    snapshot_json = Column(Text, nullable=False)
    metrics_json = Column(Text, nullable=True)
    gates_json = Column(Text, nullable=True)
    error = Column(Text, nullable=True)
    samples_json = Column(Text, nullable=True)


def create_store(url=None, runtime=None):
    directory = Path(runtime or os.getenv("EVALOPS_RUNTIME", str(ROOT / "runtime/current"))).resolve()
    directory.mkdir(parents=True, exist_ok=True)
    database = url or os.getenv("DATABASE_URL", "sqlite:///" + (directory / "evalops.db").as_posix())
    engine = create_engine(database, pool_pre_ping=True, connect_args={"check_same_thread": False, "timeout": 30} if database.startswith("sqlite") else {})
    if database.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def setup(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("PRAGMA journal_mode=WAL")
    Base.metadata.create_all(engine)
    return engine, sessionmaker(engine, expire_on_commit=False), directory


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
