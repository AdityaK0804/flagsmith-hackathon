# Architecture — Flagsmith DevProxy & Experiment Workbench (v2.0)

This document explains the complete technical architecture, data flows, statistical algorithms, and module boundaries of **Flagsmith DevProxy & Experiment Workbench**.

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser / Developer Machine (Single Origin :4100)"]
        DemoUI["CloudScale SaaS Demo App (/demo/)\nOfficial @flagsmith/flagsmith v12.6 SDK\n+ Shadow-DOM Floating Widget (/_devproxy/widget.js)"]
        Workbench["DevProxy Workbench UI (/_inspector/)\n6 Tabs: Flags · Auditor · Drift · Split A/B · Personas/Chaos · Traffic"]
    end

    subgraph ProxyContainer["Flagsmith DevProxy Server (:4100)"]
        Express["Express HTTP + WebSocket Server (server.ts)"]
        ProxyRoute["SDK Reverse Proxy (/api/v1/*)\nSession Isolation · Persona Rewrite · Chaos Injection"]
        Transformer["Response & Env-Doc Patcher (transformer.ts)\n/flags/ · /identities/ · /environment-document/"]
        Auditor["Statistical Experiment Auditor (auditor.ts + stats.ts)\nUnstable ID · Event Mismatch · Orphan Events\nPearson χ² SRM · Bayesian Beta-Binomial 95% CI"]
        MgmtClient["Flagsmith Management Client (management.ts)\nMulti-Env Drift · Push Override · Experiment Sync · YAML"]
        DemoBackend["Embedded Node Backend (/demo-api/*)\nOfficial @flagsmith/nodejs v9.5 SDK (Local Evaluation Mode)"]
        State["In-Memory Reactive ProxyState (state.ts)\nPublishes Snapshots via /_devproxy/ws"]
    end

    subgraph SelfHosted["Self-Hosted Open-Source Flagsmith Stack"]
        Flagsmith["Flagsmith Core API & Dashboard (:8000)\nv2.295.2 · EXPERIMENTATION_ENABLED=true"]
        TaskProc["Flagsmith Task Processor (:8001)"]
        Seeder["Idempotent Auto-Seeder (packages/seeder/seed.mjs)\n3 Envs · 5 Flags · Segment · Metric · Live Experiment"]
        Postgres[("PostgreSQL 15\nFlags · Segments · Experiments · Events Warehouse")]
    end

    DemoUI -->|"Client SDK (Remote Eval + Events)\nHeader: X-DevProxy-Session"| ProxyRoute
    DemoUI -->|"Quote requests"| DemoBackend
    DemoBackend -->|"Server SDK (Local Eval Poll)\nGET /api/v1/environment-document/"| ProxyRoute
    Workbench <-->|"REST API + Live WebSocket"| Express
    ProxyRoute --> Transformer
    ProxyRoute -->|"Proxied Real Requests"| Flagsmith
    Transformer --> Auditor
    ProxyRoute --> Auditor
    MgmtClient <-->|"Master API Key\nDev / Staging / Prod"| Flagsmith
    MgmtClient -->|"Synced Experiment & Metric Rules"| Auditor
    Seeder -.->|"Cold-Start Bootstrap\nwrites /seed-output/config.json"| Flagsmith
    Flagsmith --> Postgres
    TaskProc --> Postgres
    State --> Express
```

---

## 2. Why Single-Origin Architecture (`:4100`)?

Everything the developer or judge interacts with runs on **one unified origin (`http://localhost:4100`)**:

| Route Prefix | Served Component | Purpose |
| :--- | :--- | :--- |
| `/_inspector/*` | Compiled React + Tailwind Workbench (`packages/inspector-ui/dist`) | 6-tab control plane, Auditor, Drift Matrix, Split Preview |
| `/demo/*` | Compiled CloudScale Demo App (`packages/demo-app/dist`) | Official `@flagsmith/flagsmith` v12 frontend app |
| `/demo-api/*` | Embedded Express Router (`demo-backend.ts`) | Official `@flagsmith/nodejs` v9 **Local Evaluation** backend |
| `/api/v1/*` | Transparent Flagsmith Reverse Proxy (`server.ts`) | Drop-in replacement for Flagsmith's SDK API URL |
| `/_devproxy/widget.js` | Shadow-DOM Floating DevTools Overlay (`widget.ts`) | Zero-dependency drop-in overlay for any external web app |
| `/_devproxy/api/*` | Control, Drift, Push, Bootstrap & Audit REST APIs | Used by Workbench, Widget, and CLI |
| `/_devproxy/ws` | WebSocket State Broadcast | Real-time UI & multi-tab sync with zero polling |

