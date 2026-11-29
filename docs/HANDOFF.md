# Project Handoff — Flagsmith DevProxy & Experiment Workbench

> **Last Updated:** Nov 29, 2026  
> **Hackathon:** Toggle Wars (WeMakeDevs × Flagsmith) — **Track 03: Build on Open Source Flagsmith** (Prize: PS5 + GTA 6)  
> **Submission Deadline:** **Nov 29, 2026 — 8:00 PM IST**  
> **GitHub Repository:** https://github.com/AdityaK0804/flagsmith-hackathon (`main`, GitHub Actions CI enabled)

---

## 1. Current Status Summary (v3.0 — Unified Workbench & Native Flagsmith Warehouse)

Everything in both v2.0 and v3.0 plans has been **implemented, unit-tested (9/9 passing, 0 build warnings), container-built, and live end-to-end verified** against a fresh cold-start self-hosted Flagsmith `v2.295.2` instance:

| Area | Status | Details & Evidence |
| :--- | :---: | :--- |
| **Self-Hosted Flagsmith + Auto-Seeder** | Done & Verified | `docker compose up -d --build` boots Postgres 15, migrations, Flagsmith `v2.295.2`, Task Processor, and idempotent Seeder (`Exited 0`). Creates 3 envs (`Development`, `Staging`, `Production`), 5 flags with keyed multivariate options (`annual_first`, `monthly_first`), `enterprise_customers` segment, intentional Staging vs. Prod drift, Server-Side Local Eval key, Master API key, Postgres Experimentation Warehouse (`201`), Metric `Checkout Started`, and live started Experiment (`200`). |
| **Unified Single-URL Workbench (`:4100`)** | Done & Verified | Open **one URL (`http://localhost:4100`)** — defaults to Split-Screen A/B Preview, uses a sidebar layout (Graphite Ledger light theme), cold-start auto-warmup (all 5 flags pre-discovered), and 1-click Simulator controls right inside the Auditor tab. |
| **Native Flagsmith Warehouse Events** | Done & Verified | Demo App & Workbench Simulator emit Flagsmith's native batched `/api/v1/events/` format (`exposure` + `custom` events) receiving **HTTP 202 Accepted** directly into self-hosted Flagsmith's Postgres warehouse! |
| **DevProxy Core + Local Eval Patcher** | Done & Verified | Intercepts `/api/v1/flags/`, `/api/v1/identities/`, `/api/v1/environment-document/`, and `/api/v1/events/`. Verified live `@flagsmith/nodejs` Local Evaluation override flips `api_priority_queue` from `ON (fast-lane)` → `OFF (throttled)` without touching Flagsmith DB. |
| **Statistical Experiment Auditor** | Done & Verified | Pearson $\chi^2$ SRM test + Bayesian Beta-Binomial 95% Credible Intervals + live sync against Flagsmith's configured experiment & metric. Detects `UNSTABLE_IDENTIFIER`, `EVENT_NAME_MISMATCH`, `ORPHAN_CONVERSIONS`, `SAMPLE_RATIO_MISMATCH`, and `ONE_SIDED_EXPOSURE`. |
| **Actionable Multi-Env Drift Sync + Push** | Done & Verified | Live Management API matrix detects `3/5` drifted flags across Dev/Staging/Prod, supports **1-click Safe Sync** (blocking unconfirmed Production writes with `400`), Push-to-Flagsmith, and `flags.yaml` export. |
| **Team Sharing + CI + CLI** | Done & Verified | 1-click **Shareable Override URLs** (`?import=<base64>`), standalone CLI (`start | diff | export | audit`), `devproxy.config.example.json`, and GitHub Actions CI (`.github/workflows/ci.yml`). |
| **Automated Unit Tests** | 9 / 9 Passing | `npm run build` (0 warnings) + `npm test` (9/9 passing). |

---

### Nov 29 fixes (verified live on a cold-start Docker stack)

