/**
 * Dedicated Permission-Gated AI Library Access Tools (`freecode-core` MCP, next23.md Phase 8).
 *
 * Completes the 26-tool matrix across all 5 separate ecosystems:
 *   - MCP:     mcp_search, mcp_inspect, mcp_list_installed, mcp_install, mcp_uninstall
 *   - Skills:  skills_list_installed, skills_install, skills_uninstall (+ search/inspect/suggest in freecode-extras.ts)
 *   - Plugins: plugins_list_installed, plugins_install, plugins_uninstall (+ search/inspect/suggest in freecode-extras.ts)
 *   - Agents:  agents_search, agents_inspect, agents_suggest_install, agents_list_installed, agents_install, agents_uninstall
 *   - Tools:   tools_library_search, tools_list_installed, tools_install
 *
 * Permission rules (shared `checkLibraryWritePermission` guard):
 *   - `readonly`: blocks all installs/uninstalls (allows all reads), suggests Review & Install card
 *   - `ask`:      requires explicit `confirm: true` on every install/uninstall
 *   - `full`:     executes directly (hard server guards still block `reusable-only` plugins & un-allowlisted Termux `pkg`!)
 */
import { existsSync } from "node:fs"
import { registerCoreMcpTool } from "./freecode-core-mcp"
import { inspectMarketplaceItem, queryMarketplaceCatalog } from "./freecode-marketplace"
import {
  installSkillDirect,
  listInstalledSkillSlugs,
  uninstallSkill,
} from "./freecode-skills-catalog"
import {
  installPluginEntry,
  listInstalledPluginSpecs,
  uninstallPluginEntry,
} from "./freecode-plugins-catalog"
import {
  inspectAgentUpstream,
  installAgentDirect,
  listInstalledAgentSlugs,
  queryAgentsCatalog,
  uninstallAgent,
} from "./freecode-agents-catalog"
import {
  installAllowlistedTermuxTool,
  queryToolsLibraryCatalog,
} from "./freecode-tools-catalog"
import { validateSuggestionInput } from "./freecode-extras"

export type LibraryPermissionMode = "readonly" | "ask" | "full"

export const ALL_26_LIBRARY_TOOL_NAMES = [
  // MCP (5)
  "mcp_search",
  "mcp_inspect",
  "mcp_list_installed",
  "mcp_install",
  "mcp_uninstall",
  // Skills (6)
  "skills_search",
  "skills_inspect",
  "skills_suggest_install",
  "skills_list_installed",
  "skills_install",
  "skills_uninstall",
  // Plugins (6)
  "plugins_search",
  "plugins_inspect",
  "plugins_suggest_install",
  "plugins_list_installed",
  "plugins_install",
  "plugins_uninstall",
  // Agents (6)
  "agents_search",
  "agents_inspect",
  "agents_suggest_install",
  "agents_list_installed",
  "agents_install",
  "agents_uninstall",
  // Tools (3)
  "tools_library_search",
  "tools_list_installed",
  "tools_install",
] as const

export function checkLibraryWritePermission(
  mode: LibraryPermissionMode,
  confirm: unknown,
  actionLabel: string,
  suggestToolHint?: string,
): void {
  if (mode === "readonly") {
    const hint = suggestToolHint ? ` Use \`${suggestToolHint}\` to show a Review & Install card instead.` : ""
    throw new Error(`Blocked in Read Only mode: cannot ${actionLabel}.${hint}`)
  }
  if (mode === "ask" && confirm !== true) {
    throw new Error(`Confirmation required in Ask mode: re-call with confirm: true after user approval to ${actionLabel}.`)
  }
}

type SqliteDb = {
  prepare: (sql: string) => {
    run: (...args: Array<string | number>) => { changes?: number | bigint }
    get: (...args: Array<string | number>) => Record<string, unknown> | undefined
  }
  close: () => void
}

export interface LibraryMcpDeps {
  getPermissionMode: () => LibraryPermissionMode
  readConfig: () => { path: string; data: Record<string, unknown> }
  writeConfig: (path: string, data: Record<string, unknown>) => void
  openDb?: (dbPath: string) => Promise<SqliteDb>
  triggerReload?: () => Promise<void>
  // Optional overrides for unit testing without touching host disk/network
  installSkillFn?: typeof installSkillDirect
  uninstallSkillFn?: typeof uninstallSkill
  listSkillsFn?: typeof listInstalledSkillSlugs
  installAgentFn?: typeof installAgentDirect
  uninstallAgentFn?: typeof uninstallAgent
  listAgentsFn?: typeof listInstalledAgentSlugs
  installToolFn?: typeof installAllowlistedTermuxTool
  queryToolsFn?: typeof queryToolsLibraryCatalog
}

