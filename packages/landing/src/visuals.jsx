import { useState } from "react";
import { Button } from "./components/button.jsx";
import { Toggle } from "./components/toggle.jsx";

function MiniPlans({ monthlyFirst }) {
  const annual = { name: "Annual", price: "$29" };
  const monthly = { name: "Monthly", price: "$42" };
  const list = monthlyFirst ? [monthly, annual] : [annual, monthly];
  return (
    <div className="mini-plans">
      {list.map((p, i) => (
        <div key={p.name} className={`mini-plan${i === 0 ? " lead" : ""}`}>
          <span>{p.name}</span>
          <b>{p.price}</b>
          <i aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

export function SplitVisual() {
  const [enterprise, setEnterprise] = useState(true);
  return (
    <div className="panel vis">
      <div className="vis-head">
        <span className="vis-title">Same app, two sessions</span>
        <label className="vis-control" style={{ "--dh-accent": "#c2570c" }}>
          <span>Enterprise persona on B</span>
          <Toggle checked={enterprise} onChange={setEnterprise} label="Enterprise persona on pane B" />
        </label>
      </div>
      <div className="panes">
        <div className="pane">
          <div className="pane-bar">
            <span className="tag a">A</span>
            <code>X-DevProxy-Session: preview-A</code>
          </div>
          <div className="pane-body">
            <span className="chip">pricing = annual_first</span>
            <strong className="pane-h">Ship features 10x faster.</strong>
            <MiniPlans monthlyFirst={false} />
          </div>
        </div>
        <div className="pane">
          <div className="pane-bar">
            <span className="tag b">B</span>
            <code>X-DevProxy-Session: preview-B</code>
          </div>
          <div className="pane-body">
            {enterprise && <div className="ent">Enterprise · concierge + 99.99% SLA</div>}
            <span className="chip">pricing = monthly_first</span>
            <strong className="pane-h">Zero-downtime releases.</strong>
            <MiniPlans monthlyFirst />
          </div>
        </div>
      </div>
      <div className="vis-foot">
        <span>Segment evaluated by Flagsmith</span>
        <code>{enterprise ? "enterprise_customers → match" : "no segment match"}</code>
      </div>
    </div>
  );
}

const MODES = {
  healthy: {
    score: 100, status: "Healthy", tone: "ok", a: 22, b: 20, p: "0.758",
    title: "Experiment wiring verified",
    text: "42 stable identities, matching checkout_started events, split within expectations.",
  },
  srm: {
    score: 75, status: "Critical", tone: "bad", a: 56, b: 20, p: "0.00004",
    title: "Sample ratio mismatch",
    text: "Configured 50/50, observed 74/26 across 76 unique users. Check caching or redirects.",
  },
  typo: {
    score: 55, status: "Critical", tone: "bad", a: 22, b: 20, p: "0.758",
    title: "Metric event name mismatch",
    text: "App sent checkout_click_typo, but the Flagsmith metric expects checkout_started.",
  },
};

export function AuditorVisual() {
  const [mode, setMode] = useState("healthy");
  const m = MODES[mode];
  const total = m.a + m.b;
  const pick = (k) => () => setMode(k);
  return (
    <div className="panel vis">
      <div className="vis-head">
        <span className="vis-title">Live experiment audit</span>
        <span className={`status ${m.tone}`}>{m.status}</span>
      </div>
      <div className="aud">
        <div className="gauge" aria-label={`Health score ${m.score} out of 100`}>
          <svg viewBox="0 0 120 70" aria-hidden="true">
            <path d="M10 62a50 50 0 0 1 100 0" fill="none" stroke="#ececE6" strokeWidth="10" strokeLinecap="round" />
            <path
              d="M10 62a50 50 0 0 1 100 0"
              fill="none"
              className={`gauge-arc ${m.tone}`}
              strokeWidth="10"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray={`${m.score} 100`}
            />
          </svg>
          <b>{m.score}</b>
          <span>health</span>
        </div>
        <div className="aud-split">
          <div className="aud-row">
            <code>pricing_cta_experiment</code>
            <code className={m.tone === "bad" && mode === "srm" ? "pbad" : "pok"}>p = {m.p}</code>
          </div>
          <div className="splitbar" aria-hidden="true">
            <span className="sa" style={{ flexGrow: m.a }} />
            <span className="sb" style={{ flexGrow: m.b }} />
          </div>
          <div className="aud-row small">
            <span>annual_first · {Math.round((m.a / total) * 100)}%</span>
            <span>monthly_first · {Math.round((m.b / total) * 100)}%</span>
          </div>
        </div>
      </div>
      <div className={`finding ${m.tone}`}>
        <b>{m.title}</b>
        <span>{m.text}</span>
      </div>
      <div className="vis-actions">
        <span className={mode === "healthy" ? "ink" : "ghost"}>
          <Button onClick={pick("healthy")}>Healthy traffic</Button>
        </span>
        <span className={mode === "srm" ? "ink" : "ghost"}>
          <Button onClick={pick("srm")}>Inject SRM bug</Button>
        </span>
        <span className={mode === "typo" ? "ink" : "ghost"}>
          <Button onClick={pick("typo")}>Inject event typo</Button>
        </span>
      </div>
    </div>
  );
}

const DRIFT = [
  { flag: "api_priority_queue", dev: "fast-lane", stg: "fast-lane", prd: "off", drift: true },
  { flag: "checkout_discount_banner", dev: "TOGGLE25", stg: "TOGGLE25", prd: "LAUNCH10", drift: true },
  { flag: "enterprise_concierge_banner", dev: "OFF", stg: "OFF", prd: "OFF", drift: false },
  { flag: "hero_headline_experiment", dev: "50 / 50", stg: "50 / 50", prd: "50 / 50", drift: false },
  { flag: "pricing_cta_experiment", dev: "50 / 50", stg: "50 / 50", prd: "80 / 20", drift: true },
];

export function DriftVisual() {
  const [only, setOnly] = useState(false);
  const rows = only ? DRIFT.filter((r) => r.drift) : DRIFT;
  return (
    <div className="panel vis">
      <div className="vis-head">
        <span className="vis-title">
          <b className="big">3</b> of 5 flags drifted
        </span>
        <label className="vis-control" style={{ "--dh-accent": "#141518" }}>
          <span>Drifted only</span>
          <Toggle checked={only} onChange={setOnly} label="Show drifted flags only" />
        </label>
      </div>
      <div className="matrix" role="table" aria-label="Flag values by environment">
        <div className="mrow mhead" role="row">
          <span role="columnheader">Flag</span>
          <span role="columnheader">Dev</span>
          <span role="columnheader">Staging</span>
          <span role="columnheader">Prod</span>
        </div>
        {rows.map((r) => (
          <div className="mrow" role="row" key={r.flag}>
            <code role="cell">{r.flag}</code>
            <span role="cell">{r.dev}</span>
            <span role="cell">{r.stg}</span>
            <span role="cell" className={r.drift ? "hot" : ""}>{r.prd}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
