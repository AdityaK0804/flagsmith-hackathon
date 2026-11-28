#!/usr/bin/env node
import fs from 'node:fs';
import { FlagsmithManagementClient } from './management.js';
import { createDevProxyServer } from './server.js';
import type { AuditReport } from './types.js';

function parseCli(argv: string[]) {
  let command = 'start';
  let startIdx = 0;
  if (argv[0] && !argv[0].startsWith('--')) {
    command = argv[0];
    startIdx = 1;
  }
  const flags: Record<string, string> = {};
  for (let i = startIdx; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = 'true';
      }
    }
  }
  return { command, flags };
}

function loadConfigFile(configPath?: string): Record<string, unknown> {
  const candidate = configPath || (fs.existsSync('devproxy.config.json') ? 'devproxy.config.json' : null);
  if (!candidate || !fs.existsSync(candidate)) return {};
  try {
    return JSON.parse(fs.readFileSync(candidate, 'utf-8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function printHelp() {
  console.log(`
Flagsmith DevProxy & Experiment Workbench CLI (v2.0)

Usage:
  flagsmith-devproxy <command> [options]

Commands:
  start      Start the local DevProxy server, Inspector Workbench & Demo App (default)
  diff       Compare flags across Flagsmith environments (Dev / Staging / Production)
  export     Export declarative flags.yaml or JSON snapshot from self-hosted Flagsmith
  audit      Query a running DevProxy's Experiment Health Auditor (CI-friendly)

Options:
  --upstream <url>     Upstream self-hosted Flagsmith URL (default: http://localhost:8000)
  --port <number>      DevProxy port (default: 4100)
  --api-key <key>      Flagsmith Master API Key (for diff, export, push)
  --seed-config <path> Path to auto-seeder config JSON
  --config <path>      Path to devproxy.config.json
  --from <env>         Source environment for diff (e.g. Staging)
  --to <env>           Target environment for diff (e.g. Production)
  --format <yaml|json> Output format for export (default: yaml)
  --proxy <url>        Running DevProxy URL for audit (default: http://localhost:4100)
  --strict             Exit with code 1 if drift (diff) or critical wiring bugs (audit) exist
  --json               Output machine-readable JSON
  --help               Show this help message
`);
}

async function main() {
  const { command, flags } = parseCli(process.argv.slice(2));
  if (flags.help === 'true' || command === 'help') {
    printHelp();
    process.exit(0);
  }

  const fileCfg = loadConfigFile(flags.config);
  const seedPath = flags['seed-config'] || process.env.SEED_CONFIG_PATH || (fileCfg.seedConfigPath as string | undefined);
  let seedJson: Record<string, unknown> = {};
  if (seedPath && fs.existsSync(seedPath)) {
    try {
      seedJson = JSON.parse(fs.readFileSync(seedPath, 'utf-8')) as Record<string, unknown>;
    } catch {
      seedJson = {};
    }
  }

  const upstreamUrl =
    flags.upstream ||
    process.env.UPSTREAM_URL ||
    (fileCfg.upstreamUrl as string) ||
    'http://localhost:8000';
  const masterApiKey =
    flags['api-key'] ||
    process.env.FLAGSMITH_MASTER_API_KEY ||
    (fileCfg.masterApiKey as string) ||
    (seedJson.masterApiKey as string | undefined);

  if (command === 'diff') {
    const client = new FlagsmithManagementClient({
      upstreamUrl,
      masterApiKey,
      adminToken: seedJson.adminToken as string | undefined,
    });
    const report = await client.fetchMultiEnvDrift();
    if (report.error) {
      console.error(`Error: ${report.error}`);
      process.exit(2);
    }

    const fromEnv = flags.from;
    const toEnv = flags.to;
    const envsToShow =
      fromEnv && toEnv ? [fromEnv, toEnv] : report.environmentOrder;

    if (flags.json === 'true') {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\nFlagsmith Multi-Environment Drift Report — Project: ${report.projectName}`);
      console.log(`Environments: ${envsToShow.join(' | ')}`);
      console.log('─'.repeat(86));
      for (const row of report.rows) {
        const badge = row.hasDrift ? '[DRIFT]' : '[SYNC ]';
        const cols = envsToShow.map((envName) => {
          const snap = row.environments[envName];
          if (!snap) return `${envName}: N/A`;
          const w = Object.entries(snap.multivariateWeights)
            .map(([k, pct]) => `${k}:${pct}%`)
            .join('/');
          const valPart = w ? `(${w})` : snap.value !== null ? `(${snap.value})` : '';
          return `${envName}=${snap.enabled ? 'ON' : 'OFF'}${valPart}`;
        });
        console.log(`${badge} ${row.featureName.padEnd(30)} ${cols.join('  |  ')}`);
        if (row.hasDrift) {
          console.log(`        ↳ ${row.driftReasons.join('; ')}`);
        }
      }
      console.log('─'.repeat(86));
      console.log(`Summary: ${report.driftedFlags}/${report.totalFlags} flags drifted.\n`);
    }

    if (flags.strict === 'true' && report.driftedFlags > 0) {
      process.exit(1);
    }
    return;
  }

  if (command === 'export') {
    const client = new FlagsmithManagementClient({
      upstreamUrl,
      masterApiKey,
      adminToken: seedJson.adminToken as string | undefined,
    });
    const report = await client.fetchMultiEnvDrift();
    if (report.error) {
      console.error(`Error: ${report.error}`);
      process.exit(2);
    }
    if (flags.format === 'json') {
      console.log(JSON.stringify(report, null, 2));
    } else {
      process.stdout.write(client.exportDeclarativeYaml(report));
    }
    return;
  }

  if (command === 'audit') {
    const proxyUrl = (flags.proxy || 'http://localhost:4100').replace(/\/+$/, '');
    const res = await fetch(`${proxyUrl}/_devproxy/api/state`);
    if (!res.ok) {
      console.error(`Failed to reach DevProxy at ${proxyUrl}: HTTP ${res.status}`);
      process.exit(2);
    }
    const snap = (await res.json()) as { audit: AuditReport };
    const audit = snap.audit;
    if (flags.json === 'true') {
      console.log(JSON.stringify(audit, null, 2));
    } else {
      console.log(`\nFlagsmith Experimentation Health Audit — Score: ${audit.score}/100 (${audit.status.toUpperCase()})`);
      console.log(`Exposures: ${audit.totalExposures} | Conversions: ${audit.totalConversions} | Unique IDs: ${audit.uniqueIdentifiers}`);
      console.log('─'.repeat(76));
      for (const f of audit.findings) {
        console.log(`[${f.severity.toUpperCase().padEnd(8)}] ${f.title}`);
        console.log(`           ${f.description}`);
      }
      console.log('─'.repeat(76));
    }
    if (flags.strict === 'true' && audit.status === 'critical') {
      process.exit(1);
    }
    return;
  }

  // Default: `start`
  const port = Number(flags.port || process.env.PORT || fileCfg.port || 4100);
  const publicUrl = flags['public-url'] || process.env.PUBLIC_URL || `http://localhost:${port}`;

  const { server } = createDevProxyServer({
    port,
    upstreamUrl,
    publicUrl,
    masterApiKey,
    seedConfigPath: seedPath,
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`
┌──────────────────────────────────────────────────────────────────────┐
│  Flagsmith DevProxy & Experiment Workbench (v2.0)                    │
├──────────────────────────────────────────────────────────────────────┤
│  Workbench UI:    ${publicUrl}/_inspector/
│  Demo SaaS App:   ${publicUrl}/demo/
│  Proxy SDK API:   ${publicUrl}/api/v1/
│  Floating Widget: <script src="${publicUrl}/_devproxy/widget.js"></script>
│  Upstream:        ${upstreamUrl}
└──────────────────────────────────────────────────────────────────────┘
`);
  });
}

main().catch((err) => {
  console.error('[flagsmith-devproxy] Fatal:', err);
  process.exit(1);
});
