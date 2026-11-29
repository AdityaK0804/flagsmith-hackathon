import { useState } from "react";
import { Button } from "./components/button.jsx";
import { Toggle } from "./components/toggle.jsx";
import { HorizonGrid } from "./components/horizon-grid.jsx";
import { AuditorVisual, DriftVisual, SplitVisual } from "./visuals.jsx";
import { FeatureGrid } from "./components/feature-grid.jsx";
import { FooterGlow } from "./components/footer-glow.jsx";
import { LogoMark } from "./components/logo.jsx";

const REPO = "https://github.com/AdityaK0804/flagsmith-hackathon";
// When the page is hosted on its own (e.g. Vercel) there is no proxy behind it,
// so Workbench and demo links point people to run it locally instead.
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) || window.location.port === "4100";
const WORKBENCH = LOCAL ? "/_inspector/" : "#start";
const DEMO = LOCAL ? "/demo/" : REPO;
const go = (href) => () => {
  window.location.href = href;
};

function Logo() {
  return <LogoMark size={26} />;
}

function Check() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="tick">
      <path d="M3.5 8.3l2.8 2.7 6.2-6.3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Shot({ src, alt }) {
  return (
    <figure className="shot">
      <div className="shot-bar" aria-hidden="true">
        <span />
        <span />
        <span />
        <code>localhost:4100</code>
      </div>
      <img src={src} alt={alt} loading="lazy" width="1440" height="900" />
    </figure>
  );
}

