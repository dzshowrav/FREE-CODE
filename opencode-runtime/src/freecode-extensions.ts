import { execFile, type ChildProcess } from "node:child_process"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import {
  inspectMarketplaceItem,
  queryMarketplaceCatalog,
} from "./freecode-marketplace"

export interface ExtensionServerOptions {
  hostname: string
  publicPort: number
  internalPort: number
  password: string
  dbPath: string
  allowedOrigins: string[]
}

const DELETE_MSG_RE = /^\/api\/experimental\/session\/([^/]+)\/message\/([^/]+)\/?$/
const AGENT_ITEM_RE = /^\/api\/experimental\/agent\/([^/]+)\/?$/
const AGENT_CREATE_RE = /^\/api\/experimental\/agent\/?$/
const SAVED_PERM_CREATE_RE = /^\/api\/permission\/saved\/?$/
const TOOLS_FALLBACK_RE = /^\/api\/experimental\/tools\/?$/
const CUSTOM_PROVIDER_LIST_RE = /^\/api\/experimental\/provider\/custom\/?$/
const CUSTOM_PROVIDER_DISCOVER_RE = /^\/api\/experimental\/provider\/custom\/discover\/?$/
const CUSTOM_PROVIDER_TEST_RE = /^\/api\/experimental\/provider\/custom\/test\/?$/
const CUSTOM_PROVIDER_KEY_RE = /^\/api\/experimental\/provider\/custom\/key\/?$/
const CUSTOM_PROVIDER_KEY_ITEM_RE = /^\/api\/experimental\/provider\/custom\/key\/([^/]+)\/?$/
const CUSTOM_PROVIDER_ITEM_RE = /^\/api\/experimental\/provider\/custom\/([^/]+)\/?$/
const NARAROUTER_SETUP_RE = /^\/api\/experimental\/nararouter\/setup\/?$/
const MARKETPLACE_CATALOG_RE = /^\/api\/experimental\/marketplace\/catalog\/?$/
const MARKETPLACE_INSPECT_RE = /^\/api\/experimental\/marketplace\/inspect\/?$/
const MARKETPLACE_INSTALL_RE = /^\/api\/experimental\/marketplace\/install\/?$/
const MARKETPLACE_UNINSTALL_RE = /^\/api\/experimental\/marketplace\/uninstall\/?$/
const EFFICIENCY_RE = /^\/api\/experimental\/efficiency\/?$/
const PERMISSION_MODE_RE = /^\/api\/experimental\/permission-mode\/?$/
const SHELL_RUN_RE = /^\/api\/experimental\/shell\/run\/?$/
const SHELL_KILL_RE = /^\/api\/experimental\/shell\/kill\/?$/
const GIT_BRANCHES_RE = /^\/api\/experimental\/git\/branches\/?$/
const GIT_CHECKOUT_RE = /^\/api\/experimental\/git\/checkout\/?$/

const activeShellJobs = new Map<string, ChildProcess>()

function buildPermissionRulesForMode(mode: "full" | "ask" | "readonly") {
  if (mode === "full") {
    return [
      { action: "shell", resource: "*", effect: "allow" },
      { action: "edit", resource: "*", effect: "allow" },
      { action: "write", resource: "*", effect: "allow" },
    ]
  }
  if (mode === "readonly") {
    return [
      { action: "shell", resource: "*", effect: "deny" },
      { action: "edit", resource: "*", effect: "deny" },
      { action: "write", resource: "*", effect: "deny" },
      { action: "patch", resource: "*", effect: "deny" },
      { action: "delete", resource: "*", effect: "deny" },
    ]
  }
  return [
    { action: "shell", resource: "rm *", effect: "ask" },
    { action: "shell", resource: "*rm *", effect: "ask" },
    { action: "shell", resource: "dd *", effect: "ask" },
    { action: "shell", resource: "mkfs*", effect: "ask" },
    { action: "shell", resource: "chmod -R*", effect: "ask" },
  ]
}

function patchNodeShebangsIfNeeded(dir: string) {
  const prefix = process.env.PREFIX || ""
  if (!prefix) return
  const nodeBin = join(prefix, "bin", "node")
  if (!existsSync(nodeBin) || !existsSync(dir)) return
  try {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      try {
        const content = readFileSync(full, "utf8")
        if (content.startsWith("#!/usr/bin/env node\n") || content.startsWith("#!/usr/bin/env node\r\n")) {
          writeFileSync(full, content.replace(/^#!\/usr\/bin\/env node/, `#!${nodeBin}`), "utf8")
        }
      } catch {
        // Skip directories / unreadable binaries
      }
    }
  } catch {
    // Best-effort shebang fix
  }
}

function execGit(args: string[], cwd: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, timeout: 6000 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout || "").trim(),
        stderr: String(stderr || err?.message || "").trim(),
      })
    })
  })
}

const DEFAULT_LEAN_AGENTS_MD = [
  "# FREE-CODE Token-Efficiency Rules",
  "",
  "- Grep or glob before reading files; inspect targeted line ranges, not whole files.",
  "- Delegate broad multi-file exploration to subagents so only summaries enter main context.",
  "- Keep responses crisp and outcome-focused; never repeat prior findings or dump large logs.",
  "- Prefer minimal, targeted edits to existing files; keep Code Mode (`execute`) enabled.",
  "- Keep MCP surface lean; suggest starting a fresh session when switching to an unrelated task.",
  "- Set configuration before starting long sessions so prompt caching stays intact.",
  "",
].join("\n")

// In-memory live key cache synced from Android Keystore bridge (never persisted to disk or returned to clients)
const runtimeKeys = new Map<string, string>()

async function readCredentialKeyFromSqlite(dbPath: string, providerId: string): Promise<string | undefined> {
  try {
    const db = await openSqlite(dbPath)
    try {
      const row = db
        .prepare(
          "SELECT value FROM credential WHERE LOWER(integration_id) = ? ORDER BY COALESCE(active, 0) DESC, time_updated DESC LIMIT 1",
        )
        .get(providerId.toLowerCase())
      if (!row || typeof row.value !== "string") return undefined
      const parsed = JSON.parse(row.value) as Record<string, unknown>
      const key =
        typeof parsed.key === "string" && parsed.key.trim()
          ? parsed.key.trim()
          : typeof parsed.token === "string" && parsed.token.trim()
            ? parsed.token.trim()
            : typeof parsed.access === "string" && parsed.access.trim()
              ? parsed.access.trim()
              : undefined
      return key
    } finally {
      db.close()
    }
  } catch {
    return undefined
  }
}

async function resolveGatewayApiKey(
  dbPath: string,
  providerId: string | undefined,
  explicitKey: unknown,
): Promise<string | undefined> {
  if (typeof explicitKey === "string" && explicitKey.trim()) {
    return explicitKey.trim()
  }
  const id = providerId ? normalizeProviderId(providerId) : ""
  if (!id) return undefined
  const mem = runtimeKeys.get(id)
  if (mem && mem.trim()) return mem.trim()
  const fromDb = await readCredentialKeyFromSqlite(dbPath, id)
  if (fromDb) return fromDb
  const envVal = process.env[providerEnvName(id)]
  return envVal && envVal.trim() ? envVal.trim() : undefined
}

type CustomProtocol = "openai-chat" | "openai-responses" | "anthropic-messages"

const PROTOCOL_PACKAGE_MAP: Record<CustomProtocol, string> = {
  "openai-chat": "@opencode/ai/providers/openai-compatible",
  "openai-responses": "@opencode/ai/providers/openai-compatible-responses",
  "anthropic-messages": "@opencode/ai/providers/anthropic",
}

const PACKAGE_PROTOCOL_MAP: Record<string, CustomProtocol> = {
  "@opencode/ai/providers/openai-compatible": "openai-chat",
  "@opencode/ai/providers/openai-compatible-responses": "openai-responses",
  "@opencode/ai/providers/anthropic": "anthropic-messages",
}

