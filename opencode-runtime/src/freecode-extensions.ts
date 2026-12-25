import { randomBytes, timingSafeEqual } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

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
        res.writeHead(upRes.statusCode || 502, upRes.headers)
        upRes.pipe(res)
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
