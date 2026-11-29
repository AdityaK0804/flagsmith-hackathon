import { useState } from "react";
import "./footer-glow.css";
import { LogoMark } from "./logo.jsx";

const REPO = "https://github.com/AdityaK0804/flagsmith-hackathon";
const COMMAND = "docker compose up --build";
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) || window.location.port === "4100";

const columns = [
  {
    title: "Product",
    links: [
      { label: "Workbench", href: LOCAL ? "/_inspector/" : "#start" },
      { label: "Demo app", href: LOCAL ? "/demo/" : REPO },
      { label: "Features", href: "#features" },
      { label: "Quick start", href: "#start" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "Source code", href: REPO },
      { label: "README", href: REPO + "#readme" },
      { label: "Demo script", href: REPO + "/blob/main/docs/DEMO_SCRIPT.md" },
      { label: "Architecture", href: REPO + "/blob/main/docs/ARCHITECTURE.md" },
    ],
  },
  {
    title: "Built on",
    links: [
      { label: "Flagsmith", href: "https://github.com/Flagsmith/flagsmith" },
      { label: "Toggle Wars", href: "https://www.wemakedevs.org/hackathons/flagsmith" },
      { label: "MIT License", href: REPO + "/blob/main/LICENSE" },
    ],
  },
];

export function FooterGlow() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <footer className="dh-footer">
      <div className="dh-footer-panel">
        <div className="dh-footer-pitch">
          <h2>Run it next to your Flagsmith in one command.</h2>
          <div className="dh-footer-cmd">
            <code>
              <span aria-hidden="true">$ </span>
              {COMMAND}
            </code>
            <button type="button" onClick={copy} aria-live="polite">
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
        <div className="dh-footer-grid">
          <div className="dh-footer-brand">
            <a href="/" aria-label="DevProxy home" className="dh-footer-logo">
              <LogoMark size={26} className="dh-footer-mark" />
              <span>DevProxy</span>
            </a>
            <p>A local workbench for teams who self-host Flagsmith and want to experiment without breaking anything.</p>
            <p className="dh-footer-team">
              Made by <b>Team BioXtreme</b>
            </p>
          </div>
          {columns.map((column) => (
            <div key={column.title}>
              <h3>{column.title}</h3>
              {column.links.map((link) => (
                <a key={link.label} href={link.href}>
                  {link.label}
                </a>
              ))}
            </div>
          ))}
        </div>
        <div className="dh-footer-base">
          <small>© 2026 Team BioXtreme · Toggle Wars, Track 03: Build on Open Source Flagsmith</small>
          <nav aria-label="Project links">
            <a href={REPO}>GitHub</a>
            <a href={LOCAL ? "/_inspector/" : "#start"}>Workbench</a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
