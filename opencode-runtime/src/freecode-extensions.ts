import { timingSafeEqual } from "node:crypto"
import { existsSync } from "node:fs"
import http from "node:http"
import net from "node:net"

export interface ExtensionServerOptions {
  hostname: string
  publicPort: number
  internalPort: number
  password: string
  dbPath: string
  allowedOrigins: string[]
}

const DELETE_MSG_RE = /^\/api\/experimental\/session\/([^/]+)\/message\/([^/]+)\/?$/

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

async function deleteMessageFromSqlite(dbPath: string, sessionId: string, messageId: string): Promise<{ deleted: boolean; changes: number }> {
  if (!existsSync(dbPath)) {
    throw new Error("Session database not initialized")
  }
  const sqlite = (await import("node:sqlite")) as {
    DatabaseSync: new (path: string) => {
      prepare: (sql: string) => { run: (...args: string[]) => { changes?: number | bigint } }
      exec: (sql: string) => void
      close: () => void
    }
  }
  const db = new sqlite.DatabaseSync(dbPath)
  try {
    db.exec("PRAGMA busy_timeout = 3000;")
    const stmt = db.prepare("DELETE FROM session_message WHERE session_id = ? AND id = ?")
    const result = stmt.run(sessionId, messageId)
    const changes = Number(result?.changes ?? 0)
    return { deleted: changes > 0, changes }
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

    // Handle FREE-CODE extension routes first
    const deleteMatch = method === "DELETE" ? DELETE_MSG_RE.exec(urlPath) : null
    if (deleteMatch) {
      if (!isAuthorized(req, opts.password)) {
        sendJson(res, 401, { error: "Unauthorized" })
        return
      }
      try {
        const sessionId = decodeURIComponent(deleteMatch[1])
        const messageId = decodeURIComponent(deleteMatch[2])
        const result = await deleteMessageFromSqlite(opts.dbPath, sessionId, messageId)
        if (!result.deleted) {
          sendJson(res, 404, { error: "MessageNotFoundError", sessionID: sessionId, messageID: messageId })
          return
        }
        sendJson(res, 200, { deleted: true, sessionID: sessionId, messageID: messageId, changes: result.changes })
      } catch (err) {
        sendJson(res, 500, { error: (err as Error).message || "Failed to delete message" })
      }
      return
    }

    if (method === "OPTIONS" && urlPath.startsWith("/api/experimental/session/") && urlPath.includes("/message/")) {
      res.writeHead(204)
      res.end()
      return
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
