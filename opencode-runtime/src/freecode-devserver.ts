/**
 * FREE-CODE Integrated Dev Server Core Engine (next21.md Phase 3)
 *
 * Replaces DZDEV-SERVER-dds with a zero-hardcoded-path, Android/Termux-safe,
 * security-hardened engine driven by `~/.config/freecode/devserver.json` (0600).
 *
 * Hard rules:
 * - Zero hardcoded `/data/data/com.termux/files/usr` paths (always `$PREFIX`).
 * - Default bind is `127.0.0.1` (`lan` is explicit opt-in).
 * - Random 32-byte per-device `blowfish_secret` (never hardcoded).
 * - MariaDB stays on internal `$PREFIX/var/lib/mysql` + Unix socket (`skip-networking`).
 * - Never interpolate shell strings: strict `execFile(bin, argsArray)` everywhere.
 */
import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { createServer as createNetServer } from "node:net"
import { homedir } from "node:os"
import { basename, isAbsolute, join, resolve, sep } from "node:path"
import { readRuntimeModeState } from "./freecode-runtime-mode"

export type DevServerMode = "lamp" | "lite"
export type DevServerWebEngine = "apache" | "nginx" | "lighttpd" | "lite"
export type DevServerBindMode = "localhost" | "lan"
export type DevServerPhpProfile = "laravel-dev" | "hardened"
export type DevServerFramework = "auto" | "laravel" | "php"
export type DevServerServiceTarget = "all" | "apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb"
export type DevServerServiceAction = "start" | "start-ssl" | "stop" | "restart" | "reload"
export type DevServerLogService = "apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb" | "cloudflared" | "host"

export interface DevServerTunnelInfo {
  id: string
  targetPort: number
  publicUrl: string | null
  running: boolean
  pid: number | null
  startedAt: number
  error: string | null
}

export const DEFAULT_ENGINE_PORTS = {
  apache: { http: 8080, ssl: 8443 },
  nginx: { http: 8081, ssl: 8444 },
  lighttpd: { http: 8082, ssl: 8445 },
  lite: { http: 8083 },
} as const

export interface DevServerEnginePorts {
  apache: { http: number; ssl: number }
  nginx: { http: number; ssl: number }
  lighttpd: { http: number; ssl: number }
  lite: { http: number }
}

export interface ActivePortRecord {
  preferredPort: number
  activePort: number
  preferredSslPort: number | null
  activeSslPort: number | null
  autoFallback: boolean
  reason: string | null
  updatedAt: number
}

export const DEVSERVER_STACK_PACKAGES = [
  "apache2",
  "nginx",
  "lighttpd",
  "php-fpm",
  "php-gd",
  "mariadb",
  "composer",
  "openssl-tool",
  "adminer",
  "phpmyadmin",
  "cloudflared",
] as const

export interface DevServerHost {
  name: string
  engine: DevServerWebEngine
  port: number
  sslPort: number
  root: string
  ssl: boolean
  framework: DevServerFramework
}

export interface DevServerConfig {
  version: 1
  mode: DevServerMode
  defaultEngine: DevServerWebEngine
  autoPort: boolean
  enginePorts: DevServerEnginePorts
  bindMode: DevServerBindMode
  phpProfile: DevServerPhpProfile
  defaultPort: number
  defaultSslPort: number
  defaultRoot: string
  blowfishSecret: string
  sslAutoRenew: boolean
  autoOpenBrowser: boolean
  mariadbRootPasswordSet: boolean
  hosts: DevServerHost[]
  updatedAt: number
}

export interface DevServerServiceStatus {
  id: "apache" | "nginx" | "lighttpd" | "php-fpm" | "mariadb" | "lite"
  installed: boolean
  running: boolean
  pid: number | null
  port: number | null
  sslPort: number | null
  preferredPort?: number | null
  activePort?: number | null
  autoFallback?: boolean
  reason?: string | null
  url?: string | null
  sslUrl?: string | null
  version: string
  socket?: string
}

export interface DevServerInstallState {
  running: boolean
  percent: number
  step: string
  total: number
  lines: string[]
  error: string | null
  ok: boolean | null
  updatedAt: number
}

export interface DevServerStatusSnapshot {
  config: Omit<DevServerConfig, "blowfishSecret"> & { hasBlowfishSecret: boolean }
  prefix: string
  bindHost: string
  services: Record<"apache" | "nginx" | "lighttpd" | "php-fpm" | "mariadb" | "lite", DevServerServiceStatus>
  composerVersion: string
  ssl: {
    exists: boolean
    expiresSoon: boolean
    certPath: string
    keyPath: string
  }
  dbUi: {
    adminerInstalled: boolean
    phpmyadminInstalled: boolean
    adminerUrl: string
    phpmyadminUrl: string
  }
  pack: {
    edition: string
    bundled: string[]
    dbUi: string[]
    missingPackages: string[]
  }
  cloudflared: {
    installed: boolean
    version: string
  }
  tunnels: DevServerTunnelInfo[]
  lastInstall: DevServerInstallState
  effectiveHosts: Array<
    DevServerHost & {
      resolvedFramework: "laravel" | "php"
      docRoot: string
      activePort: number
      autoFallback: boolean
      url: string
      sslUrl: string
    }
  >
}

let lastInstallState: DevServerInstallState = {
  running: false,
  percent: 0,
  step: "",
  total: 0,
  lines: [],
  error: null,
  ok: null,
  updatedAt: 0,
}

function snapshotInstallState(): DevServerInstallState {
  return {
    ...lastInstallState,
    lines: [...lastInstallState.lines],
  }
}

export type DevServerEventEmitter = (eventType: string, payload: Record<string, unknown>) => void

let eventEmitter: DevServerEventEmitter | null = null

export function setDevServerEventEmitter(fn: DevServerEventEmitter | null): void {
  eventEmitter = fn
}

function emitUpdated(payload: Record<string, unknown>): void {
  if (!eventEmitter) return
  try {
    eventEmitter("freecode.devserver.updated", { ...payload, ts: Date.now() })
  } catch {
    // Non-fatal SSE fan-out
  }
}

export function getDevServerPrefix(): string {
  const raw = (process.env.PREFIX || "").trim()
  if (raw) return resolve(raw)
  return "/data/data/dev.freecode.app/files/usr"
}

export function getDevServerConfigDir(): string {
  const base = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config")
  return join(base, "freecode")
}

export function getDevServerConfigPath(): string {
  return join(getDevServerConfigDir(), "devserver.json")
}

export function getDefaultDocRoot(): string {
  const activeRoot = (process.env.FREECODE_ACTIVE_ROOT || "").trim()
  if (activeRoot) return join(resolve(activeRoot), "htdocs")
  return join(homedir(), "workspace", "htdocs")
}

export function getBindAddress(bindMode: DevServerBindMode): string {
  return bindMode === "lan" ? "0.0.0.0" : "127.0.0.1"
}

export function validateHostSlug(raw: string): string {
  const clean = String(raw || "").trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(clean)) {
    throw new Error(`Invalid host name "${raw}". Use lowercase letters, numbers, '-' or '_' only.`)
  }
  return clean
}

export function validatePort(raw: unknown, fallback?: number): number {
  const n = raw === undefined || raw === null || raw === "" ? fallback : Number(raw)
  if (!Number.isInteger(n) || (n as number) < 1024 || (n as number) > 65535) {
    throw new Error(`Invalid port "${String(raw)}". Must be an integer between 1024 and 65535.`)
  }
  return n as number
}

export function normalizeAndValidateRoot(raw: string): string {
  const trimmed = String(raw || "").trim()
  if (!trimmed || trimmed.includes("\0") || /[\r\n]/.test(trimmed)) {
    throw new Error("Invalid document root path.")
  }
  if (!isAbsolute(trimmed)) {
    throw new Error("Document root must be an absolute path.")
  }
  return resolve(trimmed)
}

export function detectFramework(root: string): "laravel" | "php" {
  try {
    if (existsSync(join(root, "public", "index.php")) && existsSync(join(root, "artisan"))) {
      return "laravel"
    }
  } catch {
    // Fallback to plain php
  }
  return "php"
}

export function resolveEffectiveDocRoot(host: Pick<DevServerHost, "root" | "framework">): {
  resolvedFramework: "laravel" | "php"
  docRoot: string
} {
  const fw = host.framework === "auto" ? detectFramework(host.root) : host.framework
  if (fw === "laravel") {
    const pub = join(host.root, "public")
    if (existsSync(pub) || host.framework === "laravel") {
      return { resolvedFramework: "laravel", docRoot: pub }
    }
  }
  return { resolvedFramework: "php", docRoot: host.root }
}

function escapeApacheQuoted(val: string): string {
  return val.replace(/[\r\n\0]/g, "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

function escapePhpSingleQuoted(val: string): string {
  return val.replace(/[\r\n\0]/g, "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")
}

function atomicWriteFile(filePath: string, content: string, mode = 0o600): void {
  mkdirSync(join(filePath, ".."), { recursive: true })
  const tmp = `${filePath}.tmp.${process.pid}`
  writeFileSync(tmp, content, { encoding: "utf8", mode })
  renameSync(tmp, filePath)
  try {
    chmodSync(filePath, mode)
  } catch {
    // Ignore on filesystems without chmod support
  }
}

function cloneDefaultEnginePorts(): DevServerEnginePorts {
  return {
    apache: { ...DEFAULT_ENGINE_PORTS.apache },
    nginx: { ...DEFAULT_ENGINE_PORTS.nginx },
    lighttpd: { ...DEFAULT_ENGINE_PORTS.lighttpd },
    lite: { ...DEFAULT_ENGINE_PORTS.lite },
  }
}

export function isWebEngine(raw: unknown): raw is DevServerWebEngine {
  return raw === "apache" || raw === "nginx" || raw === "lighttpd" || raw === "lite"
}

export function createDefaultDevServerConfig(defaultRoot = getDefaultDocRoot()): DevServerConfig {
  return {
    version: 1,
    mode: "lamp",
    defaultEngine: "apache",
    autoPort: true,
    enginePorts: cloneDefaultEnginePorts(),
    bindMode: "localhost",
    phpProfile: "laravel-dev",
    defaultPort: DEFAULT_ENGINE_PORTS.apache.http,
    defaultSslPort: DEFAULT_ENGINE_PORTS.apache.ssl,
    defaultRoot: resolve(defaultRoot),
    blowfishSecret: randomBytes(32).toString("hex"),
    sslAutoRenew: true,
    autoOpenBrowser: true,
    mariadbRootPasswordSet: false,
    hosts: [
      {
        name: "default",
        engine: "apache",
        port: DEFAULT_ENGINE_PORTS.apache.http,
        sslPort: DEFAULT_ENGINE_PORTS.apache.ssl,
        root: resolve(defaultRoot),
        ssl: false,
        framework: "auto",
      },
    ],
    updatedAt: Date.now(),
  }
}

function sanitizeConfig(raw: unknown): DevServerConfig {
  const base = createDefaultDevServerConfig()
  if (!raw || typeof raw !== "object") return base
  const obj = raw as Record<string, unknown>

  const mode: DevServerMode = obj.mode === "lite" ? "lite" : "lamp"
  const defaultEngine: DevServerWebEngine = isWebEngine(obj.defaultEngine)
    ? obj.defaultEngine
    : mode === "lite"
      ? "lite"
      : "apache"
  const autoPort = obj.autoPort !== false
  const enginePorts = cloneDefaultEnginePorts()
  if (obj.enginePorts && typeof obj.enginePorts === "object") {
    const ep = obj.enginePorts as Record<string, Record<string, unknown> | undefined>
    try {
      if (ep.apache?.http !== undefined) enginePorts.apache.http = validatePort(ep.apache.http)
    } catch {}
    try {
      if (ep.apache?.ssl !== undefined) enginePorts.apache.ssl = validatePort(ep.apache.ssl)
    } catch {}
    try {
      if (ep.nginx?.http !== undefined) enginePorts.nginx.http = validatePort(ep.nginx.http)
    } catch {}
    try {
      if (ep.nginx?.ssl !== undefined) enginePorts.nginx.ssl = validatePort(ep.nginx.ssl)
    } catch {}
    try {
      if (ep.lighttpd?.http !== undefined) enginePorts.lighttpd.http = validatePort(ep.lighttpd.http)
    } catch {}
    try {
      if (ep.lighttpd?.ssl !== undefined) enginePorts.lighttpd.ssl = validatePort(ep.lighttpd.ssl)
    } catch {}
    try {
      if (ep.lite?.http !== undefined) enginePorts.lite.http = validatePort(ep.lite.http)
    } catch {}
  }

  const bindMode: DevServerBindMode = obj.bindMode === "lan" ? "lan" : "localhost"
  const phpProfile: DevServerPhpProfile = obj.phpProfile === "hardened" ? "hardened" : "laravel-dev"
  let defaultPort = enginePorts.apache.http
  let defaultSslPort = enginePorts.apache.ssl
  let defaultRoot = base.defaultRoot
  try {
    defaultPort = validatePort(obj.defaultPort, enginePorts.apache.http)
  } catch {}
  try {
    defaultSslPort = validatePort(obj.defaultSslPort, enginePorts.apache.ssl)
  } catch {}
  if (typeof obj.defaultRoot === "string") {
    try {
      defaultRoot = normalizeAndValidateRoot(obj.defaultRoot)
    } catch {}
  }

  const blowfishSecret =
    typeof obj.blowfishSecret === "string" && /^[0-9a-f]{64}$/i.test(obj.blowfishSecret)
      ? obj.blowfishSecret.toLowerCase()
      : base.blowfishSecret

  const seenNames = new Set<string>()
  const seenPorts = new Set<number>()
  const hosts: DevServerHost[] = []

  if (Array.isArray(obj.hosts)) {
    for (const entry of obj.hosts) {
      if (!entry || typeof entry !== "object") continue
      const h = entry as Record<string, unknown>
      try {
        const name = validateHostSlug(String(h.name || ""))
        const engine: DevServerWebEngine = isWebEngine(h.engine) ? h.engine : defaultEngine === "lite" ? "apache" : defaultEngine
        const port = validatePort(h.port)
        const sslPort = validatePort(h.sslPort, Math.min(65535, port + 363))
        const root = normalizeAndValidateRoot(String(h.root || defaultRoot))
        const fw: DevServerFramework =
          h.framework === "laravel" || h.framework === "php" ? h.framework : "auto"
        if (seenNames.has(name) || seenPorts.has(port)) continue
        seenNames.add(name)
        seenPorts.add(port)
        hosts.push({
          name,
          engine,
          port,
          sslPort,
          root,
          ssl: Boolean(h.ssl),
          framework: fw,
        })
      } catch {
        // Drop malformed host entry
      }
    }
  }

  if (!hosts.some((h) => h.name === "default")) {
    const port = seenPorts.has(defaultPort) ? 8080 : defaultPort
    hosts.unshift({
      name: "default",
      engine: "apache",
      port,
      sslPort: defaultSslPort,
      root: defaultRoot,
      ssl: false,
      framework: "auto",
    })
  }

  return {
    version: 1,
    mode,
    defaultEngine,
    autoPort,
    enginePorts,
    bindMode,
    phpProfile,
    defaultPort,
    defaultSslPort,
    defaultRoot,
    blowfishSecret,
    sslAutoRenew: obj.sslAutoRenew !== false,
    autoOpenBrowser: obj.autoOpenBrowser !== false,
    mariadbRootPasswordSet: Boolean(obj.mariadbRootPasswordSet),
    hosts,
    updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now(),
  }
}

export function loadDevServerConfig(): DevServerConfig {
  const cfgPath = getDevServerConfigPath()
  if (existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(readFileSync(cfgPath, "utf8"))
      return sanitizeConfig(parsed)
    } catch {
      // Recover cleanly with fresh valid config
    }
  }
  const fresh = createDefaultDevServerConfig()
  saveDevServerConfig(fresh)
  return fresh
}

export function saveDevServerConfig(config: DevServerConfig): DevServerConfig {
  const normalized: DevServerConfig = {
    ...sanitizeConfig(config),
    updatedAt: Date.now(),
  }
  atomicWriteFile(getDevServerConfigPath(), JSON.stringify(normalized, null, 2) + "\n", 0o600)
  return normalized
}

export function publicConfigSnapshot(
  config: DevServerConfig,
): Omit<DevServerConfig, "blowfishSecret"> & { hasBlowfishSecret: boolean } {
  const { blowfishSecret, ...rest } = config
  return { ...rest, hasBlowfishSecret: Boolean(blowfishSecret) }
}

// ================= ANDROID-SAFE MULTI-PORT PROBE & MUTEX (next24.md Phase 2) =================

type RuntimePortsMap = Partial<Record<DevServerWebEngine, ActivePortRecord>>

function getRuntimePortsPath(prefix: string): string {
  return join(resolve(prefix), "var", "run", "freecode-ports.json")
}

export function readRuntimePorts(prefix: string): RuntimePortsMap {
  const filePath = getRuntimePortsPath(prefix)
  if (!existsSync(filePath)) return {}
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown
    if (!raw || typeof raw !== "object") return {}
    return raw as RuntimePortsMap
  } catch {
    return {}
  }
}

