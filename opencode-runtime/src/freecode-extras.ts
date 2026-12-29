/**
 * Phase 6 (next7.md): On-Demand `ui_guide` + AI-Callable Marketplace Discovery
 *
 * - `ui_guide({ topic })`: serves Mermaid & `freecode-ui` XML specs on demand so
 *   plain coding turns avoid paying ~800-1,200 system prompt tokens every turn.
 * - `marketplace_search({ kind, q, limit })`: live lookup against the curated +
 *   official MCP/Skill/Plugin catalog in `freecode-marketplace.ts`.
 * - `suggest_install(...)`: persists inline recommendation cards in SQLite
 *   (`freecode_suggestions`) and emits `freecode.marketplace.suggested` so the
 *   UI shows a DZ Ember "Review & Install" card (always behind mandatory review).
 */
import { existsSync } from "node:fs"
import { registerCoreMcpTool } from "./freecode-core-mcp"
import { queryMarketplaceCatalog } from "./freecode-marketplace"
import { inspectSkillUpstream, querySkillsCatalog } from "./freecode-skills-catalog"
import { inspectPluginUpstream, queryPluginsCatalog } from "./freecode-plugins-catalog"

export type UiGuideTopic = "mermaid" | "freecode-ui" | "all"

export interface SuggestionRecord {
  id: string
  sessionID: string
  kind: "mcp" | "skill" | "plugin" | "agent" | "tool"
  name: string
  url: string
  reason: string
  installCommand?: string
  mcpConfig?: Record<string, unknown>
  createdAt: number
}

type SqliteDb = {
  prepare: (sql: string) => {
    run: (...args: Array<string | number>) => { changes?: number | bigint }
    all?: (...args: Array<string | number>) => Array<Record<string, unknown>>
    get: (...args: Array<string | number>) => Record<string, unknown> | undefined
  }
  close: () => void
}

const MERMAID_GUIDE = `### Mermaid Diagrams (\`\`\`mermaid)
Render flowcharts, sequence, class, state, or ER diagrams inline (user gets Source/Diagram toggle).
Rules:
- Keep node labels short and quote labels with parentheses/brackets: \`A["Build (CI)"] --> B["Release"]\`
- Avoid raw HTML tags in node labels.
- Prefer \`flowchart TD\`, \`flowchart LR\`, \`sequenceDiagram\`, \`stateDiagram-v2\`, \`classDiagram\`, \`erDiagram\`.

Example:
\`\`\`mermaid
flowchart LR
  UI["React UI"] -->|"REST / SSE"| GW["FREE-CODE Gateway"]
  GW --> MCP["freecode-core-mcp"]
\`\`\``

const FREECODE_UI_GUIDE = `### Interactive Generative UI (\`\`\`freecode-ui)
Mix prose with declarative zero-eval XML widgets that stream live and submit user selections back to chat.
Available tags:
- Layout: \`<Card title="...">\`, \`<Stack gap="sm|md">\`, \`<Grid cols="2">\`, \`<Tabs>\`, \`<Callout tone="info|success|warning|danger">\`
- Inputs: \`<RadioCards name="..." label="...">\`, \`<CheckboxGroup name="..." label="...">\`, \`<Slider name="..." min="0" max="100" value="50" />\`, \`<Toggle name="..." label="..." />\`, \`<Select name="..." label="..." />\`, \`<Input name="..." label="..." />\`
- Actions: \`<Button label="Apply" submit="true" />\`
- Data & Visuals: \`<Table columns="A,B">\`, \`<BarChart title="...">\`, \`<LineChart title="...">\`, \`<FolderTree />\`, \`<ArchFlow />\`, \`<GeoCard />\`

Example:
\`\`\`freecode-ui
<Card title="Deploy Target">
  <Stack gap="sm">
    <RadioCards name="target" label="Choose environment">
      <Option value="staging" label="Staging" />
      <Option value="prod" label="Production" />
    </RadioCards>
    <Toggle name="dryRun" label="Dry run first" checked="true" />
    <Button label="Continue" submit="true" />
  </Stack>
</Card>
\`\`\``

export function getUiGuideContent(rawTopic?: string): {
  topic: UiGuideTopic
  markdown: string
  estTokens: number
} {
  const topic: UiGuideTopic =
    rawTopic === "mermaid" || rawTopic === "freecode-ui" ? rawTopic : "all"
  const markdown =
    topic === "mermaid"
      ? MERMAID_GUIDE
      : topic === "freecode-ui"
        ? FREECODE_UI_GUIDE
        : `${MERMAID_GUIDE}\n\n${FREECODE_UI_GUIDE}`
  return {
    topic,
    markdown,
    estTokens: Math.ceil(markdown.length / 4),
  }
}

