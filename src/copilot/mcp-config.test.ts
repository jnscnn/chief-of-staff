import assert from "node:assert/strict";
import test from "node:test";
import type { MCPServerConfig } from "@github/copilot-sdk";

import { selectMaxSessionMcpServers } from "./mcp-config.js";

test("worker MCP selection respects specialist include and exclude server names", () => {
  const servers: Record<string, MCPServerConfig> = {
    context7: localServer("context7"),
    workiq: localServer("workiq"),
    qmd: localServer("qmd"),
    todoist: localServer("todoist"),
    playwright: localServer("playwright"),
    "excel-mcp": localServer("excel-mcp"),
    powerpoint: localServer("powerpoint"),
    fabric: localServer("fabric"),
  };

  const selected = selectMaxSessionMcpServers(servers, {
    role: "worker",
    prompt: "Draft a planning document.",
    includeServerNames: ["excel-mcp", "powerpoint"],
    excludeServerNames: ["todoist"],
  });

  assert.deepEqual(
    Object.keys(selected).sort(),
    ["context7", "excel-mcp", "playwright", "powerpoint", "qmd", "workiq"],
  );
});

test("worker MCP selection still applies prompt-shaped hints alongside specialist includes", () => {
  const servers: Record<string, MCPServerConfig> = {
    context7: localServer("context7"),
    workiq: localServer("workiq"),
    qmd: localServer("qmd"),
    todoist: localServer("todoist"),
    playwright: localServer("playwright"),
    fabric: localServer("fabric"),
  };

  const selected = selectMaxSessionMcpServers(servers, {
    role: "worker",
    prompt: "Check the semantic model and DAX measures.",
    includeServerNames: ["todoist"],
  });

  assert.deepEqual(
    Object.keys(selected).sort(),
    ["context7", "fabric", "playwright", "qmd", "todoist", "workiq"],
  );
});

test("worker MCP selection warns when a specialist excludes core Max servers", () => {
  const servers: Record<string, MCPServerConfig> = {
    context7: localServer("context7"),
    workiq: localServer("workiq"),
    qmd: localServer("qmd"),
    todoist: localServer("todoist"),
    playwright: localServer("playwright"),
  };

  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (message?: unknown) => {
    warnings.push(String(message ?? ""));
  };

  try {
    const selected = selectMaxSessionMcpServers(servers, {
      role: "worker",
      prompt: "Draft a planning document.",
      excludeServerNames: ["qmd", "todoist"],
    });

    assert.deepEqual(
      Object.keys(selected).sort(),
      ["context7", "playwright", "workiq"],
    );
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /excludes core server\(s\): qmd, todoist/i);
});

test("orchestrator MCP profile only includes workflow-essential servers", () => {
  const servers: Record<string, MCPServerConfig> = {
    context7: localServer("context7"),
    workiq: localServer("workiq"),
    qmd: localServer("qmd"),
    todoist: localServer("todoist"),
    playwright: localServer("playwright"),
    "microsoft-learn": localServer("microsoft-learn"),
    "excel-mcp": localServer("excel-mcp"),
  };

  const selected = selectMaxSessionMcpServers(servers, {
    role: "orchestrator",
  });

  assert.deepEqual(
    Object.keys(selected).sort(),
    ["qmd", "todoist", "workiq"],
  );
});

function localServer(name: string): MCPServerConfig {
  return {
    type: "local",
    command: `${name}.cmd`,
    args: [],
    tools: ["*"],
  };
}
