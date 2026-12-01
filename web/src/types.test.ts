import { describe, it, expect } from "vitest";
import { percent, latency, verdict, ruleValue, Run } from "./types";
describe("result presentation", () => {
  it("distinguishes unavailable measurements from zero", () => {
    expect(percent(null)).toBe("—");
    expect(percent(0)).toBe("0.0%");
    expect(latency(undefined)).toBe("—");
  });
  it("distinguishes reference qualification from candidate eligibility", () => {
    const run = {
      status: "completed",
      gates: { decision: "PASS" },
      baseline_run_id: null,
    } as Run;
    expect(verdict(run)).toBe("Qualified");
    expect(verdict({ ...run, baseline_run_id: "reference" })).toBe("Eligible");
    expect(
      verdict({ ...run, gates: { decision: "FAIL", rules: [], scope: "" } }),
    ).toBe("Blocked");
  });
  it("does not render a crashed evaluation as a gate pass", () => {
    expect(verdict({ status: "failed", gates: null } as Run)).toBe("Error");
  });
  it("formats accuracy regression as percentage points instead of milliseconds", () => {
    expect(ruleValue("Accuracy regression", 0.03)).toBe("3.0 pp");
    expect(ruleValue("p95 latency", 2)).toBe("2.000 ms");
  });
});
