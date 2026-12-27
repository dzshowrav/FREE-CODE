/**
 * Phase 2 (next7.md): Two-tier Deferred MCP Tool Search & Proxy
 *
 * Keeps large MCP servers (e.g. Notion 67 tools, Supabase 37 tools) under
 * `x_freecode_deferred_mcp` in opencode.json instead of eagerly mounting them
 * in `mcp.servers`. Only a tiny 1-line index lives in `tool-index.json`;
 * models discover schemas on demand via `tool_search` and execute them via
 * `call_deferred_tool` (saving ~80–90% prompt tokens per turn).
 */
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { CORE_MCP_SERVER_NAME, registerCoreMcpTool } from "./freecode-core-mcp"

export interface IndexedToolEntry {
  name: string
  summary: string
  inputSchema: Record<string, unknown>
  schemaHash: string
  estTokens: number
}

export interface IndexedServerEntry {
  name: string
  type: "remote" | "local"
  toolCount: number
  estTotalTokens: number
  updatedAt: number
  tools: IndexedToolEntry[]
}

export interface ToolIndexFile {
  version: 1
  servers: Record<string, IndexedServerEntry>
}

export interface DeferredStatusPayload {
  deferredServers: Array<{
    name: string
    type: "remote" | "local"
    toolCount: number
    estTotalTokens: number
    updatedAt: number
  }>
  eagerServers: string[]
  indexedToolCount: number
  loadedTools: Array<{ server: string; tool: string; summary: string; estTokens: number }>
  savedTokensEst: number
}

// Per-process loaded tool cache (reclaimed anytime via DELETE /tool-search/loaded)
const loadedToolMap = new Map<
  string,
  { server: string; tool: string; summary: string; estTokens: number }
>()

let toolIndexPathOverride: string | null = null

export function setToolIndexPathForTest(customPath: string | null): void {
  toolIndexPathOverride = customPath
  loadedToolMap.clear()
}

export function getToolIndexPath(): string {
  if (toolIndexPathOverride) return toolIndexPathOverride
  const cfgDir = process.env.OPENCODE_CONFIG_DIR || join(homedir(), ".config", "opencode")
  return join(cfgDir, "tool-index.json")
}

export function readToolIndex(): ToolIndexFile {
  const p = getToolIndexPath()
  if (!existsSync(p)) return { version: 1, servers: {} }
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<ToolIndexFile>
    return {
      version: 1,
      servers: raw.servers && typeof raw.servers === "object" ? raw.servers : {},
    }
  } catch {
    return { version: 1, servers: {} }
  }
}

export function writeToolIndex(index: ToolIndexFile): void {
  const p = getToolIndexPath()
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, JSON.stringify(index, null, 2) + "\n", "utf8")
}

export function estimateToolTokens(tool: {
  name?: string
  description?: string
  inputSchema?: Record<string, unknown>
}): number {
  const bytes = JSON.stringify(tool).length
  return Math.max(40, Math.ceil(bytes / 3.8))
}

function summarizeText(raw: string | undefined): string {
  const clean = String(raw || "").replace(/\s+/g, " ").trim()
  return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean
}

function expandEnvRefs(raw: string): string {
  return raw.replace(/\{env:([A-Z0-9_]+)\}/g, (_, k: string) => process.env[k] || "")
}

async function rpcCallRemote(
  config: Record<string, unknown>,
  method: string,
  params: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<Record<string, unknown>> {
  const url = String(config.url || "")
  if (!url) throw new Error("Deferred MCP server is missing url")
  const rawHeaders =
    config.headers && typeof config.headers === "object"
      ? (config.headers as Record<string, string>)
      : {}
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  }
  for (const [k, v] of Object.entries(rawHeaders)) {
    headers[k] = expandEnvRefs(String(v))
  }
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers,
      signal: ac.signal,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
    if (!resp.ok) {
      throw new Error(`MCP HTTP ${resp.status}`)
    }
    const ct = resp.headers.get("content-type") || ""
    const text = await resp.text()
    if (ct.includes("text/event-stream")) {
      const dataLine = text
        .split(/\r?\n/)
        .reverse()
        .find((l) => l.startsWith("data:"))
      if (dataLine) return JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>
    }
    return JSON.parse(text) as Record<string, unknown>
  } finally {
    clearTimeout(timer)
  }
}

