/**
 * FREE-CODE Universal Multi-Database Engine (`next24.md` Phase 4)
 *
 * Manages 8 databases safely in parallel on Android/Termux:
 * - `mariadb` (termux-main, Unix socket, skip-networking)
 * - `postgresql` (termux-main, auto initdb, 127.0.0.1:5432 + Unix socket)
 * - `sqlite` (termux-main, zero-daemon file DB)
 * - `redis` (termux-main, 127.0.0.1:6379 + Unix socket)
 * - `valkey` (termux-main, 127.0.0.1:6380 + Unix socket — coexists with Redis)
 * - `memcached` (termux-main, 127.0.0.1:11211, 32MB cap)
 * - `mongodb` (tur-repo, 127.0.0.1:27017, wiredTiger 0.25GB cap)
 * - `surreal` (tur-repo, 127.0.0.1:8000 with auto-remap to 8008 if busy)
 *
 * Hard rules: zero hardcoded `com.termux` paths, zero `stdio: "ignore"`,
 * pre-flight TCP port probes, strict `init` error checks, no shell strings.
 */
import { execFile, spawn } from "node:child_process"
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { isPortInUse, readLogTail, waitForServiceReady } from "./freecode-devserver"
import { STACK_DB_ENGINES, type StackDbEngine } from "./freecode-stack-config"

export interface DatabaseEngineSpec {
  id: StackDbEngine
  label: string
  repo: "termux-main" | "tur-repo"
  packageName: string
  bins: string[]
  defaultPort: number | null
  fallbackPort?: number
  hasDaemon: boolean
  webUiIds: string[]
}

export const DATABASE_SPECS: Record<StackDbEngine, DatabaseEngineSpec> = {
  mariadb: {
    id: "mariadb",
    label: "MariaDB",
    repo: "termux-main",
    packageName: "mariadb",
    bins: ["bin/mariadbd", "bin/mysqld"],
    defaultPort: null,
    hasDaemon: true,
    webUiIds: ["phpmyadmin", "adminer"],
  },
  postgresql: {
    id: "postgresql",
    label: "PostgreSQL",
    repo: "termux-main",
    packageName: "postgresql",
    bins: ["bin/postgres"],
    defaultPort: 5432,
    hasDaemon: true,
    webUiIds: ["pgweb", "adminer"],
  },
  sqlite: {
    id: "sqlite",
    label: "SQLite",
    repo: "termux-main",
    packageName: "sqlite",
    bins: ["bin/sqlite3"],
    defaultPort: null,
    hasDaemon: false,
    webUiIds: ["adminer"],
  },
  redis: {
    id: "redis",
    label: "Redis",
    repo: "termux-main",
    packageName: "redis",
    bins: ["bin/redis-server"],
    defaultPort: 6379,
    hasDaemon: true,
    webUiIds: ["phpredisadmin"],
  },
  valkey: {
    id: "valkey",
    label: "Valkey",
    repo: "termux-main",
    packageName: "valkey",
    bins: ["bin/valkey-server"],
    defaultPort: 6380,
    hasDaemon: true,
    webUiIds: ["phpredisadmin"],
  },
  memcached: {
    id: "memcached",
    label: "Memcached",
    repo: "termux-main",
    packageName: "memcached",
    bins: ["bin/memcached"],
    defaultPort: 11211,
    hasDaemon: true,
    webUiIds: [],
  },
  mongodb: {
    id: "mongodb",
    label: "MongoDB",
    repo: "tur-repo",
    packageName: "mongodb",
    bins: ["bin/mongod"],
    defaultPort: 27017,
    hasDaemon: true,
    webUiIds: ["mongo-express"],
  },
  surreal: {
    id: "surreal",
    label: "SurrealDB",
    repo: "tur-repo",
    packageName: "surreal",
    bins: ["bin/surreal"],
    defaultPort: 8000,
    fallbackPort: 8008,
    hasDaemon: true,
    webUiIds: [],
  },
}

export interface DatabaseStatusInfo {
  id: StackDbEngine
  label: string
  repo: "termux-main" | "tur-repo"
  installed: boolean
  running: boolean
  pid: number | null
  port: number | null
  socket: string | null
  version: string
  dataDir: string
  logPath: string
  webUiIds: string[]
  lastError: string | null
}

