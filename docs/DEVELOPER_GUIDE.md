# Developer & AI Agent Guide — Flagsmith DevProxy

This guide is designed for **two readers at once**:
1. **Human Developers** (even if you have **zero AI/ML or statistics background** — everything is explained simply with everyday analogies and flowcharts).
2. **AI Coding Agents** (Claude Code, Antigravity, Cursor, Codex) — includes an explicit **Agent Context & Invariants** section so an agent can safely navigate, extend, test, and verify the repo without guessing.

---

## Part 1 — Simple Mental Model (For Any Developer)

### What Does the Codebase Actually Do?
At its heart, **Flagsmith DevProxy** is just a **smart middleman (reverse proxy)** written in TypeScript + Express + React.

```mermaid
flowchart LR
    subgraph YourApps["Apps Using Official Flagsmith SDKs"]
        FE["Frontend Browser App\n(@flagsmith/flagsmith v12)"]
        BE["Backend Node.js Service\n(@flagsmith/nodejs v9 Local Eval)"]
    end

    subgraph DevProxy["packages/proxy (Port 4100)"]
        Intercept["1. Intercept Request\n/api/v1/*"]
        Modify["2. Apply Local Rules\nOverrides · Personas · Chaos"]
        Inspect["3. Audit Traffic\nHealth Score · SRM · Bayesian"]
        Broadcast["4. Broadcast State\nWebSocket -> React UI"]
    end

    FS["Self-Hosted Flagsmith\n(Port 8000 + Postgres)"]

    FE --> Intercept
    BE --> Intercept
    Intercept -->|"Forward Real Call"| FS
    FS -->|"Real Flags / Segments"| Modify
    Modify --> FE
    Modify --> BE
    Modify --> Inspect --> Broadcast
```

### The 4 Packages (Monorepo Layout)

```mermaid
flowchart TD
    Root["flagsmith-hackathon (npm workspaces)"]
    Root --> P1["packages/proxy\nCore Node/TS reverse proxy, CLI,\nstats engine & embedded Local Eval backend"]
    Root --> P2["packages/inspector-ui\n6-tab React + Tailwind Workbench\n(compiled & served at /_inspector/)"]
    Root --> P3["packages/demo-app\nCloudScale SaaS demo app\n(compiled & served at /demo/)"]
    Root --> P4["packages/seeder\nOne-shot Docker script that auto-creates\n3 envs, 5 flags, segment & live experiment"]
```

---

## Part 2 — How the "Smart Parts" Work (Zero AI/ML Jargon!)

There is **no black-box AI/ML model** in this repository. Every diagnostic and statistical check is **pure, deterministic, auditable TypeScript math** in [`packages/proxy/src/stats.ts`](../packages/proxy/src/stats.ts) and [`packages/proxy/src/auditor.ts`](../packages/proxy/src/auditor.ts).

### 1. Remote Evaluation vs. Local Evaluation Patching (`transformer.ts`)
- **Browser apps (Remote Evaluation)** ask Flagsmith for one user's flags (`POST /api/v1/identities/`). DevProxy simply swaps `enabled` and `feature_state_value` on the JSON response for that browser tab (`X-DevProxy-Session`).
- **Backend servers (Local Evaluation)** download Flagsmith's entire rulebook (`GET /api/v1/environment-document/`) and calculate flags locally in RAM.
  - To override a backend flag locally, DevProxy edits `doc.feature_states` in flight — and for A/B (multivariate) flags, it sets the chosen variant's weight to **`100%`** and the other variants to **`0%`**, so the backend SDK naturally picks your override every time!

### 2. Sample Ratio Mismatch (`computeSrmChiSquared` in `stats.ts`)
- **Analogy:** Imagine flipping a fair 50/50 coin 100 times and getting **85 heads and 15 tails**. You don't need a PhD to know the coin is rigged!
- **What the code does:** Compares the **expected split** from Flagsmith (e.g., 50/50) against the **observed exposures** using Pearson's Chi-Squared formula:
  $$\chi^2 = \sum \frac{(\text{Observed} - \text{Expected})^2}{\text{Expected}}$$
  If we have at least 30 exposures and the probability of seeing that skew by chance (`pValue`) is under `0.01` (1%), DevProxy triggers a red **SRM Alert**.