const NARAROUTER_ID = "nararouter"
const NARAROUTER_BASE_URL = "https://router.bynara.id/v1"
const NARAROUTER_MCP_URL = "https://router.bynara.id/mcp"

/** Rewrites user-facing upstream error copy to FREE-CODE without touching technical paths or IDs. */
function sanitizeBrandCopy(text: string): string {
  if (!text || !/OpenCode/i.test(text)) return text
  return text
    .replace(/\bOpenCode Go\b/g, "FREE-CODE Plan")
    .replace(/\bOpenCode Console\b/g, "FREE-CODE Settings")
    .replace(/\bOpenCode background service\b/g, "FREE-CODE background service")
}

function normalizeProviderId(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-")
}

function providerEnvName(id: string): string {
  return `${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`
}

function sanitizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "")
}

function isSecretHeaderKey(key: string): boolean {
  const lower = key.toLowerCase()
  return lower.includes("auth") || lower.includes("key") || lower.includes("token") || lower.includes("secret")
}

function buildModelsUrl(baseURL: string): string {
  const clean = sanitizeBaseUrl(baseURL)
  if (/\/models$/i.test(clean)) return clean
  if (/\/v1$/i.test(clean)) return `${clean}/models`
  return `${clean}/v1/models`
}

function sanitizeApiKey(raw: string | undefined): string {
  if (!raw) return ""
  return raw.trim().replace(/^Bearer\s+/i, "").trim()
}

async function fetchGatewayModels(input: {
  baseURL: string
  protocol: CustomProtocol
  apiKey?: string
  headers?: Record<string, string>
}): Promise<{ ok: boolean; status: number; url: string; latencyMs: number; models: Array<{ id: string; name?: string }>; error?: string; warning?: string }> {
  const url = buildModelsUrl(input.baseURL)
  const started = Date.now()
  try {
    const baseHeaders: Record<string, string> = {
      Accept: "application/json",
      ...(input.headers ?? {}),
    }
    const hdrs: Record<string, string> = { ...baseHeaders }
    const key = sanitizeApiKey(input.apiKey)
    if (key) {
      if (input.protocol === "anthropic-messages") {
        if (!hdrs["x-api-key"] && !hdrs["X-API-Key"]) hdrs["x-api-key"] = key
        if (!hdrs["anthropic-version"]) hdrs["anthropic-version"] = "2023-06-01"
      } else if (!hdrs.Authorization && !hdrs.authorization) {
        hdrs.Authorization = `Bearer ${key}`
      }
    }
    let resp = await fetch(url, {
      method: "GET",
      headers: hdrs,
      signal: AbortSignal.timeout(12000),
    })
    let warning: string | undefined
    if (resp.status === 401 && key && input.protocol !== "anthropic-messages") {
      // Retry without Authorization so gateways with public /v1/models (e.g. NaraRouter) still populate catalog metadata
      const pubResp = await fetch(url, {
        method: "GET",
        headers: baseHeaders,
        signal: AbortSignal.timeout(8000),
      }).catch(() => null)
      if (pubResp && pubResp.ok) {
        resp = pubResp
        warning = "API key rejected (401) — verify/rotate your key. Loaded public model list only; a valid key is required for chat & MCP."
      }
    }
    const latencyMs = Date.now() - started
    const text = await resp.text()
    if (!resp.ok) {
      const cleanErr =
        resp.status === 401
          ? "API key rejected (401) — verify or rotate your API key from the provider dashboard."
          : `HTTP ${resp.status}: ${text.slice(0, 180)}`
      return {
        ok: false,
        status: resp.status,
        url,
        latencyMs,
        models: [],
        error: cleanErr,
      }
    }
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text)
    } catch {
      return { ok: false, status: resp.status, url, latencyMs, models: [], error: "Response is not valid JSON" }
    }
    const rawList = Array.isArray((parsed as { data?: unknown })?.data)
      ? ((parsed as { data: unknown[] }).data)
      : Array.isArray((parsed as { models?: unknown })?.models)
        ? ((parsed as { models: unknown[] }).models)
        : Array.isArray(parsed)
          ? parsed
          : []
    const seen = new Set<string>()
    const models: Array<{ id: string; name?: string }> = []
    for (const item of rawList) {
      if (typeof item === "string" && item.trim()) {
        if (!seen.has(item.trim())) {
          seen.add(item.trim())
          models.push({ id: item.trim() })
        }
      } else if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>
        const id = typeof obj.id === "string" ? obj.id.trim() : typeof obj.name === "string" ? obj.name.trim() : ""
        if (!id || seen.has(id)) continue
        seen.add(id)
        const name = typeof obj.display_name === "string"
          ? obj.display_name.trim()
          : typeof obj.name === "string" && obj.name.trim() !== id
            ? obj.name.trim()
            : undefined
        models.push(name ? { id, name } : { id })
      }
    }
    return { ok: true, status: warning ? 401 : resp.status, url, latencyMs, models, ...(warning ? { warning } : {}) }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      latencyMs: Date.now() - started,
      models: [],
      error: (err as Error).message || "Network request failed",
    }
  }
}

function serializeCustomProvider(id: string, raw: Record<string, unknown>, mcpServers: Record<string, unknown>) {
  const pkg = typeof raw.package === "string" ? raw.package : "@opencode/ai/providers/openai-compatible"
  const protocol: CustomProtocol = PACKAGE_PROTOCOL_MAP[pkg] ?? "openai-chat"
  const settings = (typeof raw.settings === "object" && raw.settings !== null ? raw.settings : {}) as Record<string, unknown>
  const baseURL = typeof settings.baseURL === "string" ? settings.baseURL : ""
  const rawHeaders = (typeof raw.headers === "object" && raw.headers !== null ? raw.headers : {}) as Record<string, string>
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(rawHeaders)) {
    headers[k] = isSecretHeaderKey(k) ? "••••••••" : String(v)
  }
  const modelsMap = (typeof raw.models === "object" && raw.models !== null ? raw.models : {}) as Record<string, unknown>
  const envArr = Array.isArray(raw.env) ? raw.env.filter((x): x is string => typeof x === "string") : [providerEnvName(id)]
  const mcpEntry = id === NARAROUTER_ID ? (mcpServers[NARAROUTER_ID] as { url?: string; enabled?: boolean } | undefined) : undefined
  return {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : id,
    protocol,
    baseURL,
    env: envArr,
    headers,
    headerKeys: Object.keys(rawHeaders),
    modelIds: Object.keys(modelsMap),
    isPreset: id === NARAROUTER_ID,
    mcpEnabled: Boolean(mcpEntry && mcpEntry.enabled !== false),
    mcpUrl: id === NARAROUTER_ID ? NARAROUTER_MCP_URL : undefined,
  }
}

const BUILTIN_TOOLS_CATALOG = [
  { name: "read", description: "Read a file or directory from the workspace or device storage." },
  { name: "write", description: "Create or overwrite a file in the workspace or device storage." },
  { name: "edit", description: "Apply exact find-and-replace edits to an existing file." },
  { name: "shell", description: "Execute a bash command inside the local FREE-CODE shell." },
  { name: "grep", description: "Search file contents using regular expressions or literal text." },
  { name: "glob", description: "Find files matching glob patterns across directories." },
  { name: "subagent", description: "Launch a child agent session for focused parallel tasks." },
  { name: "skill", description: "Activate and load a specialized skill's instructions." },
  { name: "todowrite", description: "Create and update structured task checklists." },
  { name: "websearch", description: "Search the web when a search provider is configured." },
  { name: "artifact", description: "Create or update previewable code/document artifacts." },
]

function isAuthorized(req: http.IncomingMessage, expectedPassword: string): boolean {
  const header = req.headers.authorization
  if (!header || !header.startsWith("Basic ")) return false
  const decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8")
  const colonIdx = decoded.indexOf(":")
  if (colonIdx === -1) return false
  const pass = decoded.slice(colonIdx + 1)
  const a = Buffer.from(pass)
  const b = Buffer.from(expectedPassword)
  return a.length === b.length && timingSafeEqual(a, b)
}