function writeRuntimePorts(prefix: string, map: RuntimePortsMap): void {
  atomicWriteFile(getRuntimePortsPath(prefix), JSON.stringify(map, null, 2) + "\n", 0o600)
}

function getGatewayReservedPort(): number {
  const raw = Number(process.env.FREECODE_GATEWAY_PORT || process.env.OPENCODE_PORT || 4096)
  return Number.isInteger(raw) && raw >= 1024 && raw <= 65535 ? raw : 4096
}

/**
 * Android 10+ blocks /proc/net/tcp, lsof, and ss for non-root apps via SELinux.
 * A real net.createServer() loopback/bind probe is 100% reliable without root.
 */
export function isPortFree(port: number, bindHost = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolvePromise) => {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      resolvePromise(false)
      return
    }
    const server = createNetServer()
    let settled = false
    const done = (free: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        server.close()
      } catch {}
      resolvePromise(free)
    }
    const timer = setTimeout(() => done(false), 500)
    server.once("error", () => done(false))
    server.listen({ port, host: bindHost, exclusive: true }, () => {
      server.close(() => done(true))
    })
  })
}

let portAllocChain: Promise<unknown> = Promise.resolve()

export function withPortAllocLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = portAllocChain.then(fn, fn)
  portAllocChain = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

export async function findFreePort(
  preferredPort: number,
  bindHost: string,
  options: { autoPort?: boolean; reserved?: Set<number>; maxScan?: number } = {},
): Promise<{ port: number; autoFallback: boolean; reason: string | null }> {
  const autoPort = options.autoPort !== false
  const reserved = options.reserved ?? new Set<number>()
  const maxScan = Math.min(200, Math.max(1, options.maxScan ?? 50))
  const start = Math.max(1024, Math.min(65535, Math.floor(preferredPort)))

  const check = async (candidate: number) => {
    if (candidate < 1024 || candidate > 65535 || reserved.has(candidate)) return false
    return isPortFree(candidate, bindHost)
  }

  if (await check(start)) {
    return { port: start, autoFallback: false, reason: null }
  }
  if (!autoPort) {
    throw new Error(`Port ${start} is already in use (enable Auto Port or pick another port).`)
  }
  for (let offset = 1; offset <= maxScan; offset++) {
    const candidate = start + offset
    if (candidate > 65535) break
    if (await check(candidate)) {
      return {
        port: candidate,
        autoFallback: true,
        reason: `${start} busy -> auto-selected ${candidate}`,
      }
    }
  }
  throw new Error(`No free port found near ${start} (scanned +${maxScan}).`)
}

function getEnginePreferredPorts(state: DevServerConfig, engine: DevServerWebEngine): { http: number; ssl: number | null } {
  if (engine === "apache") return { http: state.enginePorts.apache.http, ssl: state.enginePorts.apache.ssl }
  if (engine === "nginx") return { http: state.enginePorts.nginx.http, ssl: state.enginePorts.nginx.ssl }
  if (engine === "lighttpd") return { http: state.enginePorts.lighttpd.http, ssl: state.enginePorts.lighttpd.ssl }
  return { http: state.enginePorts.lite.http, ssl: null }
}

function getEffectiveEnginePort(
  state: DevServerConfig,
  engine: DevServerWebEngine,
  runtimePorts: RuntimePortsMap,
): { http: number; ssl: number | null; autoFallback: boolean; reason: string | null } {
  const pref = getEnginePreferredPorts(state, engine)
  const rec = runtimePorts[engine]
  if (rec && Number.isInteger(rec.activePort)) {
    return {
      http: rec.activePort,
      ssl: rec.activeSslPort ?? pref.ssl,
      autoFallback: Boolean(rec.autoFallback),
      reason: rec.reason ?? null,
    }
  }
  return { http: pref.http, ssl: pref.ssl, autoFallback: false, reason: null }
}

// ================= DYNAMIC CONFIG GENERATORS (ZERO HARDCODED TERMUX PATHS) =================

export function detectApacheMpmModule(prefix: string): { moduleName: string; fileName: string } {
  const modDir = join(resolve(prefix), "libexec", "apache2")
  if (existsSync(join(modDir, "mod_mpm_prefork.so"))) {
    return { moduleName: "mpm_prefork_module", fileName: "mod_mpm_prefork.so" }
  }
  if (existsSync(join(modDir, "mod_mpm_worker.so"))) {
    return { moduleName: "mpm_worker_module", fileName: "mod_mpm_worker.so" }
  }
  if (existsSync(join(modDir, "mod_mpm_event.so"))) {
    return { moduleName: "mpm_event_module", fileName: "mod_mpm_event.so" }
  }
  // Termux Apache2 ships prefork and worker (no event MPM)
  return { moduleName: "mpm_prefork_module", fileName: "mod_mpm_prefork.so" }
}

export function generateHttpdConf(
  prefix: string,
  state: DevServerConfig,
  runtimePorts: RuntimePortsMap = {},
): string {
  const p = resolve(prefix)
  const bindHost = getBindAddress(state.bindMode)
  const apachePort = getEffectiveEnginePort(state, "apache", runtimePorts).http
  const listenPorts = new Set<number>([apachePort])
  for (const h of state.hosts) {
    if ((h.engine || "apache") !== "apache") continue
    if (h.port >= 1024 && h.port <= 65535) listenPorts.add(h.port)
  }
  const listenLines = Array.from(listenPorts)
    .sort((a, b) => a - b)
    .map((port) => `Listen ${bindHost}:${port}`)
    .join("\n")

  const defaultHost = state.hosts.find((h) => h.name === "default") ?? state.hosts[0]
  const { docRoot } = resolveEffectiveDocRoot(defaultHost)
  const safeDocRoot = escapeApacheQuoted(docRoot)
  const safePrefix = escapeApacheQuoted(p)
  const fpmSock = escapeApacheQuoted(join(p, "var", "run", "php-fpm.sock"))
  const mpm = detectApacheMpmModule(p)

  return [
    "# Managed by FREE-CODE Dev Server — do not hardcode Termux paths",
    `ServerRoot "${safePrefix}"`,
    `ServerName localhost:${apachePort}`,
    `PidFile "${safePrefix}/var/run/apache2.pid"`,
    "",
    listenLines,
    "",
    `LoadModule ${mpm.moduleName} libexec/apache2/${mpm.fileName}`,
    "LoadModule authn_core_module libexec/apache2/mod_authn_core.so",
    "LoadModule authz_core_module libexec/apache2/mod_authz_core.so",
    "LoadModule authz_host_module libexec/apache2/mod_authz_host.so",
    "LoadModule dir_module libexec/apache2/mod_dir.so",
    "LoadModule mime_module libexec/apache2/mod_mime.so",
    "LoadModule log_config_module libexec/apache2/mod_log_config.so",
    "LoadModule unixd_module libexec/apache2/mod_unixd.so",
    "LoadModule alias_module libexec/apache2/mod_alias.so",
    "LoadModule headers_module libexec/apache2/mod_headers.so",
    "LoadModule env_module libexec/apache2/mod_env.so",
    "LoadModule setenvif_module libexec/apache2/mod_setenvif.so",
    "LoadModule rewrite_module libexec/apache2/mod_rewrite.so",
    "LoadModule proxy_module libexec/apache2/mod_proxy.so",
    "LoadModule proxy_fcgi_module libexec/apache2/mod_proxy_fcgi.so",
    "LoadModule socache_shmcb_module libexec/apache2/mod_socache_shmcb.so",
    "LoadModule ssl_module libexec/apache2/mod_ssl.so",
    "",
    "<IfModule mpm_prefork_module>",
    "    StartServers 1",
    "    MinSpareServers 1",
    "    MaxSpareServers 2",
    "    MaxRequestWorkers 8",
    "</IfModule>",
    "",
    `DocumentRoot "${safeDocRoot}"`,
    `<Directory "${safeDocRoot}">`,
    "    Options Indexes FollowSymLinks",
    "    AllowOverride All",
    "    Require all granted",
    "</Directory>",
    "",
    "DirectoryIndex index.php index.html index.htm",
    `TypesConfig "${safePrefix}/etc/apache2/mime.types"`,
    `ErrorLog "${safePrefix}/var/log/apache2/error.log"`,
    "LogLevel warn",
    `CustomLog "${safePrefix}/var/log/apache2/access.log" combined`,
    "",
    `<FilesMatch \\.php$>`,
    `    SetHandler "proxy:unix:${fpmSock}|fcgi://localhost/"`,
    "</FilesMatch>",
    "",
    // IncludeOptional guarantees virtual hosts & SSL configs load cleanly (fixes DZDEV-SERVER-dds bug #2)
    "IncludeOptional etc/apache2/conf.d/*.conf",
    "",
  ].join("\n")
}

export function generateHttpdSslConf(
  prefix: string,
  state: DevServerConfig,
  runtimePorts: RuntimePortsMap = {},
): string {
  const p = resolve(prefix)
  const bindHost = getBindAddress(state.bindMode)
  const apacheSslPort = getEffectiveEnginePort(state, "apache", runtimePorts).ssl ?? state.enginePorts.apache.ssl
  const apacheHosts = state.hosts.filter((h) => (h.engine || "apache") === "apache")
  const sslPorts = new Set<number>()
  if (apacheHosts.some((h) => h.ssl)) {
    sslPorts.add(apacheSslPort)
    for (const h of apacheHosts) {
      if (h.ssl && h.sslPort >= 1024 && h.sslPort <= 65535) sslPorts.add(h.sslPort)
    }
  }
  const rawCertPath = join(p, "etc", "apache2", "server.crt")
  const rawKeyPath = join(p, "etc", "apache2", "server.key")
  if (sslPorts.size === 0) {
    return [
      "# Managed by FREE-CODE Dev Server — TLS 1.2/1.3 only",
      `# No SSL hosts active (default port ${state.defaultSslPort})`,
      "",
    ].join("\n")
  }
  if (!existsSync(rawCertPath) || !existsSync(rawKeyPath)) {
    return [
      "# Managed by FREE-CODE Dev Server — TLS 1.2/1.3 only",
      "# SSL disabled until server.crt and server.key are generated",
      "",
    ].join("\n")
  }

  const safePrefix = escapeApacheQuoted(p)
  const certPath = escapeApacheQuoted(rawCertPath)
  const keyPath = escapeApacheQuoted(rawKeyPath)
  const listenLines = Array.from(sslPorts)
    .sort((a, b) => a - b)
    .map((port) => `Listen ${bindHost}:${port}`)
    .join("\n")

  return [
    "# Managed by FREE-CODE Dev Server — TLS 1.2/1.3 only",
    listenLines,
    "SSLProtocol -all +TLSv1.2 +TLSv1.3",
    "SSLHonorCipherOrder on",
    `SSLCertificateFile "${certPath}"`,
    `SSLCertificateKeyFile "${keyPath}"`,
    `SSLSessionCache "shmcb:${safePrefix}/var/run/ssl_scache(512000)"`,
    "",
  ].join("\n")
}

export function generateVhostsConf(
  prefix: string,
  state: DevServerConfig,
  runtimePorts: RuntimePortsMap = {},
): string {
  const p = resolve(prefix)
  const safePrefix = escapeApacheQuoted(p)
  const fpmSock = escapeApacheQuoted(join(p, "var", "run", "php-fpm.sock"))
  const adminerDir = join(p, "share", "freecode-devserver", "dbui", "adminer")
  const pmaDir = join(p, "share", "freecode-devserver", "dbui", "phpmyadmin")
  const blocks: string[] = ["# Managed by FREE-CODE Dev Server — Apache Virtual Hosts"]
  const usedPorts = new Set<number>()
  const certExists = existsSync(join(p, "etc", "apache2", "server.crt")) && existsSync(join(p, "etc", "apache2", "server.key"))
  const apacheEff = getEffectiveEnginePort(state, "apache", runtimePorts)

  for (const rawHost of state.hosts) {
    if ((rawHost.engine || "apache") !== "apache") continue
    const name = validateHostSlug(rawHost.name)
    const port = name === "default" ? apacheEff.http : validatePort(rawHost.port)
    if (usedPorts.has(port)) continue
    usedPorts.add(port)
    const root = normalizeAndValidateRoot(rawHost.root)
    const { docRoot } = resolveEffectiveDocRoot({ root, framework: rawHost.framework })
    const safeDoc = escapeApacheQuoted(docRoot)
    const errLog = escapeApacheQuoted(join(p, "var", "log", "apache2", `${name}-error.log`))
    const accLog = escapeApacheQuoted(join(p, "var", "log", "apache2", `${name}-access.log`))

    const dbAliases = [
      `    Alias /adminer "${escapeApacheQuoted(adminerDir)}"`,
      `    Alias /phpmyadmin "${escapeApacheQuoted(pmaDir)}"`,
      `    <Directory "${escapeApacheQuoted(adminerDir)}">`,
      "        AllowOverride None",
      "        Require all granted",
      "    </Directory>",
      `    <Directory "${escapeApacheQuoted(pmaDir)}">`,
      "        AllowOverride All",
      "        Require all granted",
      "    </Directory>",
    ].join("\n")

    blocks.push(
      [
        `<VirtualHost *:${port}>`,
        `    ServerName ${name}.localhost`,
        `    DocumentRoot "${safeDoc}"`,
        `    <Directory "${safeDoc}">`,
        "        Options Indexes FollowSymLinks",
        "        AllowOverride All",
        "        Require all granted",
        "    </Directory>",
        `    <FilesMatch \\.php$>`,
        `        SetHandler "proxy:unix:${fpmSock}|fcgi://localhost/"`,
        "    </FilesMatch>",
        dbAliases,
        `    ErrorLog "${errLog}"`,
        `    CustomLog "${accLog}" combined`,
        "</VirtualHost>",
      ].join("\n"),
    )

    if (rawHost.ssl && certExists) {
      const sslPort = validatePort(rawHost.sslPort, state.defaultSslPort)
      blocks.push(
        [
          `<VirtualHost *:${sslPort}>`,
          `    ServerName ${name}.localhost`,
          `    DocumentRoot "${safeDoc}"`,
          "    SSLEngine on",
          `    SSLCertificateFile "${safePrefix}/etc/apache2/server.crt"`,
          `    SSLCertificateKeyFile "${safePrefix}/etc/apache2/server.key"`,
          `    <Directory "${safeDoc}">`,
          "        Options Indexes FollowSymLinks",
          "        AllowOverride All",
          "        Require all granted",
          "    </Directory>",
          `    <FilesMatch \\.php$>`,
          `        SetHandler "proxy:unix:${fpmSock}|fcgi://localhost/"`,
          "    </FilesMatch>",
          dbAliases,
          `    ErrorLog "${errLog}"`,
          `    CustomLog "${accLog}" combined`,
          "</VirtualHost>",
        ].join("\n"),
      )
    }
  }

  return blocks.join("\n\n") + "\n"
}