async function rpcCallLocalStdio(
  config: Record<string, unknown>,
  method: string,
  params: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<Record<string, unknown>> {
  const cmdArr = Array.isArray(config.command)
    ? config.command.map(String)
    : typeof config.command === "string"
      ? [config.command, ...(Array.isArray(config.args) ? config.args.map(String) : [])]
      : []
  if (cmdArr.length === 0) throw new Error("Deferred local MCP server is missing command")
  const [bin, ...args] = cmdArr
  const extraEnv =
    config.env && typeof config.env === "object" ? (config.env as Record<string, string>) : {}

  return await new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...extraEnv },
    })
    let buf = ""
    let settled = false
    const finish = (err?: Error, data?: Record<string, unknown>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        child.kill("SIGTERM")
      } catch {
        // ignore
      }
      if (err) reject(err)
      else resolve(data || {})
    }
    const timer = setTimeout(() => finish(new Error("Deferred stdio MCP timed out")), timeoutMs)
    child.on("error", (err) => finish(err))
    child.stdout.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8")
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() || ""
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>
          if (parsed.id === 2) {
            return finish(undefined, parsed)
          }
        } catch {
          // ignore non-JSON stdout banners
        }
      }
    })
    child.on("exit", (code) => {
      if (!settled) finish(new Error(`Deferred MCP exited with code ${code ?? -1}`))
    })
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "freecode-tool-search", version: "1.0.0" },
        },
      }) + "\n",
    )
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n",
    )
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method, params }) + "\n")
  })
}

export async function invokeMcpServerRpc(
  config: Record<string, unknown>,
  method: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const isRemote = config.type === "remote" || (typeof config.url === "string" && config.url.startsWith("http"))
  if (isRemote) return rpcCallRemote(config, method, params)
  return rpcCallLocalStdio(config, method, params)
}

export interface ResolvedMcpServerConfig {
  found: boolean
  source?: "mcp" | "x_freecode_deferred_mcp"
  cfg?: Record<string, unknown>
  isRemote: boolean
  error?: string
}

function isLoopbackHost(rawUrl: string): boolean {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase()
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]"
  } catch {
    return false
  }
}

export function resolveMcpServerConfig(serverName: string): ResolvedMcpServerConfig {
  const name = String(serverName || "").trim()
  if (!name) return { found: false, isRemote: false, error: "MCP server name is required" }
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  const cfgPath = join(cfgDir, "opencode.json")
  if (!existsSync(cfgPath)) {
    return { found: false, isRemote: false, error: `opencode.json not found at ${cfgPath}` }
  }
  try {
    const data = JSON.parse(readFileSync(cfgPath, "utf8")) as Record<string, unknown>
    const activeMap =
      data.mcp && typeof data.mcp === "object"
        ? (data.mcp as Record<string, unknown>)
        : {}
    const deferredMap =
      data.x_freecode_deferred_mcp && typeof data.x_freecode_deferred_mcp === "object"
        ? (data.x_freecode_deferred_mcp as Record<string, unknown>)
        : {}
    let source: "mcp" | "x_freecode_deferred_mcp" | undefined
    let raw: unknown
    if (activeMap[name] && typeof activeMap[name] === "object") {
      source = "mcp"
      raw = activeMap[name]
    } else if (deferredMap[name] && typeof deferredMap[name] === "object") {
      source = "x_freecode_deferred_mcp"
      raw = deferredMap[name]
    }
    if (!source || !raw || typeof raw !== "object") {
      return { found: false, isRemote: false, error: `MCP server "${name}" not found in opencode.json` }
    }
    const cfg = raw as Record<string, unknown>
    const hasHttpUrl = typeof cfg.url === "string" && /^https?:\/\//i.test(cfg.url)
    const isRemote = hasHttpUrl
      ? !isLoopbackHost(String(cfg.url))
      : cfg.type === "remote"
    return { found: true, source, cfg, isRemote }
  } catch (err) {
    return {
      found: false,
      isRemote: false,
      error: `Failed to parse opencode.json: ${(err as Error).message}`,
    }
  }
}