**Benefits:**
- Works cleanly inside single-port cloud preview environments **and** local Docker Compose without CORS or cross-port `localhost` breakage.
- Split-Screen A/B Preview iframes (`/demo/?_devproxy_session=preview-A&_devproxy_embed=1`) stay same-origin and instant-reload via WebSocket whenever an override or persona changes.

---

## 3. Core Request Lifecycles

### A. Per-Tab Remote Evaluation Override (`POST /api/v1/identities/`)
```mermaid
sequenceDiagram
    participant Tab as Browser Tab (session: tab-a1b2)
    participant Proxy as Flagsmith DevProxy (:4100)
    participant FS as Self-Hosted Flagsmith (:8000)
    participant Aud as Experiment Auditor

    Tab->>Proxy: POST /api/v1/identities/ (X-DevProxy-Session: tab-a1b2)
    alt Chaos Mode Enabled (client/all)
        Proxy-->>Tab: 503 Service Unavailable (or injected latency)
    else Normal Flow
        opt Persona Impersonation Active for tab-a1b2
            Proxy->>Proxy: Rewrite identifier + traits to Persona preset
        end
        Proxy->>FS: Forward POST /api/v1/identities/ (Real Segment Eval!)
        FS-->>Proxy: Upstream flags[] + traits[]
        Proxy->>Proxy: Merge global("default") + tab-a1b2 overrides
        Proxy->>Proxy: Compute FlagDiffItem[] (Upstream vs Effective)
        Proxy->>Aud: Record identity exposure (sessionId, identifier, flags)
        Proxy-->>Tab: Patched response + X-DevProxy-Overrides header
    end
```

### B. Server-Side Local Evaluation Override (`GET /api/v1/environment-document/`)
Most production backends use Flagsmith's **Local Evaluation Mode** (pulling the full JSON Environment Document once every $N$ seconds and evaluating segments & multivariate hashes in-process).
1. `@flagsmith/nodejs` (or Python/Go/Java SDK) calls `GET /api/v1/environment-document/` through DevProxy with its `X-Environment-Key: ser.<server_key>`.
2. DevProxy fetches the real Environment Document from self-hosted Flagsmith (`:8000`).
3. [`applyOverridesToEnvironmentDocument()`](../packages/proxy/src/transformer.ts) patches `doc.feature_states`:
   - Updates `enabled` and `feature_state_value`.
   - For overridden `MULTIVARIATE` flags: if the override matches an existing variation option, pins that option's `percentage_allocation` to `100` and all others to `0`; for custom override strings, clears `multivariate_feature_state_values` so the local engine deterministically returns `feature_state_value`.
4. The backend SDK evaluates flags locally in-process and immediately reflects local overrides without touching Flagsmith's database!

### C. Management API Sync, Drift Detection & Push-to-Flagsmith
- On startup, [`FlagsmithManagementClient`](../packages/proxy/src/management.ts) authenticates with the Organisation Master API Key (`Authorization: Api-Key <key>`).
- **Experiment Sync:** Fetches active Experiments & Metrics from `Development` so the Auditor knows the *exact* `expectedEvent` name (e.g., `checkout_started`) and `expectedWeights` (`50/50`).
- **Multi-Env Drift:** Fetches all project environments (`Development`, `Staging`, `Production`) and compares every flag's `enabled` state, `feature_state_value`, and `multivariate_feature_state_values` percentage allocations across environments.
- **Push Override:** When a developer verifies an override locally and clicks **Push**, DevProxy shows a Before/After diff modal and executes `PATCH /api/v1/environments/{api_key}/featurestates/{id}/` (blocking direct Production pushes unless `confirmProduction: true`).

---

## 4. Statistical Engine Design (`packages/proxy/src/stats.ts`)

### 1. Sample Ratio Mismatch (SRM) — Pearson Chi-Squared Test
Given configured Flagsmith weights $w_i$ (summing to $W$) and observed exposure counts $O_i$ across $k$ variations ($N = \sum O_i$):
$$E_i = N \cdot \frac{w_i}{W}, \qquad \chi^2 = \sum_{i=1}^{k} \frac{(O_i - E_i)^2}{E_i}$$
We compute the exact upper-tail $p$-value using the regularized upper incomplete gamma function $Q\!\left(\frac{k-1}{2}, \frac{\chi^2}{2}\right)$ (Lanczos $\ln\Gamma$ + series/Lentz continued fraction). When $N \ge 30$ and $p < 0.01$, DevProxy raises a `CRITICAL` **Sample Ratio Mismatch** alert.

