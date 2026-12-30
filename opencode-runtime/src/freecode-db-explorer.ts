/**
 * FREE-CODE Built-in Native DB Explorer (`next24.md` Phase 5)
 *
 * Lightweight zero-RAM-bloat built-in explorer covering:
 * - SQLite workspace auto-discovery + safe containment + query runner
 * - Redis / Valkey pure-Node loopback RESP command runner
 * - Memcached pure-Node loopback TCP stats / get / set / delete / flush inspector
 * - PostgreSQL `psql` loopback query runner
 * - SurrealDB loopback HTTP `/sql` proxy
 *
 * Safety: destructive commands require `confirm: true`. Strict path containment!
 */
import { execFile } from "node:child_process"
import { existsSync, readdirSync, realpathSync } from "node:fs"
import { createConnection } from "node:net"
import { join, resolve, sep } from "node:path"

const DESTRUCTIVE_SQL_RE = /\b(DROP\s+DATABASE|DROP\s+TABLE|TRUNCATE|ALTER\s+TABLE\s+.*\s+DROP|DELETE\s+FROM\s+[`"]?\w+[`"]?\s*;?\s*$)/i
const DESTRUCTIVE_REDIS_RE = /^(FLUSHALL|FLUSHDB|CONFIG|SHUTDOWN|DEBUG)\b/i

export function isDestructiveSql(sql: string): boolean {
  return DESTRUCTIVE_SQL_RE.test(String(sql || "").trim())
}

export function isDestructiveRedisCmd(args: string[]): boolean {
  const cmd = String(args[0] || "").trim().toUpperCase()
  return DESTRUCTIVE_REDIS_RE.test(cmd)
}

/**
 * Resolves a SQLite file path strictly inside `allowedRoot` (blocks traversal & symlink escape).
 */
export function validateSqlitePath(filePath: string, allowedRoot: string): string {
  const rootReal = realpathSync(resolve(allowedRoot))
  const targetReal = realpathSync(resolve(filePath))
  if (!targetReal.startsWith(rootReal + sep) && targetReal !== rootReal) {
    throw new Error("SQLite path outside allowed workspace directory.")
  }
  return targetReal
}

/**
 * Discovers `*.sqlite`, `*.sqlite3`, and `*.db` files inside a workspace (depth-capped).
 */
export function discoverSqliteFiles(rootDir: string, maxDepth = 4, maxFiles = 30): string[] {
  const root = resolve(rootDir)
  if (!existsSync(root)) return []
  const skip = new Set(["node_modules", ".git", "vendor", "dist", "build", ".next"])
  const results: string[] = []

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || results.length >= maxFiles) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const ent of entries) {
      if (results.length >= maxFiles) break
      if (skip.has(ent.name) || ent.isSymbolicLink()) continue
      const full = join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(full, depth + 1)
      } else if (/\.(sqlite|sqlite3|db)$/i.test(ent.name)) {
        results.push(full)
      }
    }
  }
  walk(root, 0)
  return results
}

function encodeResp(args: string[]): string {
  const parts = [`*${args.length}`]
  for (const a of args) {
    const buf = Buffer.from(a, "utf8")
    parts.push(`$${buf.length}`, a)
  }
  return parts.join("\r\n") + "\r\n"
}

export async function runRedisCommand(opts: {
  host?: string
  port?: number
  args: string[]
  confirm?: boolean
  timeoutMs?: number
}): Promise<{ ok: boolean; reply?: string; error?: string }> {
  const host = opts.host || "127.0.0.1"
  if (host !== "127.0.0.1" && host !== "localhost") {
    return { ok: false, error: "Redis Explorer is restricted to loopback." }
  }
  if (!opts.args.length) return { ok: false, error: "Empty Redis command." }
  if (isDestructiveRedisCmd(opts.args) && !opts.confirm) {
    return { ok: false, error: `Command "${opts.args[0]}" requires confirm: true.` }
  }
  const port = opts.port || 6379
  const timeoutMs = opts.timeoutMs || 3000

  return new Promise((resolvePromise) => {
    const sock = createConnection({ host, port })
    let data = ""
    let settled = false
    const done = (res: { ok: boolean; reply?: string; error?: string }) => {
      if (settled) return
      settled = true
      sock.destroy()
      resolvePromise(res)
    }
    sock.setTimeout(timeoutMs)
    sock.once("connect", () => sock.write(encodeResp(opts.args)))
    sock.on("data", (chunk) => {
      data += chunk.toString("utf8")
      // Single-command quick return once a newline-terminated RESP frame arrives
      if (data.endsWith("\r\n")) {
        done({ ok: !data.startsWith("-"), reply: data.trim(), error: data.startsWith("-") ? data.trim() : undefined })
      }
    })
    sock.once("timeout", () => done({ ok: false, error: "Redis connection timed out." }))
    sock.once("error", (err) => done({ ok: false, error: err.message }))
  })
}