export function mapSuggestionRow(row: Record<string, unknown>): SuggestionRecord {
  let mcpConfig: Record<string, unknown> | undefined
  if (row.mcp_config_json) {
    try {
      const parsed = JSON.parse(String(row.mcp_config_json))
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        mcpConfig = parsed as Record<string, unknown>
      }
    } catch {
      mcpConfig = undefined
    }
  }
  const rawKind = String(row.kind || "mcp")
  const kind: "mcp" | "skill" | "plugin" | "agent" | "tool" =
    rawKind === "skill" || rawKind === "plugin" || rawKind === "agent" || rawKind === "tool"
      ? rawKind
      : "mcp"
  return {
    id: String(row.id || ""),
    sessionID: String(row.session_id || ""),
    kind,
    name: String(row.name || ""),
    url: String(row.url || ""),
    reason: String(row.reason || ""),
    installCommand: row.install_command ? String(row.install_command) : undefined,
    mcpConfig,
    createdAt: Number(row.created_at ?? 0),
  }
}

export function validateSuggestionInput(args: Record<string, unknown>, sessionID: string): SuggestionRecord {
  const id = String(args.id ?? "").trim().slice(0, 120)
  const name = String(args.name ?? "").trim().slice(0, 120)
  const url = String(args.url ?? "").trim()
  const reason = String(args.reason ?? "").trim().slice(0, 300)
  const rawKind = String(args.kind ?? "").trim().toLowerCase()
  if (!id) throw new Error("Suggestion id is required")
  if (!name) throw new Error("Suggestion name is required")
  if (
    rawKind !== "mcp" &&
    rawKind !== "skill" &&
    rawKind !== "plugin" &&
    rawKind !== "agent" &&
    rawKind !== "tool"
  ) {
    throw new Error("Suggestion kind must be mcp, skill, plugin, agent, or tool")
  }
  if (!/^https?:\/\/\S+$/i.test(url)) {
    throw new Error("Suggestion url must start with http:// or https://")
  }
  const installCommand =
    typeof args.installCommand === "string" && args.installCommand.trim()
      ? args.installCommand.trim().slice(0, 260)
      : undefined
  const mcpConfig =
    args.mcpConfig && typeof args.mcpConfig === "object" && !Array.isArray(args.mcpConfig)
      ? (args.mcpConfig as Record<string, unknown>)
      : undefined
  return {
    id,
    sessionID: sessionID || "default",
    kind: rawKind,
    name,
    url,
    reason,
    installCommand,
    mcpConfig,
    createdAt: Date.now(),
  }
}