### 2. Bayesian Beta-Binomial A/B Analysis & 95% Credible Intervals
For each variation $i$ with $n_i$ unique exposed identities and $c_i$ attributed conversions (matching the configured Flagsmith metric event):
- Posterior conversion rate distribution: $\theta_i \sim \text{Beta}(1 + c_i,\; 1 + n_i - c_i)$ (uniform $\text{Beta}(1,1)$ prior).
- Using a deterministic PRNG (Mulberry32) + Marsaglia-Tsang Gamma sampler (3,000 draws), we compute:
  - **Win probability:** $P(\theta_i = \max_j \theta_j)$
  - **Relative lift vs. control:** $\Delta_i = \frac{\theta_i - \theta_{\text{control}}}{\theta_{\text{control}}}$
  - **95% Credible Interval:** 2.5th and 97.5th percentiles of $\Delta_i$
  - **`crossesZero` flag:** Explicitly warns the developer if `low <= 0 && high >= 0` (*"Inconclusive — Interval Crosses 0%"*), directly preventing premature A/B test calls on noisy traffic.

---

## 5. Repository & Module Map

```text
flagsmith-hackathon/
├── docker-compose.yml                    # One-command stack: Postgres + Flagsmith + Task Processor + Seeder + DevProxy
├── package.json                          # npm workspaces monorepo root
├── README.md                             # Public quickstart, CLI reference, SDK snippets
├── docs/
│   ├── ARCHITECTURE.md                   # This architecture & statistical design doc
│   ├── USER_GUIDE.md                     # Plain-English guide to every screen
│   ├── DEVELOPER_GUIDE.md                # How the code and the maths work
│   └── images/                           # README screenshots
└── packages/
    ├── seeder/
    │   ├── Dockerfile
    │   └── seed.mjs                      # Idempotent bootstrapper (3 envs, 5 flags, segment, drift, metric, experiment)
    ├── proxy/
    │   ├── Dockerfile                    # Multi-stage build bundling proxy + inspector-ui + demo-app
    │   └── src/
    │       ├── cli.ts                    # CLI: start | diff | export | audit (--strict, --json, --config)
    │       ├── server.ts                 # Single-origin Express + WS server & /api/v1/* reverse proxy
    │       ├── state.ts                  # Reactive in-memory store (sessions, overrides, personas, chaos, traffic)
    │       ├── transformer.ts            # Remote (/flags, /identities) & Local Eval (/environment-document) patcher
    │       ├── stats.ts                  # Pure SRM Chi-Squared + Bayesian Beta-Binomial 95% CI engine
    │       ├── auditor.ts                # Live 8-check Experimentation Health Auditor
    │       ├── management.ts             # Flagsmith Management API client (drift, push, experiment sync, YAML)
    │       ├── demo-backend.ts           # Embedded Node API running official @flagsmith/nodejs Local Eval SDK
    │       ├── widget.ts                 # Zero-dependency Shadow-DOM floating widget (/_devproxy/widget.js)
    │       ├── types.ts                  # Shared TypeScript interfaces
    │       └── proxy.test.ts             # 8 unit tests (transformer, Local Eval, SRM, Bayesian CI, auditor)
    ├── inspector-ui/
    │   └── src/
    │       ├── App.tsx                   # 6-tab Workbench shell + WebSocket live sync
    │       └── components/
    │           ├── FlagsTab.tsx          # Remote/Local Eval flags, overrides, SDK snippets, Push modal
    │           ├── AuditorTab.tsx        # Health score, diagnostics, Bayesian CI chart, SRM Chi-Squared cards
    │           ├── DriftTab.tsx          # Dev/Staging/Prod matrix, Drift-Only filter, flags.yaml download
    │           ├── SplitPreviewTab.tsx   # Side-by-side isolated /demo/ iframes with independent override bars
    │           ├── PersonasChaosTab.tsx  # Preset + custom personas & targeted Chaos Outage Lab
    │           └── TrafficTab.tsx        # Filterable live traffic log with Upstream vs Effective diffs
    └── demo-app/
        └── src/
            └── App.tsx                   # CloudScale SaaS app using official @flagsmith/flagsmith v12 + QA Simulators
```