export async function runMemcachedCommand(opts: {
  port?: number
  command: string
  confirm?: boolean
  timeoutMs?: number
}): Promise<{ ok: boolean; reply?: string; error?: string }> {
  const clean = String(opts.command || "").trim()
  if (!clean || /[\r\n]/.test(clean)) return { ok: false, error: "Invalid Memcached command." }
  if (/^flush_all\b/i.test(clean) && !opts.confirm) {
    return { ok: false, error: "flush_all requires confirm: true." }
  }
  const port = opts.port || 11211
  const timeoutMs = opts.timeoutMs || 3000

  return new Promise((resolvePromise) => {
    const sock = createConnection({ host: "127.0.0.1", port })
    let data = ""
    let settled = false
    const done = (res: { ok: boolean; reply?: string; error?: string }) => {
      if (settled) return
      settled = true
      sock.destroy()
      resolvePromise(res)
    }
    sock.setTimeout(timeoutMs)
    sock.once("connect", () => sock.write(clean + "\r\n"))
    sock.on("data", (chunk) => {
      data += chunk.toString("utf8")
      if (/(^|\r\n)(END|OK|DELETED|STORED|NOT_FOUND|ERROR|CLIENT_ERROR.*|SERVER_ERROR.*)\r\n$/.test(data)) {
        done({ ok: !/ERROR/.test(data), reply: data.trim() })
      }
    })
    sock.once("timeout", () => done({ ok: false, error: "Memcached connection timed out." }))
    sock.once("error", (err) => done({ ok: false, error: err.message }))
  })
}

export async function runSqliteQuery(opts: {
  prefix: string
  filePath: string
  allowedRoot: string
  sql: string
  confirm?: boolean
}): Promise<{ ok: boolean; output: string; error?: string }> {
  const safeFile = validateSqlitePath(opts.filePath, opts.allowedRoot)
  if (isDestructiveSql(opts.sql) && !opts.confirm) {
    return { ok: false, output: "", error: "Destructive SQL requires confirm: true." }
  }
  const bin = existsSync(join(resolve(opts.prefix), "bin", "sqlite3"))
    ? join(resolve(opts.prefix), "bin", "sqlite3")
    : "sqlite3"
  return new Promise((resolvePromise) => {
    execFile(bin, ["-json", safeFile, opts.sql], { timeout: 15_000 }, (err, stdout, stderr) => {
      if (err) resolvePromise({ ok: false, output: String(stdout || ""), error: String(stderr || err.message).trim() })
      else resolvePromise({ ok: true, output: String(stdout || "").trim() })
    })
  })
}

export async function runSurrealQuery(opts: {
  port?: number
  namespace?: string
  database?: string
  sql: string
  confirm?: boolean
}): Promise<{ ok: boolean; output?: string; error?: string }> {
  if (/\b(REMOVE\s+NAMESPACE|REMOVE\s+DATABASE|REMOVE\s+TABLE)\b/i.test(opts.sql) && !opts.confirm) {
    return { ok: false, error: "Destructive SurrealQL requires confirm: true." }
  }
  const port = opts.port || 8000
  const ns = String(opts.namespace || "test").replace(/[^A-Za-z0-9_-]/g, "")
  const db = String(opts.database || "test").replace(/[^A-Za-z0-9_-]/g, "")
  try {
    const res = await fetch(`http://127.0.0.1:${port}/sql`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "text/plain",
        "surreal-ns": ns,
        "surreal-db": db,
      },
      body: opts.sql,
    })
    const body = await res.text()
    return { ok: res.ok, output: body.slice(0, 16_000), error: res.ok ? undefined : `HTTP ${res.status}` }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

export async function runPostgresQuery(opts: {
  prefix: string
  database?: string
  port?: number
  sql: string
  confirm?: boolean
}): Promise<{ ok: boolean; output: string; error?: string }> {
  if (isDestructiveSql(opts.sql) && !opts.confirm) {
    return { ok: false, output: "", error: "Destructive PostgreSQL SQL requires confirm: true." }
  }
  const bin = existsSync(join(resolve(opts.prefix), "bin", "psql"))
    ? join(resolve(opts.prefix), "bin", "psql")
    : "psql"
  const dbName = String(opts.database || "postgres").replace(/[^A-Za-z0-9_-]/g, "") || "postgres"
  const port = String(opts.port || 5432)
  return new Promise((resolvePromise) => {
    execFile(
      bin,
      ["-h", "127.0.0.1", "-p", port, "-d", dbName, "-c", opts.sql],
      { timeout: 15_000, env: process.env },
      (err, stdout, stderr) => {
        if (err) resolvePromise({ ok: false, output: String(stdout || ""), error: String(stderr || err.message).trim() })
        else resolvePromise({ ok: true, output: String(stdout || "").trim().slice(0, 16_000) })
      },
    )
  })
}

export async function runMongoQuery(opts: {
  prefix: string
  database?: string
  port?: number
  script: string
  confirm?: boolean
}): Promise<{ ok: boolean; output: string; error?: string }> {
  if (/\b(dropDatabase|drop\s*\(|deleteMany\s*\(\s*\{\s*\}\s*\))\b/i.test(opts.script) && !opts.confirm) {
    return { ok: false, output: "", error: "Destructive MongoDB command requires confirm: true." }
  }
  const bin = existsSync(join(resolve(opts.prefix), "bin", "mongosh"))
    ? join(resolve(opts.prefix), "bin", "mongosh")
    : "mongosh"
  const dbName = String(opts.database || "test").replace(/[^A-Za-z0-9_-]/g, "") || "test"
  const uri = `mongodb://127.0.0.1:${opts.port || 27017}/${dbName}`
  return new Promise((resolvePromise) => {
    execFile(
      bin,
      [uri, "--quiet", "--eval", opts.script],
      { timeout: 15_000, env: process.env },
      (err, stdout, stderr) => {
        if (err) resolvePromise({ ok: false, output: String(stdout || ""), error: String(stderr || err.message).trim() })
        else resolvePromise({ ok: true, output: String(stdout || "").trim().slice(0, 16_000) })
      },
    )
  })
}