### 3. Bayesian Win Probability & 95% Credible Interval (`computeBayesianAnalysis` in `stats.ts`)
- **Analogy:** Suppose Variant A has 3 signups out of 10 visitors (30%), and Variant B has 2 signups out of 10 visitors (20%). Is Variant A truly better, or did it just get lucky by 1 person?
- **What the code does:**
  1. Treats each variant's true conversion rate as a **Beta distribution** (a simple probability curve shaped by `1 + conversions` and `1 + non_conversions`).
  2. Runs **3,000 fast simulated coin-flip worlds** (using a deterministic seeded RNG so charts don't flicker!).
  3. Counts what % of simulated worlds Variant A beats Variant B → **Win Probability**.
  4. Looks at the middle 95% of lift differences between A and B → **95% Credible Interval**.
  5. Checks `crossesZero`: if the range goes from negative to positive (e.g. `-15%` to `+60%`), DevProxy explicitly tells the user **"Inconclusive — Collect More Traffic"** instead of letting them ship on noise!

### 4. How the 6 Wiring Bug Detectors Work (`auditor.ts`)

```mermaid
flowchart LR
    Traffic["Live SDK Traffic\n(/identities & /events)"] --> C1["Unstable ID?\n>=3 distinct IDs in 1 tab within 90s"]
    Traffic --> C2["Event Name Typo?\nevent != Flagsmith Metric event"]
    Traffic --> C3["Orphan Conversion?\nconversion ID never saw a flag"]
    Traffic --> C4["SRM Skew?\nChi-Squared p < 0.01 (n >= 30)"]
    Traffic --> C5["One-Sided Split?\n>=8 exposures, only 1 variant"]
    Traffic --> C6["0 Conversions?\n>=10 exposures, 0 events"]
```

---

## Part 3 — Local Dev Workflow (Human Quickstart)

```bash
# 1. Install dependencies for all 3 workspaces
npm install

# 2. Build UI + Demo App + Proxy/CLI (must finish with 0 errors & 0 warnings)
npm run build

# 3. Run unit tests (Node built-in test runner via tsx)
npm test

# 4. Run full self-hosted Flagsmith + DevProxy stack via Docker Compose
docker compose up -d --build
```

### How to Add a New Feature Safely (2 Common Recipes)
- **Add a new Auditor check:**
  1. Add the code string to `AuditFinding['code']` in `packages/proxy/src/types.ts`.
  2. Implement the detection rule inside `ExperimentAuditor.getReport()` in `packages/proxy/src/auditor.ts`.
  3. Add a unit test in `packages/proxy/src/proxy.test.ts` and run `npm test`.
- **Add a new Workbench UI tab:**
  1. Create `packages/inspector-ui/src/components/MyTab.tsx`.
  2. Register its tab key in `WorkbenchTab` inside `packages/inspector-ui/src/components/JudgeTourBanner.tsx` and wire it in `packages/inspector-ui/src/App.tsx`.
  3. Run `npm run build` to verify TypeScript + Vite bundling.

---

## Part 4 — AI Coding Agent Context & Contract

> **For AI Agents (Claude Code, Antigravity, Cursor, Codex):** Read this section before modifying any file in this repository.

### 1. Authoritative File Map & Ownership
| File | Responsibility | Do NOT Break |
| :--- | :--- | :--- |
| `packages/proxy/src/server.ts` | Single-origin Express + WS server (`/_inspector/`, `/demo/`, `/demo-api/*`, `/api/v1/*`, `/_devproxy/*`) | Keep relative routing working on port `4100`; allow `Flagsmith-SDK-User-Agent` in CORS; preserve cold-start warmup |
| `packages/proxy/src/transformer.ts` | Pure response patchers (`applyOverridesToFlags`, `applyOverridesToIdentityResponse`, `applyOverridesToEnvironmentDocument`) | Must remain pure functions with zero I/O; multivariate overrides on env-doc must pin weights `100/0` |
| `packages/proxy/src/stats.ts` | Pure math (`computeSrmChiSquared`, `computeBayesianAnalysis`) | Must stay deterministic (seeded Mulberry32 PRNG) with zero external native/WASM dependencies |
| `packages/proxy/src/auditor.ts` | Stateful `ExperimentAuditor` tracking sessions, identities, exposures, conversions | Must ignore `event_type === 'exposure'` when counting conversions |
| `packages/proxy/src/management.ts` | Flagsmith Management API client (`Api-Key` / `Token` auth) | Keep drift calculation comparing `enabled`, `value`, and sorted `multivariateWeights` |
| `packages/proxy/src/demo-backend.ts` | Official `@flagsmith/nodejs` v9 Local Evaluation router at `/demo-api/*` | Must point `apiUrl` at DevProxy's own `http://127.0.0.1:<port>/api/v1/` |
| `packages/proxy/src/cli.ts` | CLI commands: `start`, `diff`, `export`, `audit` | Preserve `--strict` non-zero exit codes for CI pipelines |
| `packages/seeder/seed.mjs` | Cold-start idempotent Flagsmith `v2.295.2` bootstrapper | Must pass `feature: feat.id` + `key` when posting to `/mv-options/`; never commit generated keys |

### 2. Core API Contracts (`http://localhost:4100`)
| Method & Path | Purpose | Key Request / Response Fields |
| :--- | :--- | :--- |
| `GET /_devproxy/api/state` | Full reactive Workbench snapshot | Returns `ProxyStateSnapshot` (also pushed over WS `/_devproxy/ws`) |
| `GET /_devproxy/api/bootstrap` | Auto-seeded Flagsmith config | `{ environmentKey, hasLocalEvalBackend, managementConnected, environments, experimentMeta }` |
| `POST /_devproxy/api/overrides` | Set per-session or global override | `{ sessionId, flagName, enabled?, value? }` |
| `POST /_devproxy/api/overrides/clear` | Clear overrides | `{ sessionId?, flagName?, all? }` |
| `POST /_devproxy/api/overrides/import` | Bulk import overrides (share links) | `{ overrides: Record<sessionId, Record<flagName, FlagOverride>> }` |
| `POST /_devproxy/api/persona` | Activate persona impersonation | `{ sessionId, personaId: string \| null }` |
| `POST /_devproxy/api/chaos` | Configure fault injection | `{ enabled, mode: 'offline'\|'latency'\|'flaky', latencyMs, failureRate, target: 'all'\|'client'\|'local-eval' }` |
| `GET /_devproxy/api/drift` | Live Multi-Env Drift Matrix | Returns `MultiEnvDriftReport` |
| `GET /_devproxy/api/drift/yaml` | Download GitOps YAML snapshot | `text/yaml` attachment |
| `POST /_devproxy/api/drift/sync` | Sync flag between environments | `{ flagName, sourceEnv, targetEnv, confirmProduction?: boolean }` (`400` if targeting Production without `confirmProduction: true`) |
| `POST /_devproxy/api/push` | Commit override to Flagsmith | `{ environmentApiKey?, environmentName?, flagName, enabled?, value?, confirmProduction?: boolean }` |
| `POST /_devproxy/api/simulate` | Run built-in QA scenarios | `{ scenario: 'healthy'\|'unstable'\|'typo'\|'srm' }` → returns `{ ok, flagsmithAcceptedEvents, audit }` |
| `POST /api/v1/events/` | Native Flagsmith Warehouse events | Proxies `{ events: [{ event_type: 'exposure'\|'custom', event, identifier, timestamp: integerMs }] }` → upstream Flagsmith returns `202 {"accepted": N}` |

### 3. Safety Rules & Verification Gate (For Agents)
1. **Never commit secrets:** Seeded keys live exclusively in the Docker volume `/seed-output/config.json` (gitignored).
2. **Never bypass Production safety guards:** Both `/_devproxy/api/push` and `/_devproxy/api/drift/sync` MUST return `400` if a target environment name contains `prod` and `confirmProduction !== true`.
3. **Mandatory verification before finishing any change:**
   - Run `npm run build` — must succeed with **0 TypeScript errors and 0 Vite warnings**.
   - Run `npm test` — all unit tests in `packages/proxy/src/proxy.test.ts` must pass.
   - If modifying Docker, `seed.mjs`, or proxy endpoints, verify a clean cold start (`docker compose down -v && docker compose up -d --build`) and confirm `POST /_devproxy/api/simulate { "scenario": "healthy" }` reports `flagsmithAcceptedEvents > 0`.