function Feature({ index, eyebrow, title, body, points, visual, flip }) {
  return (
    <section className={`feature${flip ? " flip" : ""}`} aria-labelledby={`f-${index}`}>
      <div className="feature-text">
        <span className="eyebrow">
          <span className="num">{String(index).padStart(2, "0")}</span>
          {eyebrow}
        </span>
        <h2 id={`f-${index}`}>{title}</h2>
        <p>{body}</p>
        <ul>
          {points.map((p) => (
            <li key={p}>
              <Check />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="feature-visual">{visual}</div>
    </section>
  );
}

function OverrideDemo() {
  const [on, setOn] = useState(true);
  return (
    <div className="panel demo" style={{ "--dh-accent": "#17803d" }}>
      <div className="demo-row">
        <div>
          <code className="flag">api_priority_queue</code>
          <span className="demo-sub">Override for your session only</span>
        </div>
        <Toggle checked={on} onChange={setOn} label="api_priority_queue" />
      </div>
      <div className="demo-grid">
        <div className="demo-cell">
          <span className="demo-label">Backend · @flagsmith/nodejs (local eval)</span>
          <strong>{on ? "Priority fast-lane" : "Standard queue"}</strong>
        </div>
        <div className="demo-cell">
          <span className="demo-label">Browser · @flagsmith/flagsmith</span>
          <strong>{on ? "enabled" : "disabled"}</strong>
        </div>
        <div className="demo-cell">
          <span className="demo-label">Flagsmith database</span>
          <strong>Unchanged</strong>
        </div>
        <div className="demo-cell">
          <span className="demo-label">Your teammates</span>
          <strong>Unaffected</strong>
        </div>
      </div>
      <p className="demo-foot">Happy with it? <b>Push</b> shows a before/after diff and saves it to Flagsmith.</p>
    </div>
  );
}

function Terminal() {
  return (
    <div className="terminal" role="img" aria-label="Terminal running flagsmith-devproxy diff with three drifted flags">
      <div className="term-bar" aria-hidden="true">
        <span />
        <span />
        <span />
        <code>ci · drift check</code>
      </div>
      <pre>
        <span className="dim">$</span> devproxy diff --from Staging --to Production --strict{"\n"}
        <span className="warn">DRIFT</span>  api_priority_queue        ON(fast-lane)  →  OFF(standard){"\n"}
        <span className="warn">DRIFT</span>  checkout_discount_banner  TOGGLE25       →  LAUNCH10{"\n"}
        <span className="ok">SYNC </span>  hero_headline_experiment  50/50          →  50/50{"\n"}
        <span className="warn">DRIFT</span>  pricing_cta_experiment    50/50          →  80/20{"\n"}
        {"\n"}
        Summary: 3/5 flags drifted.{"\n"}
        <span className="err">✗ exit 1</span> <span className="dim">· build blocked until environments agree</span>
      </pre>
    </div>
  );
}

export default function App() {
  return (
    <div className="page">
      <header className="nav">
        <a className="brand" href="/" aria-label="DevProxy home">
          <Logo />
          <span>DevProxy</span>
        </a>
        <nav aria-label="Main">
          <a href="#features">Features</a>
          <a href="#everything">Everything</a>
          <a href="#how">How it works</a>
          <a href="#start">Quick start</a>
          <a href={REPO}>GitHub</a>
        </nav>
        <div className="ink">
          <Button onClick={go(WORKBENCH)}>{LOCAL ? "Open Workbench" : "Run it locally"}</Button>
        </div>
      </header>

      <div className="hero" style={{ "--dh-accent": "#1d5fd1" }}>
        <HorizonGrid>
          <span className="pill">For self-hosted Flagsmith · open source</span>
          <h1>
            Test every flag.
            <br />
            Break nothing.
          </h1>
          <p>
            DevProxy sits between your app and Flagsmith. Preview flags per browser tab, audit A/B tests live, and catch
            environment drift before production does.
          </p>
          <div className="hero-actions">
            <span className="ink">
              <Button onClick={go(WORKBENCH)}>{LOCAL ? "Open the Workbench" : "Run it locally"}</Button>
            </span>
            <span className="ghost">
              <Button onClick={go(REPO)}>View on GitHub</Button>
            </span>
          </div>
          <code className="hero-cmd">
            <span className="dim">$</span> docker compose up --build
          </code>
        </HorizonGrid>
      </div>

      <div className="stack-strip" aria-label="Built on">
        <span>Built on</span>
        <b>Self-hosted Flagsmith</b>
        <b>@flagsmith/flagsmith</b>
        <b>@flagsmith/nodejs</b>
        <b>PostgreSQL</b>
        <b>Docker Compose</b>
      </div>

      <section className="product" aria-label="The Workbench">
        <Shot src="/shots/split.webp" alt="The DevProxy Workbench showing the same app in two isolated sessions" />
      </section>

      <main id="features" className="features">
        <Feature
          index={1}
          eyebrow="Split preview"
          title="Two sessions. One app. Zero collisions."
          body="Load the same app side by side, each pane with its own session. Pin a different variant in each, or make one an Enterprise customer, and Flagsmith evaluates its real segment rules."
          points={[
            "Overrides apply to one browser tab, never the shared environment",
            "Personas send real traits, so segments are evaluated by Flagsmith",
            "Share a link that loads the exact same setup for a teammate",
          ]}
          visual={<SplitVisual />}
        />
        <Feature
          index={2}
          flip
          eyebrow="Experiment auditor"
          title="Catch broken A/B tests before they waste a week of traffic."
          body="DevProxy checks live traffic against the experiment configured in Flagsmith and explains what is wrong in plain English, with the fix."
          points={[
            "Sample ratio mismatch via chi-squared on unique users",
            "Misspelled metric events and orphan conversions",
            "Rotating user IDs that silently break bucketing",
            "Honest Bayesian intervals: not decisive until they clear 0%",
          ]}
          visual={<AuditorVisual />}
        />
        <Feature
          index={3}
          eyebrow="Server-side overrides"
          title="Overrides that reach your backend too."
          body="Local-evaluation SDKs download an environment document and decide in memory. DevProxy patches that document in flight, so server code sees your override within seconds."
          points={[
            "Any SDK that polls the environment document (verified with Node)",
            "Multivariate weights pinned so the variant is deterministic",
            "Push to Flagsmith only when you choose, after a diff",
          ]}
          visual={<OverrideDemo />}
        />
        <Feature
          index={4}
          flip
          eyebrow="Environment drift"
          title="Know what differs before 2 AM finds out."
          body="Every flag across Development, Staging and Production, read live from the Management API. Differences are highlighted, and syncing a value is one reviewed click."
          points={[
            "Enabled state, remote config values and split weights compared",
            "Production writes require explicit confirmation",
            "Export everything as a GitOps-ready flags.yaml",
          ]}
          visual={<DriftVisual />}
        />
        <Feature
          index={5}
          eyebrow="CI ready"
          title="The same checks, as a CLI for your pipeline."
          body="Point the CLI at any self-hosted Flagsmith. Fail the build when environments drift, or when the running proxy sees critical experiment wiring bugs."
          points={["devproxy diff --strict", "devproxy export --format yaml", "devproxy audit --strict"]}
          visual={<Terminal />}
        />
      </main>

      <FeatureGrid />

      <section id="how" className="how" aria-labelledby="how-h">
        <h2 id="how-h">Three steps. One line of code.</h2>
        <ol>
          <li>
            <span className="num">1</span>
            <h3>Run it</h3>
            <p>One command starts self-hosted Flagsmith, a seeded demo project and DevProxy.</p>
            <code>docker compose up --build</code>
          </li>
          <li>
            <span className="num">2</span>
            <h3>Point your SDK</h3>
            <p>Change the API URL. That is the only change your app needs.</p>
            <code>api: "http://localhost:4100/api/v1/"</code>
          </li>
          <li>
            <span className="num">3</span>
            <h3>Open the Workbench</h3>
            <p>Preview, audit and compare from one dashboard.</p>
            <code>http://localhost:4100/_inspector/</code>
          </li>
        </ol>
      </section>

      <section id="start" className="cta" aria-labelledby="cta-h">
        <div>
          <h2 id="cta-h">Try it on your machine in two minutes.</h2>
          <p>Docker is the only requirement. Everything else, including Flagsmith, starts with one command.</p>
        </div>
        <div className="cta-actions">
          <span className="ink">
            <Button onClick={go(WORKBENCH)}>{LOCAL ? "Open the Workbench" : "Run it locally"}</Button>
          </span>
          <span className="ghost">
            <Button onClick={go(DEMO)}>{LOCAL ? "See the demo app" : "View the source"}</Button>
          </span>
        </div>
      </section>

      <FooterGlow />
    </div>
  );
}
