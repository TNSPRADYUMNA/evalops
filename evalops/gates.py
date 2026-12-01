"""Pure, explainable release decisions; absent measurements fail closed."""
import math


def decide(metrics, policy, baseline=None):
    rules = []
    def check(name, measured, limit, direction, detail):
        valid = measured is not None and math.isfinite(measured)
        passed = valid and (measured >= limit if direction == "min" else measured <= limit)
        rules.append({"name": name, "measured": measured, "limit": limit, "direction": direction, "passed": bool(passed), "detail": detail})
    check("Effective accuracy", metrics.get("effective_accuracy"), policy["min_effective_accuracy"], "min", "Correct responses / all attempts, including failures")
    check("Reliability", metrics.get("reliability"), policy["min_reliability"], "min", "Successful responses within deadline / all attempts")
    check("p95 latency", metrics.get("p95_ms"), policy["max_p95_ms"], "max", "Prediction wall time, including configured delay")
    check("Estimated cost / 1,000", metrics.get("cost_per_1000_usd"), policy["max_cost_per_1000_usd"], "max", "Measured process CPU time × configured CPU-hour price")
    if baseline is not None:
        check("Accuracy regression", None if metrics.get("effective_accuracy") is None else baseline["effective_accuracy"]-metrics["effective_accuracy"],
              policy["max_accuracy_drop"], "max", "Baseline accuracy minus candidate accuracy; fraction, not relative percent")
        check("p95 latency increase", None if metrics.get("p95_ms") is None else metrics["p95_ms"]-baseline["p95_ms"],
              policy["max_p95_increase_ms"], "max", "Candidate p95 minus baseline p95, in milliseconds")
    return {"decision": "PASS" if all(r["passed"] for r in rules) else "FAIL", "rules": rules,
            "scope": "Candidate release eligibility" if baseline else "Reference qualification only; no candidate comparison"}
