<div align="center">

# Flagsmith DevProxy & Experiment Workbench

**The open-source local developer workbench for self-hosted [Flagsmith](https://github.com/Flagsmith/flagsmith).**

Per-tab **Remote & Local Evaluation** overrides · **Pearson χ² SRM & Bayesian 95% Credible Interval** Experiment Auditor · **Multi-Environment Drift Matrix** · **Split-Screen A/B Preview** · **Persona & Chaos Lab** · **CI-Ready CLI**

[![CI](https://github.com/AdityaK0804/flagsmith-hackathon/actions/workflows/ci.yml/badge.svg)](https://github.com/AdityaK0804/flagsmith-hackathon/actions/workflows/ci.yml)
[![Toggle Wars](https://img.shields.io/badge/Toggle%20Wars-Track%2003%3A%20Open%20Source-6366f1?style=for-the-badge)](https://www.wemakedevs.org/hackathons/flagsmith)
[![Flagsmith](https://img.shields.io/badge/Self--Hosted-Flagsmith%20v2.295+-10b981?style=for-the-badge)](https://github.com/Flagsmith/flagsmith)
[![TypeScript](https://img.shields.io/badge/TypeScript-Node%2022%20%2B%20React%2018-3b82f6?style=for-the-badge)](https://www.typescriptlang.org/)
[![Docker](https://img.shields.io/badge/Quickstart-Docker%20Compose-0ea5e9?style=for-the-badge)](./docker-compose.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge)](./LICENSE)

[Quickstart (1 Command)](#-quickstart-one-command) · [Why We Built This](#-the-problem) · [Architecture](#-architecture) · [CLI Reference](#-standalone-cli-use-with-any-flagsmith-project) · [Docs](#-project-documentation)

</div>

---

## 🎯 The Problem

Self-hosting open-source **Flagsmith** gives engineering teams full control over feature flags, segments, and Bayesian A/B experimentation — yet local development and experiment QA still hit **five daily bottlenecks**:

| Pain Point | What Goes Wrong Today | How Flagsmith DevProxy Solves It |
| :--- | :--- | :--- |
| **1. Shared Dev Collisions** | Toggling a flag in self-hosted Flagsmith mutates Postgres for *every* teammate sharing `Development`. | **Per-Tab Session Overrides (`X-DevProxy-Session`)** pin any boolean, remote config, or multivariate variation for *one tab only* + **1-click Shareable Override Links**. |
| **2. Blind Local Evaluation** | Backend SDKs (`@flagsmith/nodejs`, Python, Go, Java) evaluate `/api/v1/environment-document/` locally in-memory with zero local override tooling. | **Live Environment-Document Patching** intercepts `/api/v1/environment-document/` and pins multivariate weights (`100% / 0%`) so server-side SDKs pick up local overrides natively. |
| **3. Silent Experiment Bugs** | Rotating visitor IDs, typo'd conversion event names, orphan IDs, and **Sample Ratio Mismatch (SRM)** look "green" while silently ruining days of A/B data. | **Live Statistical Experiment Auditor** syncs real experiment/metric rules from Flagsmith, ingests native `/api/v1/events/` (`202 Accepted`), runs **Pearson χ² SRM tests**, and plots **Bayesian 95% Credible Intervals**. |
| **4. 2 AM Environment Drift** | Spotting why `Staging` works and `Production` breaks requires manually flipping between Flagsmith environments. | **Multi-Env Drift Matrix** compares `Development \| Staging \| Production`, offers **1-click Safe Sync** (with diff & Production confirmation), exports GitOps `flags.yaml`, and ships a CI `diff --strict` CLI. |
| **5. Untested Outage Fallbacks** | Teams rarely test `defaultFlags` / `defaultFlagHandler` against a real `503` or slow Flagsmith server until an incident happens. | **Chaos Resilience Lab** injects `503 Offline`, `High Latency`, or `Flaky` faults targeted independently at Client Remote SDKs or Server Local Evaluation. |

---

## 🚀 Quickstart (One Command, One Unified URL)

### Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine + Docker Compose v2)
- Free local ports: **`4100`** (Flagsmith DevProxy Unified Workbench) and **`8000` / `8001`** (Self-Hosted Flagsmith)

### 1. Clone & Start Everything

```bash
git clone https://github.com/AdityaK0804/flagsmith-hackathon.git
cd flagsmith-hackathon
docker compose up --build
```

Wait ~30–60 seconds on the first run until you see `seeder exited with code 0`.

### 2. Open **One Unified URL** in Your Browser

👉 **`http://localhost:4100`**

Everything runs inside one unified Workbench — **Split-Screen A/B Preview** (with the embedded CloudScale Demo App & Local-Eval Backend), **1-Click Statistical Experiment Auditor**, **Flags & Local-Eval Overrides**, **Actionable Multi-Env Drift Sync**, **Personas & Chaos Lab**, and **Live Traffic**!

*(Optional: inspect the underlying self-hosted Flagsmith server directly at `http://localhost:8000` — login `admin@devproxy.local` / `FlagsmithDevProxy123!` — or open the standalone demo app at `http://localhost:4100/demo/`.)*

---

## ⚡ Try All 5 Killer Flows in 60 Seconds

1. **Side-by-Side A/B & Segment QA:** Open **`http://localhost:4100/_inspector/`** → **Split A/B Preview** tab. Watch Tab A (`annual_first`) and Tab B (`monthly_first`) render simultaneously from the same app. Click **Enterprise** on Tab A to trigger self-hosted Flagsmith's real `enterprise_customers` segment (`plan == enterprise`).
2. **Real Statistical Experiment Auditing:** Open **`http://localhost:4100/demo/`** → click **Simulate 60 Healthy Users**, then **Trigger Event Typo Bug** and **Trigger SRM Skew Bug** → switch to **Experiment Auditor** to see the **Bayesian 95% Credible Interval chart** (with explicit `0%` crossing warning) plus **Metric Event Name Mismatch** and **Pearson χ² SRM ($p < 0.01$)** alerts.
3. **Server-Side Local Evaluation Override:** In **Flags & Overrides**, toggle `api_priority_queue` **OFF** → watch the **Backend `@flagsmith/nodejs` Local Evaluation** card on `/demo/` flip live without mutating Flagsmith's database.
4. **Push Verified Override Back to Flagsmith:** Click **Push** on any overridden flag to review a Before/After diff modal and commit it straight into self-hosted Flagsmith via the Management API.
5. **2 AM Multi-Env Drift Matrix:** Open **Multi-Env Drift** to inspect intentional drift across `Development | Staging | Production` (`3/5` flags drifted — enabled state, promo code value, and 50/50 vs 80/20 multivariate weights) and click **Export `flags.yaml`**.

---

## 🏗️ Architecture

```mermaid
flowchart TB
    subgraph Browser["Developer Browser (Single Origin :4100)"]
        DemoUI["CloudScale Demo App (/demo/)\nOfficial @flagsmith/flagsmith v12.6 SDK\n+ Shadow-DOM Floating Widget"]
        Workbench["DevProxy Workbench (/_inspector/)\nFlags · Auditor · Drift · Split A/B · Chaos · Traffic"]
    end

    subgraph DevProxy["Flagsmith DevProxy Core (:4100)"]
        Proxy["SDK Reverse Proxy (/api/v1/*)\n/flags/ · /identities/ · /environment-document/ · /events/"]
        Auditor["Statistical Auditor (auditor.ts + stats.ts)\nUnstable ID · Event Mismatch · Orphan Events\nPearson χ² SRM · Bayesian Beta-Binomial 95% CI"]
        Mgmt["Flagsmith Management Client (management.ts)\nMulti-Env Drift · Push Override · Experiment Sync · YAML"]
        Backend["Embedded Backend (/demo-api/*)\nOfficial @flagsmith/nodejs v9.5 (Local Evaluation Mode)"]
    end

    subgraph SelfHosted["Self-Hosted Open-Source Flagsmith"]
        FS["Flagsmith Core API & Dashboard (:8000)\nv2.295.2 · EXPERIMENTATION_ENABLED=true"]
        Worker["Flagsmith Task Processor (:8001)"]
        PG[("PostgreSQL 15\nFlags · Segments · Experiments · Events Warehouse")]
    end

    DemoUI -->|"Client Remote Eval + X-DevProxy-Session"| Proxy
    DemoUI --> Backend
    Backend -->|"Server Local Eval (/environment-document/)"| Proxy
    Workbench <-->|"REST + Live WebSocket"| Proxy
    Proxy -->|"Real Flag, Segment & Event Pipeline"| FS
    Mgmt <-->|"Dev / Staging / Prod Sync & Push"| FS
    Proxy --> Auditor
    Mgmt -->|"Synced Experiment & Metric Definitions"| Auditor
    FS --> PG
    Worker --> PG
```

---

## 🛠️ Standalone CLI (Use With *Any* Self-Hosted Flagsmith Project)

DevProxy is packaged as a standalone CLI you can point at **any** existing self-hosted Flagsmith instance:

```bash
npm install
npm run build

# 1. Start DevProxy in front of your own self-hosted Flagsmith
node packages/proxy/dist/cli.js start \
  --upstream http://localhost:8000 \
  --port 4100 \
  --api-key <YOUR_FLAGSMITH_MASTER_API_KEY>

# 2. Check Staging vs. Production drift in your terminal (exits 1 in CI with --strict)
node packages/proxy/dist/cli.js diff \
  --upstream http://localhost:8000 \
  --api-key <YOUR_FLAGSMITH_MASTER_API_KEY> \
  --from Staging --to Production --strict

# 3. Export GitOps-ready declarative flags.yaml across all environments
node packages/proxy/dist/cli.js export \
  --upstream http://localhost:8000 \
  --api-key <YOUR_FLAGSMITH_MASTER_API_KEY> \
  --format yaml > flags.yaml

# 4. Run CI experiment wiring health gate against a running DevProxy
node packages/proxy/dist/cli.js audit --proxy http://localhost:4100 --strict
```

### Point Any Flagsmith SDK at DevProxy (1-Line Change)

```ts
// Frontend — @flagsmith/flagsmith (v12+)
import flagsmith from '@flagsmith/flagsmith';

await flagsmith.init({
  environmentID: process.env.VITE_FLAGSMITH_ENV_KEY!,
  api: 'http://localhost:4100/api/v1/',
  identity: visitorId,
});
```

```ts
// Backend Local Evaluation — @flagsmith/nodejs (v9+)
import { Flagsmith } from '@flagsmith/nodejs';

const flagsmith = new Flagsmith({
  environmentKey: process.env.FLAGSMITH_SERVER_KEY!,
  apiUrl: 'http://localhost:4100/api/v1/',
  enableLocalEvaluation: true,
  environmentRefreshIntervalSeconds: 5,
});
```

```html
<!-- Optional: Drop-in floating Shadow-DOM DevTools overlay for any web app -->
<script src="http://localhost:4100/_devproxy/widget.js" defer></script>
```

---

## 🧪 Development & Automated Tests

```bash
# Install all workspace dependencies
npm install

# Build Workbench UI, Demo App, and DevProxy + CLI
npm run build

# Run automated unit tests (Remote + Local Eval patching, SRM χ², Bayesian 95% CI, Auditor)
npm test
```

Stop or reset Docker containers:

```bash
docker compose down      # stop containers (preserves Flagsmith Postgres data)
docker compose down -v   # stop containers & wipe database for a clean cold start
```

---

## 📚 Project Documentation

- **[User Guide (`docs/USER_GUIDE.md`)](./docs/USER_GUIDE.md)** — Plain-English guide for anyone (PMs, QA, judges, developers) with simple flowcharts and a zero-jargon cheat sheet for every tab & metric.
- **[Developer & AI Agent Guide (`docs/DEVELOPER_GUIDE.md`)](./docs/DEVELOPER_GUIDE.md)** — Beginner-friendly explanation of how the codebase & math work (zero AI/ML background needed) **plus** a structured contract & API reference for AI coding agents.
- **[Architecture & Statistical Design (`docs/ARCHITECTURE.md`)](./docs/ARCHITECTURE.md)** — Complete system design, Remote & Local Evaluation request sequences, Pearson χ² SRM & Bayesian Beta-Binomial math, and module map.
- **[Competition, Track & Research Dossier (`docs/COMPETITION_AND_RESEARCH.md`)](./docs/COMPETITION_AND_RESEARCH.md)** — Toggle Wars Track 03 scorecard, Flagsmith 101 primer, and technical research on self-hosted Flagsmith `v2.295.2`.
- **[Project Handoff & Demo Guide (`docs/HANDOFF.md`)](./docs/HANDOFF.md)** — Verification status, credentials, submission checklist, 2:30 demo video script, and Judge Q&A cheat sheet.

---

## 📄 License

Released under the [MIT License](./LICENSE). Built for **Toggle Wars: The Flagsmith Experimentation Hackathon (Track 03)**.
