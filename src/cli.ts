#!/usr/bin/env node

import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { exec } from "child_process";
import { API_TOKEN_PATH } from "./paths.js";
import { config } from "./config.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function getVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf-8"));
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function printHelp(): void {
  const version = getVersion();
  console.log(`
max v${version} — chief-of-staff orchestrator powered by Copilot SDK

Usage:
  max <command>

Commands:
  start       Start the Max daemon (scheduled workflows + Telegram + HTTP API)
  dashboard   Print or open the browser dashboard
  tui         Connect to the daemon via terminal UI
  setup       Interactive first-run configuration
  update      Check for updates and install the latest version
  help        Show this help message

Flags (start):
  --self-edit Allow Max to modify his own source code (off by default)

Examples:
  max start              Start the daemon
  max start --self-edit  Start with self-edit enabled
  max dashboard          Print the local dashboard URL and token path
  max dashboard --open   Open the dashboard in your browser
  max tui                Open the terminal client
  max setup              Configure Telegram token and settings
`.trim());
}

function printDashboardInfo(): void {
  const url = `http://127.0.0.1:${config.apiPort}/dashboard`;
  console.log(`Dashboard: ${url}`);
  console.log(`API token: ${API_TOKEN_PATH}`);
  if (!existsSync(API_TOKEN_PATH)) {
    console.log("Token file not found yet. Start Max first with 'max start'.");
  }
}

function openDashboard(): void {
  const url = `http://127.0.0.1:${config.apiPort}/dashboard`;
  const platform = process.platform;
  const command = platform === "win32"
    ? `start "" "${url}"`
    : platform === "darwin"
      ? `open "${url}"`
      : `xdg-open "${url}"`;
  exec(command, (err) => {
    if (err) {
      console.error(`Could not open browser automatically: ${err.message}`);
      printDashboardInfo();
    }
  });
}

const args = process.argv.slice(2);
const command = args[0] || "help";

switch (command) {
  case "start": {
    // Parse flags for start command
    const startFlags = args.slice(1);
    if (startFlags.includes("--self-edit")) {
      process.env.MAX_SELF_EDIT = "1";
    }
    await import("./daemon.js");
    break;
  }
  case "tui":
    await import("./tui/index.js");
    break;
  case "dashboard":
    printDashboardInfo();
    if (args.includes("--open")) {
      openDashboard();
    }
    break;
  case "setup":
    await import("./setup.js");
    break;
  case "update": {
    const { checkForUpdate, performUpdate } = await import("./update.js");
    const check = await checkForUpdate();
    if (!check.checkSucceeded) {
      console.error("⚠ Could not reach the npm registry. Check your network and try again.");
      process.exit(1);
    }
    if (!check.updateAvailable) {
      console.log(`max v${check.current} is already the latest version.`);
      break;
    }
    console.log(`Update available: v${check.current} → v${check.latest}`);
    console.log("Installing...");
    const result = await performUpdate();
    if (result.ok) {
      console.log(`✅ Updated to v${check.latest}`);
    } else {
      console.error(`❌ Update failed: ${result.output}`);
      process.exit(1);
    }
    break;
  }
  case "help":
  case "--help":
  case "-h":
    printHelp();
    break;
  case "--version":
  case "-v":
    console.log(getVersion());
    break;
  default:
    console.error(`Unknown command: ${command}\n`);
    printHelp();
    process.exit(1);
}