export function buildIndexedEntryFromTools(
  name: string,
  type: "remote" | "local",
  rawTools: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }>,
): IndexedServerEntry {
  const tools: IndexedToolEntry[] = rawTools
    .filter((t) => typeof t?.name === "string" && t.name.trim().length > 0)
    .map((t) => {
      const schema =
        t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object" }
      const summary = summarizeText(t.description)
      const estTokens = estimateToolTokens({ name: t.name, description: summary, inputSchema: schema })
      const schemaHash = createHash("sha1")
        .update(JSON.stringify({ n: t.name, s: schema }))
        .digest("hex")
        .slice(0, 12)
      return {
        name: String(t.name),
        summary,
        inputSchema: schema,
        schemaHash,
        estTokens,
      }
    })
  const estTotalTokens = tools.reduce((acc, t) => acc + t.estTokens, 0)
  return {
    name,
    type,
    toolCount: tools.length,
    estTotalTokens,
    updatedAt: Date.now(),
    tools,
  }
}

export async function refreshServerToolIndex(
  name: string,
  config: Record<string, unknown>,
): Promise<IndexedServerEntry> {
  const isRemote = config.type === "remote" || (typeof config.url === "string" && config.url.startsWith("http"))
  const rpc = await invokeMcpServerRpc(config, "tools/list", {})
  const result =
    rpc.result && typeof rpc.result === "object" ? (rpc.result as Record<string, unknown>) : {}
  const rawTools = Array.isArray(result.tools)
    ? (result.tools as Array<{
        name?: string
        description?: string
        inputSchema?: Record<string, unknown>
      }>)
    : []
  const entry = buildIndexedEntryFromTools(name, isRemote ? "remote" : "local", rawTools)
  const index = readToolIndex()
  index.servers[name] = entry
  writeToolIndex(index)
  return entry
}

