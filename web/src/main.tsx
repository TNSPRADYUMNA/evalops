import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowDownToLine,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Database,
  FileCheck2,
  FlaskConical,
  GitCompareArrows,
  Layers3,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  X,
  XCircle,
} from "lucide-react";
import {
  Dashboard,
  Model,
  Policy,
  Run,
  Rule,
  Scenario,
  latency,
  percent,
  policy,
  scenarios,
  verdict,
  ruleValue,
} from "./types";
import "./style.css";
import "./accessibility.css";

async function api<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ detail: "Server is unavailable" }));
    throw new Error(
      typeof error.detail === "string"
        ? error.detail
        : JSON.stringify(error.detail),
    );
  }
  return response.json();
}
function Badge({ run }: { run: Run }) {
  const v = verdict(run);
  return (
    <span
      className={`badge ${["Eligible", "Qualified"].includes(v) ? "pass" : v === "Blocked" || v === "Error" ? "fail" : "pending"}`}
    >
      {["Eligible", "Qualified"].includes(v) ? (
        <Check size={13} />
      ) : v === "Blocked" || v === "Error" ? (
        <X size={13} />
      ) : (
        <LoaderCircle size={13} />
      )}{" "}
      {v}
    </span>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <header>
        <div>
          <span className="eyebrow">EVALUATION WORKSPACE</span>
          <h2>{title}</h2>
        </div>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={21} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function Trend({ runs }: { runs: Run[] }) {
  const values = runs
    .filter((r) => r.metrics)
    .slice(0, 10)
    .reverse();
  if (!values.length)
    return (
      <div className="empty-chart">
        Run an evaluation to start your history.
      </div>
    );
  const coordinates = values.map(
    (r, i) =>
      `${55 + i * (590 / Math.max(1, values.length - 1))},${210 - r.metrics!.effective_accuracy * 180}`,
  );
  return (
    <svg
      className="trend"
      viewBox="0 0 700 250"
      role="img"
      aria-label="Effective accuracy of recent evaluation runs"
    >
      <defs>
        <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b807a" stopOpacity=".13" />
          <stop offset="100%" stopColor="#2b807a" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.4, 0.6, 0.8, 1].map((v) => (
        <g key={v}>
          <line
            x1="50"
            x2="655"
            y1={210 - v * 180}
            y2={210 - v * 180}
            stroke="#e7ecf0"
            strokeDasharray="3 5"
          />
          <text x="8" y={215 - v * 180} fill="#7a8798" fontSize="13">
            {Math.round(v * 100)}%
          </text>
        </g>
      ))}
      <polygon
        points={`55,225 ${coordinates.join(" ")} ${coordinates.at(-1)?.split(",")[0]},225`}
        fill="url(#area)"
      />
      <polyline
        points={coordinates.join(" ")}
        fill="none"
        stroke="#287f79"
        strokeWidth="2.5"
      />
      {values.map((r, i) => {
        const [x, y] = coordinates[i].split(",");
        return (
          <g key={r.id}>
            <circle
              cx={x}
              cy={y}
              r="5"
              fill={r.gates?.decision === "PASS" ? "#287f79" : "#c27754"}
              stroke="white"
              strokeWidth="2"
            >
              <title>
                {r.model_version}: {percent(r.metrics!.effective_accuracy)}
              </title>
            </circle>
            <text
              x={x}
              y="246"
              textAnchor="middle"
              fill="#7a8798"
              fontSize="12"
            >
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
function GateRule({ rule }: { rule: Rule }) {
  const number = (value: number | null) => ruleValue(rule.name, value);
  return (
    <div className="gate-rule">
      <span className={`rule-icon ${rule.passed ? "good" : "bad"}`}>
        {rule.passed ? <Check size={15} /> : <X size={15} />}
      </span>
      <div>
        <strong>{rule.name}</strong>
        <p>{rule.detail}</p>
      </div>
      <div className="rule-value">
        <strong>{number(rule.measured)}</strong>
        <small>
          {rule.direction === "min" ? "min" : "max"} {number(rule.limit)}
        </small>
      </div>
    </div>
  );
}

function App() {
  const [data, setData] = useState<Dashboard | null>(null),
    [tab, setTab] = useState("Overview"),
    [selected, setSelected] = useState<Run | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [modal, setModal] = useState<"evaluation" | "model" | null>(null),
    [filter, setFilter] = useState("all"),
    [last, setLast] = useState("");
  const refresh = async () => {
    try {
      const next = await api<Dashboard>("/api/dashboard");
      setData(next);
      setLast(new Date().toLocaleTimeString());
      setError("");
      if (selected) {
        const row = next.runs.find((r) => r.id === selected.id);
        if (row && row.status !== selected.status)
          setSelected(await api<Run>(`/api/evaluations/${row.id}`));
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [selected?.id, selected?.status]);
  const open = async (run: Run) => {
    try {
      setSelected(await api<Run>(`/api/evaluations/${run.id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const demo = async () => {
    setLoading(true);
    try {
      await api("/api/demo", {});
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const runs = data?.runs ?? [],
    completed = runs.filter((r) => r.status === "completed"),
    candidates = completed.filter((r) => r.baseline_run_id),
    eligible = candidates.filter((r) => r.gates?.decision === "PASS").length,
    latest = completed[0],
    blocked = completed.filter((r) => r.gates?.decision === "FAIL").length;
  const shown = (
    filter === "all"
      ? runs
      : runs.filter((r) =>
          filter === "pass"
            ? r.gates?.decision === "PASS"
            : filter === "fail"
              ? r.gates?.decision === "FAIL"
              : ["running", "queued"].includes(r.status),
        )
  ).slice(0, tab === "Overview" ? 5 : 200);
  return (
    <div className="app">
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">
            <Layers3 size={23} />
          </span>
          EvalOps<span className="brand-tag">LAB</span>
        </a>
        <div className="workspace">
          <span className="workspace-avatar">E</span>
          <div>
            Model workspace<small>Local evaluation environment</small>
          </div>
          <ChevronDown size={15} />
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {[
            { name: "Overview", icon: BarChart3 },
            { name: "Run history", icon: Clock3 },
            { name: "Model registry", icon: Layers3 },
            { name: "Release policy", icon: ShieldCheck },
          ].map((item) => (
            <button
              className={tab === item.name ? "active" : ""}
              key={item.name}
              onClick={() => {
                setTab(item.name);
                setFilter("all");
              }}
            >
              <item.icon size={19} />
              {item.name}
              {item.name === "Model registry" && (
                <span>{data?.models.length ?? 0}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-note">
          <FlaskConical size={23} />
          <strong>Evidence before release</strong>
          <p>
            Versioned models. Repeatable evaluations. Explainable decisions.
          </p>
          <a href="/docs" target="_blank" rel="noreferrer">
            Explore the API <ChevronRight size={14} />
          </a>
        </div>
        <footer>
          <span className="connection" /> Single-operator workspace
          <small>EvalOps · v1.0.0</small>
        </footer>
      </aside>
      <div className="main">
        <div className="topbar">
          <div>
            Workspace <ChevronRight size={14} /> <strong>{tab}</strong>
          </div>
          <div>
            <span className="environment">LOCAL CPU</span>
            <a href="/docs" target="_blank" rel="noreferrer">
              API reference
            </a>
            <span className="avatar">TN</span>
          </div>
        </div>
        <main>
          <header className="page-heading">
            <div>
              <div className="eyebrow">MODEL EVALUATION & RELEASE GATING</div>
              <h1>{tab === "Overview" ? "Release overview" : tab}</h1>
              <p>Know what changed. Understand what’s ready.</p>
            </div>
            <div className="heading-actions">
              <button
                className="secondary"
                onClick={refresh}
                aria-label="Refresh evaluations"
              >
                <RefreshCw size={16} />
                <span>Refresh</span>
              </button>
              <button
                className="primary"
                onClick={() =>
                  setModal(tab === "Model registry" ? "model" : "evaluation")
                }
                disabled={
                  !data || (tab !== "Model registry" && !data.models.length)
                }
              >
                <Plus size={18} />
                {tab === "Model registry" ? "Register model" : "New evaluation"}
              </button>
            </div>
          </header>
          {error && (
            <div role="alert" className="error-banner">
              <XCircle size={19} />
              {error}
              <button onClick={() => setError("")} aria-label="Dismiss error">
                <X size={16} />
              </button>
            </div>
          )}
          {!data ? (
            <div className="loading">
              <LoaderCircle className="spin" /> Connecting to EvalOps…
            </div>
          ) : !data.models.length ? (
            <section className="welcome panel">
              <div className="large-icon">
                <FlaskConical size={36} />
              </div>
              <h2>Your next model deserves a fair comparison.</h2>
              <p>
                Load the real Kaggle wine-quality study to train three versioned
                models and see a qualified reference, an eligible candidate, and
                blocked regressions.
              </p>
              <button className="primary" onClick={demo} disabled={loading}>
                {loading ? (
                  <LoaderCircle className="spin" size={18} />
                ) : (
                  <Database size={18} />
                )}{" "}
                {loading ? "Training and evaluating…" : "Load demonstration"}
              </button>
              <small>Real labeled data · no API key · runs on your CPU</small>
            </section>
          ) : (
            <>
              {(tab === "Overview" || tab === "Run history") && (
                <>
                  <section className="metrics-grid">
                    <Metric
                      label="Evaluation runs"
                      value={String(runs.length)}
                      detail={`${data.models.length} registered model versions`}
                      icon={<Activity size={20} />}
                    />
                    <Metric
                      label="Eligible candidates"
                      value={String(eligible)}
                      detail={`${candidates.length} comparisons against a reference`}
                      icon={<ShieldCheck size={20} />}
                      green
                    />
                    <Metric
                      label="Blocked evaluations"
                      value={String(blocked)}
                      detail="A gate caught a release risk"
                      icon={<FileCheck2 size={20} />}
                      amber
                    />
                    <Metric
                      label="Latest effective accuracy"
                      value={percent(latest?.metrics?.effective_accuracy)}
                      detail={
                        latest?.model_version ?? "No completed evaluations"
                      }
                      icon={<BarChart3 size={20} />}
                    />
                  </section>
                  {tab === "Overview" && (
                    <section className="overview-grid">
                      <article className="panel trend-panel">
                        <div className="panel-title">
                          <div>
                            <h2>Performance over time</h2>
                            <p>Effective accuracy across recent runs</p>
                          </div>
                          <span className="subtle-chip">
                            Last {Math.min(completed.length, 10)} runs
                          </span>
                        </div>
                        <Trend runs={runs} />
                        <div className="chart-footer">
                          <span>
                            <i className="legend-dot" /> Qualified / eligible
                          </span>
                          <span>
                            <i className="legend-dot amber" /> Blocked
                          </span>
                          <small>Chronological run order</small>
                        </div>
                      </article>
                      <article className="panel dataset-panel">
                        <div className="panel-title">
                          <h2>Evaluation dataset</h2>
                          <Database size={19} />
                        </div>
                        <span className="source-tag">REAL DATA · KAGGLE</span>
                        <h3>Red Wine Quality</h3>
                        <p>
                          Predict whether an expert quality score is at least 6
                          from 11 physicochemical features.
                        </p>
                        <dl>
                          <div>
                            <dt>Unique observations</dt>
                            <dd>{data.dataset.unique_rows.toLocaleString()}</dd>
                          </div>
                          <div>
                            <dt>Training / test rows</dt>
                            <dd>
                              {data.dataset.train_rows.length} /{" "}
                              {data.dataset.test_rows.length}
                            </dd>
                          </div>
                          <div>
                            <dt>Split seed</dt>
                            <dd>23 · stratified holdout</dd>
                          </div>
                        </dl>
                        <a
                          href={data.dataset.source}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View dataset source <ChevronRight size={15} />
                        </a>
                      </article>
                    </section>
                  )}
                  <section className="panel history">
                    <div className="panel-title">
                      <div>
                        <h2>
                          {tab === "Overview"
                            ? "Recent evaluations"
                            : "Evaluation history"}
                        </h2>
                        <p>
                          Immutable results, with the evidence behind every
                          decision.
                        </p>
                      </div>
                      <div className="filters">
                        <label className="sr-only" htmlFor="status-filter">
                          Filter evaluations
                        </label>
                        <select
                          id="status-filter"
                          value={filter}
                          onChange={(e) => setFilter(e.target.value)}
                        >
                          <option value="all">All decisions</option>
                          <option value="pass">Passing gates</option>
                          <option value="fail">Blocked</option>
                          <option value="pending">In progress</option>
                        </select>
                      </div>
                    </div>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Model version</th>
                            <th>Scenario</th>
                            <th>Accuracy</th>
                            <th>p95 latency</th>
                            <th>Est. CPU / 1k</th>
                            <th>Decision</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {shown.map((run) => (
                            <tr key={run.id}>
                              <td>
                                <button
                                  className="row-link"
                                  onClick={() => open(run)}
                                >
                                  <span className="model-icon">
                                    <Layers3 size={17} />
                                  </span>
                                  <span>
                                    {run.model_version}
                                    <small>
                                      {new Date(run.created_at).toLocaleString(
                                        [],
                                        {
                                          month: "short",
                                          day: "numeric",
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        },
                                      )}{" "}
                                      · {run.id.slice(0, 7)}
                                    </small>
                                  </span>
                                </button>
                              </td>
                              <td>
                                <span className="scenario">
                                  {run.request.scenario.name}
                                </span>
                                <small>
                                  {run.baseline_run_id
                                    ? "Candidate comparison"
                                    : "Reference / qualification"}
                                </small>
                              </td>
                              <td className="numeric">
                                {percent(run.metrics?.effective_accuracy)}
                              </td>
                              <td className="numeric">
                                {latency(run.metrics?.p95_ms)}
                              </td>
                              <td className="numeric">
                                {run.metrics
                                  ? `$${run.metrics.cost_per_1000_usd.toFixed(6)}`
                                  : "—"}
                              </td>
                              <td>
                                <Badge run={run} />
                              </td>
                              <td>
                                <button
                                  className="icon-button"
                                  aria-label={`Inspect ${run.model_version} evaluation`}
                                  onClick={() => open(run)}
                                >
                                  <ChevronRight size={18} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!shown.length && (
                        <div className="empty-chart">
                          No evaluations match this filter.
                        </div>
                      )}
                    </div>
                    <footer>
                      <span>
                        Cost is estimated from measured CPU time; it is not
                        billed cloud cost.
                      </span>
                      {tab === "Overview" && (
                        <button
                          className="text-button"
                          onClick={() => setTab("Run history")}
                        >
                          View all runs <ChevronRight size={15} />
                        </button>
                      )}
                    </footer>
                  </section>
                </>
              )}
              {tab === "Model registry" && (
                <>
                  <div className="section-intro">
                    <Layers3 size={20} />
                    <span>
                      Each version keeps its training definition, artifact
                      fingerprint, dataset split, and environment.
                    </span>
                  </div>
                  <section className="model-grid">
                    {data.models.map((model) => (
                      <article className="panel model-card" key={model.version}>
                        <div className="panel-title">
                          <span className="model-icon big">
                            <Layers3 size={22} />
                          </span>
                          <span className="subtle-chip">Immutable version</span>
                        </div>
                        <h2>{model.version}</h2>
                        <p>
                          {model.definition.kind === "linear"
                            ? "Scaled logistic regression"
                            : model.definition.kind === "forest"
                              ? `Random forest · ${model.definition.trees} trees`
                              : "Majority-class control"}
                        </p>
                        <dl>
                          <div>
                            <dt>Training seed</dt>
                            <dd>{model.definition.seed}</dd>
                          </div>
                          <div>
                            <dt>Artifact SHA-256</dt>
                            <dd>
                              <code title={model.artifact_sha256}>
                                {model.artifact_sha256.slice(0, 16)}…
                              </code>
                            </dd>
                          </div>
                          <div>
                            <dt>Registered</dt>
                            <dd>
                              {new Date(model.created_at).toLocaleDateString()}
                            </dd>
                          </div>
                        </dl>
                        <button
                          className="secondary"
                          onClick={() => setModal("evaluation")}
                        >
                          <FlaskConical size={16} /> Evaluate a version
                        </button>
                      </article>
                    ))}
                  </section>
                </>
              )}
              {tab === "Release policy" && (
                <section className="panel policy-panel">
                  <div className="panel-title">
                    <div>
                      <h2>Standard release policy</h2>
                      <p>
                        All applicable rules must pass. Candidate comparisons
                        also check regression limits.
                      </p>
                    </div>
                    <ShieldCheck size={24} />
                  </div>
                  <div className="policy-grid">
                    {[
                      {
                        name: "Minimum effective accuracy",
                        value: "68%",
                        text: "Failures count against accuracy.",
                      },
                      {
                        name: "Minimum reliability",
                        value: "99%",
                        text: "Successful responses within the deadline.",
                      },
                      {
                        name: "Maximum p95 latency",
                        value: "25 ms",
                        text: "Wall time across every measured attempt.",
                      },
                      {
                        name: "Accuracy drop allowed",
                        value: "3 pp",
                        text: "Compared with a matching reference run.",
                      },
                      {
                        name: "p95 increase allowed",
                        value: "10 ms",
                        text: "Compared with a matching reference run.",
                      },
                      {
                        name: "Estimated CPU cost / 1k",
                        value: "$0.01",
                        text: "Configured price: $0.06 per CPU hour.",
                      },
                    ].map((rule) => (
                      <div key={rule.name}>
                        <span>{rule.name}</span>
                        <strong>{rule.value}</strong>
                        <p>{rule.text}</p>
                      </div>
                    ))}
                  </div>
                  <div className="info-box">
                    <ShieldCheck size={20} />
                    <p>
                      Each evaluation saves its own policy and scenario snapshot
                      with fingerprints. You can set custom thresholds when
                      starting a run. An eligible decision qualifies a
                      candidate; it does not deploy a model.
                    </p>
                  </div>
                  <button
                    className="primary"
                    onClick={() => setModal("evaluation")}
                  >
                    <Plus size={17} /> Evaluate with a policy
                  </button>
                </section>
              )}
              <footer className="page-footer">
                <span>
                  <span className="connection" /> Connected to local evaluation
                  service
                </span>
                <span>Updated {last} · Showing up to 200 recent runs</span>
              </footer>
            </>
          )}
        </main>
      </div>
      {modal === "evaluation" && data && (
        <EvaluationModal
          data={data}
          close={() => setModal(null)}
          done={async (run) => {
            setModal(null);
            await refresh();
            await open(run);
          }}
        />
      )}
      {modal === "model" && (
        <ModelModal
          close={() => setModal(null)}
          done={async () => {
            setModal(null);
            await refresh();
          }}
        />
      )}
      {selected && (
        <div className="drawer-layer">
          <button
            className="drawer-backdrop"
            aria-label="Close evaluation details"
            onClick={() => setSelected(null)}
          />
          <aside className="drawer" aria-label="Evaluation details">
            <header>
              <span className="eyebrow">EVALUATION DETAILS</span>
              <button
                className="icon-button"
                aria-label="Close evaluation details"
                onClick={() => setSelected(null)}
              >
                <X size={22} />
              </button>
            </header>
            <h2>{selected.model_version}</h2>
            <div className="drawer-meta">
              <Badge run={selected} />
              <code>{selected.id.slice(0, 12)}</code>
            </div>
            <p className="drawer-description">
              {selected.gates?.scope ?? "Your evaluation is in progress."}
              <br />
              Policy: <strong>{selected.request.policy.name}</strong> · Scenario: {selected.request.scenario.name}
            </p>
            {selected.error && (
              <div className="error-banner">{selected.error}</div>
            )}
            {selected.metrics && (
              <>
                <div className="detail-metrics">
                  <div>
                    <span>Effective accuracy</span>
                    <strong>
                      {percent(selected.metrics.effective_accuracy)}
                    </strong>
                  </div>
                  <div>
                    <span>Reliability</span>
                    <strong>{percent(selected.metrics.reliability)}</strong>
                  </div>
                  <div>
                    <span>p95 latency</span>
                    <strong>{latency(selected.metrics.p95_ms)}</strong>
                  </div>
                  <div>
                    <span>Failed attempts</span>
                    <strong>
                      {selected.metrics.failed} / {selected.metrics.attempts}
                    </strong>
                  </div>
                </div>
                <h3>Release checks</h3>
                <div>
                  {selected.gates?.rules.map((rule) => (
                    <GateRule key={rule.name} rule={rule} />
                  ))}
                </div>
                <div className="info-box">
                  <GitCompareArrows size={20} />
                  <p>
                    {selected.baseline_run_id
                      ? `Compared with reference ${selected.baseline_run_id.slice(0, 12)} using the same scenario, data split, runtime environment and CPU-hour price.`
                      : "This run qualifies a reference or scenario. Start a candidate evaluation against a qualified reference to test regression limits."}
                  </p>
                </div>
                <h3>Reproducibility</h3>
                <dl className="fingerprints">
                  {Object.entries(selected.snapshot ?? {})
                    .filter(([key]) => key.endsWith("sha256"))
                    .map(([key, value]) => (
                      <div key={key}>
                        <dt>{key.replaceAll("_", " ")}</dt>
                        <dd>
                          <code title={String(value)}>
                            {String(value).slice(0, 28)}…
                          </code>
                        </dd>
                      </div>
                    ))}
                </dl>
                <div className="download-actions">
                  <a
                    className="secondary"
                    href={`/api/evaluations/${selected.id}/samples.csv`}
                  >
                    <ArrowDownToLine size={16} /> Raw samples
                  </a>
                  <a
                    className="secondary"
                    href={`/api/evaluations/${selected.id}/report.json`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ArrowDownToLine size={16} /> Full JSON
                  </a>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  icon,
  green = false,
  amber = false,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  green?: boolean;
  amber?: boolean;
}) {
  return (
    <article className="metric panel">
      <div>
        <span>{label}</span>
        <span
          className={`metric-icon ${green ? "green" : amber ? "amber" : ""}`}
        >
          {icon}
        </span>
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}
function EvaluationModal({
  data,
  close,
  done,
}: {
  data: Dashboard;
  close: () => void;
  done: (run: Run) => void;
}) {
  const [model, setModel] = useState(
      data.models.find((m) => m.definition.kind === "forest")?.version ??
        data.models[0].version,
    ),
    [scenario, setScenario] = useState("clean"),
    [baseline, setBaseline] = useState(
      data.runs.find(
        (r) =>
          !r.baseline_run_id &&
          r.request.scenario.name === "clean-v1" &&
          r.gates?.decision === "PASS",
      )?.id ?? "",
    ),
    [rules, setRules] = useState<Policy>({ ...policy }),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const references = data.runs.filter(
    (r) =>
      r.status === "completed" &&
      r.gates?.decision === "PASS" &&
      r.request.scenario.name === scenarios[scenario].name,
  );
  const update = (key: keyof Policy, value: number) =>
    setRules({ ...rules, [key]: value, name: `custom-${Date.now()}` });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const run = await api<Run>("/api/evaluations", {
        model_version: model,
        baseline_run_id: baseline || null,
        request_key: crypto.randomUUID(),
        scenario: scenarios[scenario],
        policy: rules,
      });
      done(run);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title="New evaluation" close={close}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>
            Model version
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {data.models.map((m) => (
                <option key={m.version}>{m.version}</option>
              ))}
            </select>
          </label>
          <label>
            Test scenario
            <select
              value={scenario}
              onChange={(e) => {
                setScenario(e.target.value);
                setBaseline("");
              }}
            >
              <option value="clean">Clean · fixed holdout</option>
              <option value="noise">Feature noise · 0.2 training std</option>
              <option value="fault">Injected failure · every 10th call</option>
            </select>
          </label>
        </div>
        <label>
          Qualified reference
          <select
            value={baseline}
            onChange={(e) => setBaseline(e.target.value)}
          >
            <option value="">No reference · qualification only</option>
            {references.map((r) => (
              <option key={r.id} value={r.id}>
                {r.model_version} · {r.id.slice(0, 7)}
              </option>
            ))}
          </select>
        </label>
        <p className="field-note">
          Only matching scenarios are listed. The backend also checks dataset,
          split, runtime and pricing compatibility.
        </p>
        <h3>Release thresholds</h3>
        <div className="form-grid">
          <label>
            Minimum accuracy (%)
            <input
              required
              type="number"
              min="0"
              max="100"
              step=".1"
              value={rules.min_effective_accuracy * 100}
              onChange={(e) =>
                update("min_effective_accuracy", Number(e.target.value) / 100)
              }
            />
          </label>
          <label>
            Minimum reliability (%)
            <input
              required
              type="number"
              min="0"
              max="100"
              step=".1"
              value={rules.min_reliability * 100}
              onChange={(e) =>
                update("min_reliability", Number(e.target.value) / 100)
              }
            />
          </label>
          <label>
            Maximum p95 latency (ms)
            <input
              required
              type="number"
              min=".001"
              max="10000"
              step=".001"
              value={rules.max_p95_ms}
              onChange={(e) => update("max_p95_ms", Number(e.target.value))}
            />
          </label>
          <label>
            Accuracy drop allowed (pp)
            <input
              required
              type="number"
              min="0"
              max="100"
              step=".1"
              value={rules.max_accuracy_drop * 100}
              onChange={(e) =>
                update("max_accuracy_drop", Number(e.target.value) / 100)
              }
            />
          </label>
          <label>
            p95 increase allowed (ms)
            <input
              required
              type="number"
              min="0"
              max="10000"
              step=".1"
              value={rules.max_p95_increase_ms}
              onChange={(e) =>
                update("max_p95_increase_ms", Number(e.target.value))
              }
            />
          </label>
          <label>
            Max estimated cost / 1,000 ($)
            <input
              required
              type="number"
              min=".000001"
              max="1000"
              step=".000001"
              value={rules.max_cost_per_1000_usd}
              onChange={(e) =>
                update("max_cost_per_1000_usd", Number(e.target.value))
              }
            />
          </label>
        </div>
        <div className="info-box">
          <Clock3 size={20} />
          <p>
            Two passes over the held-out data. A 100 ms response deadline is
            checked after each call. Injected errors are explicit test
            conditions. CPU cost assumes $0.06/hour.
          </p>
        </div>
        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
        <footer className="modal-actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? (
              <LoaderCircle size={17} className="spin" />
            ) : (
              <FlaskConical size={17} />
            )}{" "}
            {busy ? "Submitting…" : "Start evaluation"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function ModelModal({ close, done }: { close: () => void; done: () => void }) {
  const [name, setName] = useState(""),
    [kind, setKind] = useState("forest"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <Modal title="Register model version" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api<Model>("/api/models", { version: name, kind });
            done();
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        <label>
          Version name
          <input
            required
            pattern="[a-z][a-z0-9-]{2,59}"
            placeholder="wine-forest-v3"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Training definition
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="forest">Random forest · 64 trees</option>
            <option value="linear">Scaled logistic regression</option>
            <option value="control">Majority-class control</option>
          </select>
        </label>
        <div className="info-box">
          <Layers3 size={20} />
          <p>
            A new model is trained using only the fixed training partition.
            Version names are immutable. Existing versions cannot be
            overwritten.
          </p>
        </div>
        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
        <footer className="modal-actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? (
              <LoaderCircle size={17} className="spin" />
            ) : (
              <Plus size={17} />
            )}{" "}
            {busy ? "Training model…" : "Register model"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