- **Per-tab overrides in the browser:** the demo app passed `customHeaders` to `@flagsmith/flagsmith` v12, which only reads `headers`, so `X-DevProxy-Session` was never sent and every tab fell back to the `default` session. Split Preview panes now render their own pinned variants and react live to override changes.
- **Request feedback loop:** the widget re-emitted a change event on every WebSocket broadcast, and every proxied request triggered a broadcast, so embedded apps refetched in a tight loop (tens of thousands of requests, `ERR_INSUFFICIENT_RESOURCES`). The widget now only emits when this tab's overrides, persona or chaos settings change, and server broadcasts are coalesced to one per 250 ms.
- **Experiment statistics:** SRM and one-sided-exposure checks now count each identity once per flag (SDK polling no longer inflates χ² sample size), and flags force-pinned by developer QA overrides are excluded from experiment stats. The built-in SRM simulator explicitly opts in, since it models a production bug. A fresh stack now opens at 100/100 healthy instead of a false "Critical 35/100".
- Each simulated bug now triggers only its own finding, and button labels match the actual simulated user count (40). Tests: 11/11 passing.
- **New UI ("Graphite Ledger"):** Workbench and demo app moved from the dark purple-gradient look to a light, monochrome engineering style: sidebar navigation, hairline rules, Inter + IBM Plex Mono, ink primary buttons, blue/orange reserved for A/B variants, green/amber/red only for status. The theme lives in `src/index.css` as a Tailwind v4 palette remap. Pricing cards now reorder per variant at every width, so Split Preview panes show the A/B difference.

## 2. Running Stack, URLs & Local Credentials

The Docker Compose stack is currently **up and healthy** inside this VM:

| Service | Container | Port | URL (when running locally on your machine) |
| :--- | :--- | :---: | :--- |
| **DevProxy Workbench (6 tabs)** | `devproxy` | `4100` | `http://localhost:4100/_inspector/` |
| **CloudScale Demo App** | `devproxy` | `4100` | `http://localhost:4100/demo/` |
| **Local Eval Backend API** | `devproxy` | `4100` | `http://localhost:4100/demo-api/checkout-quote` |
| **Self-Hosted Flagsmith UI** | `flagsmith` | `8000` | `http://localhost:8000` |
| **Flagsmith Task Processor** | `flagsmith-task-processor` | `8001` | `http://localhost:8001` |

- **Self-Hosted Flagsmith Login:** `admin@devproxy.local` / `FlagsmithDevProxy123!`
- **Note on Remote Cloud VM vs. Your Laptop:** This workspace runs inside a remote Linux cloud VM — opening `localhost:4100` directly in your laptop's browser will not reach the VM. Use the IDE's Preview pane here, **or** clone the repo onto your laptop and run `docker compose up --build` to open `http://localhost:4100/_inspector/` natively in your laptop browser (recommended for recording the demo video!).

---

## 3. Useful Developer Commands

```bash
# Start entire self-hosted stack from scratch (one command!)
docker compose up -d --build

# Wipe volumes and verify cold-start from empty Postgres
docker compose down -v && docker compose up -d --build

# Check container status & seeder output
docker compose ps -a
docker compose logs seeder

# Build & run unit tests locally (outside Docker)
npm install
npm run build
npm test

# Run standalone CLI commands against the running Docker stack
docker compose exec devproxy node packages/proxy/dist/cli.js diff \
  --upstream http://flagsmith:8000 --seed-config /seed-output/config.json \
  --from Staging --to Production

docker compose exec devproxy node packages/proxy/dist/cli.js export \
  --upstream http://flagsmith:8000 --seed-config /seed-output/config.json \
  --format yaml

docker compose exec devproxy node packages/proxy/dist/cli.js audit \
  --proxy http://localhost:4100
```

---

## 4. Remaining Submission Checklist (Before Nov 29, 8:00 PM IST)

- [ ] **Register on WeMakeDevs** at https://www.wemakedevs.org/hackathons/flagsmith (every team member)
- [ ] **Star `Flagsmith/flagsmith` on GitHub** (enters the bonus AirPods draw!)
- [ ] **Review the project locally & decide on any final UI/feature polish**
- [ ] **Commit & push to your chosen public GitHub repository** *(when you say the word — nothing has been pushed yet)*
- [ ] **Clone on your laptop & run `docker compose up --build`** to verify the clean laptop experience
- [ ] **Record the 2:30–3:00 Demo Video** (record on Saturday Nov 28, NOT last hour on Sunday!)
- [ ] **Submit on WeMakeDevs Track 03** with public GitHub repo URL + demo video link well before 8:00 PM IST on Nov 29

---

## 5. Winning 2:30 Demo Video Script (Worth 25% of Score!)

Keep the video **fast, visual, and zero-fluff** (2 min 30 sec):