export function generatePhpIni(prefix: string, state: DevServerConfig): string {
  const p = resolve(prefix)
  const tmpDir = join(p, "tmp")
  const isHardened = state.phpProfile === "hardened"
  return [
    "; Managed by FREE-CODE Dev Server",
    `error_log = "${tmpDir}/php-error.log"`,
    `sys_temp_dir = "${tmpDir}"`,
    `upload_tmp_dir = "${tmpDir}"`,
    `session.save_path = "${tmpDir}"`,
    `opcache.lockfile_path = "${tmpDir}"`,
    "memory_limit = 256M",
    "upload_max_filesize = 64M",
    "post_max_size = 64M",
    "max_execution_time = 120",
    "date.timezone = UTC",
    isHardened ? "display_errors = Off" : "display_errors = On",
    isHardened ? "log_errors = On" : "log_errors = On",
    isHardened ? "allow_url_fopen = Off" : "allow_url_fopen = On",
    isHardened
      ? "disable_functions = exec,passthru,shell_exec,system,proc_open,popen"
      : "disable_functions =",
    "opcache.enable = 1",
    "opcache.enable_cli = 0",
    "",
  ].join("\n")
}

export function generatePhpFpmConf(prefix: string): string {
  const p = resolve(prefix)
  return [
    "; Managed by FREE-CODE Dev Server",
    "[global]",
    `pid = ${join(p, "var", "run", "php-fpm.pid")}`,
    `error_log = ${join(p, "var", "log", "php-fpm.log")}`,
    "daemonize = yes",
    "",
    "[www]",
    `listen = ${join(p, "var", "run", "php-fpm.sock")}`,
    "listen.mode = 0660",
    "pm = ondemand",
    "pm.max_children = 6",
    "pm.process_idle_timeout = 15s",
    "pm.max_requests = 200",
    "",
  ].join("\n")
}

export function generateMariaDbCnf(prefix: string): string {
  const p = resolve(prefix)
  return [
    "# Managed by FREE-CODE Dev Server — internal Unix socket only (Android safe)",
    "[mariadbd]",
    "skip-networking",
    `datadir = ${join(p, "var", "lib", "mysql")}`,
    `tmpdir = ${join(p, "tmp")}`,
    `socket = ${join(p, "var", "run", "mysqld.sock")}`,
    `pid-file = ${join(p, "var", "run", "mariadb.pid")}`,
    `log-error = ${join(p, "var", "log", "mariadb.log")}`,
    "innodb_buffer_pool_size = 64M",
    "max_connections = 32",
    "character-set-server = utf8mb4",
    "collation-server = utf8mb4_unicode_ci",
    "",
    "[client]",
    `socket = ${join(p, "var", "run", "mysqld.sock")}`,
    "",
  ].join("\n")
}

export function generatePhpMyAdminConfig(prefix: string, state: DevServerConfig): string {
  const p = resolve(prefix)
  const sock = escapePhpSingleQuoted(join(p, "var", "run", "mysqld.sock"))
  const secret = escapePhpSingleQuoted(state.blowfishSecret)
  const allowNoPw = state.mariadbRootPasswordSet || state.bindMode === "lan" ? "false" : "true"
  return [
    "<?php",
    "/* Managed by FREE-CODE Dev Server */",
    `$cfg['blowfish_secret'] = '${secret}';`,
    "$i = 1;",
    "$cfg['Servers'][$i]['auth_type'] = 'cookie';",
    "$cfg['Servers'][$i]['host'] = 'localhost';",
    `$cfg['Servers'][$i]['socket'] = '${sock}';`,
    "$cfg['Servers'][$i]['compress'] = false;",
    `$cfg['Servers'][$i]['AllowNoPassword'] = ${allowNoPw};`,
    `$cfg['TempDir'] = '${escapePhpSingleQuoted(join(p, "tmp", "phpmyadmin"))}';`,
    "",
  ].join("\n")
}

export function generateNginxConf(
  prefix: string,
  state: DevServerConfig,
  runtimePorts: RuntimePortsMap = {},
): string {
  const p = resolve(prefix)
  const bindHost = getBindAddress(state.bindMode)
  const fpmSock = join(p, "var", "run", "php-fpm.sock")
  const tmpNginx = join(p, "tmp", "nginx")
  const mimePath = join(p, "etc", "nginx", "mime.types")
  const adminerDir = join(p, "share", "freecode-devserver", "dbui", "adminer")
  const pmaDir = join(p, "share", "freecode-devserver", "dbui", "phpmyadmin")
  const certPath = join(p, "etc", "apache2", "server.crt")
  const keyPath = join(p, "etc", "apache2", "server.key")
  const certExists = existsSync(certPath) && existsSync(keyPath)
  const nginxEff = getEffectiveEnginePort(state, "nginx", runtimePorts)

  const defaultHost = state.hosts.find((h) => h.name === "default") ?? state.hosts[0]
  const nginxHosts = state.hosts.filter((h) => h.engine === "nginx")
  const serverEntries: Array<{
    name: string
    port: number
    sslPort: number | null
    root: string
    framework: DevServerFramework
    ssl: boolean
  }> = []
  const usedPorts = new Set<number>()

  if (!nginxHosts.some((h) => h.port === nginxEff.http)) {
    serverEntries.push({
      name: "nginx-default",
      port: nginxEff.http,
      sslPort: nginxEff.ssl,
      root: defaultHost.root,
      framework: defaultHost.framework,
      ssl: Boolean(defaultHost.ssl && certExists),
    })
    usedPorts.add(nginxEff.http)
  }
  for (const h of nginxHosts) {
    if (usedPorts.has(h.port)) continue
    usedPorts.add(h.port)
    serverEntries.push({
      name: validateHostSlug(h.name),
      port: h.port,
      sslPort: h.sslPort,
      root: h.root,
      framework: h.framework,
      ssl: Boolean(h.ssl && certExists),
    })
  }

  const serverBlocks = serverEntries.map((entry) => {
    const { resolvedFramework, docRoot } = resolveEffectiveDocRoot({
      root: entry.root,
      framework: entry.framework,
    })
    const tryFiles =
      resolvedFramework === "laravel"
        ? "try_files $uri $uri/ /index.php?$query_string;"
        : "try_files $uri $uri/ /index.php?$args;"
    const listenSsl =
      entry.ssl && entry.sslPort
        ? [
            `        listen ${bindHost}:${entry.sslPort} ssl;`,
            `        ssl_certificate "${certPath}";`,
            `        ssl_certificate_key "${keyPath}";`,
            "        ssl_protocols TLSv1.2 TLSv1.3;",
          ]
        : []
    return [
      "    server {",
      `        listen ${bindHost}:${entry.port};`,
      ...listenSsl,
      `        server_name ${entry.name}.localhost localhost;`,
      `        root "${docRoot}";`,
      "        index index.php index.html index.htm;",
      "",
      "        location / {",
      `            ${tryFiles}`,
      "        }",
      "",
      "        location /adminer {",
      `            alias "${adminerDir}";`,
      "            index index.php;",
      "            location ~ \\.php$ {",
      `                fastcgi_pass unix:${fpmSock};`,
      "                fastcgi_param SCRIPT_FILENAME $request_filename;",
      "                fastcgi_param QUERY_STRING $query_string;",
      "                fastcgi_param REQUEST_METHOD $request_method;",
      "                fastcgi_param CONTENT_TYPE $content_type;",
      "                fastcgi_param CONTENT_LENGTH $content_length;",
      "                fastcgi_param REQUEST_URI $request_uri;",
      "                fastcgi_param DOCUMENT_URI $document_uri;",
      "                fastcgi_param SERVER_PROTOCOL $server_protocol;",
      "            }",
      "        }",
      "",
      "        location /phpmyadmin {",
      `            alias "${pmaDir}";`,
      "            index index.php;",
      "            location ~ \\.php$ {",
      `                fastcgi_pass unix:${fpmSock};`,
      "                fastcgi_param SCRIPT_FILENAME $request_filename;",
      "                fastcgi_param QUERY_STRING $query_string;",
      "                fastcgi_param REQUEST_METHOD $request_method;",
      "                fastcgi_param CONTENT_TYPE $content_type;",
      "                fastcgi_param CONTENT_LENGTH $content_length;",
      "                fastcgi_param REQUEST_URI $request_uri;",
      "                fastcgi_param DOCUMENT_URI $document_uri;",
      "                fastcgi_param SERVER_PROTOCOL $server_protocol;",
      "            }",
      "        }",
      "",
      "        location ~ \\.php$ {",
      `            fastcgi_pass unix:${fpmSock};`,
      "            fastcgi_index index.php;",
      "            fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;",
      "            fastcgi_param QUERY_STRING $query_string;",
      "            fastcgi_param REQUEST_METHOD $request_method;",
      "            fastcgi_param CONTENT_TYPE $content_type;",
      "            fastcgi_param CONTENT_LENGTH $content_length;",
      "            fastcgi_param SCRIPT_NAME $fastcgi_script_name;",
      "            fastcgi_param REQUEST_URI $request_uri;",
      "            fastcgi_param DOCUMENT_URI $document_uri;",
      "            fastcgi_param DOCUMENT_ROOT $document_root;",
      "            fastcgi_param SERVER_PROTOCOL $server_protocol;",
      "            fastcgi_param HTTPS $https if_not_empty;",
      "            fastcgi_param SERVER_NAME $server_name;",
      "            fastcgi_param SERVER_PORT $server_port;",
      "        }",
      "",
      "        location ~ /\\.(?!well-known).* {",
      "            deny all;",
      "        }",
      "    }",
    ].join("\n")
  })

  const mimeLine = existsSync(mimePath)
    ? `    include "${mimePath}";`
    : "    types { text/html html htm; text/css css; application/javascript js; application/json json; image/svg+xml svg; image/png png; image/jpeg jpg jpeg; }"

  return [
    "# Managed by FREE-CODE Dev Server — Nginx (Android non-root safe, zero hardcoded Termux paths)",
    "worker_processes 1;",
    `pid "${join(p, "var", "run", "nginx.pid")}";`,
    `error_log "${join(p, "var", "log", "nginx", "error.log")}" warn;`,
    "",
    "events {",
    "    worker_connections 256;",
    "}",
    "",
    "http {",
    mimeLine,
    "    default_type application/octet-stream;",
    `    access_log "${join(p, "var", "log", "nginx", "access.log")}";`,
    `    client_body_temp_path "${join(tmpNginx, "body")}";`,
    `    proxy_temp_path "${join(tmpNginx, "proxy")}";`,
    `    fastcgi_temp_path "${join(tmpNginx, "fastcgi")}";`,
    `    uwsgi_temp_path "${join(tmpNginx, "uwsgi")}";`,
    `    scgi_temp_path "${join(tmpNginx, "scgi")}";`,
    "    sendfile on;",
    "    keepalive_timeout 30;",
    "    client_max_body_size 64M;",
    "",
    serverBlocks.join("\n\n"),
    "}",
    "",
  ].join("\n")
}

export function generateLighttpdConf(
  prefix: string,
  state: DevServerConfig,
  runtimePorts: RuntimePortsMap = {},
): string {
  const p = resolve(prefix)
  const bindHost = getBindAddress(state.bindMode)
  const fpmSock = join(p, "var", "run", "php-fpm.sock")
  const adminerDir = join(p, "share", "freecode-devserver", "dbui", "adminer")
  const pmaDir = join(p, "share", "freecode-devserver", "dbui", "phpmyadmin")
  const certPath = join(p, "etc", "apache2", "server.crt")
  const keyPath = join(p, "etc", "apache2", "server.key")
  const certExists = existsSync(certPath) && existsSync(keyPath)
  const lightEff = getEffectiveEnginePort(state, "lighttpd", runtimePorts)

  const defaultHost = state.hosts.find((h) => h.name === "default") ?? state.hosts[0]
  const { resolvedFramework: defFw, docRoot: defDocRoot } = resolveEffectiveDocRoot(defaultHost)
  const lightHosts = state.hosts.filter((h) => h.engine === "lighttpd")
  const enableSsl = certExists && (defaultHost.ssl || lightHosts.some((h) => h.ssl))

  const modules = ["\"mod_access\"", "\"mod_alias\"", "\"mod_fastcgi\"", "\"mod_rewrite\""]
  if (enableSsl) modules.push("\"mod_openssl\"")

  const hostBlocks: string[] = []
  for (const h of lightHosts) {
    const { resolvedFramework, docRoot } = resolveEffectiveDocRoot(h)
    const rewriteRule =
      resolvedFramework === "laravel"
        ? `    url.rewrite-if-not-file = ( "^/(.*)$" => "/index.php/$1" )`
        : `    url.rewrite-if-not-file = ( "^/([^?]+)(\\?.*)?$" => "/index.php$2" )`
    hostBlocks.push(
      [
        `$SERVER["socket"] == "${bindHost}:${h.port}" {`,
        `    server.document-root = "${escapeApacheQuoted(docRoot)}"`,
        rewriteRule,
        "}",
      ].join("\n"),
    )
    if (h.ssl && certExists) {
      hostBlocks.push(
        [
          `$SERVER["socket"] == "${bindHost}:${h.sslPort}" {`,
          "    ssl.engine = \"enable\"",
          `    ssl.pemfile = "${escapeApacheQuoted(certPath)}"`,
          `    ssl.privkey = "${escapeApacheQuoted(keyPath)}"`,
          `    server.document-root = "${escapeApacheQuoted(docRoot)}"`,
          rewriteRule,
          "}",
        ].join("\n"),
      )
    }
  }

  return [
    "# Managed by FREE-CODE Dev Server — Lighttpd (ultra low-RAM, Android safe)",
    `server.modules = ( ${modules.join(", ")} )`,
    `server.bind = "${bindHost}"`,
    `server.port = ${lightEff.http}`,
    `server.document-root = "${escapeApacheQuoted(defDocRoot)}"`,
    `server.pid-file = "${escapeApacheQuoted(join(p, "var", "run", "lighttpd.pid"))}"`,
    `server.errorlog = "${escapeApacheQuoted(join(p, "var", "log", "lighttpd", "error.log"))}"`,
    `server.upload-dirs = ( "${escapeApacheQuoted(join(p, "tmp", "lighttpd"))}" )`,
    "index-file.names = ( \"index.php\", \"index.html\", \"index.htm\" )",
    "static-file.exclude-extensions = ( \".php\", \".pl\", \".fcgi\" )",
    "mimetype.assign = ( \".html\" => \"text/html\", \".htm\" => \"text/html\", \".css\" => \"text/css\", \".js\" => \"application/javascript\", \".json\" => \"application/json\", \".svg\" => \"image/svg+xml\", \".png\" => \"image/png\", \".jpg\" => \"image/jpeg\" )",
    `alias.url = ( "/adminer" => "${escapeApacheQuoted(adminerDir)}", "/phpmyadmin" => "${escapeApacheQuoted(pmaDir)}" )`,
    "fastcgi.server = ( \".php\" => ( ( \"socket\" => \"" + escapeApacheQuoted(fpmSock) + "\", \"broken-scriptfilename\" => \"enable\" ) ) )",
    defFw === "laravel"
      ? `url.rewrite-if-not-file = ( "^/(.*)$" => "/index.php/$1" )`
      : "# Default plain PHP routing",
    "",
    ...hostBlocks,
    "",
  ].join("\n")
}