const dbRuntimeMeta: Record<StackDbEngine, { port: number | null; lastError: string | null }> = {
  mariadb: { port: null, lastError: null },
  postgresql: { port: 5432, lastError: null },
  sqlite: { port: null, lastError: null },
  redis: { port: 6379, lastError: null },
  valkey: { port: 6380, lastError: null },
  memcached: { port: 11211, lastError: null },
  mongodb: { port: 27017, lastError: null },
  surreal: { port: 8000, lastError: null },
}

export function validateDbEngine(raw: string): StackDbEngine {
  const clean = String(raw || "").trim().toLowerCase()
  if ((STACK_DB_ENGINES as readonly string[]).includes(clean)) return clean as StackDbEngine
  if (clean === "mysql") return "mariadb"
  if (clean === "postgres" || clean === "pg") return "postgresql"
  if (clean === "mongo") return "mongodb"
  throw new Error(`Unsupported database engine: ${String(raw)}`)
}

export function getDatabasePaths(prefix: string, engine: StackDbEngine) {
  const p = resolve(prefix)
  const dirName = engine === "mariadb" ? "mysql" : engine
  return {
    dataDir: join(p, "var", "lib", dirName),
    pidFile: join(p, "var", "run", `${engine}.pid`),
    logPath: join(p, "var", "log", `${engine}.log`),
    backupDir: join(p, "var", "backups", "freecode", engine),
    socketPath:
      engine === "mariadb"
        ? join(p, "var", "run", "mysqld.sock")
        : engine === "postgresql"
          ? join(p, "var", "run", "postgresql")
          : engine === "redis"
            ? join(p, "var", "run", "redis.sock")
            : engine === "valkey"
              ? join(p, "var", "run", "valkey.sock")
              : null,
  }
}

export function generatePostgresConf(prefix: string): string {
  const p = resolve(prefix)
  const sockDir = join(p, "var", "run", "postgresql")
  return [
    "# Managed by FREE-CODE Multi-DB Engine (next24.md Phase 4)",
    "listen_addresses = '127.0.0.1'",
    "port = 5432",
    `unix_socket_directories = '${sockDir}'`,
    "shared_buffers = 32MB",
    "max_connections = 25",
    "max_wal_size = 128MB",
    "min_wal_size = 32MB",
    "logging_collector = off",
    "",
  ].join("\n")
}

export function generateRedisConf(prefix: string, engine: "redis" | "valkey" = "redis"): string {
  const p = resolve(prefix)
  const paths = getDatabasePaths(p, engine)
  const port = engine === "valkey" ? 6380 : 6379
  return [
    `# Managed by FREE-CODE Multi-DB Engine (${engine})`,
    "bind 127.0.0.1",
    `port ${port}`,
    "protected-mode yes",
    `unixsocket ${paths.socketPath}`,
    "unixsocketperm 700",
    `pidfile ${paths.pidFile}`,
    `logfile ${paths.logPath}`,
    `dir ${paths.dataDir}`,
    "maxmemory 64mb",
    "maxmemory-policy allkeys-lru",
    "save 900 1",
    "daemonize yes",
    "",
  ].join("\n")
}

function findDbBin(prefix: string, engine: StackDbEngine): string | null {
  const p = resolve(prefix)
  for (const rel of DATABASE_SPECS[engine].bins) {
    const full = join(p, rel)
    if (existsSync(full)) return full
  }
  return null
}

function readLivePid(pidFile: string): number | null {
  if (!existsSync(pidFile)) return null
  try {
    const pid = Number.parseInt(readFileSync(pidFile, "utf8").trim(), 10)
    if (!Number.isInteger(pid) || pid <= 1) {
      unlinkSync(pidFile)
      return null
    }
    process.kill(pid, 0)
    return pid
  } catch {
    try {
      unlinkSync(pidFile)
    } catch {}
    return null
  }
}

function execSafe(bin: string, args: string[], timeoutMs = 15_000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    execFile(bin, args, { timeout: timeoutMs, env: process.env }, (err, stdout, stderr) => {
      resolvePromise({ ok: !err, stdout: String(stdout || "").trim(), stderr: String(stderr || "").trim() })
    })
  })
}

async function detectDbVersion(bin: string | null): Promise<string> {
  if (!bin) return ""
  const res = await execSafe(bin, ["--version"], 3000)
  const text = (res.stdout || res.stderr).split(/\r?\n/)[0]?.trim() || ""
  const m = text.match(/(\d+\.\d+(?:\.\d+)?)/)
  return m ? m[1] : ""
}

