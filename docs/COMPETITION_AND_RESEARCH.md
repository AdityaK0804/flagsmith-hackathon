# Toggle Wars Hackathon — Competition, Track & Flagsmith Research Dossier

> **Event:** Toggle Wars: The Flagsmith Experimentation Hackathon (WeMakeDevs × Flagsmith)  
> **Website:** https://www.wemakedevs.org/hackathons/flagsmith  
> **Timeline:** Nov 26, 2026 (8:00 AM IST) → **Nov 29, 2026 (8:00 PM IST)** *(strict deadline — no late submissions)*  
> **Participants:** 6,094+ registered globally (online, free, solo or team of 1–4)

---

## 1. Tracks, Prizes & Submission Rules

| Track | Focus | Prize |
| :--- | :--- | :--- |
| **Track 01** | **Test Something Real** — Build an app & run a real A/B test with Flagsmith Experimentation | \$2,000 cash |
| **Track 02** | **AI Agents and Feature Flags** — Agent/tool operating Flagsmith via CLI/API/MCP with human approval | \$1,000 cash |
| **Track 03 (OUR TARGET)** | **Build on Open Source Flagsmith** — Self-host Flagsmith & build an integration, dev tool, plugin, dashboard, or template around it | **PS5 + GTA 6 Bundle** |
| **Track 04** | **Flagsmith Agent Skills** — Token-efficient Agent Skill built on the Flagsmith CLI | \$500 cash + merged into official Flagsmith skills repo |
| **Bonus Draw** | Star `Flagsmith/flagsmith` on GitHub (random winner) | **Apple AirPods** |

### Mandatory Submission Rules
1. **One track per team:** We are entering **Track 03: Build on Open Source Flagsmith**.
2. **Registration:** Every team member must register on WeMakeDevs.
3. **Deliverables required before Nov 29, 8:00 PM IST:**
   - Public GitHub repository
   - Clear `README.md` with setup instructions (cannot assume your laptop!) and how Flagsmith is used
   - Short **demo video (2–3 minutes)** showing the working project (**25% of total score**)
4. **AI Tools:** Explicitly allowed (Rule 07), **provided you understand the code you submit and can explain it clearly**.
5. **Security:** Never commit production/server-side secret keys into the public repo.

---

## 2. Official Judging Scorecard & How We Win Track 03

Every submission is judged on **4 universal criteria** + **Track 03 specifics**:

| Criterion | Weight | What Judges Ask | How Our Project Scores 10/10 |
| :--- | :---: | :--- | :--- |
| **Use of Flagsmith** | 25% | *"Delete Flagsmith — does the project break? Do flags/experiments do real work?"* | Runs real **self-hosted Flagsmith `v2.295.2`** with Postgres Experimentation Warehouse, 3 environments, 5 flags (multivariate + remote config), a real Segment rule, official `@flagsmith/flagsmith` v12 + `@flagsmith/nodejs` v9 Local Eval SDKs, and Management API integration. Without Flagsmith, DevProxy has nothing to proxy, diff, or audit. |
| **Impact** | 25% | *"Would a real developer or team actually use this?"* | Solves 5 daily self-hosted Flagsmith pain points: shared Dev flag collisions, blind Local Eval backends, silent A/B wiring bugs (SRM, event typos, unstable IDs), 2 AM multi-env drift, and untested outage fallbacks. |
| **Creativity** | 25% | *"Is the idea new, or does it take a familiar idea much further?"* | Goes far beyond a basic dashboard or starter template: intercepts **Local Evaluation `/environment-document/`**, runs **Pearson $\chi^2$ SRM** + **Bayesian 95% Credible Intervals**, validates live traffic against **real synced Flagsmith Experiment Metrics**, and includes a built-in **Split-Screen A/B Preview** + **CI-friendly CLI**. |
| **Demo Video** | 25% | *"15s on the problem, most of it live working product, clear look at Flagsmith."* | Built-in Split-Screen A/B Preview, 1-click QA bug simulators, live Enterprise segment switching, and live Drift Matrix make a crisp, unforgettable 2:30 walkthrough. |

### Track 03 Specific Checklist (From WeMakeDevs & Kunal Kushwaha's Guide)
- [x] **Self-hosted open-source Flagsmith** via Docker Compose (not just Cloud)
- [x] **Developer tooling / integration / plugin** built around Flagsmith
- [x] **Easy for others to reuse** — one-command `docker compose up --build` + standalone CLI + copy-paste SDK snippets + thorough `README.md`
- [x] **No secrets committed** — keys generated dynamically by the idempotent Docker seeder into a local Docker volume

---

## 3. Flagsmith 101 (Plain-English Domain Primer)

If a judge asks *"How does Flagsmith work and how does your tool fit in?"*, here is the exact mental model:

1. **Feature Flags (Boolean):** Wrap new code in `if (flagsmith.hasFeature('new_checkout'))`. Flip features ON/OFF from Flagsmith's dashboard in seconds without redeploying your app.
2. **Remote Config (Values):** Attach strings, numbers, or JSON to flags (e.g., `checkout_discount_banner = "TOGGLE25"`) and update them live.
3. **Identities, Traits & Segments:** Pass a user ID (`identifier`) and attributes (`traits`, e.g., `plan: "enterprise"`, `country: "IN"`). Flagsmith evaluates **Segment rules** (`plan == "enterprise"`) to enable features only for matching users.
4. **Multivariate Flags & Experimentation (Beta, 2026):** Instead of ON/OFF, a flag splits users by percentage across keyed variations (e.g., 50% `annual_first`, 50% `monthly_first`). Your app sends conversion events (e.g., `checkout_started`) to Flagsmith's event warehouse (PostgreSQL locally, ClickHouse/Databricks in production), and Flagsmith's **Bayesian statistics engine** reports lift, 95% credible intervals, and win probability.
5. **Two SDK Evaluation Modes:**
   - **Remote Evaluation (Client-Side & Server-Side):** SDK calls `GET /api/v1/flags/` or `POST /api/v1/identities/` on Flagsmith for each user.
   - **Local Evaluation (Server-Side only — Node.js, Python, Go, Java):** Backend SDK uses a secret Server-Side Key to poll `GET /api/v1/environment-document/` (all flags, segments, and multivariate weights) and evaluates every user locally in-memory with zero per-request network latency.

---

## 4. Technical Research Findings (Live Flagsmith `v2.295.2` + Docs + GitHub Issues)

Before finalizing v2.0, we inspected the live self-hosted Flagsmith container (`docker.flagsmith.com/flagsmith/flagsmith:latest` → `v2.295.2`), official docs, SDK releases, and open GitHub issues. Key findings that directly shaped our architecture:

1. **Official Self-Hosted Experimentation Pipeline (`v2.295.2`):**
   - `EXPERIMENTATION_ENABLED: 'true'` unlocks local Postgres warehouse connections via:
     `POST /api/v1/environments/{env_key}/warehouse-connections/` with `{"warehouse_type":"postgres","config":{"source":"flagsmith_database"}}`.
   - Real Experiment Metrics are created via `POST /api/v1/environments/{env_key}/experiment-metrics/` with `definition: { version: 1, event: "<event_name>" }`.
   - Real Experiments are created via `POST /api/v1/environments/{env_key}/experiments/` and started via `POST .../experiments/{id}/start/`.
   - **Critical detail discovered from live inspection:** Multivariate options must have a non-null `key` field (otherwise Flagsmith Experimentation does not record exposures properly). Our seeder explicitly sets `key` on every multivariate option!
2. **Official SDK Versions Supporting Experimentation (Late 2026):**
   - Frontend JS/React: `@flagsmith/flagsmith` `12.4.0+` (we installed **`12.6.0`**). Note: v12+ sends a `Flagsmith-SDK-User-Agent` header, so our proxy CORS configuration explicitly allows it!
   - Backend Node.js: `@flagsmith/nodejs` `9.1.0+` (we installed **`9.5.0`**) running true `enableLocalEvaluation: true`.
3. **Real Wiring Mistakes Cited by Flagsmith Docs & WeMakeDevs' *"How to Win Toggle Wars"*:**
   - **Unstable identifier:** Generating a fresh random UUID per request reassigns the same user across variants and destroys attribution.
   - **Event name mismatch:** App calls `trackEvent("checkout_click")` while Flagsmith's Metric expects `"checkout_started"`.
   - **Orphan conversions:** Conversion event fired with a different identifier than the flag exposure.
   - **Sample Ratio Mismatch (SRM):** Observed variant split diverges statistically ($p < 0.01$) from configured Flagsmith weights.
   - **Overselling noisy Bayesian results:** Reading a "84% win probability" as a win while the **95% Credible Interval still crosses 0%**.
   - **Local Evaluation blindness:** Server-side Local Evaluation polls `/api/v1/environment-document/` and offers no built-in per-developer local override mechanism.
4. **Real GitHub Pain Points (`Flagsmith/flagsmith`):**
   - Issue `#8766` (Oct 2026): Live experiment multivariate edits can break attribution.
   - Multi-environment drift between Dev/Staging/Production is a top operational pain point highlighted in Track 03's official ideas (*"what you want to know at 2 AM is whether staging and production disagree"*).

---

## 5. Idea Selection: Why **Flagsmith DevProxy & Experiment Workbench** Wins

We evaluated 4 Track 03 concepts:
1. **Flagsmith DevProxy & Experiment Workbench (CHOSEN)** — Local reverse proxy + per-tab & Local-Eval overrides + Statistical Experiment Auditor + Multi-Env Drift Matrix + Split-Screen A/B Preview + Chaos Lab + CLI.
2. *FlagDrift* — Multi-env diff & GitOps tool only *(we absorbed its best parts — Multi-Env Drift Matrix, `flags.yaml` export, and CLI `diff` — directly into DevProxy!)*.
3. *FlagLens* — VS Code extension *(harder for judges to test quickly without installing `.vsix` + configuring local extension host)*.
4. *FlagTrace* — OpenTelemetry log annotator *(narrower visual appeal in a 2–3 minute demo video)*.

**Result:** Flagsmith DevProxy combines the **highest developer reusability** (`docker compose up` or standalone CLI), **deepest Flagsmith integration** (Remote SDK + Local Eval SDK + Segments + Multivariate + Management API + live Experimentation), and **strongest live demo impact**.