export function registerExtrasMcpTools(deps: {
  openDb: (dbPath: string) => Promise<SqliteDb>
}): void {
  registerCoreMcpTool(
    {
      name: "ui_guide",
      description:
        "Load on-demand syntax reference for Mermaid diagrams (`mermaid`) or interactive `freecode-ui` XML widgets (`freecode-ui`). Saves tokens on plain coding turns.",
      inputSchema: {
        type: "object",
        properties: {
          topic: {
            type: "string",
            enum: ["mermaid", "freecode-ui", "all"],
            description: "Which UI syntax guide to retrieve",
          },
        },
        additionalProperties: false,
      },
    },
    (args) => getUiGuideContent(typeof args.topic === "string" ? args.topic : "all"),
  )

  registerCoreMcpTool(
    {
      name: "marketplace_search",
      description:
        "Search the live FREE-CODE Marketplace catalog across Official MCP Registry, GitHub, awesome-mcp-servers, and npm for remote or local/offline MCP servers, skills, or plugins.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["all", "mcp", "skill", "plugin"] },
          filter: { type: "string", enum: ["all", "remote", "local", "android", "official"] },
          q: { type: "string", description: "Search keywords" },
          limit: { type: "number", minimum: 1, maximum: 20 },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const kind = typeof args.kind === "string" ? args.kind : "all"
      const filter = typeof args.filter === "string" ? args.filter : "all"
      const q = typeof args.q === "string" ? args.q : ""
      const limit = Math.min(20, Math.max(1, Number(args.limit || 8)))
      const res = await queryMarketplaceCatalog({ kind, filter, q, limit })
      return {
        totalItems: res.totalItems,
        liveRegistryConnected: res.liveRegistryConnected,
        githubLiveConnected: res.githubLiveConnected,
        awesomeLiveConnected: res.awesomeLiveConnected,
        npmLiveConnected: res.npmLiveConnected,
        items: res.items.slice(0, limit).map((it) => ({
          id: it.id,
          name: it.name,
          kind: it.kind,
          description: it.description,
          url: it.url,
          compatibility: it.compatibility,
          transport: it.transport,
          runtime: it.runtime,
          runtimes: it.runtimes,
          supportsDocker: it.supportsDocker,
          androidReady: it.androidReady,
          category: it.category,
          stars: it.stars,
          requiresAuth: it.requiresAuth,
          sources: it.sources,
          installCommand: it.installCommand,
          mcpConfig: it.mcpConfig,
        })),
      }
    },
  )

  registerCoreMcpTool(
    {
      name: "suggest_install",
      description:
        "Show an inline 'Review & Install' card in chat recommending a Marketplace MCP server, skill, or plugin. Always requires user Security Review before install.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          kind: { type: "string", enum: ["mcp", "skill", "plugin"] },
          name: { type: "string" },
          url: { type: "string" },
          reason: { type: "string" },
          installCommand: { type: "string" },
          mcpConfig: { type: "object" },
        },
        required: ["id", "kind", "name", "url", "reason"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const suggestion = validateSuggestionInput(args, ctx.sessionID || "default")
      if (existsSync(ctx.dbPath)) {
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
            suggestion.installCommand || "",
            suggestion.mcpConfig ? JSON.stringify(suggestion.mcpConfig) : "",
            suggestion.createdAt,
          )
        } finally {
          db.close()
        }
      }
      ctx.emitEvent("freecode.marketplace.suggested", { action: "add", suggestion })
      return { suggested: suggestion }
    },
  )

  // Dedicated Skills Library AI Tools (next22.md Phase 3)
  registerCoreMcpTool(
    {
      name: "skills_search",
      description:
        "Search the dedicated FREE-CODE Skills Library across Official repos (anthropics, vercel-labs, openai, obra/superpowers), GitHub, VoltAgent/awesome-agent-skills, and npm.",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string", description: "Search keywords" },
          filter: {
            type: "string",
            enum: ["all", "official", "single", "pack", "workflow", "installed"],
          },
          limit: { type: "number", minimum: 1, maximum: 20 },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const q = typeof args.q === "string" ? args.q : ""
      const filter = typeof args.filter === "string" ? args.filter : "all"
      const limit = Math.min(20, Math.max(1, Number(args.limit || 8)))
      const res = await querySkillsCatalog({ q, filter, limit })
      return {
        totalItems: res.totalItems,
        officialLive: res.officialLive,
        githubLive: res.githubLive,
        awesomeLive: res.awesomeLive,
        npmLive: res.npmLive,
        installedSlugs: res.installedSlugs,
        sourceCounts: res.sourceCounts,
        items: res.items.slice(0, limit).map((it) => ({
          id: it.id,
          name: it.name,
          description: it.description,
          url: it.url,
          repoSlug: it.repoSlug,
          skillPath: it.skillPath,
          format: it.format,
          category: it.category,
          stars: it.stars,
          verified: it.verified,
          sources: it.sources,
          androidReady: it.androidReady,
          installCommand: it.installCommand,
        })),
      }
    },
  )

  registerCoreMcpTool(
    {
      name: "skills_inspect",
      description:
        "Inspect a real upstream SKILL.md (frontmatter, triggers, allowed-tools, required bins, env hints) or pack README.md before recommending installation.",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "GitHub URL for the skill or skill pack" },
          skillPath: { type: "string", description: "Optional subdirectory path inside repo" },
        },
        required: ["url"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const url = typeof args.url === "string" ? args.url.trim() : ""
      if (!/^https?:\/\//i.test(url)) {
        throw new Error("Valid http(s) url required")
      }
      const skillPath = typeof args.skillPath === "string" ? args.skillPath.trim() : undefined
      return inspectSkillUpstream(url, skillPath)
    },
  )

  registerCoreMcpTool(
    {
      name: "skills_suggest_install",
      description:
        "Show an inline 'Review & Install' card recommending a SKILL.md skill or skill pack. Always requires user Security Review before install.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          url: { type: "string" },
          reason: { type: "string" },
          format: { type: "string", enum: ["single", "pack"] },
          skillPath: { type: "string" },
          repoSlug: { type: "string" },
          installCommand: { type: "string" },
        },
        required: ["id", "name", "url", "reason"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const suggestion = validateSuggestionInput(
        {
          ...args,
          kind: "skill",
          installCommand:
            typeof args.installCommand === "string" && args.installCommand.trim()
              ? args.installCommand
              : typeof args.repoSlug === "string" && args.repoSlug.trim()
                ? `npx skills add ${args.repoSlug.trim()}`
                : undefined,
        },
        ctx.sessionID || "default",
      )
      if (existsSync(ctx.dbPath)) {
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
            suggestion.installCommand || "",
            "",
            suggestion.createdAt,
          )
        } finally {
          db.close()
        }
      }
      ctx.emitEvent("freecode.marketplace.suggested", { action: "add", suggestion })
      return { suggested: suggestion }
    },
  )

  // Dedicated Plugins Library AI Tools (next22.md Phase 5)
  registerCoreMcpTool(
    {
      name: "plugins_search",
      description:
        "Search the dedicated FREE-CODE Plugins Library across awesome-opencode, GitHub (topic:opencode-plugin), npm, and reusable-only indexes.",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string", description: "Search keywords" },
          filter: {
            type: "string",
            enum: ["all", "native", "official", "reusable", "installed"],
          },
          limit: { type: "number", minimum: 1, maximum: 20 },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const q = typeof args.q === "string" ? args.q : ""
      const filter = typeof args.filter === "string" ? args.filter : "all"
      const limit = Math.min(20, Math.max(1, Number(args.limit || 8)))
      const res = await queryPluginsCatalog({ q, filter, limit })
      return {
        totalItems: res.totalItems,
        awesomeLive: res.awesomeLive,
        githubLive: res.githubLive,
        npmLive: res.npmLive,
        reusableLive: res.reusableLive,
        sourceCounts: res.sourceCounts,
        items: res.items.slice(0, limit).map((it) => ({
          id: it.id,
          name: it.name,
          description: it.description,
          url: it.url,
          packageName: it.packageName,
          version: it.version,
          compatibility: it.compatibility,
          compatNote: it.compatNote,
          stars: it.stars,
          verified: it.verified,
          sources: it.sources,
          installSpec: it.installSpec,
        })),
      }
    },
  )

  registerCoreMcpTool(
    {
      name: "plugins_inspect",
      description:
        "Inspect a real upstream OpenCode plugin package.json (version, peerDependencies, license) and README.md before recommending installation.",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "GitHub or npm URL for the plugin" },
          packageName: { type: "string", description: "Optional npm package name" },
        },
        required: ["url"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const url = typeof args.url === "string" ? args.url.trim() : ""
      if (!/^https?:\/\//i.test(url)) {
        throw new Error("Valid http(s) url required")
      }
      const packageName = typeof args.packageName === "string" ? args.packageName.trim() : undefined
      return inspectPluginUpstream(url, packageName)
    },
  )

  registerCoreMcpTool(
    {
      name: "plugins_suggest_install",
      description:
        "Show an inline 'Review & Install' card recommending a native OpenCode plugin. Always requires user Security Review before install.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          url: { type: "string" },
          packageName: { type: "string" },
          reason: { type: "string" },
        },
        required: ["id", "name", "url", "reason"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const pkg = typeof args.packageName === "string" ? args.packageName.trim() : ""
      const suggestion = validateSuggestionInput(
        {
          ...args,
          kind: "plugin",
          installCommand: pkg || undefined,
        },
        ctx.sessionID || "default",
      )
      if (existsSync(ctx.dbPath)) {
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
            suggestion.installCommand || "",
            "",
            suggestion.createdAt,
          )
        } finally {
          db.close()
        }
      }
      ctx.emitEvent("freecode.marketplace.suggested", { action: "add", suggestion })
      return { suggested: suggestion }
    },
  )
}

