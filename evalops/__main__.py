import argparse
import json
from pathlib import Path

from .service import Service


def main():
    parser = argparse.ArgumentParser(description="EvalOps model evaluation and release-gating lab")
    parser.add_argument("command", choices=["seed", "serve", "export", "check"])
    parser.add_argument("--output", default="results/demo.json")
    parser.add_argument("--port", type=int, default=8075)
    args = parser.parse_args()
    if args.command == "serve":
        import uvicorn
        uvicorn.run("evalops.api:app", host="127.0.0.1", port=args.port, workers=1)
        return
    service = Service()
    try:
        if args.command in {"seed", "check"}:
            result = service.demo()
            for name, run in result.items():
                print(name, run["status"], run["gates"]["decision"] if run["gates"] else run["error"])
            if args.command == "check":
                assert result["baseline"]["gates"]["decision"] == "PASS"
                assert result["candidate"]["gates"]["decision"] == "PASS"
                assert result["control"]["gates"]["decision"] == "FAIL"
                assert result["fault"]["gates"]["decision"] == "FAIL"
                print("Verified: qualified reference, passing candidate, rejected control and injected-fault run")
        else:
            destination = Path(args.output)
            destination.parent.mkdir(parents=True, exist_ok=True)
            result = {"models": service.models(), "runs": [service.get(run["id"]) for run in service.runs()],
                      "dataset": service.data["manifest"], "scope": "Local CPU cost estimate, not actual cloud billing or production monitoring"}
            destination.write_text(json.dumps(result, indent=2, allow_nan=False)+"\n", encoding="utf-8", newline="\n")
            print(destination)
    finally:
        service.close()


if __name__ == "__main__":
    main()