export async function listDatabasesStatus(prefix: string): Promise<DatabaseStatusInfo[]> {
  const out: DatabaseStatusInfo[] = []
  for (const id of STACK_DB_ENGINES) {
    const spec = DATABASE_SPECS[id]
    const paths = getDatabasePaths(prefix, id)
    const bin = findDbBin(prefix, id)
    const pid = spec.hasDaemon ? readLivePid(paths.pidFile) : null
    const ver = bin ? await detectDbVersion(bin) : ""
    out.push({
      id,
      label: spec.label,
      repo: spec.repo,
      installed: Boolean(bin),
      running: pid !== null,
      pid,
      port: dbRuntimeMeta[id].port ?? spec.defaultPort,
      socket: paths.socketPath,
      version: ver,
      dataDir: paths.dataDir,
      logPath: paths.logPath,
      webUiIds: spec.webUiIds,
      lastError: dbRuntimeMeta[id].lastError,
    })
  }
  return out
}

export async function stopDatabaseEngine(prefix: string, engine: StackDbEngine, waitMs = 3000): Promise<void> {
  const paths = getDatabasePaths(prefix, engine)
  const pid = readLivePid(paths.pidFile)
  if (!pid) return
  try {
    process.kill(pid, "SIGTERM")
  } catch {
    return
  }
  const deadline = Date.now() + waitMs
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0)
    } catch {
      try {
        unlinkSync(paths.pidFile)
      } catch {}
      return
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
  try {
    unlinkSync(paths.pidFile)
  } catch {}
}