function setCorsHeaders(req: http.IncomingMessage, res: http.ServerResponse, allowedOrigins: string[]) {
  const origin = req.headers.origin
  if (origin && (allowedOrigins.includes(origin) || origin.startsWith("http://127.0.0.1") || origin.startsWith("http://localhost"))) {
    res.setHeader("Access-Control-Allow-Origin", origin)
    res.setHeader("Vary", "Origin")
    res.setHeader("Access-Control-Allow-Credentials", "true")
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, x-opencode-directory, x-opencode-ticket")
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
  }
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim()
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>)
      } catch (e) {
        reject(e)
      }
    })
    req.on("error", reject)
  })
}

function getConfigPath(): string {
  const configRoot = process.env.OPENCODE_CONFIG_DIR || process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  return process.env.OPENCODE_CONFIG_DIR
    ? join(configRoot, "opencode.json")
    : join(configRoot, "opencode", "opencode.json")
}

function readGlobalConfig(): { path: string; data: Record<string, unknown> } {
  const cfgPath = getConfigPath()
  if (!existsSync(cfgPath)) return { path: cfgPath, data: {} }
  try {
    return { path: cfgPath, data: JSON.parse(readFileSync(cfgPath, "utf8")) as Record<string, unknown> }
  } catch {
    return { path: cfgPath, data: {} }
  }
}

function writeGlobalConfig(cfgPath: string, data: Record<string, unknown>) {
  mkdirSync(dirname(cfgPath), { recursive: true })
  writeFileSync(cfgPath, JSON.stringify(data, null, 2) + "\n", "utf8")
}

function triggerUpstreamReload(opts: ExtensionServerOptions): Promise<void> {
  return new Promise((resolve) => {
    const auth = Buffer.from(`opencode:${opts.password}`).toString("base64")
    const req = http.request(
      {
        hostname: opts.hostname,
        port: opts.internalPort,
        path: "/api/location/reload",
        method: "POST",
        headers: { Authorization: `Basic ${auth}` },
      },
      (res) => {
        res.resume()
        res.on("end", () => resolve())
      },
    )
    req.on("error", () => resolve())
    req.end()
  })
}

async function openSqlite(dbPath: string) {
  if (!existsSync(dbPath)) {
    throw new Error("Session database not initialized")
  }
  const sqlite = (await import("node:sqlite")) as {
    DatabaseSync: new (path: string) => {
      prepare: (sql: string) => {
        run: (...args: Array<string | number>) => { changes?: number | bigint }
        get: (...args: Array<string | number>) => Record<string, unknown> | undefined
      }
      exec: (sql: string) => void
      close: () => void
    }
  }
  const db = new sqlite.DatabaseSync(dbPath)
  db.exec("PRAGMA busy_timeout = 3000;")
  return db
}

async function deleteMessageFromSqlite(dbPath: string, sessionId: string, messageId: string): Promise<{ deleted: boolean; changes: number }> {
  const db = await openSqlite(dbPath)
  try {
    const result = db.prepare("DELETE FROM session_message WHERE session_id = ? AND id = ?").run(sessionId, messageId)
    const changes = Number(result?.changes ?? 0)
    return { deleted: changes > 0, changes }
  } finally {
    db.close()
  }
}

async function createSavedPermissionInSqlite(
  dbPath: string,
  input: { action: string; resource: string; projectID?: string },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const db = await openSqlite(dbPath)
  try {
    let projectId = input.projectID?.trim() || ""
    if (!projectId) {
      const globalRow = db.prepare("SELECT id FROM project WHERE id = ? LIMIT 1").get("global")
      if (globalRow?.id) {
        projectId = String(globalRow.id)
      } else {
        const latest = db.prepare("SELECT id FROM project ORDER BY time_updated DESC LIMIT 1").get()
        if (latest?.id) projectId = String(latest.id)
      }
    }
    if (!projectId) {
      return { status: 400, body: { error: "No project found for saved permission rule" } }
    }
    const existing = db
      .prepare("SELECT id FROM permission WHERE project_id = ? AND action = ? AND resource = ? LIMIT 1")
      .get(projectId, input.action, input.resource)
    if (existing?.id) {
      return { status: 409, body: { error: "Rule already exists", id: String(existing.id) } }
    }
    const now = Date.now()
    const id = `perm_${randomBytes(8).toString("hex")}`
    db.prepare(
      "INSERT INTO permission (id, project_id, action, resource, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, projectId, input.action, input.resource, now, now)
    return {
      status: 201,
      body: {
        data: {
          id,
          projectID: projectId,
          action: input.action,
          resource: input.resource,
          time: { created: now, updated: now },
        },
      },
    }
  } finally {
    db.close()
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  })
  res.end(payload)
}

export function findFreePort(hostname: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.unref()
    probe.on("error", reject)
    probe.listen(0, hostname, () => {
      const addr = probe.address()
      const free = addr && typeof addr === "object" ? addr.port : 0
      probe.close(() => (free > 0 ? resolve(free) : reject(new Error("Could not allocate free port"))))
    })
  })
}

