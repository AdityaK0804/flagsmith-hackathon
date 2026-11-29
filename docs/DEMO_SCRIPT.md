# Demo video script (about 2 minutes 45 seconds)

Judges score the video on one question: *does it clearly show the problem, what you built, and how Flagsmith fits in?* So keep the intro short and spend most of the time in the live product.

Say the lines in your own words. They are written to sound like a person talking, not a sales pitch.

---

## Before you hit record (5 minutes)

1. Start the stack and wait for `seeder exited with code 0`:
   ```bash
   docker compose up --build
   ```
2. Open these in **separate browser tabs**, in this order:
   - **Tab 1:** http://localhost:4100/_inspector/ (Workbench)
   - **Tab 2:** http://localhost:4100/demo/ (CloudScale demo app)
   - **Tab 3:** http://localhost:8000 (Flagsmith, log in with `admin@devproxy.local` / `FlagsmithDevProxy123!`, open the *CloudScale SaaS* project)
3. In the Workbench, go to **Experiment auditor** and click **Reset Telemetry**. Then go to **Split preview** and click **Reset Both Panes**.
4. Open a terminal and type this command, **but don't press Enter yet**:
   ```bash
   docker compose exec devproxy node packages/proxy/dist/cli.js diff --upstream http://flagsmith:8000 --seed-config /seed-output/config.json --from Staging --to Production
   ```
5. Set the browser zoom to 100–110%, close other tabs and turn off notifications.

**Recording tools (pick one):**
- **Windows:** press `Win + Alt + R` (Xbox Game Bar) to record the active window.
- **Loom** or **OBS:** both can add a small webcam bubble of your face, which makes the video feel personal.

---

## The script

### 0:00 – 0:15 · The problem
**Show:** the landing page at http://localhost:4100 for a few seconds, then click **Open the Workbench** (it opens on **Split preview**).

> "Teams that self-host Flagsmith hit the same problems every day. You flip a flag in the shared dev environment and it changes for everyone. A/B tests break silently because of a typo in an event name. And Staging and Production drift apart until something breaks at 2 AM. I built DevProxy to fix that."

### 0:15 – 0:35 · What it is
**Show:** Tab 3 (the real Flagsmith dashboard) for 3–4 seconds: the project, the three environments, the flags. Then back to Tab 1.

> "This is a real self-hosted Flagsmith, started with one `docker compose up`. A seeder created three environments, five flags, a segment and a running experiment. DevProxy sits between the app and Flagsmith. The app changes one line, its API URL, and everything flows through here."

### 0:35 – 1:05 · Split preview
**Show:** Tab 1, **Split preview**.
1. Point at the two panes.
2. In the **left** pane, set **Pricing** to `annual_first`. In the **right** pane, set it to `monthly_first`. The card order flips on each side.
3. In the **right** pane, click **Enterprise**. The black Enterprise banner appears on that side only.

> "Same app, loaded twice, each with its own session. I can pin a different pricing layout on each side, and nobody else on the team sees it. Now I make the right side an Enterprise customer. That isn't faked: DevProxy sends the persona's traits to Flagsmith, and Flagsmith's real segment rule turns the Enterprise banner on."

### 1:05 – 1:45 · Experiment auditor (the main moment)
**Show:** click **Experiment auditor** in the sidebar.
1. Click **40 healthy users**. Wait for the score to show **100**.
2. Point at the Bayesian section and the **"Inconclusive — interval crosses 0%"** badge.
3. Click **SRM skew bug**. The score drops and a red **Sample ratio mismatch** alert appears.
4. Click **Event typo bug**. A second alert appears.

> "This sends forty real users through Flagsmith, with real conversion events landing in its warehouse. Everything's healthy, and notice it's honest: the result isn't decisive yet, because the credible interval still crosses zero.
> Now I break it the way real apps break. A caching bug skews the traffic split, and the auditor catches it with a chi-squared test. A typo in the event name: caught too, with the exact fix. Normally you find these after days of wasted traffic."

### 1:45 – 2:10 · Server-side override
**Show:** **Flags & overrides**.
1. On `api_priority_queue`, click **ON** so it turns **OFF**.
2. Switch to Tab 2 (demo app). Scroll to the **Backend API** strip: it now shows `api_priority_queue: OFF`.
3. Back to Tab 1, click **Push** on that flag to show the before/after diff, then close it.

> "Overrides work on the backend too. This flag is read by the official Node SDK in local-evaluation mode, and it flips in seconds without touching Flagsmith's database. When I'm happy, Push shows me the diff and saves it to Flagsmith for real."

### 2:10 – 2:30 · Environment drift
**Show:** **Environment drift**.
1. Point at the three **DRIFT** rows and Production's **80/20** split.
2. Switch to the terminal and press **Enter** on the prepared command.

> "And the 2 AM problem: every flag across Dev, Staging and Production. Production is running an 80/20 split while Staging is 50/50. The same check runs as a CLI that fails a CI build when environments drift."

### 2:30 – 2:45 · Close
**Show:** back to the Workbench.

> "DevProxy: one command, built entirely on open-source, self-hosted Flagsmith. The repo has setup steps that work on any machine. Thanks for watching."

---

## After recording

- Trim dead air at the start and end. Aim for 2:30–3:00.
- Upload to **YouTube (Unlisted)** or **Loom**, and make sure the link opens when you're logged out.
- Submit the GitHub repo link and the video link on the WeMakeDevs hackathon page before **8:00 PM IST**.

## If something goes wrong on camera

- **Panes don't change:** click **Reset Both Panes** and try again.
- **Auditor shows old data:** click **Reset Telemetry**.
- **Everything looks stuck:** refresh the page. Nothing is lost, because the state lives in the proxy.