export async function startDatabaseEngine(
  prefix: string,
  rawEngine: string,
): Promise<{ ok: boolean; engine: StackDbEngine; port?: number | null; error?: string }> {
  const engine = validateDbEngine(rawEngine)
  const p = resolve(prefix)
  const spec = DATABASE_SPECS[engine]
  if (!spec.hasDaemon) {
    return { ok: true, engine, port: null }
  }
  const bin = findDbBin(p, engine)
  if (!bin) {
    const msg = `${spec.label} is not installed (install package "${spec.packageName}" from ${spec.repo}).`
    dbRuntimeMeta[engine].lastError = msg
    return { ok: false, engine, error: msg }
  }
  const paths = getDatabasePaths(p, engine)
  if (readLivePid(paths.pidFile)) {
    return { ok: true, engine, port: dbRuntimeMeta[engine].port ?? spec.defaultPort }
  }

  mkdirSync(paths.dataDir, { recursive: true })
  mkdirSync(join(p, "var", "run"), { recursive: true })
  mkdirSync(join(p, "var", "log"), { recursive: true })
  if (paths.socketPath && engine === "postgresql") {
    mkdirSync(paths.socketPath, { recursive: true })
  }

  // Pre-flight port conflict probe (+ safe fallback remap for SurrealDB)
  let bindPort = spec.defaultPort
  if (bindPort !== null && (await isPortInUse("127.0.0.1", bindPort))) {
    if (spec.fallbackPort && !(await isPortInUse("127.0.0.1", spec.fallbackPort))) {
      bindPort = spec.fallbackPort
    } else {
      const msg = `${spec.label} port ${bindPort} is already in use.`
      dbRuntimeMeta[engine].lastError = msg
      return { ok: false, engine, error: msg }
    }
  }
  dbRuntimeMeta[engine].port = bindPort

  let args: string[] = []
  let daemonizedSelf = false
  if (engine === "postgresql") {
    if (!existsSync(join(paths.dataDir, "PG_VERSION"))) {
      const initBin = join(p, "bin", "initdb")
      if (!existsSync(initBin)) {
        const msg = "initdb binary missing; cannot initialize PostgreSQL data directory."
        dbRuntimeMeta[engine].lastError = msg
        return { ok: false, engine, error: msg }
      }
      const initRes = await execSafe(initBin, ["-D", paths.dataDir, "--encoding=UTF8", "--no-locale"], 60_000)
      if (!initRes.ok) {
        const msg = `PostgreSQL initdb failed: ${initRes.stderr || initRes.stdout}`
        dbRuntimeMeta[engine].lastError = msg
        return { ok: false, engine, error: msg }
      }
    }
    const confPath = join(paths.dataDir, "freecode.conf")
    writeFileSync(confPath, generatePostgresConf(p), { mode: 0o600 })
    args = ["-D", paths.dataDir, "-c", `config_file=${confPath}`]
  } else if (engine === "redis" || engine === "valkey") {
    const confDir = join(p, "etc", engine)
    mkdirSync(confDir, { recursive: true })
    const confPath = join(confDir, "freecode.conf")
    writeFileSync(confPath, generateRedisConf(p, engine), { mode: 0o600 })
    args = [confPath]
    daemonizedSelf = true
  } else if (engine === "memcached") {
    args = ["-m", "32", "-l", "127.0.0.1", "-p", String(bindPort ?? 11211), "-P", paths.pidFile]
  } else if (engine === "mongodb") {
    args = [
      "--dbpath",
      paths.dataDir,
      "--bind_ip",
      "127.0.0.1",
      "--port",
      String(bindPort ?? 27017),
      "--wiredTigerCacheSizeGB",
      "0.25",
      "--logpath",
      paths.logPath,
      "--pidfilepath",
      paths.pidFile,
    ]
  } else if (engine === "surreal") {
    args = ["start", "--bind", `127.0.0.1:${bindPort ?? 8000}`, `file:${join(paths.dataDir, "main.db")}`]
  } else if (engine === "mariadb") {
    const initBin = existsSync(join(p, "bin", "mariadb-install-db"))
      ? join(p, "bin", "mariadb-install-db")
      : join(p, "bin", "mysql_install_db")
    if (!existsSync(join(paths.dataDir, "mysql"))) {
      const initRes = await execSafe(initBin, [`--datadir=${paths.dataDir}`], 60_000)
      if (!initRes.ok) {
        const msg = `MariaDB init failed: ${initRes.stderr || initRes.stdout}`
        dbRuntimeMeta[engine].lastError = msg
        return { ok: false, engine, error: msg }
      }
    }
    args = [`--defaults-extra-file=${join(p, "etc", "my.cnf.d", "freecode.cnf")}`]
  }

  let exited = false
  let exitCode: number | null = null
  let exitSignal: string | null = null
  const logFd = openSync(paths.logPath, "a")
  const child = spawn(bin, args, {
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env: process.env,
  })
  try {
    closeSync(logFd)
  } catch {}
  if (!daemonizedSelf && child.pid && (engine === "postgresql" || engine === "surreal")) {
    writeFileSync(paths.pidFile, `${child.pid}\n`, { mode: 0o644 })
  }
  child.once("exit", (code, signal) => {
    if (!daemonizedSelf) {
      exited = true
      exitCode = code
      exitSignal = signal
    }
  })
  child.unref()

  const ready = await waitForServiceReady({
    name: spec.label,
    pidFile: paths.pidFile,
    host: "127.0.0.1",
    port: bindPort ?? undefined,
    socketPath: engine === "mariadb" ? paths.socketPath ?? undefined : undefined,
    logPath: paths.logPath,
    getExitInfo: daemonizedSelf ? undefined : () => ({ exited, code: exitCode, signal: exitSignal }),
    timeoutMs: 6000,
  })
  if (!ready.ok) {
    dbRuntimeMeta[engine].lastError = ready.error || `${spec.label} failed readiness probe.`
    return { ok: false, engine, error: dbRuntimeMeta[engine].lastError }
  }
  dbRuntimeMeta[engine].lastError = null
  return { ok: true, engine, port: bindPort }
}

