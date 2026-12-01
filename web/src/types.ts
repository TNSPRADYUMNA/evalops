export type Policy = {
  name: string;
  min_effective_accuracy: number;
  max_accuracy_drop: number;
  min_reliability: number;
  max_p95_ms: number;
  max_p95_increase_ms: number;
  max_cost_per_1000_usd: number;
  cpu_hour_usd: number;
};
export type Scenario = {
  name: string;
  repeats: number;
  noise_std: number;
  failure_every: number;
  delay_ms: number;
  deadline_ms: number;
  seed: number;
};
export type Rule = {
  name: string;
  measured: number | null;
  limit: number;
  direction: "min" | "max";
  passed: boolean;
  detail: string;
};
export type Metrics = {
  effective_accuracy: number;
  accuracy: number | null;
  reliability: number;
  p50_ms: number;
  p95_ms: number;
  cost_per_1000_usd: number;
  attempts: number;
  successful: number;
  failed: number;
  unique_test_rows: number;
  thread_cpu_seconds: number;
  wall_seconds: number;
  confusion_matrix: number[][];
  f1: number | null;
};
export type Run = {
  id: string;
  model_version: string;
  baseline_run_id: string | null;
  status: string;
  created_at: string;
  finished_at: string | null;
  request: { scenario: Scenario; policy: Policy };
  metrics: Metrics | null;
  gates: { decision: "PASS" | "FAIL"; rules: Rule[]; scope: string } | null;
  error: string | null;
  snapshot?: {
    artifact_sha256: string;
    dataset_sha256: string;
    split_sha256: string;
    policy_sha256: string;
    scenario_sha256: string;
  };
};
export type Model = {
  version: string;
  created_at: string;
  definition: {
    kind: string;
    seed: number;
    trees: number;
    regularization: number;
  };
  artifact_sha256: string;
  split_sha256: string;
};
export type Dashboard = {
  models: Model[];
  runs: Run[];
  dataset: {
    name: string;
    source: string;
    raw_rows: number;
    unique_rows: number;
    train_rows: number[];
    test_rows: number[];
    dataset_sha256: string;
  };
};
export const policy: Policy = {
  name: "standard-v1",
  min_effective_accuracy: 0.68,
  max_accuracy_drop: 0.03,
  min_reliability: 0.99,
  max_p95_ms: 25,
  max_p95_increase_ms: 10,
  max_cost_per_1000_usd: 0.01,
  cpu_hour_usd: 0.06,
};
export const scenarios: Record<string, Scenario> = {
  clean: {
    name: "clean-v1",
    repeats: 2,
    noise_std: 0,
    failure_every: 0,
    delay_ms: 0,
    deadline_ms: 100,
    seed: 23,
  },
  noise: {
    name: "noisy-v1",
    repeats: 2,
    noise_std: 0.2,
    failure_every: 0,
    delay_ms: 0,
    deadline_ms: 100,
    seed: 23,
  },
  fault: {
    name: "faults-v1",
    repeats: 2,
    noise_std: 0,
    failure_every: 10,
    delay_ms: 0,
    deadline_ms: 100,
    seed: 23,
  },
};
export const percent = (value: number | null | undefined) =>
  value == null ? "—" : `${(value * 100).toFixed(1)}%`;
export const latency = (value: number | null | undefined) =>
  value == null ? "—" : `${value.toFixed(2)} ms`;
export function verdict(run: Run) {
  return run.status === "completed"
    ? run.gates?.decision === "PASS"
      ? run.baseline_run_id
        ? "Eligible"
        : "Qualified"
      : "Blocked"
    : run.status === "failed"
      ? "Error"
      : run.status === "running"
        ? "Running"
        : "Queued";
}
export function ruleValue(name: string, value: number | null) {
  const normalized = name.toLowerCase();
  return value === null
    ? "Unavailable"
    : normalized.includes("accuracy") && normalized.includes("regression")
      ? `${(value * 100).toFixed(1)} pp`
      : normalized.includes("accuracy") || normalized === "reliability"
        ? percent(value)
        : normalized.includes("cost")
          ? `$${value.toFixed(6)}`
          : `${value.toFixed(3)} ms`;
}