export function writeAllDevServerConfigs(
  prefix: string,
  state: DevServerConfig,
  runtimePorts: RuntimePortsMap = readRuntimePorts(prefix),
): void {
  const p = resolve(prefix)
  const apacheEtc = join(p, "etc", "apache2")
  const confD = join(apacheEtc, "conf.d")
  const nginxEtc = join(p, "etc", "nginx")
  const lightEtc = join(p, "etc", "lighttpd")
  const phpConfDir = join(p, "etc", "php")
  const fpmPoolDir = join(p, "etc", "php-fpm.d")
  const mariaEtc = join(p, "etc", "my.cnf.d")
  const pmaDir = join(p, "share", "freecode-devserver", "dbui", "phpmyadmin")
  const runDir = join(p, "var", "run")
  const apacheLogDir = join(p, "var", "log", "apache2")
  const nginxLogDir = join(p, "var", "log", "nginx")
  const lightLogDir = join(p, "var", "log", "lighttpd")
  const tmpDir = join(p, "tmp")
  const nginxTmp = join(tmpDir, "nginx")
  const lightTmp = join(tmpDir, "lighttpd")

  for (const dir of [
    apacheEtc,
    confD,
    nginxEtc,
    lightEtc,
    phpConfDir,
    fpmPoolDir,
    mariaEtc,
    runDir,
    apacheLogDir,
    nginxLogDir,
    lightLogDir,
    tmpDir,
    lightTmp,
    join(nginxTmp, "body"),
    join(nginxTmp, "proxy"),
    join(nginxTmp, "fastcgi"),
    join(nginxTmp, "uwsgi"),
    join(nginxTmp, "scgi"),
  ]) {
    mkdirSync(dir, { recursive: true })
  }

  atomicWriteFile(join(apacheEtc, "httpd.conf"), generateHttpdConf(p, state, runtimePorts), 0o644)
  atomicWriteFile(join(confD, "freecode-ssl.conf"), generateHttpdSslConf(p, state, runtimePorts), 0o644)
  atomicWriteFile(join(confD, "dds-vhosts.conf"), generateVhostsConf(p, state, runtimePorts), 0o644)
  atomicWriteFile(join(nginxEtc, "freecode-nginx.conf"), generateNginxConf(p, state, runtimePorts), 0o644)
  atomicWriteFile(join(lightEtc, "freecode-lighttpd.conf"), generateLighttpdConf(p, state, runtimePorts), 0o644)
  atomicWriteFile(join(phpConfDir, "php.ini"), generatePhpIni(p, state), 0o644)
  atomicWriteFile(join(fpmPoolDir, "freecode.conf"), generatePhpFpmConf(p), 0o644)
  atomicWriteFile(join(mariaEtc, "freecode.cnf"), generateMariaDbCnf(p), 0o644)

  if (existsSync(pmaDir)) {
    mkdirSync(join(tmpDir, "phpmyadmin"), { recursive: true })
    atomicWriteFile(join(pmaDir, "config.inc.php"), generatePhpMyAdminConfig(p, state), 0o600)
  }
}

// ================= PROCESS, PID, SSL & VERSION HELPERS =================

function runExec(bin: string, args: string[], timeoutMs = 10_000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    execFile(bin, args, { timeout: timeoutMs, env: process.env }, (err, stdout, stderr) => {
      resolvePromise({
        ok: !err,
        stdout: String(stdout || "").trim(),
        stderr: String(stderr || "").trim(),
      })
    })
  })
}

function getPidFilePath(
  prefix: string,
  service: "apache" | "nginx" | "lighttpd" | "php-fpm" | "mariadb" | "lite",
): string {
  const name =
    service === "apache"
      ? "apache2.pid"
      : service === "nginx"
        ? "nginx.pid"
        : service === "lighttpd"
          ? "lighttpd.pid"
          : service === "php-fpm"
            ? "php-fpm.pid"
            : service === "mariadb"
              ? "mariadb.pid"
              : "php-lite.pid"
  return join(prefix, "var", "run", name)
}

function readLivePid(pidFile: string): number | null {
  if (!existsSync(pidFile)) return null
  try {
    const raw = readFileSync(pidFile, "utf8").trim()
    const pid = Number.parseInt(raw, 10)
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

async function stopByPidFile(pidFile: string, waitMs = 2500): Promise<void> {
  const pid = readLivePid(pidFile)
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
        unlinkSync(pidFile)
      } catch {}
      return
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
  try {
    unlinkSync(pidFile)
  } catch {}
}

function findBin(prefix: string, candidates: string[]): string | null {
  for (const rel of candidates) {
    const full = join(prefix, rel)
    if (existsSync(full)) return full
  }
  return null
}

async function detectVersion(bin: string | null, args: string[]): Promise<string> {
  if (!bin) return ""
  const res = await runExec(bin, args, 3000)
  const text = (res.stdout || res.stderr).split(/\r?\n/)[0]?.trim() || ""
  const m = text.match(/(\d+\.\d+(?:\.\d+)?)/)
  return m ? m[1] : text.slice(0, 32)
}

export async function checkSslStatus(prefix: string): Promise<{
  exists: boolean
  expiresSoon: boolean
  certPath: string
  keyPath: string
}> {
  const certPath = join(prefix, "etc", "apache2", "server.crt")
  const keyPath = join(prefix, "etc", "apache2", "server.key")
  const exists = existsSync(certPath) && existsSync(keyPath)
  if (!exists) return { exists: false, expiresSoon: true, certPath, keyPath }
  const opensslBin = findBin(prefix, ["bin/openssl"])
  if (!opensslBin) return { exists: true, expiresSoon: false, certPath, keyPath }
  const check = await runExec(opensslBin, ["x509", "-checkend", "86400", "-noout", "-in", certPath], 4000)
  return { exists: true, expiresSoon: !check.ok, certPath, keyPath }
}

export async function generateSelfSignedSsl(prefix = getDevServerPrefix()): Promise<{ ok: boolean; error?: string }> {
  const opensslBin = findBin(prefix, ["bin/openssl"])
  if (!opensslBin) return { ok: false, error: "openssl is not installed." }
  const etcDir = join(prefix, "etc", "apache2")
  mkdirSync(etcDir, { recursive: true })
  const certPath = join(etcDir, "server.crt")
  const keyPath = join(etcDir, "server.key")
  const res = await runExec(
    opensslBin,
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "365",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,DNS:*.localhost,IP:127.0.0.1",
    ],
    20_000,
  )
  if (!res.ok) return { ok: false, error: res.stderr || res.stdout || "SSL generation failed" }
  try {
    chmodSync(keyPath, 0o600)
  } catch {}
  emitUpdated({ action: "ssl.renewed" })
  return { ok: true }
}

function readBundledPackMeta(prefix: string): { edition: string; bundled: string[]; dbUi: string[] } {
  const appPack = join(prefix, "share", "freecode-devserver", "devserver-pack.json")
  if (existsSync(appPack)) {
    try {
      const obj = JSON.parse(readFileSync(appPack, "utf8")) as Record<string, unknown>
      return {
        edition: typeof obj.edition === "string" ? obj.edition : "lite",
        bundled: Array.isArray(obj.bundled) ? obj.bundled.map(String) : [],
        dbUi: Array.isArray(obj.dbUi) ? obj.dbUi.map(String) : [],
      }
    } catch {}
  }
  return { edition: "lite", bundled: [], dbUi: [] }
}

export async function getDevServerStatus(prefix = getDevServerPrefix()): Promise<DevServerStatusSnapshot> {
  const config = loadDevServerConfig()
  const p = resolve(prefix)
  const httpdBin = findBin(p, ["bin/httpd", "bin/apachectl"])
  const nginxBin = findBin(p, ["bin/nginx", "sbin/nginx"])
  const lightBin = findBin(p, ["bin/lighttpd", "sbin/lighttpd"])
  const fpmBin = findBin(p, ["bin/php-fpm", "sbin/php-fpm"])
  const phpBin = findBin(p, ["bin/php"])
  const mariaBin = findBin(p, ["bin/mariadbd", "bin/mysqld"])
  const composerBin = findBin(p, ["bin/composer"])
  const cloudflaredBin = findBin(p, ["bin/cloudflared"])

  const [apacheVer, nginxVer, lightVer, phpVer, mariaVer, composerVer, cloudflaredVer, ssl] = await Promise.all([
    detectVersion(httpdBin, ["-v"]),
    detectVersion(nginxBin, ["-v"]),
    detectVersion(lightBin, ["-v"]),
    detectVersion(phpBin, ["-v"]),
    detectVersion(mariaBin, ["--version"]),
    detectVersion(composerBin, ["--version"]),
    detectVersion(cloudflaredBin, ["--version"]),
    checkSslStatus(p),
  ])

  const apachePid = readLivePid(getPidFilePath(p, "apache"))
  const nginxPid = readLivePid(getPidFilePath(p, "nginx"))
  const lightPid = readLivePid(getPidFilePath(p, "lighttpd"))
  const fpmPid = readLivePid(getPidFilePath(p, "php-fpm"))
  const mariaPid = readLivePid(getPidFilePath(p, "mariadb"))
  const litePid = readLivePid(getPidFilePath(p, "lite"))

  // Reconcile runtime port map against live PIDs (clear stale stopped entries)
  const rawPorts = readRuntimePorts(p)
  const liveMap: Record<DevServerWebEngine, number | null> = {
    apache: apachePid,
    nginx: nginxPid,
    lighttpd: lightPid,
    lite: litePid,
  }
  const runtimePorts: RuntimePortsMap = {}
  let dirtyPorts = false
  for (const eng of ["apache", "nginx", "lighttpd", "lite"] as DevServerWebEngine[]) {
    if (liveMap[eng] && rawPorts[eng]) {
      runtimePorts[eng] = rawPorts[eng]
    } else if (rawPorts[eng]) {
      dirtyPorts = true
    }
  }
  if (dirtyPorts) {
    try {
      writeRuntimePorts(p, runtimePorts)
    } catch {}
  }

  const adminerInstalled = existsSync(join(p, "share", "freecode-devserver", "dbui", "adminer", "index.php"))
  const phpmyadminInstalled = existsSync(join(p, "share", "freecode-devserver", "dbui", "phpmyadmin", "index.php"))
  const bindHost = getBindAddress(config.bindMode)
  const displayHost = config.bindMode === "lan" ? "localhost" : "127.0.0.1"

  const pack = readBundledPackMeta(p)
  const missingPackages: string[] = []
  if (!httpdBin) missingPackages.push("apache2")
  if (!nginxBin) missingPackages.push("nginx")
  if (!lightBin) missingPackages.push("lighttpd")
  if (!fpmBin) missingPackages.push("php-fpm")
  if (!mariaBin) missingPackages.push("mariadb")
  if (!composerBin) missingPackages.push("composer")
  if (!findBin(p, ["bin/openssl"])) missingPackages.push("openssl-tool")
  if (!adminerInstalled) missingPackages.push("adminer")
  if (!phpmyadminInstalled) missingPackages.push("phpmyadmin")

  const apacheEff = getEffectiveEnginePort(config, "apache", runtimePorts)
  const nginxEff = getEffectiveEnginePort(config, "nginx", runtimePorts)
  const lightEff = getEffectiveEnginePort(config, "lighttpd", runtimePorts)
  const liteEff = getEffectiveEnginePort(config, "lite", runtimePorts)

  // DB UI URL uses whichever FPM-capable web server is currently live (or default engine)
  const dbUiPort = apachePid
    ? apacheEff.http
    : nginxPid
      ? nginxEff.http
      : lightPid
        ? lightEff.http
        : getEffectiveEnginePort(config, config.defaultEngine === "lite" ? "apache" : config.defaultEngine, runtimePorts).http

  const effectiveHosts = config.hosts.map((h) => {
    const { resolvedFramework, docRoot } = resolveEffectiveDocRoot(h)
    const eng = isWebEngine(h.engine) ? h.engine : "apache"
    const eff = h.name === "default" && eng === "apache" ? apacheEff : null
    const activePort = eff ? eff.http : h.port
    return {
      ...h,
      engine: eng,
      resolvedFramework,
      docRoot,
      activePort,
      autoFallback: eff ? eff.autoFallback : false,
      url: `http://${displayHost}:${activePort}/`,
      sslUrl: `https://${displayHost}:${h.sslPort}/`,
    }
  })

  return {
    config: publicConfigSnapshot(config),
    prefix: p,
    bindHost,
    services: {
      apache: {
        id: "apache",
        installed: Boolean(httpdBin),
        running: apachePid !== null,
        pid: apachePid,
        port: apacheEff.http,
        sslPort: apacheEff.ssl,
        preferredPort: config.enginePorts.apache.http,
        activePort: apacheEff.http,
        autoFallback: apacheEff.autoFallback,
        reason: apacheEff.reason,
        url: `http://${displayHost}:${apacheEff.http}/`,
        sslUrl: apacheEff.ssl ? `https://${displayHost}:${apacheEff.ssl}/` : null,
        version: apacheVer,
      },
      nginx: {
        id: "nginx",
        installed: Boolean(nginxBin),
        running: nginxPid !== null,
        pid: nginxPid,
        port: nginxEff.http,
        sslPort: nginxEff.ssl,
        preferredPort: config.enginePorts.nginx.http,
        activePort: nginxEff.http,
        autoFallback: nginxEff.autoFallback,
        reason: nginxEff.reason,
        url: `http://${displayHost}:${nginxEff.http}/`,
        sslUrl: nginxEff.ssl ? `https://${displayHost}:${nginxEff.ssl}/` : null,
        version: nginxVer,
      },
      lighttpd: {
        id: "lighttpd",
        installed: Boolean(lightBin),
        running: lightPid !== null,
        pid: lightPid,
        port: lightEff.http,
        sslPort: lightEff.ssl,
        preferredPort: config.enginePorts.lighttpd.http,
        activePort: lightEff.http,
        autoFallback: lightEff.autoFallback,
        reason: lightEff.reason,
        url: `http://${displayHost}:${lightEff.http}/`,
        sslUrl: lightEff.ssl ? `https://${displayHost}:${lightEff.ssl}/` : null,
        version: lightVer,
      },
      "php-fpm": {
        id: "php-fpm",
        installed: Boolean(fpmBin),
        running: fpmPid !== null,
        pid: fpmPid,
        port: null,
        sslPort: null,
        version: phpVer,
        socket: join(p, "var", "run", "php-fpm.sock"),
      },
      mariadb: {
        id: "mariadb",
        installed: Boolean(mariaBin),
        running: mariaPid !== null,
        pid: mariaPid,
        port: null,
        sslPort: null,
        version: mariaVer,
        socket: join(p, "var", "run", "mysqld.sock"),
      },
      lite: {
        id: "lite",
        installed: Boolean(phpBin),
        running: litePid !== null,
        pid: litePid,
        port: liteEff.http,
        sslPort: null,
        preferredPort: config.enginePorts.lite.http,
        activePort: liteEff.http,
        autoFallback: liteEff.autoFallback,
        reason: liteEff.reason,
        url: `http://${displayHost}:${liteEff.http}/`,
        sslUrl: null,
        version: phpVer,
      },
    },
    composerVersion: composerVer,
    ssl,
    dbUi: {
      adminerInstalled,
      phpmyadminInstalled,
      adminerUrl: `http://${displayHost}:${dbUiPort}/adminer/`,
      phpmyadminUrl: `http://${displayHost}:${dbUiPort}/phpmyadmin/`,
    },
    pack: {
      ...pack,
      missingPackages,
    },
    cloudflared: {
      installed: Boolean(cloudflaredBin),
      version: cloudflaredVer,
    },
    tunnels: listDevServerTunnels(p),
    lastInstall: snapshotInstallState(),
    effectiveHosts,
  }
}

