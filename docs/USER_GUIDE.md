# User Guide — Flagsmith DevProxy & Experiment Workbench

Welcome! This guide explains **what Flagsmith DevProxy does** and **how to use every screen** in plain, everyday English — no deep math, ML, or DevOps background required.

---

## 1. What Is This Tool? (In 20 Seconds)

When teams use **Flagsmith** (an open-source feature flag & A/B testing tool), they run into everyday headaches:
- Turning a flag ON in Flagsmith turns it ON for **every teammate** at the same time.
- Testing both sides of an A/B test (like *Annual pricing first* vs. *Monthly pricing first*) is slow and annoying.
- Small tracking bugs (like a typo in an event name) silently ruin A/B tests without warning anyone.

**Flagsmith DevProxy** sits between your app and your self-hosted Flagsmith server so you can test flags safely on your own computer, spot broken A/B setups immediately, and compare Staging vs. Production in one place.

```mermaid
flowchart LR
    You["Your Browser\n(http://localhost:4100)"] --> Proxy["Flagsmith DevProxy\n(Your Safe Local Workbench)"]
    Proxy -->|"Safe Local Overrides\n(Only affects YOU)"| You
    Proxy -->|"Real Flag & Segment Checks"| Flagsmith["Self-Hosted Flagsmith\n(Untouched until you click Push)"]
```

---

## 2. How to Start & Open It (3 Commands)

Make sure **Docker Desktop** is open on your computer, then run:

```bash
git clone https://github.com/AdityaK0804/flagsmith-hackathon.git
cd flagsmith-hackathon
docker compose up --build
```

Wait ~30–60 seconds until you see `seeder exited with code 0`.  
Then open **one URL** in your browser:

👉 **`http://localhost:4100`**

*(Everything is inside this one unified Workbench! You do **not** need to open multiple separate apps unless you want to peek at Flagsmith's own admin dashboard at `http://localhost:8000` using `admin@devproxy.local` / `FlagsmithDevProxy123!`.)*

---

## 3. How the 6 Tabs Work

```mermaid
flowchart TD
    Home["http://localhost:4100\nFlagsmith DevProxy Workbench"]
    Home --> T1["1. Split A/B Preview\nCompare 2 versions side-by-side"]
    Home --> T2["2. Experiment Auditor\nCatch A/B wiring bugs & view results"]
    Home --> T3["3. Flags & Overrides\nFlip flags locally · Share link · Push"]
    Home --> T4["4. Multi-Env Drift\nCompare Dev / Staging / Prod + Sync"]
    Home --> T5["5. Personas & Chaos\nImpersonate users + test outages"]
    Home --> T6["6. Live Traffic\nSee every Flagsmith API call & diff"]
```

### Tab 1: Split A/B Preview *(Default Home Screen)*
- Shows **two live copies of the app side-by-side** (Tab A on the left, Tab B on the right).
- Use the dropdowns above each side to pin Tab A to `annual_first` and Tab B to `monthly_first` — both load from the same app without changing Flagsmith!
- Click the **Enterprise** button above either side to pretend you are an Enterprise customer (`plan = enterprise`) and watch self-hosted Flagsmith turn on the purple Enterprise banner live.

### Tab 2: Experiment Auditor
- Acts like a **smoke alarm for A/B tests**. It scores your setup from **0 to 100** and warns you in plain English if something is wired wrong.
- Use the **1-Click Simulator buttons** at the top to try it instantly:
  - **Simulate 40 Healthy Users:** Sends realistic test visitors and conversions into both DevProxy and self-hosted Flagsmith.
  - **Unstable ID:** Simulates a buggy app that creates a brand-new user ID on every page reload (breaks A/B tests).
  - **Event Typo:** Sends an event named `checkout_click_typo` when Flagsmith expects `checkout_started` — the Auditor catches the exact typo!
  - **SRM Skew:** Simulates a broken 50/50 split where almost everyone sees only one version.

#### Plain-English Cheat Sheet for Auditor Metrics
| Term on Screen | Plain-English Meaning |
| :--- | :--- |
| **Win Probability (e.g., 78%)** | Based on the data so far, the chance that this version beats the other version. |
| **95% Credible Interval (e.g., -12% to +48%)** | The realistic range of how much better (or worse) the new version might be. **If the range still crosses 0%**, you don't have enough visitors yet — keep collecting data! |
| **SRM Alert (Sample Ratio Mismatch)** | You asked Flagsmith for a 50/50 split, but the actual traffic looks like 85/15 (like flipping a coin 100 times and getting 85 heads). Something is broken in routing or caching. |

### Tab 3: Flags & Overrides
- Lists every feature flag your app uses — tagged with **Client Remote** (browser) and **Server Local Eval** (backend API).
- Flip any flag **ON/OFF** or type a custom value for your session only.
- **Share Link:** Copies a special URL you can paste into Slack or a GitHub issue so a teammate can open it and see the exact same overrides.
- **Push:** Once you're happy with a local test, click **Push** to see a Before/After preview and save that change back to self-hosted Flagsmith.
- **SDK Snippets:** Ready-to-copy setup code for JavaScript/React, Node.js, and Python.

### Tab 4: Multi-Env Drift
- Shows a side-by-side table of **Development | Staging | Production**.
- Flags that differ between environments are highlighted with a yellow **DRIFT** badge (for example, `TOGGLE25` in Staging vs. `LAUNCH10` in Production).
- Click **Sync** to safely copy a flag from one environment to another (if the target is **Production**, you must explicitly check a safety box first!).
- Click **Export `flags.yaml`** to download a clean snapshot of all flags across all environments.

### Tab 5: Personas & Chaos
- **Personas:** Switch between built-in users (*Enterprise User (India)*, *Pro Startup Founder (US)*, *Free Tier*, *Internal QA*) or click **+ New** to create your own custom user traits.
- **Chaos Lab:** Turn on **Offline (503)**, **High Latency**, or **Flaky Network** to prove your app doesn't crash when Flagsmith is temporarily unreachable.

### Tab 6: Live Traffic
- Shows every real-time request between your app and self-hosted Flagsmith.
- Click any row to compare **Upstream (what Flagsmith returned)** vs. **Served (what DevProxy delivered with your local overrides)**.

---

## 4. Stopping or Resetting Everything

```bash
# Stop containers (keeps your Flagsmith data)
docker compose down

# Stop containers AND reset everything back to a fresh start
docker compose down -v
```
