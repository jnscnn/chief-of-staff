import { existsSync, readFileSync, readdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import type { MCPServerConfig } from "@github/copilot-sdk";

/**
 * Load MCP server configs from installed Copilot plugins plus ~/.copilot/mcp-config.json.
 * Installed plugin manifests provide defaults; the user config remains authoritative.
 */
export function loadMcpConfig(): Record<string, MCPServerConfig> {
  const copilotDir = join(homedir(), ".copilot");
  const mergedServers: Record<string, MCPServerConfig> = {};

  for (const configPath of listInstalledPluginConfigPaths(join(copilotDir, "installed-plugins"))) {
    Object.assign(mergedServers, readMcpServers(configPath));
  }

  return {
    ...mergedServers,
    ...readMcpServers(join(copilotDir, "mcp-config.json")),
  };
}

function listInstalledPluginConfigPaths(installedPluginsDir: string): string[] {
  if (!existsSync(installedPluginsDir)) {
    return [];
  }

  try {
    const manifestPaths: string[] = [];
    const channelDirs = readdirSync(installedPluginsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((left, right) => left.name.localeCompare(right.name));

    for (const channelDir of channelDirs) {
      const channelPath = join(installedPluginsDir, channelDir.name);

      try {
        const channelManifestPath = join(channelPath, ".mcp.json");
        if (existsSync(channelManifestPath)) {
          manifestPaths.push(channelManifestPath);
        }

        const pluginDirs = readdirSync(channelPath, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .sort((left, right) => left.name.localeCompare(right.name));

        for (const pluginDir of pluginDirs) {
          const manifestPath = join(channelPath, pluginDir.name, ".mcp.json");
          if (existsSync(manifestPath)) {
            manifestPaths.push(manifestPath);
          }
        }
      } catch (err) {
        console.warn(
          `[max] Failed to inspect installed plugin channel '${channelPath}': ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return manifestPaths;
  } catch (err) {
    console.warn(
      `[max] Failed to discover installed plugin MCP configs in '${installedPluginsDir}': ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return [];
  }
}

function readMcpServers(configPath: string): Record<string, MCPServerConfig> {
  if (!existsSync(configPath)) {
    return {};
  }

  try {
    const raw = readFileSync(configPath, "utf-8");
    const parsed: unknown = JSON.parse(raw);

    if (!isPlainObject(parsed) || !isPlainObject(parsed.mcpServers)) {
      return {};
    }

    return parsed.mcpServers as Record<string, MCPServerConfig>;
  } catch (err) {
    console.warn(
      `[max] Failed to load MCP config from '${configPath}': ${err instanceof Error ? err.message : String(err)}`,
    );
    return {};
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