export async function backupDatabaseEngine(
  prefix: string,
  rawEngine: string,
  opts: { dbName?: string; sqlitePath?: string } = {},
): Promise<{ ok: boolean; backupPath?: string; error?: string }> {
  const engine = validateDbEngine(rawEngine)
  const p = resolve(prefix)
  const paths = getDatabasePaths(p, engine)
  mkdirSync(paths.backupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")

  if (engine === "sqlite") {
    if (!opts.sqlitePath || !existsSync(opts.sqlitePath)) {
      return { ok: false, error: "Valid SQLite file path required for backup." }
    }
    const dst = join(paths.backupDir, `sqlite-${stamp}.db`)
    copyFileSync(opts.sqlitePath, dst)
    return { ok: true, backupPath: dst }
  }
  if (engine === "redis" || engine === "valkey") {
    const rdb = join(paths.dataDir, "dump.rdb")
    if (!existsSync(rdb)) return { ok: false, error: `No dump.rdb found in ${paths.dataDir}` }
    const dst = join(paths.backupDir, `${engine}-${stamp}.rdb`)
    copyFileSync(rdb, dst)
    return { ok: true, backupPath: dst }
  }
  if (engine === "mariadb") {
    const dumpBin = existsSync(join(p, "bin", "mariadb-dump")) ? join(p, "bin", "mariadb-dump") : join(p, "bin", "mysqldump")
    const dst = join(paths.backupDir, `mariadb-${opts.dbName || "all"}-${stamp}.sql`)
    const dumpArgs = [
      `--socket=${paths.socketPath}`,
      ...(opts.dbName ? [opts.dbName] : ["--all-databases"]),
    ]
    const res = await execSafe(dumpBin, dumpArgs, 60_000)
    if (!res.ok) return { ok: false, error: res.stderr || res.stdout || readLogTail(paths.logPath, 5) }
    writeFileSync(dst, res.stdout, { mode: 0o600 })
    return { ok: true, backupPath: dst }
  }
  if (engine === "postgresql") {
    const pgDump = join(p, "bin", "pg_dump")
    const dst = join(paths.backupDir, `postgres-${opts.dbName || "postgres"}-${stamp}.sql`)
    const res = await execSafe(pgDump, ["-h", "127.0.0.1", "-p", String(dbRuntimeMeta.postgresql.port || 5432), opts.dbName || "postgres"], 60_000)
    if (!res.ok) return { ok: false, error: res.stderr || res.stdout }
    writeFileSync(dst, res.stdout, { mode: 0o600 })
    return { ok: true, backupPath: dst }
  }
  return { ok: false, error: `Backup for ${engine} is not yet automated — copy ${paths.dataDir} directly.` }
}

/**
 * Installs any supported database engine from `termux-main` or `tur-repo` (`mongodb`, `surreal`)
 * using streaming `spawn` with zero shell interpolation.
 */
export async function installDatabaseEngine(
  prefix: string,
  rawEngine: string,
  onLine?: (line: string) => void,
): Promise<{ ok: boolean; engine: StackDbEngine; output: string; error?: string }> {
  const engine = validateDbEngine(rawEngine)
  const spec = DATABASE_SPECS[engine]
  const p = resolve(prefix)
  const pkgBin = existsSync(join(p, "bin", "pkg")) ? join(p, "bin", "pkg") : "pkg"
  const lines: string[] = []

  const runPkg = (args: string[], timeoutMs: number): Promise<{ ok: boolean; error?: string }> =>
    new Promise((resolvePromise) => {
      let rem = ""
      let done = false
      const finish = (ok: boolean, error?: string) => {
        if (done) return
        done = true
        clearTimeout(timer)
        if (rem.trim()) {
          lines.push(rem.trim())
          onLine?.(rem.trim())
        }
        resolvePromise({ ok, error })
      }
      const child = spawn(pkgBin, args, { stdio: ["ignore", "pipe", "pipe"], env: process.env })
      const timer = setTimeout(() => {
        try {
          child.kill("SIGTERM")
        } catch {}
        finish(false, `Install timed out after ${Math.round(timeoutMs / 1000)}s`)
      }, timeoutMs)
      const onData = (buf: Buffer) => {
        const parts = (rem + buf.toString("utf8")).split(/\r?\n|\r/)
        rem = parts.pop() ?? ""
        for (const r of parts) {
          const clean = r.trim()
          if (!clean) continue
          lines.push(clean)
          onLine?.(clean)
        }
      }
      child.stdout?.on("data", onData)
      child.stderr?.on("data", onData)
      child.on("error", (err) => finish(false, err.message))
      child.on("close", (code) => {
        if (code === 0) finish(true)
        else finish(false, lines.slice(-3).join(" | ") || `pkg exited with code ${String(code)}`)
      })
    })

  if (spec.repo === "tur-repo") {
    const repoRes = await runPkg(["install", "-y", "tur-repo"], 120_000)
    if (!repoRes.ok) {
      dbRuntimeMeta[engine].lastError = repoRes.error || "Failed to enable tur-repo"
      return { ok: false, engine, output: lines.join("\n").slice(-8000), error: dbRuntimeMeta[engine].lastError }
    }
  }
  const instRes = await runPkg(["install", "-y", spec.packageName], 300_000)
  if (!instRes.ok) {
    dbRuntimeMeta[engine].lastError = instRes.error || `Failed to install ${spec.packageName}`
    return { ok: false, engine, output: lines.join("\n").slice(-8000), error: dbRuntimeMeta[engine].lastError }
  }
  dbRuntimeMeta[engine].lastError = null
  return { ok: true, engine, output: lines.join("\n").slice(-8000) }
}