async function allocatePortForEngine(
  prefix: string,
  state: DevServerConfig,
  engine: DevServerWebEngine,
  runtimePorts: RuntimePortsMap,
): Promise<ActivePortRecord> {
  return withPortAllocLock(async () => {
    const bindHost = getBindAddress(state.bindMode)
    const pref = getEnginePreferredPorts(state, engine)
    const reserved = new Set<number>([getGatewayReservedPort()])
    // Reserve ports held by sibling live engines and their SSL ports
    for (const eng of ["apache", "nginx", "lighttpd", "lite"] as DevServerWebEngine[]) {
      if (eng === engine) continue
      const livePid = readLivePid(getPidFilePath(prefix, eng))
      const rec = runtimePorts[eng]
      if (livePid && rec) {
        reserved.add(rec.activePort)
        if (rec.activeSslPort) reserved.add(rec.activeSslPort)
      }
    }
    const httpRes = await findFreePort(pref.http, bindHost, { autoPort: state.autoPort, reserved })
    reserved.add(httpRes.port)
    let sslPort: number | null = null
    if (pref.ssl) {
      try {
        const sslRes = await findFreePort(pref.ssl, bindHost, { autoPort: state.autoPort, reserved })
        sslPort = sslRes.port
      } catch {
        sslPort = pref.ssl
      }
    }
    const record: ActivePortRecord = {
      preferredPort: pref.http,
      activePort: httpRes.port,
      preferredSslPort: pref.ssl,
      activeSslPort: sslPort,
      autoFallback: httpRes.autoFallback,
      reason: httpRes.reason,
      updatedAt: Date.now(),
    }
    runtimePorts[engine] = record
    writeRuntimePorts(prefix, runtimePorts)
    return record
  })
}

async function testEngineConfig(
  engine: "apache" | "nginx" | "lighttpd",
  prefix: string,
  bin: string,
): Promise<{ ok: boolean; error?: string }> {
  const p = resolve(prefix)
  const res =
    engine === "apache"
      ? await runExec(bin, ["-t", "-f", join(p, "etc", "apache2", "httpd.conf")], 8000)
      : engine === "nginx"
        ? await runExec(bin, ["-t", "-c", join(p, "etc", "nginx", "freecode-nginx.conf"), "-p", p], 8000)
        : await runExec(bin, ["-tt", "-f", join(p, "etc", "lighttpd", "freecode-lighttpd.conf")], 8000)
  return res.ok ? { ok: true } : { ok: false, error: res.stderr || res.stdout || `${engine} config test failed` }
}

export async function controlDevServerService(
  action: DevServerServiceAction,
  target: DevServerServiceTarget = "all",
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; status: DevServerStatusSnapshot; message: string; openUrl?: string | null }> {
  const config = loadDevServerConfig()
  const p = resolve(prefix)
  const httpdBin = findBin(p, ["bin/httpd"])
  const nginxBin = findBin(p, ["bin/nginx", "sbin/nginx"])
  const lightBin = findBin(p, ["bin/lighttpd", "sbin/lighttpd"])
  const fpmBin = findBin(p, ["bin/php-fpm", "sbin/php-fpm"])
  const phpBin = findBin(p, ["bin/php"])
  const mariaBin = findBin(p, ["bin/mariadbd", "bin/mysqld"])
  const mariaInitBin = findBin(p, ["bin/mariadb-install-db", "bin/mysql_install_db"])
  const runtimePorts = readRuntimePorts(p)

  const clearEnginePort = (eng: DevServerWebEngine) => {
    if (runtimePorts[eng]) {
      delete runtimePorts[eng]
      try {
        writeRuntimePorts(p, runtimePorts)
      } catch {}
    }
  }

  const stopTarget = async (t: DevServerServiceTarget) => {
    if (t === "all" || t === "apache") {
      await stopByPidFile(getPidFilePath(p, "apache"))
      clearEnginePort("apache")
    }
    if (t === "all" || t === "nginx") {
      await stopByPidFile(getPidFilePath(p, "nginx"))
      clearEnginePort("nginx")
    }
    if (t === "all" || t === "lighttpd") {
      await stopByPidFile(getPidFilePath(p, "lighttpd"))
      clearEnginePort("lighttpd")
    }
    if (t === "all" || t === "lite") {
      await stopByPidFile(getPidFilePath(p, "lite"))
      clearEnginePort("lite")
    }
    if (t === "all" || t === "php-fpm") await stopByPidFile(getPidFilePath(p, "php-fpm"))
    if (t === "all" || t === "mariadb") await stopByPidFile(getPidFilePath(p, "mariadb"))
    if (t === "all") await stopAllDevServerTunnels(p)
  }

  const readLogTail = (logPath: string, maxLines = 12): string => {
    try {
      if (!existsSync(logPath)) return ""
      const raw = readFileSync(logPath, "utf8")
      return raw.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(-maxLines).join(" | ")
    } catch {
      return ""
    }
  }

  const ensureMariaSockSymlink = () => {
    const srcSock = join(p, "var", "run", "mysqld.sock")
    const tmpSock = join(p, "tmp", "mysqld.sock")
    if (!existsSync(srcSock)) return
    try {
      mkdirSync(join(p, "tmp"), { recursive: true })
      try {
        lstatSync(tmpSock)
        unlinkSync(tmpSock)
      } catch {}
      symlinkSync(srcSock, tmpSock)
    } catch {
      // Non-fatal compatibility symlink
    }
  }

  const startFpm = async () => {
    if (!fpmBin) return "PHP-FPM is not installed."
    if (readLivePid(getPidFilePath(p, "php-fpm"))) return ""
    const res = await runExec(
      fpmBin,
      ["-y", join(p, "etc", "php-fpm.d", "freecode.conf"), "-c", join(p, "etc", "php", "php.ini")],
      10_000,
    )
    if (!res.ok) return res.stderr || res.stdout || "Failed to start PHP-FPM"
    const fpmSock = join(p, "var", "run", "php-fpm.sock")
    const fpmPidFile = getPidFilePath(p, "php-fpm")
    for (let i = 0; i < 16; i++) {
      if (readLivePid(fpmPidFile) && existsSync(fpmSock)) return ""
      await new Promise((r) => setTimeout(r, 250))
    }
    return readLivePid(fpmPidFile) ? "" : readLogTail(join(p, "var", "log", "php-fpm.log")) || "PHP-FPM did not become ready."
  }

  const startApache = async () => {
    if (!httpdBin) return "Apache2 is not installed."
    if (readLivePid(getPidFilePath(p, "apache"))) return ""
    const fpmErr = await startFpm()
    if (fpmErr && !readLivePid(getPidFilePath(p, "php-fpm"))) return fpmErr
    await allocatePortForEngine(p, config, "apache", runtimePorts)
    writeAllDevServerConfigs(p, config, runtimePorts)
    const test = await testEngineConfig("apache", p, httpdBin)
    if (!test.ok) {
      clearEnginePort("apache")
      return test.error || "Apache2 config test failed"
    }
    const res = await runExec(httpdBin, ["-f", join(p, "etc", "apache2", "httpd.conf"), "-k", "start"], 10_000)
    if (!res.ok) {
      clearEnginePort("apache")
      return res.stderr || res.stdout || "Failed to start Apache2"
    }
    return ""
  }

  const startNginx = async () => {
    if (!nginxBin) return "Nginx is not installed."
    if (readLivePid(getPidFilePath(p, "nginx"))) return ""
    const fpmErr = await startFpm()
    if (fpmErr && !readLivePid(getPidFilePath(p, "php-fpm"))) return fpmErr
    await allocatePortForEngine(p, config, "nginx", runtimePorts)
    writeAllDevServerConfigs(p, config, runtimePorts)
    const test = await testEngineConfig("nginx", p, nginxBin)
    if (!test.ok) {
      clearEnginePort("nginx")
      return test.error || "Nginx config test failed"
    }
    const res = await runExec(
      nginxBin,
      ["-c", join(p, "etc", "nginx", "freecode-nginx.conf"), "-p", p],
      10_000,
    )
    if (!res.ok) {
      clearEnginePort("nginx")
      return res.stderr || res.stdout || "Failed to start Nginx"
    }
    return ""
  }

  const startLighttpd = async () => {
    if (!lightBin) return "Lighttpd is not installed."
    if (readLivePid(getPidFilePath(p, "lighttpd"))) return ""
    const fpmErr = await startFpm()
    if (fpmErr && !readLivePid(getPidFilePath(p, "php-fpm"))) return fpmErr
    await allocatePortForEngine(p, config, "lighttpd", runtimePorts)
    writeAllDevServerConfigs(p, config, runtimePorts)
    const test = await testEngineConfig("lighttpd", p, lightBin)
    if (!test.ok) {
      clearEnginePort("lighttpd")
      return test.error || "Lighttpd config test failed"
    }
    const res = await runExec(
      lightBin,
      ["-f", join(p, "etc", "lighttpd", "freecode-lighttpd.conf")],
      10_000,
    )
    if (!res.ok) {
      clearEnginePort("lighttpd")
      return res.stderr || res.stdout || "Failed to start Lighttpd"
    }
    return ""
  }

  const startMariaDb = async () => {
    if (!mariaBin) return "MariaDB is not installed."
    const pidFile = getPidFilePath(p, "mariadb")
    const sockFile = join(p, "var", "run", "mysqld.sock")
    if (readLivePid(pidFile)) {
      ensureMariaSockSymlink()
      return ""
    }
    const dataDir = join(p, "var", "lib", "mysql")
    const runDir = join(p, "var", "run")
    const logDir = join(p, "var", "log")
    const tmpDir = join(p, "tmp")
    const mariaLog = join(logDir, "mariadb.log")
    for (const dir of [dataDir, runDir, logDir, tmpDir]) {
      mkdirSync(dir, { recursive: true })
    }
    if (!existsSync(join(dataDir, "mysql"))) {
      if (!mariaInitBin) {
        return "MariaDB data directory missing and mariadb-install-db not found."
      }
      const initRes = await runExec(mariaInitBin, [`--datadir=${dataDir}`], 60_000)
      if (!initRes.ok && !existsSync(join(dataDir, "mysql"))) {
        return `MariaDB init failed: ${(initRes.stderr || initRes.stdout || "unknown error").slice(-300)}`
      }
    }
    let logFd: number | null = null
    try {
      logFd = openSync(mariaLog, "a")
    } catch {}
    let earlyExitCode: number | null = null
    let spawnError = ""
    const child = spawn(
      mariaBin,
      [`--defaults-extra-file=${join(p, "etc", "my.cnf.d", "freecode.cnf")}`],
      {
        detached: true,
        stdio: logFd !== null ? ["ignore", logFd, logFd] : "ignore",
        env: process.env,
      },
    )
    child.once("error", (err) => {
      spawnError = err.message || "Failed to spawn MariaDB"
    })
    child.once("exit", (code) => {
      earlyExitCode = code ?? -1
    })
    if (logFd !== null) {
      try {
        closeSync(logFd)
      } catch {}
    }

    // Poll PID + Unix socket (matching ~/dds/dds readiness guarantee)
    for (let i = 0; i < 30; i++) {
      if (spawnError) return `MariaDB failed to start: ${spawnError}`
      if (readLivePid(pidFile) && existsSync(sockFile)) {
        ensureMariaSockSymlink()
        child.unref()
        return ""
      }
      if (earlyExitCode !== null) {
        const tail = readLogTail(mariaLog, 12)
        return tail ? `MariaDB exited (${earlyExitCode}): ${tail}` : `MariaDB exited prematurely (code ${earlyExitCode}).`
      }
      await new Promise((r) => setTimeout(r, 400))
    }
    child.unref()
    if (readLivePid(pidFile)) {
      ensureMariaSockSymlink()
      return ""
    }
    const tail = readLogTail(mariaLog, 12)
    return tail ? `MariaDB did not become ready in time: ${tail}` : "MariaDB did not become ready in 12s. Check mariadb.log."
  }

  const startLite = async () => {
    if (!phpBin) return "PHP is not installed."
    if (readLivePid(getPidFilePath(p, "lite"))) return ""
    const defaultHost = config.hosts.find((h) => h.name === "default") ?? config.hosts[0]
    const { docRoot } = resolveEffectiveDocRoot(defaultHost)
    mkdirSync(docRoot, { recursive: true })
    const bindHost = getBindAddress(config.bindMode)
    const rec = await allocatePortForEngine(p, config, "lite", runtimePorts)
    const child = spawn(phpBin, ["-S", `${bindHost}:${rec.activePort}`, "-t", docRoot], {
      detached: true,
      stdio: "ignore",
      env: process.env,
    })
    if (child.pid) {
      atomicWriteFile(getPidFilePath(p, "lite"), `${child.pid}\n`, 0o644)
    }
    child.unref()
    return ""
  }

  const errors: string[] = []
  if (action === "stop") {
    await stopTarget(target)
  } else if (action === "reload") {
    writeAllDevServerConfigs(p, config, runtimePorts)
    if ((target === "all" || target === "apache") && httpdBin && readLivePid(getPidFilePath(p, "apache"))) {
      const res = await runExec(httpdBin, ["-f", join(p, "etc", "apache2", "httpd.conf"), "-k", "graceful"], 10_000)
      if (!res.ok) errors.push(res.stderr || res.stdout || "Apache reload failed")
    }
    if ((target === "all" || target === "nginx") && nginxBin && readLivePid(getPidFilePath(p, "nginx"))) {
      const res = await runExec(
        nginxBin,
        ["-c", join(p, "etc", "nginx", "freecode-nginx.conf"), "-p", p, "-s", "reload"],
        10_000,
      )
      if (!res.ok) errors.push(res.stderr || res.stdout || "Nginx reload failed")
    }
    if ((target === "all" || target === "lighttpd") && lightBin && readLivePid(getPidFilePath(p, "lighttpd"))) {
      await stopTarget("lighttpd")
      const e = await startLighttpd()
      if (e) errors.push(e)
    }
  } else {
    if (action === "restart") await stopTarget(target)
    if (action === "start-ssl" || config.sslAutoRenew) {
      const ssl = await checkSslStatus(p)
      if ((!ssl.exists || ssl.expiresSoon) && (action === "start-ssl" || config.hosts.some((h) => h.ssl))) {
        const sslRes = await generateSelfSignedSsl(p)
        if (!sslRes.ok && action === "start-ssl") errors.push(sslRes.error || "SSL cert generation failed")
      }
    }
    writeAllDevServerConfigs(p, config, runtimePorts)
    if (target === "all") {
      // Safe parallel default: start shared backends + defaultEngine without stopping sibling engines
      if (config.defaultEngine === "lite") {
        const e = await startLite()
        if (e) errors.push(e)
      } else {
        const fe = await startFpm()
        if (fe) errors.push(fe)
        if (mariaBin) {
          const me = await startMariaDb()
          if (me) errors.push(me)
        }
        const we =
          config.defaultEngine === "nginx"
            ? await startNginx()
            : config.defaultEngine === "lighttpd"
              ? await startLighttpd()
              : await startApache()
        if (we) errors.push(we)
      }
    } else if (target === "php-fpm") {
      const e = await startFpm()
      if (e) errors.push(e)
    } else if (target === "mariadb") {
      const e = await startMariaDb()
      if (e) errors.push(e)
    } else if (target === "apache") {
      const e = await startApache()
      if (e) errors.push(e)
    } else if (target === "nginx") {
      const e = await startNginx()
      if (e) errors.push(e)
    } else if (target === "lighttpd") {
      const e = await startLighttpd()
      if (e) errors.push(e)
    } else if (target === "lite") {
      const e = await startLite()
      if (e) errors.push(e)
    }
  }

  const status = await getDevServerStatus(p)
  let openUrl: string | null = null
  if ((action === "start" || action === "start-ssl") && errors.length === 0) {
    const engineKey: DevServerWebEngine =
      target === "apache" || target === "nginx" || target === "lighttpd" || target === "lite"
        ? target
        : config.defaultEngine
    const svc = status.services[engineKey]
    if (svc?.running) {
      openUrl = action === "start-ssl" && svc.sslUrl ? svc.sslUrl : svc.url ?? null
    }
  }
  emitUpdated({ action, target, ok: errors.length === 0, openUrl })
  return {
    ok: errors.length === 0,
    status,
    openUrl,
    message: errors.length === 0 ? `${action} (${target}) completed` : errors.join("; "),
  }
}