function safeMcpKey(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

export function registerLibraryMcpTools(deps: LibraryMcpDeps): void {
  const mode = () => deps.getPermissionMode()
  const reload = async () => {
    if (deps.triggerReload) await deps.triggerReload().catch(() => {})
  }
  const doInstallSkill = deps.installSkillFn || installSkillDirect
  const doUninstallSkill = deps.uninstallSkillFn || uninstallSkill
  const doListSkills = deps.listSkillsFn || listInstalledSkillSlugs
  const doInstallAgent = deps.installAgentFn || installAgentDirect
  const doUninstallAgent = deps.uninstallAgentFn || uninstallAgent
  const doListAgents = deps.listAgentsFn || listInstalledAgentSlugs
  const doInstallTool = deps.installToolFn || installAllowlistedTermuxTool
  const doQueryTools = deps.queryToolsFn || queryToolsLibraryCatalog

  // ==================== MCP (5) ====================
  registerCoreMcpTool(
    {
      name: "mcp_search",
      description: "Search the unified live + indexed MCP server library (Official Registry, GitHub, 4x Awesome lists, npm).",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string" },
          filter: { type: "string", enum: ["all", "remote", "local", "android", "official"] },
          limit: { type: "number" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      return queryMarketplaceCatalog({
        kind: "mcp",
        q: typeof args.q === "string" ? args.q : "",
        filter: typeof args.filter === "string" ? args.filter : "all",
        limit: typeof args.limit === "number" ? args.limit : 15,
      })
    },
  )

  registerCoreMcpTool(
    {
      name: "mcp_inspect",
      description: "Inspect an upstream MCP server URL for real install config, env hints, and security warnings.",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const url = String(args.url || "").trim()
      if (!/^https?:\/\//i.test(url)) throw new Error("Valid http(s) URL required")
      return inspectMarketplaceItem(url)
    },
  )

  registerCoreMcpTool(
    {
      name: "mcp_list_installed",
      description: "List all MCP servers currently configured in FREE-CODE.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    () => {
      const { data } = deps.readConfig()
      const mcp = typeof data.mcp === "object" && data.mcp !== null ? (data.mcp as Record<string, unknown>) : {}
      const servers = typeof mcp.servers === "object" && mcp.servers !== null ? (mcp.servers as Record<string, unknown>) : {}
      return {
        ok: true,
        servers: Object.entries(servers).map(([name, cfg]) => ({
          name,
          config: cfg,
        })),
      }
    },
  )

  registerCoreMcpTool(
    {
      name: "mcp_install",
      description: "Install an MCP server into FREE-CODE config (permission-gated; emits live freecode.mcp.updated).",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          mcpConfig: { type: "object" },
          confirm: { type: "boolean" },
        },
        required: ["name", "mcpConfig"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const key = safeMcpKey(String(args.name || ""))
      if (!key) throw new Error("Valid MCP server name is required")
      checkLibraryWritePermission(mode(), args.confirm, `install MCP server "${key}"`, "suggest_install")
      const cfg = args.mcpConfig
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
        throw new Error("mcpConfig object is required")
      }
      const { path, data } = deps.readConfig()
      const mcpObj = typeof data.mcp === "object" && data.mcp !== null ? { ...(data.mcp as Record<string, unknown>) } : {}
      const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null ? { ...(mcpObj.servers as Record<string, unknown>) } : {}
      servers[key] = cfg
      mcpObj.servers = servers
      deps.writeConfig(path, { ...data, mcp: mcpObj })
      await reload()
      ctx.emitEvent("freecode.mcp.updated", { action: "installed", name: key })
      return { ok: true, name: key, note: `Installed MCP server "${key}" and reloaded FREE-CODE.` }
    },
  )

  registerCoreMcpTool(
    {
      name: "mcp_uninstall",
      description: "Uninstall an MCP server from FREE-CODE config (permission-gated).",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const key = safeMcpKey(String(args.name || ""))
      if (!key) throw new Error("Valid MCP server name is required")
      checkLibraryWritePermission(mode(), args.confirm, `uninstall MCP server "${key}"`)
      const { path, data } = deps.readConfig()
      const mcpObj = typeof data.mcp === "object" && data.mcp !== null ? { ...(data.mcp as Record<string, unknown>) } : {}
      const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null ? { ...(mcpObj.servers as Record<string, unknown>) } : {}
      if (!servers[key]) return { ok: false, error: `MCP server "${key}" not found.` }
      delete servers[key]
      mcpObj.servers = servers
      deps.writeConfig(path, { ...data, mcp: mcpObj })
      await reload()
      ctx.emitEvent("freecode.mcp.updated", { action: "removed", name: key })
      return { ok: true, removed: key }
    },
  )

  // ==================== SKILLS (3 new) ====================
  registerCoreMcpTool(
    {
      name: "skills_list_installed",
      description: "List all skill slugs installed locally in FREE-CODE.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    () => ({ ok: true, skills: doListSkills() }),
  )

  registerCoreMcpTool(
    {
      name: "skills_install",
      description: "Install a single SKILL.md or full skill pack globally via zero-npx direct download (permission-gated).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          url: { type: "string" },
          repoSlug: { type: "string" },
          skillPath: { type: "string" },
          format: { type: "string", enum: ["single", "pack"] },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const label = String(args.name || args.repoSlug || args.url || args.id || "skill")
      checkLibraryWritePermission(mode(), args.confirm, `install skill "${label}"`, "skills_suggest_install")
      const res = await doInstallSkill({
        id: typeof args.id === "string" ? args.id : undefined,
        name: typeof args.name === "string" ? args.name : undefined,
        url: typeof args.url === "string" ? args.url : undefined,
        repoSlug: typeof args.repoSlug === "string" ? args.repoSlug : undefined,
        skillPath: typeof args.skillPath === "string" ? args.skillPath : undefined,
        format: args.format === "single" || args.format === "pack" ? args.format : undefined,
        cwd: ctx.cwd,
      })
      if (!res.ok) return res
      await reload()
      ctx.emitEvent("freecode.skills.updated", { action: "installed", id: res.id, path: res.path, mode: res.mode })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "skills_uninstall",
      description: "Remove an installed skill slug from FREE-CODE (permission-gated, symlink-contained).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, confirm: { type: "boolean" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const id = String(args.id || "").trim()
      checkLibraryWritePermission(mode(), args.confirm, `uninstall skill "${id}"`)
      const res = doUninstallSkill(id)
      if (!res.ok) return res
      await reload()
      ctx.emitEvent("freecode.skills.updated", { action: "removed", id: res.removed })
      return res
    },
  )

  // ==================== PLUGINS (3 new) ====================
  registerCoreMcpTool(
    {
      name: "plugins_list_installed",
      description: "List all plugin specs currently registered in FREE-CODE config.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    () => {
      const { data } = deps.readConfig()
      return { ok: true, plugins: listInstalledPluginSpecs(data) }
    },
  )

  registerCoreMcpTool(
    {
      name: "plugins_install",
      description: "Add a native OpenCode plugin spec to config (permission-gated; reusable-only wrappers always blocked).",
      inputSchema: {
        type: "object",
        properties: { installSpec: { type: "string" }, confirm: { type: "boolean" } },
        required: ["installSpec"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const spec = String(args.installSpec || "").trim()
      checkLibraryWritePermission(mode(), args.confirm, `install plugin "${spec}"`, "plugins_suggest_install")
      const res = installPluginEntry(spec, deps.readConfig, deps.writeConfig)
      if (!res.ok) return res
      ctx.emitEvent("freecode.plugins.updated", {
        action: "installed",
        package: res.package,
        restartRequired: Boolean(res.restartRequired),
      })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "plugins_uninstall",
      description: "Remove a plugin spec from FREE-CODE config (permission-gated).",
      inputSchema: {
        type: "object",
        properties: { installSpec: { type: "string" }, confirm: { type: "boolean" } },
        required: ["installSpec"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const spec = String(args.installSpec || "").trim()
      checkLibraryWritePermission(mode(), args.confirm, `uninstall plugin "${spec}"`)
      const res = uninstallPluginEntry(spec, deps.readConfig, deps.writeConfig)
      if (!res.ok) return res
      ctx.emitEvent("freecode.plugins.updated", {
        action: "removed",
        removed: res.removed,
        restartRequired: Boolean(res.restartRequired),
      })
      return res
    },
  )

  // ==================== AGENTS (6 new) ====================
  registerCoreMcpTool(
    {
      name: "agents_search",
      description: "Search the dedicated Agents Library (AGENTS.md templates, subagents, personas).",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string" },
          filter: { type: "string", enum: ["all", "official", "subagent", "persona", "agents-md", "installed"] },
          limit: { type: "number" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      return queryAgentsCatalog({
        q: typeof args.q === "string" ? args.q : "",
        filter: typeof args.filter === "string" ? args.filter : "all",
        limit: typeof args.limit === "number" ? args.limit : 15,
      })
    },
  )

  registerCoreMcpTool(
    {
      name: "agents_inspect",
      description: "Inspect an upstream agent markdown file or official preset for token cost and instructions preview.",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string" }, filePath: { type: "string" } },
        required: ["url"],
        additionalProperties: false,
      },
    },
    async (args) => {
      return inspectAgentUpstream(
        String(args.url || "").trim(),
        typeof args.filePath === "string" ? args.filePath : undefined,
      )
    },
  )

  registerCoreMcpTool(
    {
      name: "agents_suggest_install",
      description: "Show an inline 'Review & Install' card recommending an agent or AGENTS.md template.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          url: { type: "string" },
          reason: { type: "string" },
          installCommand: { type: "string" },
        },
        required: ["id", "name", "url", "reason"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const suggestion = validateSuggestionInput({ ...args, kind: "agent" }, ctx.sessionID || "default")
      if (deps.openDb && existsSync(ctx.dbPath)) {
        const db = await deps.openDb(ctx.dbPath)
        try {
          db.prepare(
            `INSERT INTO freecode_suggestions
               (id, session_id, kind, name, url, reason, install_command, mcp_config_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               session_id = excluded.session_id,
               kind = excluded.kind,
               name = excluded.name,
               url = excluded.url,
               reason = excluded.reason,
               install_command = excluded.install_command,
               mcp_config_json = excluded.mcp_config_json,
               created_at = excluded.created_at`,
          ).run(
            suggestion.id,
            suggestion.sessionID,
            suggestion.kind,
            suggestion.name,
            suggestion.url,
            suggestion.reason,
            suggestion.installCommand ?? "",
            suggestion.mcpConfig ? JSON.stringify(suggestion.mcpConfig) : "",
            suggestion.createdAt,
          )
        } finally {
          db.close()
        }
      }
      ctx.emitEvent("freecode.marketplace.suggested", { sessionID: suggestion.sessionID, suggestion })
      return { ok: true, suggestion }
    },
  )

  registerCoreMcpTool(
    {
      name: "agents_list_installed",
      description: "List all installed agent markdown slugs in FREE-CODE.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    () => ({ ok: true, agents: doListAgents() }),
  )

  registerCoreMcpTool(
    {
      name: "agents_install",
      description: "Install an agent markdown file or preset globally (permission-gated, zero npx).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          url: { type: "string" },
          repoSlug: { type: "string" },
          filePath: { type: "string" },
          content: { type: "string" },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const label = String(args.name || args.id || args.url || "agent")
      checkLibraryWritePermission(mode(), args.confirm, `install agent "${label}"`, "agents_suggest_install")
      const res = await doInstallAgent({
        id: typeof args.id === "string" ? args.id : undefined,
        name: typeof args.name === "string" ? args.name : undefined,
        url: typeof args.url === "string" ? args.url : undefined,
        repoSlug: typeof args.repoSlug === "string" ? args.repoSlug : undefined,
        filePath: typeof args.filePath === "string" ? args.filePath : undefined,
        content: typeof args.content === "string" ? args.content : undefined,
      })
      if (!res.ok) return res
      await reload()
      ctx.emitEvent("freecode.agents.updated", { action: "installed", id: res.id, path: res.path, estTokens: res.estTokens })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "agents_uninstall",
      description: "Uninstall an agent markdown file from FREE-CODE (permission-gated, symlink-contained).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, confirm: { type: "boolean" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const id = String(args.id || "").trim()
      checkLibraryWritePermission(mode(), args.confirm, `uninstall agent "${id}"`)
      const res = doUninstallAgent(id)
      if (!res.ok) return res
      await reload()
      ctx.emitEvent("freecode.agents.updated", { action: "removed", id: res.removed })
      return res
    },
  )

  // ==================== TOOLS (3 new) ====================
  registerCoreMcpTool(
    {
      name: "tools_library_search",
      description: "Search the Tools Library (modern CLI utilities, built-in AI tools, deferred MCP tools).",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string" },
          filter: { type: "string", enum: ["all", "cli", "builtin", "deferred", "installed", "missing"] },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      return doQueryTools({
        q: typeof args.q === "string" ? args.q : "",
        filter: typeof args.filter === "string" ? args.filter : "all",
      })
    },
  )

  registerCoreMcpTool(
    {
      name: "tools_list_installed",
      description: "List all currently installed CLI, built-in AI, and deferred MCP tools.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => {
      const res = await doQueryTools({ filter: "installed" })
      return { ok: true, count: res.items.length, items: res.items }
    },
  )

  registerCoreMcpTool(
    {
      name: "tools_install",
      description: "Install a strictly allowlisted Termux CLI package via execFile('pkg', ['install', '-y', pkg]) (permission-gated).",
      inputSchema: {
        type: "object",
        properties: { pkg: { type: "string" }, confirm: { type: "boolean" } },
        required: ["pkg"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const pkg = String(args.pkg || "").trim()
      checkLibraryWritePermission(mode(), args.confirm, `install tool package "${pkg}"`)
      const res = await doInstallTool(pkg)
      if (!res.ok) return res
      ctx.emitEvent("freecode.tools.updated", {
        action: "installed",
        pkg: res.pkg,
        binary: res.binary,
        installed: res.installed,
      })
      return res
    },
  )
}
