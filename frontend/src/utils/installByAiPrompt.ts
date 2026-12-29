/**
 * Shared prompt builder for the universal `INSTALL BY AI` button across all
 * 5 FREE-CODE sub-libraries (MCP, Skills, Plugins, Agents, Tools).
 *
 * Pure deterministic function — zero duplicate prompt strings across views.
 */

export type InstallByAiKind = "mcp" | "skill" | "plugin" | "agent" | "tool";

export interface InstallByAiEntry {
  kind: InstallByAiKind;
  id: string;
  name: string;
  url?: string;
  source?: string;
  repoSlug?: string;
  skillPath?: string;
  format?: string;
  packageName?: string;
  installSpec?: string;
  installCommand?: string;
  binary?: string;
  mcpConfig?: Record<string, unknown>;
  envHints?: string[];
  requiredBins?: string[];
  compatibility?: "native" | "reusable-only" | "directory-only";
  compatNote?: string;
}

const KIND_LABELS: Record<InstallByAiKind, string> = {
  mcp: "MCP server",
  skill: "Skill",
  plugin: "Plugin",
  agent: "Agent",
  tool: "Tool",
};

const INSPECT_TOOL: Record<InstallByAiKind, string> = {
  mcp: "mcp_inspect",
  skill: "skills_inspect",
  plugin: "plugins_inspect",
  agent: "agents_inspect",
  tool: "tools_library_search",
};

const INSTALL_TOOL: Record<InstallByAiKind, string> = {
  mcp: "mcp_install",
  skill: "skills_install",
  plugin: "plugins_install",
  agent: "agents_install",
  tool: "tools_install",
};

const LIST_TOOL: Record<InstallByAiKind, string> = {
  mcp: "mcp_list_installed",
  skill: "skills_list_installed",
  plugin: "plugins_list_installed",
  agent: "agents_list_installed",
  tool: "tools_list_installed",
};

export function buildInstallByAiPrompt(entry: InstallByAiEntry): string {
  const kindLabel = KIND_LABELS[entry.kind];
  const lines: string[] = [
    `Install and verify this ${kindLabel} globally in FREE-CODE:`,
    `- Name: ${entry.name}`,
    `- Kind: ${entry.kind}`,
  ];

  if (entry.url) lines.push(`- Source URL: ${entry.url}`);

  const repoOrPkg = entry.repoSlug || entry.packageName || entry.installSpec || entry.binary;
  if (repoOrPkg) lines.push(`- Repo / Package: ${repoOrPkg}`);

  if (entry.format || entry.skillPath) {
    lines.push(
      `- Format / Path: ${[entry.format, entry.skillPath].filter(Boolean).join(" · ")}`,
    );
  }

  if (entry.installCommand) {
    lines.push(`- Suggested Command: ${entry.installCommand}`);
  }

  if (entry.compatibility && entry.compatibility !== "native") {
    lines.push(
      `- Compatibility: ${entry.compatibility}${entry.compatNote ? ` (${entry.compatNote})` : ""}`,
    );
  }

  if (entry.envHints && entry.envHints.length > 0) {
    lines.push(
      `- Detected Env Keys: ${entry.envHints.join(", ")} (ask me privately if required — never hardcode secrets)`,
    );
  }

  if (entry.requiredBins && entry.requiredBins.length > 0) {
    lines.push(`- Referenced Binaries: ${entry.requiredBins.join(", ")}`);
  }

  lines.push(
    "",
    "Instructions:",
    `1. First inspect upstream using \`${INSPECT_TOOL[entry.kind]}\` (if available) and verify compatibility.`,
    `2. Install globally using \`${INSTALL_TOOL[entry.kind]}\` (if available) and handle safe prerequisites automatically.`,
    `3. Verify it appears in \`${LIST_TOOL[entry.kind]}\` and report exact status, installed path/version, and whether any restart or API key is needed.`,
  );

  return lines.join("\n");
}
