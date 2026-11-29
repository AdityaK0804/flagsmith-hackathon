<div align="center">

# DevProxy Workbench

**A local developer workbench for self-hosted [Flagsmith](https://github.com/Flagsmith/flagsmith).**
Test feature flags per browser tab, catch broken A/B tests before they waste traffic, and spot environment drift before it reaches production.

[![CI](https://github.com/AdityaK0804/flagsmith-hackathon/actions/workflows/ci.yml/badge.svg)](https://github.com/AdityaK0804/flagsmith-hackathon/actions/workflows/ci.yml)
[![Toggle Wars · Track 03](https://img.shields.io/badge/Toggle%20Wars-Track%2003%20%C2%B7%20Open%20Source-141518)](https://www.wemakedevs.org/hackathons/flagsmith)
[![Self-hosted Flagsmith](https://img.shields.io/badge/Flagsmith-self--hosted-17803d)](https://github.com/Flagsmith/flagsmith)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-1d5fd1?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 18](https://img.shields.io/badge/React-18-1d5fd1?logo=react&logoColor=white)](https://react.dev/)
[![Node 22](https://img.shields.io/badge/Node.js-22-17803d?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Docker Compose](https://img.shields.io/badge/Docker-one%20command-1d5fd1?logo=docker&logoColor=white)](./docker-compose.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-6b6e76)](./LICENSE)

**[🌐 Live site: devproxy-one.vercel.app](https://devproxy-one.vercel.app)** · [Quick start](#-quick-start) · [Try it in 2 minutes](#-try-it-in-2-minutes) · [How Flagsmith is used](#-how-flagsmith-is-used) · [Use with your own Flagsmith](#-use-it-with-your-own-flagsmith) · [Demo script](./docs/DEMO_SCRIPT.md)

<br>

<img src="docs/images/01-split-preview.png" alt="DevProxy Workbench showing the same app in two isolated sessions side by side" width="100%">

</div>

---

## 💡 What is this?

**Feature flags** let a team switch parts of an app on or off, or show different versions to different users, without redeploying. **Flagsmith** is an open-source tool for managing those flags, and you can run it on your own servers.

**DevProxy** sits between your app and your self-hosted Flagsmith. It passes every flag request through, and gives you a dashboard (the **Workbench**) to:

- 🧪 **Preview** any flag combination in one browser tab without changing it for your teammates.
- 🩺 **Audit** A/B experiments live and catch tracking bugs that silently ruin results.
- 🔀 **Compare** Development, Staging and Production and see exactly what differs.
- 💥 **Rehearse outages** by making Flagsmith "go down" on purpose.

Your app changes **one line** (the Flagsmith API URL). Nothing else.

> **Live site:** the product page is hosted at **https://devproxy-one.vercel.app**. The Workbench itself needs Docker (it runs a real self-hosted Flagsmith with Postgres), so it runs on your machine. See the [quick start](#-quick-start).

---

## 🎯 The problem it solves

| Everyday pain with self-hosted Flagsmith | What DevProxy does |
| :--- | :--- |
| Flipping a flag in the shared Development environment changes it for **everyone**. | Overrides apply to **your browser tab only**. Flagsmith is untouched until you choose **Push**. |
| Backend SDKs that evaluate flags locally are a **black box** to test. | Patches the document those SDKs download, so server-side code sees your override too. |
| A/B tests break quietly: misspelled event names, user IDs that keep changing, uneven traffic splits. | The **Experiment auditor** checks live traffic against the experiment in Flagsmith and explains what is wrong. |
| "It works in Staging but breaks in Production." | The **Drift matrix** shows every flag across all environments and highlights differences. |
| Nobody tests what happens when Flagsmith is down until it actually goes down. | The **Chaos lab** simulates outages, slow responses and flaky networks on demand. |

---

## 🚀 Quick start

**You need:** [Docker Desktop](https://www.docker.com/products/docker-desktop/) running, and ports `4100`, `8000` and `8001` free.

```bash
git clone https://github.com/AdityaK0804/flagsmith-hackathon.git
cd flagsmith-hackathon
docker compose up --build
```

The first start takes 1–3 minutes. It is ready when the logs show `seeder exited with code 0`.

Then open **http://localhost:4100** in your browser for the product page, and click **Open the Workbench**. That's it.

> **What just started?** A real self-hosted Flagsmith (with Postgres and its task processor), a seeder that creates a demo project with three environments, five flags, a segment and a running experiment, and DevProxy with the Workbench and a small demo app called *CloudScale*.

| Open this | To see |
| :--- | :--- |
| http://localhost:4100 | The DevProxy landing page |
| http://localhost:4100/_inspector/ | The Workbench dashboard (start here) |
| http://localhost:4100/demo/ | The CloudScale demo app on its own |
| http://localhost:8000 | The real Flagsmith dashboard (login `admin@devproxy.local` / `FlagsmithDevProxy123!`, local demo only) |

To stop: `docker compose down`. To start completely fresh: `docker compose down -v`.

---

## 🧭 Try it in 2 minutes

### 1. Split preview: one app, two isolated sessions

The same app loads twice, side by side, each with its own session. Pin a different pricing layout in each pane, or switch the right pane to the **Enterprise** persona. Flagsmith evaluates its real `enterprise_customers` segment, and the Enterprise banner appears only on that side.

<img src="docs/images/01-split-preview.png" alt="Split preview with callouts" width="100%">

### 2. Experiment auditor: catch broken A/B tests

Open **Experiment auditor** and click **40 healthy users**. Real SDK traffic and conversion events flow through Flagsmith, and the score reads 100. Then click **SRM skew bug**, **Event typo bug** or **Unstable ID bug**. Each one breaks the experiment in a realistic way, and the auditor names the problem and the fix.

<img src="docs/images/02-experiment-auditor.png" alt="Experiment auditor with callouts" width="100%">

<details>
<summary><b>What do the statistics mean?</b> (plain English)</summary>

- **Sample ratio mismatch (SRM):** if a test is set to 50/50 but users arrive 75/25, something is broken (caching, redirects, bots). DevProxy runs a chi-squared test on *unique users* and alerts when the split is very unlikely to be chance (p < 0.01).
- **Credible interval:** the range the true improvement probably lies in. If it still includes 0%, the result is **not decisive yet**, however good the "win probability" looks.
- **Forced QA traffic is excluded:** sessions where a developer pinned a variant are left out of the statistics, as real experimentation tools do.

</details>

### 3. Flags & overrides: change a flag for yourself only

Turn `api_priority_queue` **off**. The demo app's backend (the official `@flagsmith/nodejs` SDK in local-evaluation mode) picks it up within seconds, without any change to Flagsmith's database. Click **Push** to review a before/after diff and save it to Flagsmith for real, or **Share link** to send a teammate the same setup.

<img src="docs/images/03-flags-overrides.png" alt="Flags and overrides with callouts" width="100%">

### 4. Environment drift: what differs between environments?

Every flag across **Development**, **Staging** and **Production**, read live from Flagsmith's Management API. The demo project ships with three intentional differences. **Sync** copies a value across after a diff check (Production writes need explicit confirmation), and **Export flags.yaml** gives you a GitOps snapshot.

<img src="docs/images/04-environment-drift.png" alt="Environment drift matrix with callouts" width="100%">

---

## 🏁 How Flagsmith is used

Flagsmith is not a side integration here. Without it, DevProxy has nothing to proxy, compare or audit.

- **Self-hosted Flagsmith** (official Docker image), with Postgres, the task processor and experimentation enabled.
- **Seeded through Flagsmith's own API:** organisation, project, 3 environments, 5 flags (boolean, remote config and multivariate), the `enterprise_customers` segment, a server-side key, a master API key, an experiment metric and a started experiment.
- **Official SDKs:** `@flagsmith/flagsmith` in the browser (remote evaluation) and `@flagsmith/nodejs` on the server (local evaluation).
- **SDK endpoints proxied:** `/api/v1/flags/`, `/api/v1/identities/`, `/api/v1/environment-document/` and `/api/v1/events/` (events land in Flagsmith's warehouse with `202 Accepted`).
- **Management API:** reads all environments for the drift matrix, and writes when you click **Push** or **Sync**.

---

## 🔌 Use it with your own Flagsmith

DevProxy also runs as a standalone CLI in front of **any** self-hosted Flagsmith.

```bash
npm install
npm run build

# Start the proxy and Workbench in front of your Flagsmith
node packages/proxy/dist/cli.js start --upstream http://localhost:8000 --port 4100 --api-key <MASTER_API_KEY>

# Compare two environments (exits 1 on drift with --strict, handy in CI)
node packages/proxy/dist/cli.js diff --upstream http://localhost:8000 --api-key <MASTER_API_KEY> --from Staging --to Production --strict

# Export all environments as flags.yaml
node packages/proxy/dist/cli.js export --upstream http://localhost:8000 --api-key <MASTER_API_KEY> --format yaml > flags.yaml

# Fail CI if the running proxy sees critical experiment wiring bugs
node packages/proxy/dist/cli.js audit --proxy http://localhost:4100 --strict
```

Then point your SDK at DevProxy. It's one line:

```ts
// Browser: @flagsmith/flagsmith
await flagsmith.init({ environmentID: ENV_KEY, api: 'http://localhost:4100/api/v1/' });

// Server: @flagsmith/nodejs (local evaluation)
new Flagsmith({ environmentKey: SERVER_KEY, apiUrl: 'http://localhost:4100/api/v1/', enableLocalEvaluation: true });
```

Optional floating overlay for any web page:

```html
<script src="http://localhost:4100/_devproxy/widget.js" defer></script>
```

---

## 🏗️ How it works

```mermaid
flowchart LR
    subgraph Browser["Your browser"]
        App["Your app / CloudScale demo<br/>@flagsmith/flagsmith"]
        WB["Workbench<br/>(dashboard)"]
    end
    subgraph DP["DevProxy :4100"]
        P["SDK proxy<br/>applies per-tab overrides"]
        A["Experiment auditor<br/>SRM + Bayesian checks"]
        M["Management client<br/>drift · push · sync"]
        B["Demo backend<br/>@flagsmith/nodejs local eval"]
    end
    FS[("Self-hosted Flagsmith :8000<br/>+ Postgres")]

    App -- "flag requests + X-DevProxy-Session" --> P
    B -- "environment document" --> P
    P --> FS
    P --> A
    WB <-- "REST + live WebSocket" --> DP
    M <--> FS
```

Each browser tab sends an `X-DevProxy-Session` header. DevProxy forwards the request to Flagsmith, applies that session's overrides to the response, and feeds the traffic to the auditor. For local-evaluation SDKs it patches the downloaded environment document instead, so overrides work server-side too.

<details>
<summary><b>Project structure</b></summary>

```
packages/
  proxy/         DevProxy server, auditor, statistics, CLI, widget (Node + TypeScript)
  inspector-ui/  The Workbench dashboard (React + Tailwind)
  landing/       Product landing page served at / (React, WebGL horizon grid)
  demo-app/      CloudScale demo SaaS used in the preview panes (React)
  seeder/        Creates the demo project inside self-hosted Flagsmith
docs/            User guide, developer guide, architecture, demo script
```

</details>

---

## 🧪 Development and tests

```bash
npm install      # install all workspaces
npm run build    # build Workbench, demo app and proxy
npm test         # 11 unit tests: overrides, local-eval patching, SRM, Bayesian, auditor
```

CI runs the build and tests on every push.

<details>
<summary><b>Troubleshooting</b></summary>

- **`docker compose` can't connect:** start Docker Desktop and wait until it says it is running.
- **Port already in use:** stop whatever is using `4100`, `8000` or `8001`, or change the ports in `docker-compose.yml`.
- **Workbench shows no flags:** wait for `seeder exited with code 0`, then refresh.
- **Start over completely:** `docker compose down -v && docker compose up --build`.

</details>

---

## 📚 More documentation

- [User guide](./docs/USER_GUIDE.md): every screen explained without jargon
- [Demo video script](./docs/DEMO_SCRIPT.md): timestamped walkthrough
- [Developer guide](./docs/DEVELOPER_GUIDE.md): how the code and the maths work
- [Architecture](./docs/ARCHITECTURE.md): request flows and statistical design
- [Project handoff](./docs/HANDOFF.md): status, credentials and Q&A

---

<div align="center">

Built by **Team BioXtreme** for **Toggle Wars: The Flagsmith Experimentation Hackathon** · Track 03: Build on Open Source Flagsmith · [MIT License](./LICENSE)

</div>