// ================= VIRTUAL HOSTS & SETTINGS CRUD =================

function nextAvailableHostPort(hosts: DevServerHost[], start = 8090): number {
  const used = new Set(hosts.map((h) => h.port))
  let p = start
  while (used.has(p) && p < 65000) p++
  return p
}

export function createDevServerHost(
  input: Partial<DevServerHost>,
  prefix = getDevServerPrefix(),
): DevServerConfig {
  const cfg = loadDevServerConfig()
  const name = validateHostSlug(String(input.name || ""))
  if (cfg.hosts.some((h) => h.name === name)) {
    throw new Error(`Host "${name}" already exists.`)
  }
  const engine: DevServerWebEngine = isWebEngine(input.engine)
    ? input.engine
    : cfg.defaultEngine === "lite"
      ? "apache"
      : cfg.defaultEngine
  const port =
    input.port === undefined || input.port === null || String(input.port).trim() === ""
      ? nextAvailableHostPort(cfg.hosts, 8090)
      : validatePort(input.port)
  if (cfg.hosts.some((h) => h.port === port)) {
    throw new Error(`Port ${port} is already assigned to another host.`)
  }
  const sslPort = validatePort(input.sslPort, Math.min(65535, port + 363))
  const root = normalizeAndValidateRoot(String(input.root || join(dirnameSafe(cfg.defaultRoot), name)))
  const framework: DevServerFramework =
    input.framework === "laravel" || input.framework === "php" ? input.framework : "auto"
  const next: DevServerConfig = {
    ...cfg,
    hosts: [...cfg.hosts, { name, engine, port, sslPort, root, ssl: Boolean(input.ssl), framework }],
  }
  const saved = saveDevServerConfig(next)
  if (existsSync(join(prefix, "etc", "apache2")) || existsSync(join(prefix, "etc", "nginx"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "host.created", host: name, engine })
  return saved
}

function dirnameSafe(p: string): string {
  const clean = resolve(p)
  return join(clean, "..")
}

export function updateDevServerHost(
  nameRaw: string,
  patch: Partial<Omit<DevServerHost, "name">>,
  prefix = getDevServerPrefix(),
): DevServerConfig {
  const cfg = loadDevServerConfig()
  const name = validateHostSlug(nameRaw)
  const idx = cfg.hosts.findIndex((h) => h.name === name)
  if (idx < 0) throw new Error(`Host "${name}" not found.`)
  const cur = cfg.hosts[idx]
  const nextEngine: DevServerWebEngine = isWebEngine(patch.engine) ? patch.engine : cur.engine || "apache"
  const nextPort = patch.port !== undefined ? validatePort(patch.port) : cur.port
  if (cfg.hosts.some((h, i) => i !== idx && h.port === nextPort)) {
    throw new Error(`Port ${nextPort} is already assigned to another host.`)
  }
  const nextSslPort = patch.sslPort !== undefined ? validatePort(patch.sslPort) : cur.sslPort
  const nextRoot = patch.root !== undefined ? normalizeAndValidateRoot(patch.root) : cur.root
  const nextFramework: DevServerFramework =
    patch.framework === "laravel" || patch.framework === "php" || patch.framework === "auto"
      ? patch.framework
      : cur.framework

  const nextHosts = [...cfg.hosts]
  nextHosts[idx] = {
    ...cur,
    engine: nextEngine,
    port: nextPort,
    sslPort: nextSslPort,
    root: nextRoot,
    ssl: patch.ssl !== undefined ? Boolean(patch.ssl) : cur.ssl,
    framework: nextFramework,
  }
  const next: DevServerConfig = {
    ...cfg,
    defaultPort: name === "default" ? nextPort : cfg.defaultPort,
    defaultSslPort: name === "default" ? nextSslPort : cfg.defaultSslPort,
    defaultRoot: name === "default" ? nextRoot : cfg.defaultRoot,
    hosts: nextHosts,
  }
  const saved = saveDevServerConfig(next)
  if (existsSync(join(prefix, "etc", "apache2")) || existsSync(join(prefix, "etc", "nginx"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "host.updated", host: name, engine: nextEngine })
  return saved
}

export function deleteDevServerHost(nameRaw: string, prefix = getDevServerPrefix()): DevServerConfig {
  const cfg = loadDevServerConfig()
  const name = validateHostSlug(nameRaw)
  if (name === "default") {
    throw new Error('The "default" host cannot be deleted.')
  }
  const nextHosts = cfg.hosts.filter((h) => h.name !== name)
  if (nextHosts.length === cfg.hosts.length) {
    throw new Error(`Host "${name}" not found.`)
  }
  const saved = saveDevServerConfig({ ...cfg, hosts: nextHosts })
  if (existsSync(join(prefix, "etc", "apache2")) || existsSync(join(prefix, "etc", "nginx"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "host.deleted", host: name })
  return saved
}

export function updateDevServerSettings(
  patch: Partial<{
    mode: DevServerMode
    defaultEngine: DevServerWebEngine
    autoPort: boolean
    enginePorts: Partial<DevServerEnginePorts>
    bindMode: DevServerBindMode
    phpProfile: DevServerPhpProfile
    defaultRoot: string
    sslAutoRenew: boolean
    autoOpenBrowser: boolean
    rotateBlowfishSecret: boolean
  }>,
  prefix = getDevServerPrefix(),
): DevServerConfig {
  const cfg = loadDevServerConfig()
  const nextRoot = patch.defaultRoot !== undefined ? normalizeAndValidateRoot(patch.defaultRoot) : cfg.defaultRoot
  const nextHosts = cfg.hosts.map((h) => (h.name === "default" ? { ...h, root: nextRoot } : h))
  const nextEnginePorts: DevServerEnginePorts = {
    apache: {
      http:
        patch.enginePorts?.apache?.http !== undefined
          ? validatePort(patch.enginePorts.apache.http)
          : cfg.enginePorts.apache.http,
      ssl:
        patch.enginePorts?.apache?.ssl !== undefined
          ? validatePort(patch.enginePorts.apache.ssl)
          : cfg.enginePorts.apache.ssl,
    },
    nginx: {
      http:
        patch.enginePorts?.nginx?.http !== undefined
          ? validatePort(patch.enginePorts.nginx.http)
          : cfg.enginePorts.nginx.http,
      ssl:
        patch.enginePorts?.nginx?.ssl !== undefined
          ? validatePort(patch.enginePorts.nginx.ssl)
          : cfg.enginePorts.nginx.ssl,
    },
    lighttpd: {
      http:
        patch.enginePorts?.lighttpd?.http !== undefined
          ? validatePort(patch.enginePorts.lighttpd.http)
          : cfg.enginePorts.lighttpd.http,
      ssl:
        patch.enginePorts?.lighttpd?.ssl !== undefined
          ? validatePort(patch.enginePorts.lighttpd.ssl)
          : cfg.enginePorts.lighttpd.ssl,
    },
    lite: {
      http:
        patch.enginePorts?.lite?.http !== undefined
          ? validatePort(patch.enginePorts.lite.http)
          : cfg.enginePorts.lite.http,
    },
  }
  const nextDefaultEngine: DevServerWebEngine = isWebEngine(patch.defaultEngine)
    ? patch.defaultEngine
    : patch.mode === "lite"
      ? "lite"
      : cfg.defaultEngine
  const next: DevServerConfig = {
    ...cfg,
    mode: patch.mode === "lite" || patch.mode === "lamp" ? patch.mode : cfg.mode,
    defaultEngine: nextDefaultEngine,
    autoPort: typeof patch.autoPort === "boolean" ? patch.autoPort : cfg.autoPort,
    enginePorts: nextEnginePorts,
    bindMode: patch.bindMode === "lan" || patch.bindMode === "localhost" ? patch.bindMode : cfg.bindMode,
    phpProfile:
      patch.phpProfile === "hardened" || patch.phpProfile === "laravel-dev"
        ? patch.phpProfile
        : cfg.phpProfile,
    defaultRoot: nextRoot,
    sslAutoRenew: typeof patch.sslAutoRenew === "boolean" ? patch.sslAutoRenew : cfg.sslAutoRenew,
    autoOpenBrowser: typeof patch.autoOpenBrowser === "boolean" ? patch.autoOpenBrowser : cfg.autoOpenBrowser,
    blowfishSecret: patch.rotateBlowfishSecret ? randomBytes(32).toString("hex") : cfg.blowfishSecret,
    hosts: nextHosts,
  }
  const saved = saveDevServerConfig(next)
  if (existsSync(join(prefix, "etc", "apache2")) || existsSync(join(prefix, "etc", "nginx"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "settings.updated" })
  return saved
}

// ================= SAFE LOG READER (STRICT ALLOWLIST — ZERO TRAVERSAL) =================

function resolveLogFilePath(logRoot: string, service: DevServerLogService, host?: string): string {
  if (service === "apache") return join(logRoot, "apache2", "error.log")
  if (service === "nginx") return join(logRoot, "nginx", "error.log")
  if (service === "lighttpd") return join(logRoot, "lighttpd", "error.log")
  if (service === "lite") return join(logRoot, "php-lite.log")
  if (service === "php-fpm") return join(logRoot, "php-fpm.log")
  if (service === "mariadb") return join(logRoot, "mariadb.log")
  if (service === "cloudflared") {
    const slug = host ? validateHostSlug(host) : ""
    if (slug) return join(logRoot, `cloudflared-${slug}.log`)
    try {
      const first = readdirSync(logRoot).find((f) => /^cloudflared-[a-z0-9_-]+\.log$/i.test(f))
      if (first) return join(logRoot, first)
    } catch {}
    return join(logRoot, "cloudflared-default.log")
  }
  if (service === "host") {
    const slug = validateHostSlug(String(host || ""))
    return join(logRoot, "apache2", `${slug}-error.log`)
  }
  throw new Error(`Unsupported log service: ${String(service)}`)
}

export function readDevServerLogs(
  service: DevServerLogService,
  options: { host?: string; lines?: number; prefix?: string } = {},
): { path: string; lines: string[]; exists: boolean } {
  const p = resolve(options.prefix || getDevServerPrefix())
  const logRoot = join(p, "var", "log")
  const maxLines = Math.min(500, Math.max(10, Math.floor(Number(options.lines) || 120)))
  const filePath = resolveLogFilePath(logRoot, service, options.host)

  const resolvedFile = resolve(filePath)
  if (!resolvedFile.startsWith(resolve(logRoot) + sep)) {
    throw new Error("Log path traversal blocked.")
  }
  if (!existsSync(resolvedFile)) {
    return { path: basename(resolvedFile), lines: [], exists: false }
  }
  try {
    const stat = statSync(resolvedFile)
    const raw = stat.size > 512_000 ? readFileSync(resolvedFile, "utf8").slice(-256_000) : readFileSync(resolvedFile, "utf8")
    const lines = raw.split(/\r?\n/).filter((l) => l.length > 0).slice(-maxLines)
    return { path: basename(resolvedFile), lines, exists: true }
  } catch {
    return { path: basename(resolvedFile), lines: [], exists: false }
  }
}

// ================= LIVE PACKAGE INSTALLER (USES ACTIVE RUNTIME MODE) =================

const ALLOWED_DBUI_HOSTS = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "www.phpmyadmin.net",
  "files.phpmyadmin.net",
])

function assertSafeDbUiUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl)
  if (parsed.protocol !== "https:") throw new Error(`Refusing non-HTTPS URL: ${rawUrl}`)
  if (!ALLOWED_DBUI_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Host not allowlisted for Dev Server DB UI download: ${parsed.hostname}`)
  }
  return parsed
}

function stripSymlinksInDir(dir: string): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = lstatSync(full)
    if (st.isSymbolicLink()) {
      unlinkSync(full)
    } else if (st.isDirectory()) {
      stripSymlinksInDir(full)
    }
  }
}

async function installDbUiAsset(id: "adminer" | "phpmyadmin", prefix: string): Promise<string> {
  const dbUiRoot = join(resolve(prefix), "share", "freecode-devserver", "dbui")
  mkdirSync(dbUiRoot, { recursive: true })
  const ua = { "User-Agent": "FREE-CODE-DevServer/1.0" }

  if (id === "adminer") {
    const metaUrl = "https://api.github.com/repos/vrana/adminer/releases/latest"
    assertSafeDbUiUrl(metaUrl)
    const metaRes = await fetch(metaUrl, { headers: ua })
    if (!metaRes.ok) throw new Error(`Adminer release lookup failed (HTTP ${metaRes.status})`)
    const meta = (await metaRes.json()) as { tag_name?: string; assets?: Array<{ name?: string; browser_download_url?: string }> }
    const asset = (meta.assets || []).find((a) => /^adminer-[0-9.]+\.php$/.test(a.name || ""))
    if (!asset?.browser_download_url) throw new Error("Latest Adminer single-file PHP asset not found")
    assertSafeDbUiUrl(asset.browser_download_url)
    const dl = await fetch(asset.browser_download_url, { headers: ua })
    if (!dl.ok) throw new Error(`Adminer download failed (HTTP ${dl.status})`)
    const body = Buffer.from(await dl.arrayBuffer())
    const dstDir = join(dbUiRoot, "adminer")
    mkdirSync(dstDir, { recursive: true })
    const dstFile = join(dstDir, "index.php")
    writeFileSync(dstFile, body, { mode: 0o644 })
    return `adminer ${meta.tag_name || "latest"}`
  }

  // phpMyAdmin via official version.json (no GitHub rate limit)
  const verUrl = "https://www.phpmyadmin.net/home_page/version.json"
  assertSafeDbUiUrl(verUrl)
  const verRes = await fetch(verUrl, { headers: ua })
  if (!verRes.ok) throw new Error(`phpMyAdmin version lookup failed (HTTP ${verRes.status})`)
  const verJson = (await verRes.json()) as { version?: string }
  const ver = String(verJson.version || "").trim()
  if (!/^[0-9]+(?:\.[0-9]+){1,3}$/.test(ver)) throw new Error(`Unexpected phpMyAdmin version: ${ver}`)
  const tarUrl = `https://files.phpmyadmin.net/phpMyAdmin/${ver}/phpMyAdmin-${ver}-english.tar.gz`
  assertSafeDbUiUrl(tarUrl)
  const tarRes = await fetch(tarUrl, { headers: ua })
  if (!tarRes.ok) throw new Error(`phpMyAdmin download failed (HTTP ${tarRes.status})`)
  const tmpDir = join(resolve(prefix), "tmp", `fc-pma-${Date.now()}`)
  mkdirSync(tmpDir, { recursive: true })
  const tarPath = join(tmpDir, "phpmyadmin.tar.gz")
  const unpackDir = join(tmpDir, "unpack")
  mkdirSync(unpackDir, { recursive: true })
  try {
    writeFileSync(tarPath, Buffer.from(await tarRes.arrayBuffer()))
    const tarBin = findBin(prefix, ["bin/tar"]) || "tar"
    const ex = await runExec(
      tarBin,
      ["-xzf", tarPath, "--no-same-owner", "--no-same-permissions", "-C", unpackDir],
      60_000,
    )
    if (!ex.ok) throw new Error(`phpMyAdmin extract failed: ${ex.stderr || ex.stdout}`)
    const entries = readdirSync(unpackDir)
    const srcRoot = entries.length === 1 && statSync(join(unpackDir, entries[0])).isDirectory()
      ? join(unpackDir, entries[0])
      : unpackDir
    stripSymlinksInDir(srcRoot)
    const dstDir = join(dbUiRoot, "phpmyadmin")
    if (!resolve(dstDir).startsWith(resolve(dbUiRoot) + sep)) {
      throw new Error("Unsafe phpMyAdmin destination path")
    }
    rmSync(dstDir, { recursive: true, force: true })
    renameSync(srcRoot, dstDir)
    const cfg = loadDevServerConfig()
    writeAllDevServerConfigs(prefix, cfg)
    return `phpmyadmin ${ver}`
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

export function clearDevServerLogs(
  service: DevServerLogService,
  options: { host?: string; prefix?: string } = {},
): { ok: boolean; path: string } {
  const p = resolve(options.prefix || getDevServerPrefix())
  const logRoot = join(p, "var", "log")
  const filePath = resolveLogFilePath(logRoot, service, options.host)
  const resolvedFile = resolve(filePath)
  if (!resolvedFile.startsWith(resolve(logRoot) + sep)) {
    throw new Error("Log path traversal blocked.")
  }
  if (existsSync(resolvedFile)) {
    writeFileSync(resolvedFile, "", "utf8")
  }
  emitUpdated({ action: "logs.cleared", service, host: options.host })
  return { ok: true, path: basename(resolvedFile) }
}

function pushInstallLine(line: string): void {
  const trimmed = line.replace(/\r/g, "").trim()
  if (!trimmed) return
  const clipped = trimmed.length > 300 ? trimmed.slice(0, 297) + "..." : trimmed
  lastInstallState.lines.push(clipped)
  if (lastInstallState.lines.length > 120) {
    lastInstallState.lines = lastInstallState.lines.slice(-120)
  }
}

function estimateInstallPercent(line: string, current: number, maxCap: number): number {
  const pctMatch = line.match(/\b(\d{1,3})%/)
  if (pctMatch) {
    const raw = Number.parseInt(pctMatch[1], 10)
    if (Number.isFinite(raw) && raw >= 0 && raw <= 100) {
      const scaled = 10 + Math.round((raw / 100) * Math.max(10, maxCap - 10))
      return Math.max(current, Math.min(maxCap, scaled))
    }
  }
  if (/^(Get:|Fetch|Downloading)/i.test(line)) return Math.max(current, Math.min(maxCap, 25))
  if (/^Unpacking\s/i.test(line)) return Math.max(current, Math.min(maxCap, 60))
  if (/^Setting up\s/i.test(line)) return Math.max(current, Math.min(maxCap, 80))
  if (/^Processing triggers/i.test(line)) return Math.max(current, Math.min(maxCap, Math.max(85, maxCap - 2)))
  return current
}

function runStreamingInstall(
  bin: string,
  args: string[],
  maxPct: number,
  timeoutMs: number,
  onProgress: (line: string) => void,
): Promise<{ ok: boolean; output: string; error?: string }> {
  return new Promise((resolvePromise) => {
    const collected: string[] = []
    let remainder = ""
    let finished = false
    let killTimer: ReturnType<typeof setTimeout> | null = null

    const finish = (ok: boolean, error?: string) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
      if (remainder.trim()) {
        collected.push(remainder.trim())
        onProgress(remainder.trim())
      }
      resolvePromise({
        ok,
        output: collected.join("\n").slice(-8000),
        error,
      })
    }

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, args, { env: process.env, stdio: ["ignore", "pipe", "pipe"] })
    } catch (err) {
      const msg = (err as Error).message || `Failed to spawn ${bin}`
      onProgress(msg)
      finish(false, msg)
      return
    }

    const timer = setTimeout(() => {
      try {
        child.kill("SIGTERM")
      } catch {}
      killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL")
        } catch {}
      }, 3000)
      finish(false, `Install timed out after ${Math.round(timeoutMs / 1000)}s`)
    }, timeoutMs)

    const onChunk = (chunk: Buffer) => {
      const text = remainder + chunk.toString("utf8")
      const parts = text.split(/\r?\n|\r/)
      remainder = parts.pop() ?? ""
      for (const rawLine of parts) {
        const clean = rawLine.trim()
        if (!clean) continue
        collected.push(clean)
        lastInstallState.percent = estimateInstallPercent(clean, lastInstallState.percent, maxPct)
        onProgress(clean)
      }
    }

    child.stdout?.on("data", onChunk)
    child.stderr?.on("data", onChunk)
    child.on("error", (err) => {
      const msg = `Process error (${bin}): ${err.message}`
      collected.push(msg)
      onProgress(msg)
      finish(false, msg)
    })
    child.on("close", (code, signal) => {
      if (code === 0) {
        finish(true)
      } else {
        const tailErr = [...collected].reverse().find((l) => l.length > 0)
        const msg = signal
          ? `Installer terminated by signal ${signal}`
          : tailErr || `Installer exited with code ${String(code)}`
        finish(false, msg)
      }
    })
  })
}

