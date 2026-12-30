/**
 * FREE-CODE Dedicated 2-Tier Database Controllers (`next24.md` Phase 5)
 *
 * Manages classic lightweight web DB GUIs (served strictly under loopback `/db/<id>/`)
 * with on-demand launch and idle auto-stop so Android stays fast and OOM-free:
 * - `phpmyadmin` (MariaDB)
 * - `adminer` (MariaDB + PostgreSQL + SQLite)
 * - `pgweb` (PostgreSQL, single Go binary on `127.0.0.1:8088`, `GODEBUG=netdns=go`)
 * - `phpredisadmin` (Redis `6379` + Valkey `6380`)
 * - `mongo-express` (MongoDB, on-demand Node process on `127.0.0.1:8089`)
 * - Built-in Explorer covers Memcached, SQLite, Redis/Valkey, PG, Mongo & SurrealDB.
 */
import { spawn } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { isPortInUse, waitForServiceReady } from "./freecode-devserver"
import { loadStackConfig } from "./freecode-stack-config"

export type DbUiControllerId = "phpmyadmin" | "adminer" | "pgweb" | "phpredisadmin" | "mongo-express"

export interface DbUiControllerSpec {
  id: DbUiControllerId
  label: string
  route: string
  engines: string[]
  mode: "static-php" | "daemon"
  port?: number
}

export const DB_UI_SPECS: Record<DbUiControllerId, DbUiControllerSpec> = {
  phpmyadmin: {
    id: "phpmyadmin",
    label: "phpMyAdmin",
    route: "/db/phpmyadmin/",
    engines: ["mariadb"],
    mode: "static-php",
  },
  adminer: {
    id: "adminer",
    label: "Adminer",
    route: "/db/adminer/",
    engines: ["mariadb", "postgresql", "sqlite"],
    mode: "static-php",
  },
  pgweb: {
    id: "pgweb",
    label: "pgweb",
    route: "/db/pgweb/",
    engines: ["postgresql"],
    mode: "daemon",
    port: 8088,
  },
  phpredisadmin: {
    id: "phpredisadmin",
    label: "phpRedisAdmin",
    route: "/db/redis/",
    engines: ["redis", "valkey"],
    mode: "static-php",
  },
  "mongo-express": {
    id: "mongo-express",
    label: "mongo-express",
    route: "/db/mongo/",
    engines: ["mongodb"],
    mode: "daemon",
    port: 8089,
  },
}

export interface DbUiStatusInfo {
  id: DbUiControllerId
  label: string
  engines: string[]
  mode: "static-php" | "daemon"
  installed: boolean
  running: boolean
  pid: number | null
  url: string
  lastActiveAt: number | null
}

const lastActivityMap = new Map<DbUiControllerId, number>()

export function touchDbUiActivity(id: DbUiControllerId, now = Date.now()): void {
  lastActivityMap.set(id, now)
}

export function getDbUiLastActivity(id: DbUiControllerId): number | null {
  return lastActivityMap.get(id) ?? null
}

function getDbUiPidFile(prefix: string, id: DbUiControllerId): string {
  return join(resolve(prefix), "var", "run", `dbui-${id}.pid`)
}