1. **0:00 – 0:20 | The Problem (Hook)**
   - *"Self-hosting open-source Flagsmith is awesome, but local dev and A/B QA have 4 real pains: flipping a flag in the dashboard breaks your teammates' sessions, server-side Local Evaluation is a black box, subtle experiment wiring bugs like unstable IDs or event typos silently ruin days of data, and Staging/Prod drift hits at 2 AM."*
2. **0:20 – 0:45 | One-Command Self-Hosted Stack**
   - Show `docker compose up --build` and briefly flash the **Self-Hosted Flagsmith Dashboard** (`:8000`) showing the auto-seeded 3 environments (`Dev/Staging/Prod`), multivariate flags, Enterprise segment, and live running Experiment.
   - Explain: *"Any Flagsmith SDK — frontend or backend — just points its API URL at Flagsmith DevProxy."*
3. **0:45 – 1:20 | Split-Screen A/B Preview + Real Segment Impersonation**
   - Open the **DevProxy Workbench** (`/_inspector/`) → **Split A/B Preview** tab.
   - Show Tab A (`annual_first`) vs. Tab B (`monthly_first`) rendering side-by-side live while self-hosted Flagsmith stays untouched.
   - Click the **Enterprise** persona button on Pane A → watch self-hosted Flagsmith evaluate the real `enterprise_customers` segment and pop up the Enterprise Concierge banner live!
4. **1:20 – 1:55 | Live Statistical Experiment Auditor (The "Wow" Moment)**
   - Open `/demo/` and click **Simulate 40 Healthy Users** → switch to **Experiment Auditor** tab to show the **Bayesian 95% Credible Interval chart** (point out the `0%` line and honest *"Interval Crosses 0%"* vs *"Statistically Decisive"* badge!).
   - Click **Trigger Event Typo Bug** and **Trigger SRM Skew Bug** → show the Health Score drop with live **Metric Event Name Mismatch**, **Orphan Conversions**, and **Pearson $\chi^2$ SRM Alert ($p < 0.01$)**!
5. **1:55 – 2:20 | Local Evaluation Overrides, Chaos Lab & Multi-Env Drift**
   - Flip `api_priority_queue` OFF in **Flags & Overrides** → show the **Backend `@flagsmith/nodejs` Local Evaluation** card on `/demo/` flip live, then click **Push** to show the diff modal committing back to Flagsmith.
   - Open **Multi-Env Drift** tab → show the 3 drifted flags across Dev/Staging/Prod, click **Export `flags.yaml`**, and flash `flagsmith-devproxy diff --from Staging --to Production` in the terminal.
6. **2:20 – 2:30 | Close**
   - *"One `docker compose up` or standalone CLI, 100% open-source on self-hosted Flagsmith — thank you!"*

---

## 6. Judge Q&A Cheat Sheet (So You Can Explain Everything Confidently)

- **Q: How does this work with Server-Side Local Evaluation SDKs?**  
  *A: Local Evaluation SDKs like `@flagsmith/nodejs` or Python poll `GET /api/v1/environment-document/`. DevProxy intercepts that JSON document in flight, patches `feature_states`, and pins multivariate option weights to `100% / 0%` for overridden variants so the SDK's local engine evaluates our override natively in-memory.*
- **Q: How does Persona Impersonation work without faking segments?**  
  *A: We don't re-implement Flagsmith's segment engine. DevProxy rewrites the outgoing `POST /api/v1/identities/` payload with the persona's identifier and traits and forwards it to self-hosted Flagsmith — so Flagsmith itself evaluates your real segment rules.*
- **Q: Why calculate Bayesian 95% Credible Intervals and Pearson $\chi^2$ SRM?**  
  *A: Two biggest mistakes in experimentation are (1) trusting skewed traffic splits (SRM, caught when $\chi^2$ gives $p < 0.01$) and (2) shipping on an "84% win probability" when the 95% credible interval still spans zero. DevProxy catches both locally during QA before you waste days of production traffic.*
- **Q: Can another developer drop this into their existing self-hosted Flagsmith repo?**  
  *A: Yes — either run `node packages/proxy/dist/cli.js start --upstream <url> --api-key <key>` and change one line in SDK init (`api: 'http://localhost:4100/api/v1/'`), or run `docker compose up --build` for the full sandbox.*