export async function installDevServerPackages(
  packages: string[],
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; installed: string[]; output: string; error?: string }> {
  const pkgAllow = new Set<string>([
    "apache2",
    "nginx",
    "lighttpd",
    "php",
    "php-fpm",
    "php-gd",
    "mariadb",
    "composer",
    "openssl-tool",
    "cloudflared",
  ])
  const dbUiAllow = new Set<string>(["adminer", "phpmyadmin"])
  const requested = packages.map((x) => String(x || "").trim().toLowerCase())
  const cleanPkgs = requested.filter((x) => pkgAllow.has(x))
  const cleanDbUi = requested.filter((x) => dbUiAllow.has(x)) as Array<"adminer" | "phpmyadmin">
  if (cleanPkgs.length === 0 && cleanDbUi.length === 0) {
    throw new Error("No valid allowlisted Dev Server packages requested.")
  }

  const totalSteps = (cleanPkgs.length > 0 ? 1 : 0) + cleanDbUi.length
  let completedSteps = 0
  lastInstallState = {
    running: true,
    percent: 5,
    step: cleanPkgs.length > 0 ? `Installing ${cleanPkgs.join(", ")}` : `Installing ${cleanDbUi[0]}`,
    total: totalSteps,
    lines: [],
    error: null,
    ok: null,
    updatedAt: Date.now(),
  }

  let lastEmitAt = 0
  const emitProgress = (force = false) => {
    lastInstallState.updatedAt = Date.now()
    const now = lastInstallState.updatedAt
    if (!force && now - lastEmitAt < 150) return
    lastEmitAt = now
    emitUpdated({
      action: "install.progress",
      packages: [...cleanPkgs, ...cleanDbUi],
      lastInstall: snapshotInstallState(),
    })
  }

  emitUpdated({
    action: "install.started",
    packages: [...cleanPkgs, ...cleanDbUi],
    lastInstall: snapshotInstallState(),
  })
  const installed: string[] = []
  const logs: string[] = []
  let allOk = true
  let lastError: string | null = null

  if (cleanPkgs.length > 0) {
    const rt = readRuntimeModeState()
    const pkgBin =
      rt.mode === "native-fast" && existsSync(join(prefix, "bin", "freecode-pkg"))
        ? join(prefix, "bin", "freecode-pkg")
        : existsSync(join(prefix, "bin", "pkg"))
          ? join(prefix, "bin", "pkg")
          : "pkg"
    const maxPct = cleanDbUi.length > 0 ? 75 : 95
    pushInstallLine(`Running: ${pkgBin} install -y ${cleanPkgs.join(" ")}`)
    emitProgress(true)
    const res = await runStreamingInstall(
      pkgBin,
      ["install", "-y", ...cleanPkgs],
      maxPct,
      300_000,
      (line) => {
        pushInstallLine(line)
        emitProgress(false)
      },
    )
    completedSteps++
    if (res.ok) {
      installed.push(...cleanPkgs)
      lastInstallState.percent = Math.max(lastInstallState.percent, maxPct)
    } else {
      allOk = false
      lastError = res.error || "Package installation failed."
      pushInstallLine(`ERROR: ${lastError}`)
    }
    if (res.output) logs.push(res.output)
    emitProgress(true)
  }

  for (const ui of cleanDbUi) {
    lastInstallState.step = `Downloading ${ui}`
    pushInstallLine(`Installing ${ui}...`)
    emitProgress(true)
    try {
      const label = await installDbUiAsset(ui, prefix)
      installed.push(ui)
      completedSteps++
      const msg = `Installed ${label}`
      logs.push(msg)
      pushInstallLine(msg)
      lastInstallState.percent = Math.max(
        lastInstallState.percent,
        Math.min(98, Math.round((completedSteps / Math.max(1, totalSteps)) * 95)),
      )
    } catch (err) {
      allOk = false
      completedSteps++
      const msg = `Failed ${ui}: ${(err as Error).message}`
      lastError = msg
      logs.push(msg)
      pushInstallLine(`ERROR: ${msg}`)
    }
    emitProgress(true)
  }

  lastInstallState.running = false
  lastInstallState.percent = allOk ? 100 : Math.max(lastInstallState.percent, 5)
  lastInstallState.step = allOk ? "Install complete" : "Install failed"
  lastInstallState.ok = allOk
  lastInstallState.error = allOk ? null : lastError
  lastInstallState.updatedAt = Date.now()

  emitUpdated({
    action: "install.finished",
    packages: installed,
    ok: allOk,
    error: lastError || undefined,
    lastInstall: snapshotInstallState(),
  })
  return {
    ok: allOk,
    installed,
    output: logs.join("\n").slice(-8000),
    ...(lastError ? { error: lastError } : {}),
  }
}

// ================= SAFE MARIADB UNIX-SOCKET HELPERS (NO SHELL INTERPOLATION) =================

const PROTECTED_SYSTEM_DBS = new Set(["mysql", "information_schema", "performance_schema", "sys"])

export function validateDatabaseName(raw: string): string {
  const clean = String(raw || "").trim()
  if (!/^[A-Za-z0-9_]{1,64}$/.test(clean)) {
    throw new Error(`Invalid database name "${raw}". Use letters, numbers, and '_' (1-64 chars).`)
  }
  return clean
}

function getMariaClientBin(prefix: string): string | null {
  return findBin(prefix, ["bin/mariadb", "bin/mysql"])
}

export async function listDevServerDatabases(
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; databases: string[]; error?: string }> {
  const client = getMariaClientBin(prefix)
  if (!client) return { ok: false, databases: [], error: "MariaDB client is not installed." }
  const sock = join(resolve(prefix), "var", "run", "mysqld.sock")
  const res = await runExec(client, [`--socket=${sock}`, "-N", "-B", "-e", "SHOW DATABASES;"], 10_000)
  if (!res.ok) return { ok: false, databases: [], error: res.stderr || res.stdout || "Unable to list databases" }
  const dbs = res.stdout
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  return { ok: true, databases: dbs }
}

export async function createDevServerDatabase(
  nameRaw: string,
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; name: string; error?: string }> {
  const name = validateDatabaseName(nameRaw)
  const client = getMariaClientBin(prefix)
  if (!client) return { ok: false, name, error: "MariaDB client is not installed." }
  const sock = join(resolve(prefix), "var", "run", "mysqld.sock")
  const sql = `CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
  const res = await runExec(client, [`--socket=${sock}`, "-e", sql], 10_000)
  if (!res.ok) return { ok: false, name, error: res.stderr || res.stdout || "Database creation failed" }
  emitUpdated({ action: "db.created", database: name })
  return { ok: true, name }
}

export async function dropDevServerDatabase(
  nameRaw: string,
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; name: string; error?: string }> {
  const name = validateDatabaseName(nameRaw)
  if (PROTECTED_SYSTEM_DBS.has(name.toLowerCase())) {
    throw new Error(`System database "${name}" cannot be dropped.`)
  }
  const client = getMariaClientBin(prefix)
  if (!client) return { ok: false, name, error: "MariaDB client is not installed." }
  const sock = join(resolve(prefix), "var", "run", "mysqld.sock")
  const res = await runExec(client, [`--socket=${sock}`, "-e", `DROP DATABASE IF EXISTS \`${name}\`;`], 10_000)
  if (!res.ok) return { ok: false, name, error: res.stderr || res.stdout || "Database drop failed" }
  emitUpdated({ action: "db.dropped", database: name })
  return { ok: true, name }
}