function getDbUiLogFile(prefix: string, id: DbUiControllerId): string {
  return join(resolve(prefix), "var", "log", `dbui-${id}.log`)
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

export function isDbUiInstalled(prefix: string, id: DbUiControllerId): boolean {
  const p = resolve(prefix)
  const dbuiRoot = join(p, "share", "freecode-devserver", "dbui")
  if (id === "phpmyadmin") return existsSync(join(dbuiRoot, "phpmyadmin", "index.php"))
  if (id === "adminer") return existsSync(join(dbuiRoot, "adminer", "index.php"))
  if (id === "phpredisadmin") return existsSync(join(dbuiRoot, "phpredisadmin", "index.php"))
  if (id === "pgweb") return existsSync(join(p, "bin", "pgweb"))
  return existsSync(join(p, "opt", "dbui", "mongo-express", "node_modules", "mongo-express", "app.js"))
}

export function generatePhpRedisAdminConfig(): string {
  return [
    "<?php",
    "// Managed by FREE-CODE Stack Engine v2 (loopback Redis + Valkey)",
    "$config = [",
    "    'servers' => [",
    "        ['name' => 'Redis (127.0.0.1:6379)', 'host' => '127.0.0.1', 'port' => 6379, 'filter' => '*'],",
    "        ['name' => 'Valkey (127.0.0.1:6380)', 'host' => '127.0.0.1', 'port' => 6380, 'filter' => '*'],",
    "    ],",
    "    'seperator' => ':',",
    "    'showEmptyNamespaceAsKey' => false,",
    "    'hideEmptyDBs' => false,",
    "    'maxkeylen' => 100,",
    "    'count_elements_page' => 100,",
    "    'keys' => false,",
    "    'scansize' => 1000,",
    "];",
    "",
  ].join("\n")
}

export function writePhpRedisAdminConfig(prefix: string): string | null {
  const dir = join(resolve(prefix), "share", "freecode-devserver", "dbui", "phpredisadmin", "includes")
  if (!existsSync(resolve(dir, ".."))) return null
  mkdirSync(dir, { recursive: true })
  const dst = join(dir, "config.inc.php")
  writeFileSync(dst, generatePhpRedisAdminConfig(), { mode: 0o600 })
  return dst
}

export function listDbUiStatus(prefix: string, activePort = 8080, displayHost = "127.0.0.1"): DbUiStatusInfo[] {
  const ids: DbUiControllerId[] = ["phpmyadmin", "adminer", "pgweb", "phpredisadmin", "mongo-express"]
  return ids.map((id) => {
    const spec = DB_UI_SPECS[id]
    const installed = isDbUiInstalled(prefix, id)
    const pid = spec.mode === "daemon" ? readLivePid(getDbUiPidFile(prefix, id)) : null
    return {
      id,
      label: spec.label,
      engines: spec.engines,
      mode: spec.mode,
      installed,
      running: spec.mode === "daemon" ? pid !== null : installed,
      pid,
      url: `http://${displayHost}:${activePort}${spec.route}`,
      lastActiveAt: getDbUiLastActivity(id),
    }
  })
}

export async function startDbUiController(
  prefix: string,
  id: DbUiControllerId,
  opts: { pgUrl?: string; mongoUrl?: string } = {},
): Promise<{ ok: boolean; pid?: number | null; url: string; error?: string }> {
  const p = resolve(prefix)
  const spec = DB_UI_SPECS[id]
  const cfg = loadStackConfig()
  const url = `http://127.0.0.1:${cfg.defaultPort}${spec.route}`
  if (!isDbUiInstalled(p, id)) {
    return { ok: false, url, error: `${spec.label} is not installed yet.` }
  }
  if (id === "phpredisadmin") writePhpRedisAdminConfig(p)
  if (spec.mode === "static-php") {
    touchDbUiActivity(id)
    return { ok: true, pid: null, url }
  }

  const pidFile = getDbUiPidFile(p, id)
  const existing = readLivePid(pidFile)
  if (existing) {
    touchDbUiActivity(id)
    return { ok: true, pid: existing, url }
  }

  const port = spec.port || 8088
  if (await isPortInUse("127.0.0.1", port)) {
    return { ok: false, url, error: `${spec.label} port ${port} is already in use.` }
  }

  const logPath = getDbUiLogFile(p, id)
  mkdirSync(join(p, "var", "run"), { recursive: true })
  mkdirSync(join(p, "var", "log"), { recursive: true })
  const logFd = openSync(logPath, "a")

  let bin = ""
  let args: string[] = []
  let env: NodeJS.ProcessEnv = { ...process.env }

  if (id === "pgweb") {
    bin = join(p, "bin", "pgweb")
    args = [
      "--bind=127.0.0.1",
      `--listen=${port}`,
      "--prefix=/db/pgweb",
      "--skip-open",
      ...(opts.pgUrl ? [`--url=${opts.pgUrl}`] : ["--host=127.0.0.1", "--port=5432"]),
    ]
    // Android Go DNS safeguard
    env = { ...env, GODEBUG: "netdns=go" }
  } else {
    bin = existsSync(join(p, "bin", "node")) ? join(p, "bin", "node") : "node"
    args = [join(p, "opt", "dbui", "mongo-express", "node_modules", "mongo-express", "app.js")]
    env = {
      ...env,
      ME_CONFIG_MONGODB_URL: opts.mongoUrl || "mongodb://127.0.0.1:27017",
      ME_CONFIG_SITE_BASEURL: "/db/mongo/",
      ME_CONFIG_BASICAUTH_USERNAME: "freecode",
      ME_CONFIG_BASICAUTH_PASSWORD: cfg.dbUiAuthSecret.slice(0, 16),
      VCAP_APP_HOST: "127.0.0.1",
      VCAP_APP_PORT: String(port),
    }
  }

  let exited = false
  let exitCode: number | null = null
  let exitSignal: string | null = null
  const child = spawn(bin, args, {
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env,
  })
  try {
    closeSync(logFd)
  } catch {}
  if (child.pid) writeFileSync(pidFile, `${child.pid}\n`, { mode: 0o644 })
  child.once("exit", (code, signal) => {
    exited = true
    exitCode = code
    exitSignal = signal
  })
  child.unref()

  const ready = await waitForServiceReady({
    name: spec.label,
    pidFile,
    host: "127.0.0.1",
    port,
    logPath,
    getExitInfo: () => ({ exited, code: exitCode, signal: exitSignal }),
    timeoutMs: 5000,
  })
  if (!ready.ok) {
    return { ok: false, url, error: ready.error }
  }
  touchDbUiActivity(id)
  return { ok: true, pid: ready.pid, url }
}

export async function stopDbUiController(prefix: string, id: DbUiControllerId): Promise<void> {
  const pidFile = getDbUiPidFile(prefix, id)
  const pid = readLivePid(pidFile)
  if (!pid) return
  try {
    process.kill(pid, "SIGTERM")
  } catch {}
  const deadline = Date.now() + 2000
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0)
    } catch {
      try {
        unlinkSync(pidFile)
      } catch {}
      lastActivityMap.delete(id)
      return
    }
    await new Promise((r) => setTimeout(r, 80))
  }
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
  try {
    unlinkSync(pidFile)
  } catch {}
  lastActivityMap.delete(id)
}

/**
 * Stops idle on-demand DB UI daemons (`pgweb`, `mongo-express`) to free Android RAM.
 */
export async function reapIdleDbUiControllers(
  prefix: string,
  maxIdleMs = 600_000,
  now = Date.now(),
  stopFn: (prefix: string, id: DbUiControllerId) => Promise<void> = stopDbUiController,
): Promise<DbUiControllerId[]> {
  const stopped: DbUiControllerId[] = []
  for (const id of ["pgweb", "mongo-express"] as const) {
    const last = lastActivityMap.get(id)
    if (last !== undefined && now - last >= maxIdleMs) {
      await stopFn(prefix, id)
      lastActivityMap.delete(id)
      stopped.push(id)
    }
  }
  return stopped
}