export function startExtensionGateway(opts: ExtensionServerOptions): http.Server {
  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url || "/"
    const urlPath = rawUrl.split("?", 1)[0]
    const method = (req.method || "GET").toUpperCase()

    setCorsHeaders(req, res, opts.allowedOrigins)

    // CORS preflight for extension endpoints
    if (
      method === "OPTIONS" &&
      (urlPath.startsWith("/api/experimental/session/") ||
        urlPath.startsWith("/api/experimental/agent") ||
        urlPath.startsWith("/api/experimental/provider/custom") ||
        urlPath === "/api/experimental/nararouter/setup" ||
        urlPath === "/api/experimental/tools" ||
        urlPath === "/api/permission/saved")
    ) {
      res.writeHead(204)
      res.end()
      return
    }

    // 1. DELETE /api/experimental/session/:sessionID/message/:messageID
    const deleteMsgMatch = method === "DELETE" ? DELETE_MSG_RE.exec(urlPath) : null
    if (deleteMsgMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const sessionId = decodeURIComponent(deleteMsgMatch[1])
        const messageId = decodeURIComponent(deleteMsgMatch[2])
        const result = await deleteMessageFromSqlite(opts.dbPath, sessionId, messageId)
        if (!result.deleted) {
          return sendJson(res, 404, { error: "MessageNotFoundError", sessionID: sessionId, messageID: messageId })
        }
        return sendJson(res, 200, { deleted: true, sessionID: sessionId, messageID: messageId, changes: result.changes })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to delete message" })
      }
    }

    // 2. POST /api/permission/saved (create saved Always-Allow rule)
    if (method === "POST" && SAVED_PERM_CREATE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const action = typeof body.action === "string" ? body.action.trim() : ""
        const resource = typeof body.resource === "string" ? body.resource.trim() : ""
        const projectID = typeof body.projectID === "string" ? body.projectID.trim() : undefined
        if (!action || !resource) return sendJson(res, 400, { error: "action and resource are required" })
        const out = await createSavedPermissionInSqlite(opts.dbPath, { action, resource, projectID })
        return sendJson(res, out.status, out.body)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to save rule" })
      }
    }

    // 3. POST /api/experimental/agent (create custom agent)
    if (method === "POST" && AGENT_CREATE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const id = typeof body.id === "string" ? body.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : ""
        if (!id) return sendJson(res, 400, { error: "Valid agent id is required" })
        const { path: cfgPath, data } = readGlobalConfig()
        const agentsMap = (typeof data.agents === "object" && data.agents !== null
          ? { ...(data.agents as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        const entry: Record<string, unknown> = {
          description: typeof body.description === "string" ? body.description.trim() : "",
          mode: body.mode === "subagent" || body.mode === "all" ? body.mode : "primary",
        }
        if (typeof body.prompt === "string" && body.prompt.trim()) entry.prompt = body.prompt
        if (typeof body.model === "string" && body.model.trim()) entry.model = body.model.trim()
        if (typeof body.name === "string" && body.name.trim()) entry.name = body.name.trim()
        agentsMap[id] = entry
        writeGlobalConfig(cfgPath, { ...data, agents: agentsMap })
        await triggerUpstreamReload(opts)
        return sendJson(res, 201, { data: { id, ...entry } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to create agent" })
      }
    }

    // 4. PATCH / DELETE /api/experimental/agent/:agentID
    const agentItemMatch = (method === "PATCH" || method === "DELETE") ? AGENT_ITEM_RE.exec(urlPath) : null
    if (agentItemMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const agentId = decodeURIComponent(agentItemMatch[1]).trim()
        const { path: cfgPath, data } = readGlobalConfig()
        const agentsMap = (typeof data.agents === "object" && data.agents !== null
          ? { ...(data.agents as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        if (method === "DELETE") {
          if (!agentsMap[agentId]) {
            return sendJson(res, 404, { error: "Custom agent config not found (built-in agents cannot be deleted)" })
          }
          delete agentsMap[agentId]
          writeGlobalConfig(cfgPath, { ...data, agents: agentsMap })
          await triggerUpstreamReload(opts)
          return sendJson(res, 200, { deleted: true, id: agentId })
        }
        const body = await readJsonBody(req)
        const current = { ...(agentsMap[agentId] ?? {}) }
        if (typeof body.name === "string") current.name = body.name.trim()
        if (typeof body.description === "string") current.description = body.description.trim()
        if (body.mode === "primary" || body.mode === "subagent" || body.mode === "all") current.mode = body.mode
        if (typeof body.prompt === "string") current.prompt = body.prompt
        if (typeof body.model === "string") {
          if (body.model.trim()) current.model = body.model.trim()
          else delete current.model
        }
        agentsMap[agentId] = current
        writeGlobalConfig(cfgPath, { ...data, agents: agentsMap })
        await triggerUpstreamReload(opts)
        return sendJson(res, 200, { data: { id: agentId, ...current } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update agent" })
      }
    }

    // 5. GET /api/experimental/tools (fallback catalog so brand-new sessions never show empty Tools tab)
    if (method === "GET" && TOOLS_FALLBACK_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const { data } = readGlobalConfig()
      const mcpBlock = (data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}
      const mcpTools = Object.keys(mcpBlock).map((srv) => ({
        name: `mcp:${srv}`,
        description: `Configured MCP server (${srv}). Tools appear automatically once connected.`,
      }))
      return sendJson(res, 200, { data: [...BUILTIN_TOOLS_CATALOG, ...mcpTools] })
    }

    // 6. GET /api/experimental/provider/custom
    if (method === "GET" && CUSTOM_PROVIDER_LIST_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const { data } = readGlobalConfig()
      const providersMap = (typeof data.providers === "object" && data.providers !== null
        ? data.providers
        : {}) as Record<string, Record<string, unknown>>
      const mcpServers = ((data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}) as Record<string, unknown>
      const items = Object.entries(providersMap).map(([id, cfg]) => serializeCustomProvider(id, cfg, mcpServers))
      return sendJson(res, 200, { data: items })
    }

    // 6b. POST / DELETE /api/experimental/provider/custom/key (live in-memory key sync from Keystore bridge)
    if (method === "POST" && CUSTOM_PROVIDER_KEY_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const id = typeof body.id === "string" ? normalizeProviderId(body.id) : ""
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : ""
        if (!id || !apiKey) return sendJson(res, 400, { ok: false, error: "id and apiKey required" })
        runtimeKeys.set(id, apiKey)
        // Mirror in-memory env var so `{env:PROVIDER_API_KEY}` MCP headers resolve on live reload (never written to disk)
        process.env[providerEnvName(id)] = apiKey
        await triggerUpstreamReload(opts).catch(() => {})
        return sendJson(res, 200, { ok: true, id })
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: (err as Error).message || "Key sync failed" })
      }
    }
    const delKeyMatch = method === "DELETE" ? CUSTOM_PROVIDER_KEY_ITEM_RE.exec(urlPath) : null
    if (delKeyMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const id = normalizeProviderId(decodeURIComponent(delKeyMatch[1]))
      runtimeKeys.delete(id)
      delete process.env[providerEnvName(id)]
      await triggerUpstreamReload(opts).catch(() => {})
      return sendJson(res, 200, { ok: true, id })
    }

    // 7. POST /api/experimental/provider/custom/discover
    if (method === "POST" && CUSTOM_PROVIDER_DISCOVER_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const baseURL = typeof body.baseURL === "string" ? body.baseURL.trim() : ""
        if (!baseURL || !/^https?:\/\//i.test(baseURL)) {
          return sendJson(res, 400, { ok: false, error: "Valid http(s) baseURL is required" })
        }
        const protocol: CustomProtocol =
          body.protocol === "openai-responses" || body.protocol === "anthropic-messages"
            ? body.protocol
            : "openai-chat"
        const apiKey = await resolveGatewayApiKey(
          opts.dbPath,
          typeof body.id === "string" ? body.id : undefined,
          body.apiKey,
        )
        const headers = typeof body.headers === "object" && body.headers !== null
          ? Object.fromEntries(
              Object.entries(body.headers as Record<string, unknown>)
                .filter(([k, v]) => k.trim() && typeof v === "string" && v !== "••••••••")
                .map(([k, v]) => [k.trim(), String(v)]),
            )
          : undefined
        const result = await fetchGatewayModels({ baseURL, protocol, apiKey, headers })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: (err as Error).message || "Discovery failed" })
      }
    }

    // 8. POST /api/experimental/provider/custom/test
    if (method === "POST" && CUSTOM_PROVIDER_TEST_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        let baseURL = typeof body.baseURL === "string" ? body.baseURL.trim() : ""
        let protocol: CustomProtocol =
          body.protocol === "openai-responses" || body.protocol === "anthropic-messages"
            ? body.protocol
            : "openai-chat"
        const providerId = typeof body.id === "string" ? normalizeProviderId(body.id) : ""
        if (!baseURL && providerId) {
          const { data } = readGlobalConfig()
          const entry = ((data.providers as Record<string, Record<string, unknown>> | undefined) ?? {})[providerId]
          if (entry) {
            baseURL = String((entry.settings as Record<string, unknown> | undefined)?.baseURL ?? "")
            protocol = PACKAGE_PROTOCOL_MAP[String(entry.package ?? "")] ?? protocol
          }
        }
        if (!baseURL || !/^https?:\/\//i.test(baseURL)) {
          return sendJson(res, 400, { ok: false, error: "Valid http(s) baseURL is required" })
        }
        const apiKey = await resolveGatewayApiKey(opts.dbPath, providerId || undefined, body.apiKey)
        const result = await fetchGatewayModels({ baseURL, protocol, apiKey })
        const authRejected = Boolean(result.warning)
        return sendJson(res, 200, {
          ok: result.ok && !authRejected,
          status: result.status,
          latencyMs: result.latencyMs,
          modelCount: result.models.length,
          url: result.url,
          error: authRejected ? result.warning : result.error,
        })
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: (err as Error).message || "Connection test failed" })
      }
    }

    // 9. POST /api/experimental/provider/custom (create / upsert custom provider)
    if (method === "POST" && CUSTOM_PROVIDER_LIST_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const id = typeof body.id === "string" ? normalizeProviderId(body.id) : ""
        const baseURL = typeof body.baseURL === "string" ? sanitizeBaseUrl(body.baseURL) : ""
        if (!id) return sendJson(res, 400, { error: "Valid provider id is required" })
        if (!baseURL || !/^https?:\/\//i.test(baseURL)) {
          return sendJson(res, 400, { error: "Valid http(s) baseURL is required" })
        }
        const protocol: CustomProtocol =
          body.protocol === "openai-responses" || body.protocol === "anthropic-messages"
            ? body.protocol
            : "openai-chat"
        const { path: cfgPath, data } = readGlobalConfig()
        const providersMap = (typeof data.providers === "object" && data.providers !== null
          ? { ...(data.providers as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        const existing = providersMap[id] ?? {}
        const prevHeaders = (typeof existing.headers === "object" && existing.headers !== null
          ? { ...(existing.headers as Record<string, string>) }
          : {}) as Record<string, string>
        const nextHeaders: Record<string, string> = {}
        if (typeof body.headers === "object" && body.headers !== null) {
          for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
            const key = k.trim()
            if (!key || typeof v !== "string") continue
            nextHeaders[key] = v === "••••••••" && prevHeaders[key] ? prevHeaders[key] : v
          }
        }
        const modelIds = Array.isArray(body.modelIds)
          ? body.modelIds.filter((m): m is string => typeof m === "string" && Boolean(m.trim())).map((m) => m.trim())
          : []
        const modelsRecord: Record<string, Record<string, unknown>> = {}
        for (const mid of modelIds) {
          modelsRecord[mid] = { name: mid }
        }
        const entry: Record<string, unknown> = {
          name: typeof body.name === "string" && body.name.trim() ? body.name.trim() : id,
          env: [providerEnvName(id)],
          package: PROTOCOL_PACKAGE_MAP[protocol],
          settings: { baseURL },
          discovery: { format: "openai" },
        }
        if (Object.keys(nextHeaders).length > 0) entry.headers = nextHeaders
        if (Object.keys(modelsRecord).length > 0) entry.models = modelsRecord
        providersMap[id] = entry
        writeGlobalConfig(cfgPath, { ...data, providers: providersMap })
        await triggerUpstreamReload(opts)
        const mcpServers = ((data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}) as Record<string, unknown>
        return sendJson(res, 201, { data: serializeCustomProvider(id, entry, mcpServers) })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to save custom provider" })
      }
    }

    // 10. PATCH / DELETE /api/experimental/provider/custom/:id
    const customItemMatch = (method === "PATCH" || method === "DELETE") ? CUSTOM_PROVIDER_ITEM_RE.exec(urlPath) : null
    if (customItemMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const id = normalizeProviderId(decodeURIComponent(customItemMatch[1]))
        const { path: cfgPath, data } = readGlobalConfig()
        const providersMap = (typeof data.providers === "object" && data.providers !== null
          ? { ...(data.providers as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        if (method === "DELETE") {
          if (!providersMap[id]) return sendJson(res, 404, { error: "Custom provider not found" })
          delete providersMap[id]
          const nextData: Record<string, unknown> = { ...data, providers: providersMap }
          if (id === NARAROUTER_ID && nextData.mcp && typeof nextData.mcp === "object") {
            const mcpObj = { ...(nextData.mcp as { servers?: Record<string, unknown> }) }
            if (mcpObj.servers && typeof mcpObj.servers === "object") {
              const serversCopy = { ...mcpObj.servers }
              delete serversCopy[NARAROUTER_ID]
              mcpObj.servers = serversCopy
              nextData.mcp = mcpObj
            }
          }
          writeGlobalConfig(cfgPath, nextData)
          await triggerUpstreamReload(opts)
          return sendJson(res, 200, { deleted: true, id })
        }
        const current = providersMap[id]
        if (!current) return sendJson(res, 404, { error: "Custom provider not found" })
        const body = await readJsonBody(req)
        const next: Record<string, unknown> = { ...current }
        if (typeof body.name === "string" && body.name.trim()) next.name = body.name.trim()
        if (body.protocol === "openai-chat" || body.protocol === "openai-responses" || body.protocol === "anthropic-messages") {
          next.package = PROTOCOL_PACKAGE_MAP[body.protocol]
        }
        if (typeof body.baseURL === "string" && /^https?:\/\//i.test(body.baseURL.trim())) {
          next.settings = {
            ...((current.settings as Record<string, unknown> | undefined) ?? {}),
            baseURL: sanitizeBaseUrl(body.baseURL),
          }
        }
        if (typeof body.headers === "object" && body.headers !== null) {
          const prevHeaders = (typeof current.headers === "object" && current.headers !== null
            ? (current.headers as Record<string, string>)
            : {}) as Record<string, string>
          const merged: Record<string, string> = {}
          for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
            const key = k.trim()
            if (!key || typeof v !== "string") continue
            merged[key] = v === "••••••••" && prevHeaders[key] ? prevHeaders[key] : v
          }
          if (Object.keys(merged).length > 0) next.headers = merged
          else delete next.headers
        }
        if (Array.isArray(body.modelIds)) {
          const modelsRecord: Record<string, Record<string, unknown>> = {}
          for (const m of body.modelIds) {
            if (typeof m === "string" && m.trim()) modelsRecord[m.trim()] = { name: m.trim() }
          }
          if (Object.keys(modelsRecord).length > 0) next.models = modelsRecord
          else delete next.models
        }
        providersMap[id] = next
        writeGlobalConfig(cfgPath, { ...data, providers: providersMap })
        await triggerUpstreamReload(opts)
        const mcpServers = ((data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}) as Record<string, unknown>
        return sendJson(res, 200, { data: serializeCustomProvider(id, next, mcpServers) })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update custom provider" })
      }
    }

    // 11. POST /api/experimental/nararouter/setup (1-tap preset + optional MCP server toggle)
    if (method === "POST" && NARAROUTER_SETUP_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const { path: cfgPath, data } = readGlobalConfig()
        const providersMap = (typeof data.providers === "object" && data.providers !== null
          ? { ...(data.providers as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        const existingNara = providersMap[NARAROUTER_ID]
        const existingModels = (typeof existingNara?.models === "object" && existingNara.models !== null
          ? { ...(existingNara.models as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        // Discover live models from NaraRouter instead of pinning a broken hardcoded model slug
        const activeKey = await resolveGatewayApiKey(opts.dbPath, NARAROUTER_ID, body.apiKey)
        let discoveredCount = 0
        let discoverError: string | undefined
        if (activeKey) {
          const disc = await fetchGatewayModels({
            baseURL: NARAROUTER_BASE_URL,
            protocol: "openai-chat",
            apiKey: activeKey,
          })
          if (disc.ok && disc.models.length > 0) {
            for (const m of disc.models.slice(0, 120)) {
              if (!m.id) continue
              if (!existingModels[m.id]) {
                existingModels[m.id] = { name: m.name || m.id }
              }
              discoveredCount++
            }
          } else if (!disc.ok) {
            discoverError = disc.error
          }
        }
        const entry: Record<string, unknown> = {
          name: "NaraRouter",
          env: ["NARAROUTER_API_KEY"],
          package: PROTOCOL_PACKAGE_MAP["openai-chat"],
          settings: { baseURL: NARAROUTER_BASE_URL },
          discovery: { format: "openai" },
        }
        if (Object.keys(existingModels).length > 0) entry.models = existingModels
        providersMap[NARAROUTER_ID] = entry

        const mcpObj = (typeof data.mcp === "object" && data.mcp !== null ? { ...(data.mcp as Record<string, unknown>) } : {}) as Record<string, unknown>
        const mcpServers = (typeof mcpObj.servers === "object" && mcpObj.servers !== null
          ? { ...(mcpObj.servers as Record<string, unknown>) }
          : {}) as Record<string, unknown>
        let mcpEnabled = Boolean(mcpServers[NARAROUTER_ID])
        if (typeof body.enableMcp === "boolean") {
          mcpEnabled = body.enableMcp
          if (body.enableMcp) {
            mcpServers[NARAROUTER_ID] = {
              type: "remote",
              url: NARAROUTER_MCP_URL,
              headers: {
                Authorization: "Bearer {env:NARAROUTER_API_KEY}",
              },
              enabled: true,
            }
          } else {
            delete mcpServers[NARAROUTER_ID]
          }
          mcpObj.servers = mcpServers
        } else if (mcpEnabled && typeof mcpServers[NARAROUTER_ID] === "object" && mcpServers[NARAROUTER_ID] !== null) {
          // Backfill Authorization header template on already-enabled NaraRouter MCP entries
          const cur = mcpServers[NARAROUTER_ID] as Record<string, unknown>
          const curHeaders = typeof cur.headers === "object" && cur.headers !== null
            ? { ...(cur.headers as Record<string, string>) }
            : {}
          if (!curHeaders.Authorization && !curHeaders.authorization) {
            curHeaders.Authorization = "Bearer {env:NARAROUTER_API_KEY}"
          }
          mcpServers[NARAROUTER_ID] = { ...cur, headers: curHeaders }
          mcpObj.servers = mcpServers
        }
        writeGlobalConfig(cfgPath, { ...data, providers: providersMap, mcp: mcpObj })
        await triggerUpstreamReload(opts)
        return sendJson(res, 200, {
          data: serializeCustomProvider(NARAROUTER_ID, entry, mcpServers),
          mcpEnabled,
          discoveredCount,
          discoverError,
        })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to configure NaraRouter" })
      }
    }

    // 12. GET /api/experimental/marketplace/catalog
    if (method === "GET" && MARKETPLACE_CATALOG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const parsedUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const kind = parsedUrl.searchParams.get("kind") || "all"
        const q = parsedUrl.searchParams.get("q") || ""
        const limit = Number(parsedUrl.searchParams.get("limit") || "30")
        const cursor = parsedUrl.searchParams.get("cursor") || undefined
        const catalog = await queryMarketplaceCatalog({ kind, q, limit, cursor })
        return sendJson(res, 200, { data: catalog })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Marketplace fetch failed" })
      }
    }

    // 13. POST /api/experimental/marketplace/inspect
    if (method === "POST" && MARKETPLACE_INSPECT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const targetUrl = typeof body.url === "string" ? body.url.trim() : ""
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          return sendJson(res, 400, { error: "Valid http(s) url required" })
        }
        const info = await inspectMarketplaceItem(targetUrl)
        return sendJson(res, 200, { data: info })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Inspect failed" })
      }
    }

    // 14. POST /api/experimental/marketplace/install
    if (method === "POST" && MARKETPLACE_INSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const kind = body.kind === "mcp" || body.kind === "skill" || body.kind === "plugin" ? body.kind : "mcp"
        const rawId = typeof body.id === "string" ? body.id : ""
        const key = normalizeProviderId(rawId.replace(/^(mcp|reg|skill|plugin)-/, "") || rawId)
        if (!key) return sendJson(res, 400, { error: "Item id required" })
        const { path: cfgPath, data } = readGlobalConfig()
        const nextData: Record<string, unknown> = { ...data }

        if (kind === "mcp" && typeof body.mcpConfig === "object" && body.mcpConfig !== null) {
          const mcpObj = typeof nextData.mcp === "object" && nextData.mcp !== null
            ? { ...(nextData.mcp as Record<string, unknown>) }
            : {}
          const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null
            ? { ...(mcpObj.servers as Record<string, unknown>) }
            : {}
          servers[key] = body.mcpConfig as Record<string, unknown>
          mcpObj.servers = servers
          nextData.mcp = mcpObj
          writeGlobalConfig(cfgPath, nextData)
          await triggerUpstreamReload(opts)
          return sendJson(res, 200, { ok: true, kind, id: key, appliedTo: "mcp.servers" })
        }

        if (kind === "skill" || kind === "plugin") {
          const field = kind === "skill" ? "skills" : "plugins"
          const currentList = Array.isArray(nextData[field]) ? [...(nextData[field] as unknown[])] : []
          const target = typeof body.installCommand === "string" && body.installCommand.trim()
            ? body.installCommand.trim()
            : typeof body.url === "string" ? body.url.trim() : key
          if (kind === "plugin") {
            if (!currentList.includes(target)) {
              currentList.push(target)
              nextData[field] = currentList
              writeGlobalConfig(cfgPath, nextData)
              await triggerUpstreamReload(opts)
            }
            return sendJson(res, 200, {
              ok: true,
              kind,
              id: key,
              installCommand: body.installCommand || undefined,
              note: "Registered in FREE-CODE plugin config.",
            })
          }
          // Skill install: validate strict owner/repo slug before invoking npx skills add
          const slugMatch = target.match(/skills\s+add\s+([a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+)/)
            || target.match(/github\.com\/([a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+)/)
          const repoSlug = slugMatch ? slugMatch[1].replace(/\.git$/, "") : ""
          if (!repoSlug || !/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(repoSlug)) {
            return sendJson(res, 400, { error: "Valid GitHub owner/repo required for skill install" })
          }
          const prefix = process.env.PREFIX || ""
          const npxBin = prefix && existsSync(join(prefix, "bin", "npx")) ? join(prefix, "bin", "npx") : "npx"
          const execRes = await new Promise<{ ok: boolean; stdout: string; stderr: string }>((resolve) => {
            execFile(
              npxBin,
              ["-y", "skills", "add", repoSlug],
              { cwd: process.cwd(), timeout: 45_000, env: process.env },
              (err, stdout, stderr) => {
                resolve({
                  ok: !err,
                  stdout: String(stdout || "").trim().slice(-600),
                  stderr: String(stderr || err?.message || "").trim().slice(-600),
                })
              },
            )
          })
          if (prefix) patchNodeShebangsIfNeeded(join(prefix, "bin"))
          if (!execRes.ok) {
            return sendJson(res, 502, {
              ok: false,
              error: execRes.stderr || `Failed to run npx skills add ${repoSlug}`,
              installCommand: `npx skills add ${repoSlug}`,
            })
          }
          await triggerUpstreamReload(opts).catch(() => {})
          return sendJson(res, 200, {
            ok: true,
            kind,
            id: key,
            installCommand: `npx skills add ${repoSlug}`,
            note: `Installed skill pack ${repoSlug} and reloaded FREE-CODE.`,
          })
        }

        return sendJson(res, 400, { error: "No installable payload provided for item" })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Install failed" })
      }
    }

    // 15. POST /api/experimental/marketplace/uninstall
    if (method === "POST" && MARKETPLACE_UNINSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const key = normalizeProviderId(typeof body.id === "string" ? body.id : "")
        if (!key) return sendJson(res, 400, { error: "id required" })
        const { path: cfgPath, data } = readGlobalConfig()
        const mcpObj = typeof data.mcp === "object" && data.mcp !== null
          ? { ...(data.mcp as Record<string, unknown>) }
          : {}
        const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null
          ? { ...(mcpObj.servers as Record<string, unknown>) }
          : {}
        if (servers[key]) {
          delete servers[key]
          mcpObj.servers = servers
          writeGlobalConfig(cfgPath, { ...data, mcp: mcpObj })
          await triggerUpstreamReload(opts)
          return sendJson(res, 200, { ok: true, removed: key })
        }
        return sendJson(res, 404, { error: "Installed MCP entry not found" })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Uninstall failed" })
      }
    }

    // 16. GET / PUT /api/experimental/efficiency (Token-efficiency compaction/steps + lean global AGENTS.md)
    if (EFFICIENCY_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const { path: cfgPath, data } = readGlobalConfig()
        const agentsMdPath = join(dirname(cfgPath), "AGENTS.md")
        if (method === "GET") {
          const comp = typeof data.compaction === "object" && data.compaction !== null
            ? (data.compaction as Record<string, unknown>)
            : {}
          const keep = typeof comp.keep === "object" && comp.keep !== null
            ? (comp.keep as Record<string, unknown>)
            : {}
          const agentsObj = typeof data.agents === "object" && data.agents !== null
            ? (data.agents as Record<string, Record<string, unknown>>)
            : {}
          const agentsMd = existsSync(agentsMdPath) ? readFileSync(agentsMdPath, "utf8") : DEFAULT_LEAN_AGENTS_MD
          return sendJson(res, 200, {
            data: {
              auto: typeof comp.auto === "boolean" ? comp.auto : true,
              background: typeof comp.background === "boolean" ? comp.background : true,
              keepTokens: typeof keep.tokens === "number" && keep.tokens > 0 ? keep.tokens : 8000,
              buffer: typeof comp.buffer === "string" || typeof comp.buffer === "number" ? String(comp.buffer) : "",
              maxSteps:
                typeof agentsObj.build?.steps === "number" && agentsObj.build.steps > 0
                  ? agentsObj.build.steps
                  : 30,
              compactionModel:
                typeof agentsObj.compaction?.model === "string" ? agentsObj.compaction.model : "",
              agentsMd,
              agentsMdLines: agentsMd ? agentsMd.split(/\r?\n/).length : 0,
              agentsMdPath,
            },
          })
        }

        const body = await readJsonBody(req)
        const nextData: Record<string, unknown> = { ...data }
        const comp = typeof nextData.compaction === "object" && nextData.compaction !== null
          ? { ...(nextData.compaction as Record<string, unknown>) }
          : {}
        const keep = typeof comp.keep === "object" && comp.keep !== null
          ? { ...(comp.keep as Record<string, unknown>) }
          : {}
        if (typeof body.auto === "boolean") comp.auto = body.auto
        if (typeof body.background === "boolean") comp.background = body.background
        if (typeof body.keepTokens === "number" && Number.isFinite(body.keepTokens)) {
          keep.tokens = Math.max(1000, Math.min(100000, Math.round(body.keepTokens)))
        }
        comp.keep = keep
        if (typeof body.buffer === "string") {
          const trimmed = body.buffer.trim()
          if (!trimmed) delete comp.buffer
          else comp.buffer = trimmed
        }
        nextData.compaction = comp

        const agentsObj = typeof nextData.agents === "object" && nextData.agents !== null
          ? { ...(nextData.agents as Record<string, Record<string, unknown>>) }
          : {}
        if (typeof body.maxSteps === "number" && Number.isFinite(body.maxSteps)) {
          const capped = Math.max(5, Math.min(200, Math.round(body.maxSteps)))
          for (const agName of ["build", "explore", "general"]) {
            agentsObj[agName] = { ...(agentsObj[agName] || {}), steps: capped }
          }
        }
        if (typeof body.compactionModel === "string") {
          const cm = body.compactionModel.trim()
          if (cm) {
            agentsObj.compaction = { ...(agentsObj.compaction || {}), model: cm }
          } else if (agentsObj.compaction) {
            const copy = { ...agentsObj.compaction }
            delete copy.model
            if (Object.keys(copy).length === 0) delete agentsObj.compaction
            else agentsObj.compaction = copy
          }
        }
        nextData.agents = agentsObj
        writeGlobalConfig(cfgPath, nextData)

        let nextAgentsMd = existsSync(agentsMdPath) ? readFileSync(agentsMdPath, "utf8") : DEFAULT_LEAN_AGENTS_MD
        if (typeof body.agentsMd === "string") {
          mkdirSync(dirname(agentsMdPath), { recursive: true })
          nextAgentsMd = body.agentsMd
          writeFileSync(agentsMdPath, nextAgentsMd, "utf8")
        }

        await triggerUpstreamReload(opts)
        return sendJson(res, 200, {
          data: {
            auto: Boolean(comp.auto),
            background: Boolean(comp.background),
            keepTokens: Number(keep.tokens || 8000),
            buffer: typeof comp.buffer === "string" || typeof comp.buffer === "number" ? String(comp.buffer) : "",
            maxSteps: typeof agentsObj.build?.steps === "number" ? agentsObj.build.steps : 30,
            compactionModel: typeof agentsObj.compaction?.model === "string" ? agentsObj.compaction.model : "",
            agentsMd: nextAgentsMd,
            agentsMdLines: nextAgentsMd ? nextAgentsMd.split(/\r?\n/).length : 0,
            agentsMdPath,
          },
        })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update efficiency config" })
      }
    }

    // 17. GET / PUT /api/experimental/permission-mode (full | ask | readonly)
    if (PERMISSION_MODE_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const { path: cfgPath, data } = readGlobalConfig()
        const fc = typeof data.freecode === "object" && data.freecode !== null
          ? (data.freecode as Record<string, unknown>)
          : {}
        if (method === "GET") {
          const mode = fc.permissionMode === "full" || fc.permissionMode === "readonly" ? fc.permissionMode : "ask"
          return sendJson(res, 200, { data: { mode, rules: buildPermissionRulesForMode(mode) } })
        }
        const body = await readJsonBody(req)
        const mode = body.mode === "full" || body.mode === "readonly" ? body.mode : "ask"
        const nextFc = { ...fc, permissionMode: mode }
        const rules = buildPermissionRulesForMode(mode)
        writeGlobalConfig(cfgPath, { ...data, freecode: nextFc, permissions: rules })
        await triggerUpstreamReload(opts).catch(() => {})
        return sendJson(res, 200, { data: { mode, rules } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update permission mode" })
      }
    }

    // 17b. POST /api/experimental/shell/run (direct !command execution respecting permissionMode)
    if (method === "POST" && SHELL_RUN_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const { data } = readGlobalConfig()
        const fc = typeof data.freecode === "object" && data.freecode !== null
          ? (data.freecode as Record<string, unknown>)
          : {}
        const mode = fc.permissionMode === "full" || fc.permissionMode === "readonly" ? fc.permissionMode : "ask"
        if (mode === "readonly") {
          return sendJson(res, 403, { error: "Read Only mode blocks direct shell commands" })
        }
        const body = await readJsonBody(req)
        const cmd = typeof body.command === "string" ? body.command.trim() : ""
        if (!cmd) return sendJson(res, 400, { error: "command required" })
        const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `sh_${Date.now()}`
        const prefix = process.env.PREFIX || ""
        const fcShell = prefix ? join(prefix, "bin", "freecode-shell") : ""
        const shellBin = fcShell && existsSync(fcShell) ? fcShell : "/bin/sh"
        const result = await new Promise<{ exitCode: number; stdout: string; stderr: string; killed: boolean }>((resolve) => {
          const child = execFile(
            shellBin,
            ["-c", cmd],
            { cwd: process.cwd(), timeout: 30_000, maxBuffer: 1024 * 1024, env: process.env },
            (err, stdout, stderr) => {
              activeShellJobs.delete(id)
              const killed = Boolean((err as { killed?: boolean } | null)?.killed)
              const code = err && typeof (err as { code?: unknown }).code === "number"
                ? ((err as { code: number }).code)
                : err
                  ? 1
                  : 0
              resolve({
                exitCode: code,
                stdout: String(stdout || ""),
                stderr: String(stderr || (err && !killed ? err.message : "") || ""),
                killed,
              })
            },
          )
          activeShellJobs.set(id, child)
        })
        return sendJson(res, 200, { data: { id, command: cmd, ...result } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Shell execution failed" })
      }
    }

    // 17c. POST /api/experimental/shell/kill (terminate one or all running !command jobs)
    if (method === "POST" && SHELL_KILL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const targetId = typeof body.id === "string" ? body.id.trim() : ""
        let killed = 0
        if (targetId) {
          const proc = activeShellJobs.get(targetId)
          if (proc) {
            proc.kill("SIGTERM")
            activeShellJobs.delete(targetId)
            killed++
          }
        } else {
          for (const [id, proc] of activeShellJobs.entries()) {
            proc.kill("SIGTERM")
            activeShellJobs.delete(id)
            killed++
          }
        }
        return sendJson(res, 200, { data: { ok: true, killed } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to stop shell jobs" })
      }
    }

    // 18. GET /api/experimental/git/branches
    if (method === "GET" && GIT_BRANCHES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const cwd = process.cwd()
      const [curRes, listRes, dirtyRes] = await Promise.all([
        execGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd),
        execGit(["branch", "--format=%(refname:short)"], cwd),
        execGit(["status", "--porcelain"], cwd),
      ])
      if (!curRes.ok) {
        return sendJson(res, 200, {
          data: { isRepo: false, current: "", branches: [], dirty: false },
        })
      }
      const branches = listRes.ok
        ? listRes.stdout.split(/\r?\n/).map((b) => b.trim()).filter(Boolean)
        : [curRes.stdout].filter(Boolean)
      return sendJson(res, 200, {
        data: {
          isRepo: true,
          current: curRes.stdout || "main",
          branches: branches.length > 0 ? branches : [curRes.stdout || "main"],
          dirty: dirtyRes.ok && dirtyRes.stdout.length > 0,
        },
      })
    }

    // 19. POST /api/experimental/git/checkout
    if (method === "POST" && GIT_CHECKOUT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const branch = typeof body.branch === "string" ? body.branch.trim() : ""
        if (!branch || !/^[a-zA-Z0-9._/-]+$/.test(branch)) {
          return sendJson(res, 400, { error: "Valid branch name required" })
        }
        const args = body.create ? ["checkout", "-b", branch] : ["checkout", branch]
        const resGit = await execGit(args, process.cwd())
        if (!resGit.ok) {
          return sendJson(res, 400, { error: resGit.stderr || "Git checkout failed" })
        }
        return sendJson(res, 200, { data: { ok: true, current: branch } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Git checkout failed" })
      }
    }

    // Transparent guard for POST /api/pty so Android PTY sessions always use freecode-shell + terminfo
    if (method === "POST" && /^\/api\/pty\/?$/.test(urlPath)) {
      try {
        const body = await readJsonBody(req)
        const prefix = process.env.PREFIX || ""
        const fcShell = prefix ? join(prefix, "bin", "freecode-shell") : ""
        const fcRc = prefix ? join(prefix, "etc", "freecode.bashrc") : ""
        const terminfoDir = prefix ? join(prefix, "share", "terminfo") : ""
        const nextBody: Record<string, unknown> = { ...body }
        const requestedCmd = typeof body.command === "string" ? body.command.trim() : ""
        if (fcShell && existsSync(fcShell) && (!requestedCmd || requestedCmd === "bash" || requestedCmd.endsWith("/bash"))) {
          nextBody.command = fcShell
          if (Array.isArray(body.args)) {
            nextBody.args = body.args.filter((a) => a !== "-l" && a !== "--login")
          }
        }
        const envObj =
          typeof body.env === "object" && body.env !== null
            ? { ...(body.env as Record<string, string>) }
            : {}
        envObj.TERM = envObj.TERM || "xterm-256color"
        if (fcShell && existsSync(fcShell)) envObj.SHELL = fcShell
        if (fcRc && existsSync(fcRc)) {
          envObj.ENV = fcRc
          envObj.BASH_ENV = fcRc
        }
        if (terminfoDir) {
          envObj.TERMINFO = terminfoDir
          envObj.TERMINFO_DIRS = `${terminfoDir}:${join(prefix, "etc", "terminfo")}:/system/etc/terminfo`
        }
        nextBody.env = envObj
        const payload = Buffer.from(JSON.stringify(nextBody), "utf8")
        const headers: http.OutgoingHttpHeaders = {
          ...req.headers,
          host: `${opts.hostname}:${opts.internalPort}`,
          "content-length": String(payload.byteLength),
          "content-type": "application/json",
        }
        const ptyReq = http.request(
          {
            hostname: opts.hostname,
            port: opts.internalPort,
            path: rawUrl,
            method,
            headers,
          },
          (upRes) => {
            res.writeHead(upRes.statusCode || 502, upRes.headers)
            upRes.pipe(res)
          },
        )
        ptyReq.on("error", (err) => {
          if (!res.headersSent) sendJson(res, 502, { error: "Upstream unavailable", message: err.message })
          else res.end()
        })
        ptyReq.end(payload)
        return
      } catch {
        // Fall through to normal transparent proxy if JSON parsing fails
      }
    }

    // Transparent zero-buffering proxy for all HTTP & SSE requests to internal server
    const upstream = http.request(
      {
        hostname: opts.hostname,
        port: opts.internalPort,
        path: rawUrl,
        method,
        headers: {
          ...req.headers,
          host: `${opts.hostname}:${opts.internalPort}`,
        },
      },
      (upRes) => {
        const ct = String(upRes.headers["content-type"] || "")
        if (ct.includes("text/event-stream")) {
          // Pure zero-buffering pass-through for SSE streams so WebView connects immediately
          res.writeHead(upRes.statusCode || 200, {
            ...upRes.headers,
            "cache-control": "no-cache, no-transform",
            "x-accel-buffering": "no",
          })
          res.flushHeaders?.()
          upRes.pipe(res)
        } else if (ct.includes("application/json") && !upRes.headers["content-encoding"]) {
          const chunks: Buffer[] = []
          upRes.on("data", (c: Buffer) => chunks.push(c))
          upRes.on("error", () => {
            if (!res.headersSent) {
              sendJson(res, 502, { error: "Upstream response error" })
            } else {
              res.end()
            }
          })
          upRes.on("end", () => {
            const rawText = Buffer.concat(chunks).toString("utf8")
            const safe = sanitizeBrandCopy(rawText)
            const outBuf = Buffer.from(safe, "utf8")
            const outHeaders: http.OutgoingHttpHeaders = { ...upRes.headers }
            for (const k of Object.keys(outHeaders)) {
              const lower = k.toLowerCase()
              if (lower === "transfer-encoding" || lower === "content-length") {
                delete outHeaders[k]
              }
            }
            outHeaders["content-length"] = String(outBuf.byteLength)
            res.writeHead(upRes.statusCode || 502, outHeaders)
            res.end(outBuf)
          })
        } else {
          res.writeHead(upRes.statusCode || 502, upRes.headers)
          upRes.pipe(res)
        }
      },
    )

    upstream.on("error", (err) => {
      if (!res.headersSent) {
        sendJson(res, 502, { error: "Upstream unavailable", message: err.message })
      } else {
        res.end()
      }
    })

    req.on("aborted", () => upstream.destroy())
    res.on("close", () => {
      if (!res.writableEnded) upstream.destroy()
    })

    req.pipe(upstream)
  })

  // Transparent WebSocket upgrade pass-through (PTY, persistent-pty, browser tunnel, client MCP)
  server.on("upgrade", (req, clientSocket, head) => {
    const rawUrl = req.url || "/"
    const upstreamSocket = net.connect(opts.internalPort, opts.hostname, () => {
      let rawReq = `${req.method || "GET"} ${rawUrl} HTTP/1.1\r\n`
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const key = req.rawHeaders[i]
        const val = req.rawHeaders[i + 1]
        if (key.toLowerCase() === "host") {
          rawReq += `Host: ${opts.hostname}:${opts.internalPort}\r\n`
        } else {
          rawReq += `${key}: ${val}\r\n`
        }
      }
      rawReq += "\r\n"
      upstreamSocket.write(rawReq)
      if (head && head.length > 0) upstreamSocket.write(head)
      upstreamSocket.pipe(clientSocket)
      clientSocket.pipe(upstreamSocket)
    })

    upstreamSocket.on("error", () => clientSocket.destroy())
    clientSocket.on("error", () => upstreamSocket.destroy())
  })

  server.listen(opts.publicPort, opts.hostname, () => {
    console.log(`server listening on http://${opts.hostname}:${opts.publicPort}`)
  })

  return server
}