export function searchDeferredTools(input: {
  query: string
  server?: string
  limit?: number
}): Array<{
  server: string
  tool: string
  summary: string
  inputSchema: Record<string, unknown>
  estTokens: number
  score: number
}> {
  const q = input.query.trim().toLowerCase()
  const terms = q.split(/\s+/).filter(Boolean)
  const limit = Math.min(25, Math.max(1, Number(input.limit || 8)))
  const index = readToolIndex()
  const scored: Array<{
    server: string
    tool: string
    summary: string
    inputSchema: Record<string, unknown>
    estTokens: number
    score: number
  }> = []

  for (const [srvName, srv] of Object.entries(index.servers)) {
    if (input.server && srvName.toLowerCase() !== input.server.trim().toLowerCase()) continue
    for (const t of srv.tools) {
      if (terms.length === 0) {
        scored.push({
          server: srvName,
          tool: t.name,
          summary: t.summary,
          inputSchema: t.inputSchema,
          estTokens: t.estTokens,
          score: 1,
        })
        continue
      }
      const hay = `${srvName} ${t.name} ${t.summary}`.toLowerCase()
      let score = 0
      for (const term of terms) {
        if (t.name.toLowerCase() === term) score += 10
        else if (t.name.toLowerCase().includes(term)) score += 5
        if (srvName.toLowerCase().includes(term)) score += 3
        if (hay.includes(term)) score += 1
      }
      if (score > 0) {
        scored.push({
          server: srvName,
          tool: t.name,
          summary: t.summary,
          inputSchema: t.inputSchema,
          estTokens: t.estTokens,
          score,
        })
      }
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit)
}

export function getDeferredStatus(cfgData: Record<string, unknown>): DeferredStatusPayload {
  const mcpBlock =
    cfgData.mcp && typeof cfgData.mcp === "object" ? (cfgData.mcp as Record<string, unknown>) : {}
  const eagerMap =
    mcpBlock.servers && typeof mcpBlock.servers === "object"
      ? (mcpBlock.servers as Record<string, unknown>)
      : {}
  const deferredMap =
    cfgData.x_freecode_deferred_mcp && typeof cfgData.x_freecode_deferred_mcp === "object"
      ? (cfgData.x_freecode_deferred_mcp as Record<string, Record<string, unknown>>)
      : {}

  const index = readToolIndex()
  const deferredServers = Object.keys(deferredMap).map((name) => {
    const idxEntry = index.servers[name]
    const rawCfg = deferredMap[name] || {}
    const isRemote =
      rawCfg.type === "remote" || (typeof rawCfg.url === "string" && rawCfg.url.startsWith("http"))
    return {
      name,
      type: (idxEntry?.type ?? (isRemote ? "remote" : "local")) as "remote" | "local",
      toolCount: idxEntry?.toolCount ?? 0,
      estTotalTokens: idxEntry?.estTotalTokens ?? 0,
      updatedAt: idxEntry?.updatedAt ?? 0,
    }
  })

  const totalDeferredTokens = deferredServers.reduce((acc, s) => acc + s.estTotalTokens, 0)
  const loadedTools = Array.from(loadedToolMap.values())
  const loadedTokens = loadedTools.reduce((acc, t) => acc + t.estTokens, 0)
  // Account for tiny ~80-token tool_search catalog overhead
  const savedTokensEst = Math.max(0, totalDeferredTokens - loadedTokens - (deferredServers.length > 0 ? 80 : 0))

  return {
    deferredServers,
    eagerServers: Object.keys(eagerMap).filter((n) => n !== CORE_MCP_SERVER_NAME),
    indexedToolCount: deferredServers.reduce((acc, s) => acc + s.toolCount, 0),
    loadedTools,
    savedTokensEst,
  }
}

export function clearLoadedDeferredTools(): number {
  const count = loadedToolMap.size
  loadedToolMap.clear()
  return count
}

export function recordLoadedTools(
  matches: Array<{ server: string; tool: string; summary: string; estTokens: number }>,
): void {
  for (const m of matches) {
    loadedToolMap.set(`${m.server}:${m.tool}`, {
      server: m.server,
      tool: m.tool,
      summary: m.summary,
      estTokens: m.estTokens,
    })
  }
}

export function registerToolSearchMcpTools(deps: {
  readConfig: () => { path: string; data: Record<string, unknown> }
  persistStats: (dbPath: string, status: DeferredStatusPayload) => Promise<void>
}): void {
  registerCoreMcpTool(
    {
      name: "tool_search",
      description:
        "Search deferred MCP servers (not eagerly loaded in prompt) by keyword to retrieve exact tool schemas on demand and save tokens.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords describing the tool needed" },
          server: { type: "string", description: "Optional deferred MCP server name" },
          limit: { type: "number", description: "Maximum results (default 8, max 25)" },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const query = String(args.query || "")
      const server = typeof args.server === "string" ? args.server : undefined
      const limit = typeof args.limit === "number" ? args.limit : 8
      const matches = searchDeferredTools({ query, server, limit })
      recordLoadedTools(matches)
      const { data } = deps.readConfig()
      const status = getDeferredStatus(data)
      await deps.persistStats(ctx.dbPath, status).catch(() => {})
      ctx.emitEvent("freecode.tool_search.updated", {
        ...status,
        lastQuery: query,
        matchCount: matches.length,
      })
      return {
        matches,
        savedTokensEst: status.savedTokensEst,
        note: "Invoke matched tools using call_deferred_tool({ server, tool, arguments }).",
      }
    },
  )

  registerCoreMcpTool(
    {
      name: "call_deferred_tool",
      description: "Execute a tool belonging to a deferred MCP server discovered via tool_search.",
      inputSchema: {
        type: "object",
        properties: {
          server: { type: "string", description: "Deferred MCP server name" },
          tool: { type: "string", description: "Exact tool name" },
          arguments: { type: "object", description: "JSON arguments for the target tool" },
        },
        required: ["server", "tool"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const serverName = String(args.server || "").trim()
      const toolName = String(args.tool || "").trim()
      const toolArgs =
        args.arguments && typeof args.arguments === "object"
          ? (args.arguments as Record<string, unknown>)
          : {}
      if (!serverName || !toolName) {
        throw new Error("Both server and tool are required")
      }
      const { data } = deps.readConfig()
      const deferredMap =
        data.x_freecode_deferred_mcp && typeof data.x_freecode_deferred_mcp === "object"
          ? (data.x_freecode_deferred_mcp as Record<string, Record<string, unknown>>)
          : {}
      const cfg = deferredMap[serverName]
      if (!cfg) {
        throw new Error(`Deferred MCP server "${serverName}" not found`)
      }
      const rpc = await invokeMcpServerRpc(cfg, "tools/call", {
        name: toolName,
        arguments: toolArgs,
      })
      if (rpc.error) {
        throw new Error(JSON.stringify(rpc.error))
      }
      return rpc.result ?? rpc
    },
  )
}