export async function listSuggestionsForSession(
  openDb: (dbPath: string) => Promise<SqliteDb>,
  dbPath: string,
  sessionID: string,
): Promise<SuggestionRecord[]> {
  if (!existsSync(dbPath)) return []
  const db = await openDb(dbPath)
  try {
    const stmt = db.prepare(
      `SELECT id, session_id, kind, name, url, reason, install_command, mcp_config_json, created_at
       FROM freecode_suggestions WHERE session_id = ? ORDER BY created_at DESC`,
    )
    const rows = stmt.all ? stmt.all(sessionID) : []
    return rows.map(mapSuggestionRow)
  } finally {
    db.close()
  }
}

export async function deleteSuggestionById(opts: {
  openDb: (dbPath: string) => Promise<SqliteDb>
  dbPath: string
  id: string
  emitEvent: (type: string, data: Record<string, unknown>) => void
}): Promise<{ ok: boolean; status: number; sessionID?: string }> {
  if (!existsSync(opts.dbPath)) return { ok: false, status: 404 }
  const db = await opts.openDb(opts.dbPath)
  let sessionID = ""
  try {
    const existing = db
      .prepare("SELECT session_id FROM freecode_suggestions WHERE id = ?")
      .get(opts.id)
    if (!existing) return { ok: false, status: 404 }
    sessionID = String(existing.session_id || "")
    db.prepare("DELETE FROM freecode_suggestions WHERE id = ?").run(opts.id)
  } finally {
    db.close()
  }
  opts.emitEvent("freecode.marketplace.suggested", { action: "remove", id: opts.id, sessionID })
  return { ok: true, status: 200, sessionID }
}
