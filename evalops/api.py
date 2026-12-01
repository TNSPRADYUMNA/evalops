from contextlib import asynccontextmanager
import io
import json
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
import pandas as pd

from .schemas import EvaluationRequest, RegisterModel
from .service import Conflict, Service
from .store import ROOT


def create_app(database_url=None, runtime=None):
    @asynccontextmanager
    async def lifespan(app):
        app.state.service = Service(database_url, runtime)
        yield
        app.state.service.close()

    app = FastAPI(title="EvalOps", version="1.0.0", lifespan=lifespan,
                  description="Single-operator model evaluation and release qualification. No production deployment is performed.")

    @app.exception_handler(Conflict)
    async def conflict(_, exc):
        from fastapi.responses import JSONResponse
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @app.exception_handler(LookupError)
    async def missing(_, exc):
        from fastapi.responses import JSONResponse
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @app.get("/api/health")
    def health():
        return {"status": "ok", "version": "1.0.0"}

    @app.get("/api/dashboard")
    def dashboard():
        service = app.state.service
        return {"models": service.models(), "runs": service.runs(), "dataset": {**service.data["manifest"],
                "dataset_sha256": service.data["dataset_sha256"], "split_sha256": service.data["split_sha256"],
                "name": "Kaggle Red Wine Quality", "source": "https://www.kaggle.com/datasets/uciml/red-wine-quality-cortez-et-al-2009"}}

    @app.post("/api/models", status_code=201)
    def register(request: RegisterModel):
        return app.state.service.register(request)

    @app.post("/api/evaluations", status_code=202)
    def submit(request: EvaluationRequest):
        return app.state.service.submit(request)

    @app.get("/api/evaluations/{identifier}")
    def get(identifier: str):
        return app.state.service.get(identifier)

    @app.get("/api/evaluations/{identifier}/samples.csv")
    def samples(identifier: str):
        rows = app.state.service.samples(identifier)
        content = pd.DataFrame(rows).to_csv(index=False)
        return Response(content, media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="evaluation-samples.csv"'})

    @app.get("/api/evaluations/{identifier}/report.json")
    def report(identifier: str):
        return {**app.state.service.get(identifier), "samples": app.state.service.samples(identifier)}

    @app.post("/api/demo")
    def demo():
        result = app.state.service.demo()
        return {name: {"id": run["id"], "status": run["status"], "gates": run["gates"]} for name, run in result.items()}

    frontend = ROOT / "web/dist"
    if frontend.exists():
        app.mount("/", StaticFiles(directory=frontend, html=True), name="dashboard")
    return app


app = create_app()