export async function runDevServerSql(
  sqlRaw: string,
  database?: string,
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; output: string; error?: string }> {
  const sql = String(sqlRaw || "").trim()
  if (!sql || sql.includes("\0")) throw new Error("SQL query cannot be empty.")
  if (sql.length > 16_000) throw new Error("SQL query exceeds 16 KB limit.")
  const client = getMariaClientBin(prefix)
  if (!client) return { ok: false, output: "", error: "MariaDB client is not installed." }
  const sock = join(resolve(prefix), "var", "run", "mysqld.sock")
  const args = [`--socket=${sock}`, "-B"]
  if (database && database.trim()) {
    args.push(validateDatabaseName(database))
  }
  args.push("-e", sql)
  const res = await runExec(client, args, 15_000)
  if (!res.ok) {
    return { ok: false, output: "", error: (res.stderr || res.stdout || "SQL query failed").slice(0, 4000) }
  }
  return { ok: true, output: res.stdout.slice(0, 64_000) }
}

export async function setMariaDbRootPassword(
  newPassword: string,
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; error?: string }> {
  const pw = String(newPassword || "")
  if (pw.length > 128 || /[\r\n\0]/.test(pw)) {
    throw new Error("Invalid password format.")
  }
  const client = getMariaClientBin(prefix)
  if (!client) return { ok: false, error: "MariaDB client is not installed." }
  const sock = join(resolve(prefix), "var", "run", "mysqld.sock")
  const escaped = pw.replace(/\\/g, "\\\\").replace(/'/g, "\\'")
  const sql = `ALTER USER 'root'@'localhost' IDENTIFIED BY '${escaped}'; FLUSH PRIVILEGES;`
  const res = await runExec(client, [`--socket=${sock}`, "-e", sql], 10_000)
  if (!res.ok) return { ok: false, error: res.stderr || res.stdout || "Failed to update root password" }
  const cfg = loadDevServerConfig()
  const saved = saveDevServerConfig({ ...cfg, mariadbRootPasswordSet: pw.length > 0 })
  if (existsSync(join(resolve(prefix), "share", "freecode-devserver", "dbui", "phpmyadmin"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "db.password.updated", rootPasswordSet: pw.length > 0 })
  return { ok: true }
}

// ================= ON-DEMAND CLOUDFLARED (TRYCLOUDFLARE.COM) PUBLIC TUNNEL (next26.md Phase 3) =================

export function parseTryCloudflareUrl(text: string): string | null {
  const m = String(text || "").match(/https:\/\/[a-z0-9][a-z0-9-]*\.trycloudflare\.com\b/i)
  return m ? m[0] : null
}

function getTunnelsRegistryPath(prefix: string): string {
  return join(resolve(prefix), "var", "run", "freecode-tunnels.json")
}

function getTunnelPidPath(prefix: string, id: string): string {
  return join(resolve(prefix), "var", "run", `cloudflared-${id}.pid`)
}

function getTunnelLogPath(prefix: string, id: string): string {
  return join(resolve(prefix), "var", "log", `cloudflared-${id}.log`)
}

function writeTunnelsRegistry(prefix: string, items: DevServerTunnelInfo[]): void {
  atomicWriteFile(getTunnelsRegistryPath(prefix), JSON.stringify(items, null, 2) + "\n", 0o600)
}

export function listDevServerTunnels(prefix = getDevServerPrefix()): DevServerTunnelInfo[] {
  const p = resolve(prefix)
  const file = getTunnelsRegistryPath(p)
  if (!existsSync(file)) return []
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown
    if (!Array.isArray(raw)) return []
    const live: DevServerTunnelInfo[] = []
    let dirty = false
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue
      const item = entry as DevServerTunnelInfo
      const pid = readLivePid(getTunnelPidPath(p, String(item.id || "")))
      if (pid) {
        live.push({ ...item, pid, running: true })
      } else {
        dirty = true
      }
    }
    if (dirty) {
      try {
        writeTunnelsRegistry(p, live)
      } catch {}
    }
    return live
  } catch {
    return []
  }
}

export async function startDevServerTunnel(
  opts: { id?: string; port?: number; prefix?: string; timeoutMs?: number } = {},
): Promise<{ ok: boolean; tunnel?: DevServerTunnelInfo; error?: string; warning?: string }> {
  const p = resolve(opts.prefix || getDevServerPrefix())
  const cloudflaredBin = findBin(p, ["bin/cloudflared"])
  if (!cloudflaredBin) {
    return {
      ok: false,
      error: "cloudflared is not installed. Tap Install cloudflared (~6.5 MB) to enable trycloudflare.com sharing.",
    }
  }

  const config = loadDevServerConfig()
  const status = await getDevServerStatus(p)
  const id = validateHostSlug(String(opts.id || config.defaultEngine || "default"))
  let targetPort: number
  if (opts.port !== undefined) {
    targetPort = validatePort(opts.port)
  } else if (id === "apache" || id === "nginx" || id === "lighttpd" || id === "lite") {
    targetPort = status.services[id].activePort ?? status.services[id].port ?? config.defaultPort
  } else {
    const host = status.effectiveHosts.find((h) => h.name === id)
    targetPort = host ? host.activePort : config.defaultPort
  }

  const existing = listDevServerTunnels(p).find((t) => t.id === id && t.targetPort === targetPort && t.running)
  if (existing) {
    return { ok: true, tunnel: existing }
  }

  // Stop any prior tunnel for this same id first
  await stopDevServerTunnel(id, p)

  const runDir = join(p, "var", "run")
  const logDir = join(p, "var", "log")
  mkdirSync(runDir, { recursive: true })
  mkdirSync(logDir, { recursive: true })
  const logFile = getTunnelLogPath(p, id)
  writeFileSync(logFile, "", "utf8")
  const pidFile = getTunnelPidPath(p, id)
  const startedAt = Date.now()
  const timeoutMs = Math.min(35_000, Math.max(5_000, opts.timeoutMs ?? 20_000))

  const publicUrl = await new Promise<{ url: string | null; pid: number | null; err: string | null }>((resolvePromise) => {
    let foundUrl: string | null = null
    let settled = false
    let buf = ""
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(
        cloudflaredBin,
        ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${targetPort}`],
        { detached: true, stdio: ["ignore", "pipe", "pipe"], env: process.env },
      )
    } catch (err) {
      resolvePromise({ url: null, pid: null, err: (err as Error).message || "Failed to spawn cloudflared" })
      return
    }

    const done = (url: string | null, err: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (url && child.pid) {
        atomicWriteFile(pidFile, `${child.pid}\n`, 0o644)
        child.stdout?.removeAllListeners("data")
        child.stderr?.removeAllListeners("data")
        child.unref()
      } else {
        try {
          child.kill("SIGTERM")
        } catch {}
      }
      resolvePromise({ url, pid: child.pid ?? null, err })
    }

    const timer = setTimeout(() => {
      const tail = buf.split(/\r?\n/).filter(Boolean).slice(-6).join(" | ")
      done(null, tail || `Timed out waiting for trycloudflare.com URL (${Math.round(timeoutMs / 1000)}s).`)
    }, timeoutMs)

    const onData = (chunk: Buffer) => {
      const text = chunk.toString("utf8")
      buf = (buf + text).slice(-16_000)
      try {
        writeFileSync(logFile, buf, "utf8")
      } catch {}
      const match = parseTryCloudflareUrl(text) || parseTryCloudflareUrl(buf)
      if (match && !foundUrl) {
        foundUrl = match
        done(match, null)
      }
    }

    child.stdout?.on("data", onData)
    child.stderr?.on("data", onData)
    child.once("error", (err) => done(null, err.message || "cloudflared error"))
    child.once("exit", (code) => {
      if (!foundUrl) {
        const tail = buf.split(/\r?\n/).filter(Boolean).slice(-6).join(" | ")
        done(null, tail || `cloudflared exited with code ${String(code)}`)
      }
    })
  })

  if (!publicUrl.url || !publicUrl.pid) {
    return { ok: false, error: publicUrl.err || "Failed to start trycloudflare.com tunnel." }
  }

  const tunnel: DevServerTunnelInfo = {
    id,
    targetPort,
    publicUrl: publicUrl.url,
    running: true,
    pid: publicUrl.pid,
    startedAt,
    error: null,
  }
  const nextList = [...listDevServerTunnels(p).filter((t) => t.id !== id), tunnel]
  writeTunnelsRegistry(p, nextList)
  emitUpdated({ action: "tunnel.started", tunnel })
  const warning =
    !config.mariadbRootPasswordSet
      ? "Public HTTPS link is live. Set a MariaDB root password before sharing DB UI tools (/adminer, /phpmyadmin)."
      : undefined
  return { ok: true, tunnel, ...(warning ? { warning } : {}) }
}

export async function stopDevServerTunnel(
  id = "all",
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; stopped: string[] }> {
  const p = resolve(prefix)
  if (id === "all") {
    return stopAllDevServerTunnels(p)
  }
  const cleanId = validateHostSlug(id)
  await stopByPidFile(getTunnelPidPath(p, cleanId))
  const next = listDevServerTunnels(p).filter((t) => t.id !== cleanId)
  writeTunnelsRegistry(p, next)
  emitUpdated({ action: "tunnel.stopped", id: cleanId })
  return { ok: true, stopped: [cleanId] }
}

export async function stopAllDevServerTunnels(prefix = getDevServerPrefix()): Promise<{ ok: boolean; stopped: string[] }> {
  const p = resolve(prefix)
  const current = listDevServerTunnels(p)
  const stopped: string[] = []
  for (const t of current) {
    await stopByPidFile(getTunnelPidPath(p, t.id))
    stopped.push(t.id)
  }
  writeTunnelsRegistry(p, [])
  if (stopped.length > 0) {
    emitUpdated({ action: "tunnel.stopped", stopped })
  }
  return { ok: true, stopped }
}

// ================= THIN $PREFIX/bin/dds LOOPBACK CLI BRIDGE (next21.md Phase 6) =================

export function buildDdsCliScript(prefix: string): string {
  const nodeBin = join(resolve(prefix), "bin", "node")
  return [
    `#!${nodeBin}`,
    "// Managed by FREE-CODE — thin loopback bridge to the live Dev Server gateway",
    'const http = require("node:http");',
    'const path = require("node:path");',
    'const port = Number(process.env.FREECODE_GATEWAY_PORT || process.env.OPENCODE_PORT || 4096);',
    'const pw = String(process.env.OPENCODE_PASSWORD || "");',
    'const auth = "Basic " + Buffer.from("opencode:" + pw).toString("base64");',
    'const args = process.argv.slice(2);',
    'const cmd = (args[0] || "status").toLowerCase();',
    "",
    "function call(method, reqPath, body) {",
    "  return new Promise((resolve, reject) => {",
    '    const data = body ? JSON.stringify(body) : "";',
    '    const headers = { Authorization: auth, Accept: "application/json" };',
    '    if (data) { headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(data); }',
    '    const req = http.request({ hostname: "127.0.0.1", port, path: reqPath, method, headers, timeout: 20000 }, (res) => {',
    '      let out = "";',
    '      res.on("data", (c) => { out += c; });',
    '      res.on("end", () => { try { resolve({ code: res.statusCode || 0, json: JSON.parse(out || "{}") }); } catch { resolve({ code: res.statusCode || 0, json: { raw: out } }); } });',
    "    });",
    '    req.on("timeout", () => { req.destroy(new Error("Gateway request timed out")); });',
    '    req.on("error", reject);',
    "    if (data) req.write(data);",
    "    req.end();",
    "  });",
    "}",
    "",
    "(async () => {",
    "  let res;",
    '  if (cmd === "status") res = await call("GET", "/api/experimental/devserver/status");',
    '  else if (cmd === "start" || cmd === "start-ssl" || cmd === "stop" || cmd === "restart" || cmd === "reload") {',
    '    res = await call("POST", "/api/experimental/devserver/service", { action: cmd, target: args[1] || "all" });',
    '  } else if (cmd === "use") {',
    '    const eng = String(args[1] || "").toLowerCase();',
    '    if (!["apache", "nginx", "lighttpd", "lite"].includes(eng)) throw new Error("Usage: dds use <apache|nginx|lighttpd|lite>");',
    '    res = await call("PUT", "/api/experimental/devserver/settings", { defaultEngine: eng });',
    '  } else if (cmd === "port" && String(args[1] || "").toLowerCase() === "auto") {',
    '    const mode = String(args[2] || "").toLowerCase();',
    '    if (mode !== "on" && mode !== "off") throw new Error("Usage: dds port auto <on|off>");',
    '    res = await call("PUT", "/api/experimental/devserver/settings", { autoPort: mode === "on" });',
    '  } else if (cmd === "browser" && String(args[1] || "").toLowerCase() === "auto") {',
    '    const mode = String(args[2] || "").toLowerCase();',
    '    if (mode !== "on" && mode !== "off") throw new Error("Usage: dds browser auto <on|off>");',
    '    res = await call("PUT", "/api/experimental/devserver/settings", { autoOpenBrowser: mode === "on" });',
    '  } else if (cmd === "tunnel") {',
    '    const sub = String(args[1] || "status").toLowerCase();',
    '    if (sub === "start") {',
    '      const arg2 = String(args[2] || "").trim();',
    '      const payload = /^\\d+$/.test(arg2) ? { port: Number(arg2) } : arg2 ? { id: arg2 } : {};',
    '      res = await call("POST", "/api/experimental/devserver/tunnel/start", payload);',
    '    } else if (sub === "stop") {',
    '      res = await call("POST", "/api/experimental/devserver/tunnel/stop", { id: args[2] || "all" });',
    '    } else {',
    '      res = await call("GET", "/api/experimental/devserver/tunnel");',
    '    }',
    '  } else if (cmd === "hosts") res = await call("GET", "/api/experimental/devserver/hosts");',
    '  else if (cmd === "root") {',
    '    if (!args[1]) throw new Error("Usage: dds root <path>");',
    '    res = await call("PUT", "/api/experimental/devserver/settings", { defaultRoot: path.resolve(args[1]) });',
    '  } else if (cmd === "logs") {',
    '    const svc = encodeURIComponent(args[1] || "apache");',
    '    const lines = encodeURIComponent(args[2] || "80");',
    '    res = await call("GET", "/api/experimental/devserver/logs?service=" + svc + "&lines=" + lines);',
    "  } else {",
    '    console.log("Usage: dds <status|start|start-ssl|stop|restart|reload [target]|use <engine>|port auto <on|off>|browser auto <on|off>|tunnel <status|start [id|port]|stop [id|all]>|hosts|root <path>|logs [service] [lines]>");',
    "    process.exit(0);",
    "  }",
    "  console.log(JSON.stringify(res.json, null, 2));",
    "  if (res.code >= 400) process.exit(1);",
    "})().catch((err) => { console.error(err.message || String(err)); process.exit(1); });",
    "",
  ].join("\n")
}

export function ensureDdsCliWrapper(prefix = getDevServerPrefix()): string | null {
  try {
    const p = resolve(prefix)
    const binDir = join(p, "bin")
    mkdirSync(binDir, { recursive: true })
    const target = join(binDir, "dds")
    const content = buildDdsCliScript(p)
    atomicWriteFile(target, content, 0o755)
    return target
  } catch {
    return null
  }
}
