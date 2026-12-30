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
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { createConnection, createServer } from "node:net"
import { homedir } from "node:os"
import { basename, isAbsolute, join, resolve, sep } from "node:path"
import { readRuntimeModeState } from "./freecode-runtime-mode"

export type DevServerMode = "lamp" | "lite"
export type DevServerBindMode = "localhost" | "lan"
export type DevServerPhpProfile = "laravel-dev" | "hardened"
export type DevServerFramework = "auto" | "laravel" | "php"
export type DevServerServiceTarget = "all" | "apache" | "php-fpm" | "mariadb" | "lite"
export type DevServerServiceAction = "start" | "start-ssl" | "stop" | "restart" | "reload"
export type DevServerLogService = "apache" | "php-fpm" | "mariadb" | "host"

export const DEVSERVER_STACK_PACKAGES = [
  "apache2",
  "php-fpm",
  "php-gd",
  "mariadb",
  "composer",
  "openssl-tool",
  "adminer",
  "phpmyadmin",
] as const

export interface DevServerHost {
  name: string
  port: number
  sslPort: number
  root: string
  ssl: boolean
  framework: DevServerFramework
}

export interface DevServerConfig {
  version: 1
  mode: DevServerMode
  bindMode: DevServerBindMode
  phpProfile: DevServerPhpProfile
  defaultPort: number
  defaultSslPort: number
  defaultRoot: string
  blowfishSecret: string
  sslAutoRenew: boolean
  mariadbRootPasswordSet: boolean
  hosts: DevServerHost[]
  updatedAt: number
}

export interface DevServerServiceStatus {
  id: "apache" | "php-fpm" | "mariadb" | "lite"
  installed: boolean
  running: boolean
  ready: boolean
  pid: number | null
  startedAt: number | null
  port: number | null
  sslPort: number | null
  version: string
  socket?: string
  lastError: string | null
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
  services: Record<"apache" | "php-fpm" | "mariadb" | "lite", DevServerServiceStatus>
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
  lastInstall: DevServerInstallState
  lastActionError: string | null
  effectiveHosts: Array<DevServerHost & { resolvedFramework: "laravel" | "php"; docRoot: string; url: string; sslUrl: string }>
}

const serviceRuntimeMeta: Record<
  "apache" | "php-fpm" | "mariadb" | "lite",
  { startedAt: number | null; lastError: string | null }
> = {
  apache: { startedAt: null, lastError: null },
  "php-fpm": { startedAt: null, lastError: null },
  mariadb: { startedAt: null, lastError: null },
  lite: { startedAt: null, lastError: null },
}

let lastActionErrorState: string | null = null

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

export function createDefaultDevServerConfig(defaultRoot = getDefaultDocRoot()): DevServerConfig {
  return {
    version: 1,
    mode: "lamp",
    bindMode: "localhost",
    phpProfile: "laravel-dev",
    defaultPort: 8080,
    defaultSslPort: 8443,
    defaultRoot: resolve(defaultRoot),
    blowfishSecret: randomBytes(32).toString("hex"),
    sslAutoRenew: true,
    mariadbRootPasswordSet: false,
    hosts: [
      {
        name: "default",
        port: 8080,
        sslPort: 8443,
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
  const bindMode: DevServerBindMode = obj.bindMode === "lan" ? "lan" : "localhost"
  const phpProfile: DevServerPhpProfile = obj.phpProfile === "hardened" ? "hardened" : "laravel-dev"
  let defaultPort = 8080
  let defaultSslPort = 8443
  let defaultRoot = base.defaultRoot
  try {
    defaultPort = validatePort(obj.defaultPort, 8080)
  } catch {}
  try {
    defaultSslPort = validatePort(obj.defaultSslPort, 8443)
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
    bindMode,
    phpProfile,
    defaultPort,
    defaultSslPort,
    defaultRoot,
    blowfishSecret,
    sslAutoRenew: obj.sslAutoRenew !== false,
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

export function generateHttpdConf(prefix: string, state: DevServerConfig): string {
  const p = resolve(prefix)
  const bindHost = getBindAddress(state.bindMode)
  const listenPorts = new Set<number>([state.defaultPort])
  for (const h of state.hosts) {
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
    `ServerName localhost:${state.defaultPort}`,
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

export function generateHttpdSslConf(prefix: string, state: DevServerConfig): string {
  const p = resolve(prefix)
  const bindHost = getBindAddress(state.bindMode)
  const sslPorts = new Set<number>()
  if (state.hosts.some((h) => h.ssl)) {
    sslPorts.add(state.defaultSslPort)
    for (const h of state.hosts) {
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

export function generateVhostsConf(prefix: string, state: DevServerConfig): string {
  const p = resolve(prefix)
  const safePrefix = escapeApacheQuoted(p)
  const fpmSock = escapeApacheQuoted(join(p, "var", "run", "php-fpm.sock"))
  const adminerDir = join(p, "share", "freecode-devserver", "dbui", "adminer")
  const pmaDir = join(p, "share", "freecode-devserver", "dbui", "phpmyadmin")
  const blocks: string[] = ["# Managed by FREE-CODE Dev Server — Virtual Hosts"]
  const usedPorts = new Set<number>()

  for (const rawHost of state.hosts) {
    const name = validateHostSlug(rawHost.name)
    const port = validatePort(rawHost.port)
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

    if (rawHost.ssl) {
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
    "[mysqld]",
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

export function writeAllDevServerConfigs(prefix: string, state: DevServerConfig): void {
  const p = resolve(prefix)
  const apacheEtc = join(p, "etc", "apache2")
  const confD = join(apacheEtc, "conf.d")
  const phpConfDir = join(p, "etc", "php")
  const fpmPoolDir = join(p, "etc", "php-fpm.d")
  const mariaEtc = join(p, "etc", "my.cnf.d")
  const pmaDir = join(p, "share", "freecode-devserver", "dbui", "phpmyadmin")
  const runDir = join(p, "var", "run")
  const logDir = join(p, "var", "log", "apache2")
  const tmpDir = join(p, "tmp")

  for (const dir of [apacheEtc, confD, phpConfDir, fpmPoolDir, mariaEtc, runDir, logDir, tmpDir]) {
    mkdirSync(dir, { recursive: true })
  }

  atomicWriteFile(join(apacheEtc, "httpd.conf"), generateHttpdConf(p, state), 0o644)
  atomicWriteFile(join(confD, "freecode-ssl.conf"), generateHttpdSslConf(p, state), 0o644)
  atomicWriteFile(join(confD, "dds-vhosts.conf"), generateVhostsConf(p, state), 0o644)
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

function getPidFilePath(prefix: string, service: "apache" | "php-fpm" | "mariadb" | "lite"): string {
  const name =
    service === "apache"
      ? "apache2.pid"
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

// ================= REAL READINESS PROBES & LOG CAPTURE (next24.md Phase 0.5) =================

export function readLogTail(logPath: string, maxLines = 12): string {
  try {
    if (!existsSync(logPath)) return ""
    const lines = readFileSync(logPath, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0)
    return lines.slice(-maxLines).join("\n")
  } catch {
    return ""
  }
}

export function isTcpPortOpen(host: string, port: number, timeoutMs = 300): Promise<boolean> {
  const probeHost = host === "0.0.0.0" ? "127.0.0.1" : host
  return new Promise((resolvePromise) => {
    const sock = createConnection({ host: probeHost, port })
    let settled = false
    const done = (ok: boolean) => {
      if (settled) return
      settled = true
      sock.destroy()
      resolvePromise(ok)
    }
    sock.setTimeout(timeoutMs)
    sock.once("connect", () => done(true))
    sock.once("timeout", () => done(false))
    sock.once("error", () => done(false))
  })
}

export function isPortInUse(host: string, port: number): Promise<boolean> {
  const probeHost = host === "0.0.0.0" ? "0.0.0.0" : host
  return new Promise((resolvePromise) => {
    const server = createServer()
    server.once("error", (err: NodeJS.ErrnoException) => {
      resolvePromise(err.code === "EADDRINUSE")
    })
    server.once("listening", () => {
      server.close(() => resolvePromise(false))
    })
    server.listen(port, probeHost)
  })
}

function openServiceLogFd(logPath: string): number | null {
  try {
    mkdirSync(join(logPath, ".."), { recursive: true })
    return openSync(logPath, "a")
  } catch {
    return null
  }
}

export async function waitForServiceReady(opts: {
  name: string
  pidFile: string
  host?: string
  port?: number
  socketPath?: string
  logPath?: string
  getExitInfo?: () => { exited: boolean; code: number | null; signal: string | null }
  timeoutMs?: number
  pollMs?: number
}): Promise<{ ok: boolean; pid: number | null; error?: string }> {
  const timeoutMs = opts.timeoutMs ?? 5000
  const pollMs = opts.pollMs ?? 150
  const deadline = Date.now() + timeoutMs
  const probeHost = opts.host || "127.0.0.1"

  const withTail = (msg: string) => {
    const tail = opts.logPath ? readLogTail(opts.logPath, 12) : ""
    return tail ? `${msg}\n${tail}` : msg
  }

  while (Date.now() < deadline) {
    const exitInfo = opts.getExitInfo?.()
    if (exitInfo?.exited) {
      const reason = exitInfo.signal
        ? `signal ${exitInfo.signal}`
        : `exit code ${String(exitInfo.code ?? "unknown")}`
      return { ok: false, pid: null, error: withTail(`${opts.name} exited immediately (${reason}).`) }
    }

    const pid = readLivePid(opts.pidFile)
    const portReady = opts.port ? await isTcpPortOpen(probeHost, opts.port, 250) : true
    const sockReady = opts.socketPath ? existsSync(opts.socketPath) : true

    if (pid !== null && portReady && sockReady) {
      return { ok: true, pid }
    }
    if (pid === null && opts.port && portReady && !opts.getExitInfo) {
      return { ok: true, pid: null }
    }
    await new Promise((r) => setTimeout(r, pollMs))
  }

  const finalPid = readLivePid(opts.pidFile)
  if (finalPid === null) {
    return {
      ok: false,
      pid: null,
      error: withTail(`${opts.name} failed to start (no live PID after ${Math.round(timeoutMs / 1000)}s).`),
    }
  }
  const targetDesc = opts.port ? `port ${probeHost}:${opts.port}` : opts.socketPath ? `socket ${opts.socketPath}` : "readiness"
  return {
    ok: false,
    pid: finalPid,
    error: withTail(`${opts.name} started (PID ${finalPid}) but ${targetDesc} did not become ready within ${Math.round(timeoutMs / 1000)}s.`),
  }
}

export async function getDevServerStatus(prefix = getDevServerPrefix()): Promise<DevServerStatusSnapshot> {
  const config = loadDevServerConfig()
  const httpdBin = findBin(prefix, ["bin/httpd", "bin/apachectl"])
  const fpmBin = findBin(prefix, ["bin/php-fpm", "sbin/php-fpm"])
  const phpBin = findBin(prefix, ["bin/php"])
  const mariaBin = findBin(prefix, ["bin/mariadbd", "bin/mysqld"])
  const composerBin = findBin(prefix, ["bin/composer"])

  const [apacheVer, phpVer, mariaVer, composerVer, ssl] = await Promise.all([
    detectVersion(httpdBin, ["-v"]),
    detectVersion(phpBin, ["-v"]),
    detectVersion(mariaBin, ["--version"]),
    detectVersion(composerBin, ["--version"]),
    checkSslStatus(prefix),
  ])

  const apachePid = readLivePid(getPidFilePath(prefix, "apache"))
  const fpmPid = readLivePid(getPidFilePath(prefix, "php-fpm"))
  const mariaPid = readLivePid(getPidFilePath(prefix, "mariadb"))
  const litePid = readLivePid(getPidFilePath(prefix, "lite"))

  const adminerInstalled = existsSync(join(prefix, "share", "freecode-devserver", "dbui", "adminer", "index.php"))
  const phpmyadminInstalled = existsSync(join(prefix, "share", "freecode-devserver", "dbui", "phpmyadmin", "index.php"))
  const bindHost = getBindAddress(config.bindMode)
  const displayHost = config.bindMode === "lan" ? "localhost" : "127.0.0.1"

  const pack = readBundledPackMeta(prefix)
  const missingPackages: string[] = []
  if (!httpdBin) missingPackages.push("apache2")
  if (!fpmBin) missingPackages.push("php-fpm")
  if (!mariaBin) missingPackages.push("mariadb")
  if (!composerBin) missingPackages.push("composer")
  if (!findBin(prefix, ["bin/openssl"])) missingPackages.push("openssl-tool")
  if (!adminerInstalled) missingPackages.push("adminer")
  if (!phpmyadminInstalled) missingPackages.push("phpmyadmin")

  const effectiveHosts = config.hosts.map((h) => {
    const { resolvedFramework, docRoot } = resolveEffectiveDocRoot(h)
    return {
      ...h,
      resolvedFramework,
      docRoot,
      url: `http://${displayHost}:${h.port}/`,
      sslUrl: `https://${displayHost}:${h.sslPort}/`,
    }
  })

  const fpmSock = join(prefix, "var", "run", "php-fpm.sock")
  const mariaSock = join(prefix, "var", "run", "mysqld.sock")
  const [apachePortReady, litePortReady] = await Promise.all([
    apachePid !== null ? isTcpPortOpen(bindHost, config.defaultPort, 200) : Promise.resolve(false),
    litePid !== null ? isTcpPortOpen(bindHost, config.defaultPort, 200) : Promise.resolve(false),
  ])

  if (apachePid === null) serviceRuntimeMeta.apache.startedAt = null
  if (fpmPid === null) serviceRuntimeMeta["php-fpm"].startedAt = null
  if (mariaPid === null) serviceRuntimeMeta.mariadb.startedAt = null
  if (litePid === null) serviceRuntimeMeta.lite.startedAt = null

  return {
    config: publicConfigSnapshot(config),
    prefix,
    bindHost,
    services: {
      apache: {
        id: "apache",
        installed: Boolean(httpdBin),
        running: apachePid !== null,
        ready: apachePid !== null && apachePortReady,
        pid: apachePid,
        startedAt: serviceRuntimeMeta.apache.startedAt,
        port: config.defaultPort,
        sslPort: config.defaultSslPort,
        version: apacheVer,
        lastError: serviceRuntimeMeta.apache.lastError,
      },
      "php-fpm": {
        id: "php-fpm",
        installed: Boolean(fpmBin),
        running: fpmPid !== null,
        ready: fpmPid !== null && existsSync(fpmSock),
        pid: fpmPid,
        startedAt: serviceRuntimeMeta["php-fpm"].startedAt,
        port: null,
        sslPort: null,
        version: phpVer,
        socket: fpmSock,
        lastError: serviceRuntimeMeta["php-fpm"].lastError,
      },
      mariadb: {
        id: "mariadb",
        installed: Boolean(mariaBin),
        running: mariaPid !== null,
        ready: mariaPid !== null && existsSync(mariaSock),
        pid: mariaPid,
        startedAt: serviceRuntimeMeta.mariadb.startedAt,
        port: null,
        sslPort: null,
        version: mariaVer,
        socket: mariaSock,
        lastError: serviceRuntimeMeta.mariadb.lastError,
      },
      lite: {
        id: "lite",
        installed: Boolean(phpBin),
        running: litePid !== null,
        ready: litePid !== null && litePortReady,
        pid: litePid,
        startedAt: serviceRuntimeMeta.lite.startedAt,
        port: config.defaultPort,
        sslPort: null,
        version: phpVer,
        lastError: serviceRuntimeMeta.lite.lastError,
      },
    },
    composerVersion: composerVer,
    ssl,
    dbUi: {
      adminerInstalled,
      phpmyadminInstalled,
      adminerUrl: `http://${displayHost}:${config.defaultPort}/adminer/`,
      phpmyadminUrl: `http://${displayHost}:${config.defaultPort}/phpmyadmin/`,
    },
    pack: {
      ...pack,
      missingPackages,
    },
    lastInstall: snapshotInstallState(),
    lastActionError: lastActionErrorState,
    effectiveHosts,
  }
}

export async function controlDevServerService(
  action: DevServerServiceAction,
  target: DevServerServiceTarget = "all",
  prefix = getDevServerPrefix(),
): Promise<{ ok: boolean; status: DevServerStatusSnapshot; message: string; errorDetail?: string }> {
  const config = loadDevServerConfig()
  const p = resolve(prefix)
  const bindHost = getBindAddress(config.bindMode)
  const httpdBin = findBin(p, ["bin/httpd"])
  const fpmBin = findBin(p, ["bin/php-fpm", "sbin/php-fpm"])
  const phpBin = findBin(p, ["bin/php"])
  const mariaBin = findBin(p, ["bin/mariadbd", "bin/mysqld"])
  const mariaInitBin = findBin(p, ["bin/mariadb-install-db", "bin/mysql_install_db"])

  const stopTarget = async (t: DevServerServiceTarget) => {
    if (t === "all" || t === "apache") {
      await stopByPidFile(getPidFilePath(p, "apache"))
      serviceRuntimeMeta.apache.startedAt = null
    }
    if (t === "all" || t === "php-fpm") {
      await stopByPidFile(getPidFilePath(p, "php-fpm"))
      serviceRuntimeMeta["php-fpm"].startedAt = null
    }
    if (t === "all" || t === "mariadb") {
      await stopByPidFile(getPidFilePath(p, "mariadb"))
      serviceRuntimeMeta.mariadb.startedAt = null
    }
    if (t === "all" || t === "lite") {
      await stopByPidFile(getPidFilePath(p, "lite"))
      serviceRuntimeMeta.lite.startedAt = null
    }
  }

  const startApache = async () => {
    if (!httpdBin) {
      serviceRuntimeMeta.apache.lastError = "Apache2 is not installed."
      return serviceRuntimeMeta.apache.lastError
    }
    if (readLivePid(getPidFilePath(p, "apache"))) return ""
    if (await isPortInUse(bindHost, config.defaultPort)) {
      const msg = `Port ${config.defaultPort} is already in use by another process.`
      serviceRuntimeMeta.apache.lastError = msg
      return msg
    }
    const logPath = join(p, "var", "log", "apache2", "error.log")
    const res = await runExec(httpdBin, ["-f", join(p, "etc", "apache2", "httpd.conf"), "-k", "start"], 10_000)
    if (!res.ok) {
      const tail = readLogTail(logPath, 10)
      const msg = [res.stderr || res.stdout || "Failed to start Apache2", tail].filter(Boolean).join("\n")
      serviceRuntimeMeta.apache.lastError = msg
      return msg
    }
    const ready = await waitForServiceReady({
      name: "Apache2",
      pidFile: getPidFilePath(p, "apache"),
      host: bindHost,
      port: config.defaultPort,
      logPath,
      timeoutMs: 5000,
    })
    if (!ready.ok) {
      serviceRuntimeMeta.apache.lastError = ready.error || "Apache2 failed readiness check."
      return serviceRuntimeMeta.apache.lastError
    }
    serviceRuntimeMeta.apache.startedAt = Date.now()
    serviceRuntimeMeta.apache.lastError = null
    return ""
  }

  const startFpm = async () => {
    if (!fpmBin) {
      serviceRuntimeMeta["php-fpm"].lastError = "PHP-FPM is not installed."
      return serviceRuntimeMeta["php-fpm"].lastError
    }
    if (readLivePid(getPidFilePath(p, "php-fpm"))) return ""
    const logPath = join(p, "var", "log", "php-fpm.log")
    const fpmSock = join(p, "var", "run", "php-fpm.sock")
    const res = await runExec(
      fpmBin,
      ["-y", join(p, "etc", "php-fpm.d", "freecode.conf"), "-c", join(p, "etc", "php", "php.ini")],
      10_000,
    )
    if (!res.ok) {
      const tail = readLogTail(logPath, 10)
      const msg = [res.stderr || res.stdout || "Failed to start PHP-FPM", tail].filter(Boolean).join("\n")
      serviceRuntimeMeta["php-fpm"].lastError = msg
      return msg
    }
    const ready = await waitForServiceReady({
      name: "PHP-FPM",
      pidFile: getPidFilePath(p, "php-fpm"),
      socketPath: fpmSock,
      logPath,
      timeoutMs: 5000,
    })
    if (!ready.ok) {
      serviceRuntimeMeta["php-fpm"].lastError = ready.error || "PHP-FPM failed readiness check."
      return serviceRuntimeMeta["php-fpm"].lastError
    }
    serviceRuntimeMeta["php-fpm"].startedAt = Date.now()
    serviceRuntimeMeta["php-fpm"].lastError = null
    return ""
  }

  const startMariaDb = async () => {
    if (!mariaBin) {
      serviceRuntimeMeta.mariadb.lastError = "MariaDB is not installed."
      return serviceRuntimeMeta.mariadb.lastError
    }
    if (readLivePid(getPidFilePath(p, "mariadb"))) return ""
    const dataDir = join(p, "var", "lib", "mysql")
    const logPath = join(p, "var", "log", "mariadb.log")
    const mariaSock = join(p, "var", "run", "mysqld.sock")
    mkdirSync(dataDir, { recursive: true })
    if (!existsSync(join(dataDir, "mysql"))) {
      if (!mariaInitBin) {
        const msg = "mariadb-install-db binary missing; cannot initialize MariaDB data directory."
        serviceRuntimeMeta.mariadb.lastError = msg
        return msg
      }
      const initRes = await runExec(mariaInitBin, [`--datadir=${dataDir}`], 60_000)
      if (!initRes.ok) {
        const msg = `MariaDB initialization failed: ${initRes.stderr || initRes.stdout || "unknown error"}`
        serviceRuntimeMeta.mariadb.lastError = msg
        return msg
      }
    }
    const logFd = openServiceLogFd(logPath)
    let exited = false
    let exitCode: number | null = null
    let exitSignal: string | null = null
    let spawnErr = ""
    const child = spawn(
      mariaBin,
      [`--defaults-extra-file=${join(p, "etc", "my.cnf.d", "freecode.cnf")}`],
      {
        detached: true,
        stdio: logFd !== null ? ["ignore", logFd, logFd] : "ignore",
        env: process.env,
      },
    )
    if (logFd !== null) {
      try {
        closeSync(logFd)
      } catch {}
    }
    child.once("error", (err) => {
      exited = true
      spawnErr = err.message
    })
    child.once("exit", (code, signal) => {
      exited = true
      exitCode = code
      exitSignal = signal
    })
    child.unref()

    const ready = await waitForServiceReady({
      name: "MariaDB",
      pidFile: getPidFilePath(p, "mariadb"),
      socketPath: mariaSock,
      logPath,
      getExitInfo: () => ({ exited, code: exitCode, signal: exitSignal }),
      timeoutMs: 6000,
    })
    if (!ready.ok) {
      const msg = spawnErr ? `MariaDB failed to spawn: ${spawnErr}` : ready.error || "MariaDB failed to start."
      serviceRuntimeMeta.mariadb.lastError = msg
      return msg
    }
    serviceRuntimeMeta.mariadb.startedAt = Date.now()
    serviceRuntimeMeta.mariadb.lastError = null
    return ""
  }

  const startLite = async () => {
    if (!phpBin) {
      serviceRuntimeMeta.lite.lastError = "PHP is not installed."
      return serviceRuntimeMeta.lite.lastError
    }
    if (readLivePid(getPidFilePath(p, "lite"))) return ""
    if (await isPortInUse(bindHost, config.defaultPort)) {
      const msg = `Port ${config.defaultPort} is already in use by another process.`
      serviceRuntimeMeta.lite.lastError = msg
      return msg
    }
    const defaultHost = config.hosts.find((h) => h.name === "default") ?? config.hosts[0]
    const { docRoot } = resolveEffectiveDocRoot(defaultHost)
    const logPath = join(p, "var", "log", "php-lite.log")
    const pidFile = getPidFilePath(p, "lite")
    mkdirSync(docRoot, { recursive: true })
    const logFd = openServiceLogFd(logPath)
    let exited = false
    let exitCode: number | null = null
    let exitSignal: string | null = null
    let spawnErr = ""
    const child = spawn(phpBin, ["-S", `${bindHost}:${config.defaultPort}`, "-t", docRoot], {
      detached: true,
      stdio: logFd !== null ? ["ignore", logFd, logFd] : "ignore",
      env: process.env,
    })
    if (logFd !== null) {
      try {
        closeSync(logFd)
      } catch {}
    }
    if (child.pid) {
      atomicWriteFile(pidFile, `${child.pid}\n`, 0o644)
    }
    child.once("error", (err) => {
      exited = true
      spawnErr = err.message
    })
    child.once("exit", (code, signal) => {
      exited = true
      exitCode = code
      exitSignal = signal
    })
    child.unref()

    const ready = await waitForServiceReady({
      name: "PHP Lite",
      pidFile,
      host: bindHost,
      port: config.defaultPort,
      logPath,
      getExitInfo: () => ({ exited, code: exitCode, signal: exitSignal }),
      timeoutMs: 5000,
    })
    if (!ready.ok) {
      try {
        unlinkSync(pidFile)
      } catch {}
      const msg = spawnErr ? `PHP Lite failed to spawn: ${spawnErr}` : ready.error || "PHP Lite failed to start."
      serviceRuntimeMeta.lite.lastError = msg
      return msg
    }
    serviceRuntimeMeta.lite.startedAt = Date.now()
    serviceRuntimeMeta.lite.lastError = null
    return ""
  }

  const errors: string[] = []
  if (action === "stop") {
    await stopTarget(target)
    lastActionErrorState = null
  } else if (action === "reload") {
    writeAllDevServerConfigs(p, config)
    if (httpdBin && readLivePid(getPidFilePath(p, "apache"))) {
      const res = await runExec(httpdBin, ["-f", join(p, "etc", "apache2", "httpd.conf"), "-k", "graceful"], 10_000)
      if (!res.ok) errors.push(res.stderr || res.stdout || "Apache reload failed")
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
    writeAllDevServerConfigs(p, config)
    if (target === "lite" || (target === "all" && config.mode === "lite")) {
      await stopTarget("apache")
      const e = await startLite()
      if (e) errors.push(e)
    } else {
      if (target === "all" || target === "php-fpm") {
        const e = await startFpm()
        if (e) errors.push(e)
      }
      if (target === "all" || target === "mariadb") {
        const e = await startMariaDb()
        if (e) errors.push(e)
      }
      if (target === "all" || target === "apache") {
        await stopTarget("lite")
        const e = await startApache()
        if (e) errors.push(e)
      }
    }
  }

  const errorDetail = errors.length > 0 ? errors.join("\n\n").slice(-4000) : undefined
  lastActionErrorState = errorDetail || null
  const status = await getDevServerStatus(p)
  const summaryMessage =
    errors.length === 0
      ? action === "stop"
        ? `Stopped (${target})`
        : target === "lite" || (target === "all" && config.mode === "lite")
          ? `PHP Lite ready at http://${bindHost === "0.0.0.0" ? "localhost" : "127.0.0.1"}:${config.defaultPort}/`
          : `${action} (${target}) ready`
      : errors[0].split(/\r?\n/)[0] || "Service action failed"

  emitUpdated({ action, target, ok: errors.length === 0, message: summaryMessage, errorDetail })
  return {
    ok: errors.length === 0,
    status,
    message: summaryMessage,
    ...(errorDetail ? { errorDetail } : {}),
  }
}

// ================= VIRTUAL HOSTS & SETTINGS CRUD =================

export function createDevServerHost(
  input: Partial<DevServerHost>,
  prefix = getDevServerPrefix(),
): DevServerConfig {
  const cfg = loadDevServerConfig()
  const name = validateHostSlug(String(input.name || ""))
  if (cfg.hosts.some((h) => h.name === name)) {
    throw new Error(`Host "${name}" already exists.`)
  }
  const port = validatePort(input.port)
  if (cfg.hosts.some((h) => h.port === port)) {
    throw new Error(`Port ${port} is already assigned to another host.`)
  }
  const sslPort = validatePort(input.sslPort, Math.min(65535, port + 363))
  const root = normalizeAndValidateRoot(String(input.root || join(dirnameSafe(cfg.defaultRoot), name)))
  const framework: DevServerFramework =
    input.framework === "laravel" || input.framework === "php" ? input.framework : "auto"
  const next: DevServerConfig = {
    ...cfg,
    hosts: [...cfg.hosts, { name, port, sslPort, root, ssl: Boolean(input.ssl), framework }],
  }
  const saved = saveDevServerConfig(next)
  if (existsSync(join(prefix, "etc", "apache2"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "host.created", host: name })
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
  if (existsSync(join(prefix, "etc", "apache2"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "host.updated", host: name })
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
  if (existsSync(join(prefix, "etc", "apache2"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "host.deleted", host: name })
  return saved
}

export function updateDevServerSettings(
  patch: Partial<{
    mode: DevServerMode
    bindMode: DevServerBindMode
    phpProfile: DevServerPhpProfile
    defaultRoot: string
    sslAutoRenew: boolean
    rotateBlowfishSecret: boolean
  }>,
  prefix = getDevServerPrefix(),
): DevServerConfig {
  const cfg = loadDevServerConfig()
  const nextRoot = patch.defaultRoot !== undefined ? normalizeAndValidateRoot(patch.defaultRoot) : cfg.defaultRoot
  const nextHosts = cfg.hosts.map((h) => (h.name === "default" ? { ...h, root: nextRoot } : h))
  const next: DevServerConfig = {
    ...cfg,
    mode: patch.mode === "lite" || patch.mode === "lamp" ? patch.mode : cfg.mode,
    bindMode: patch.bindMode === "lan" || patch.bindMode === "localhost" ? patch.bindMode : cfg.bindMode,
    phpProfile:
      patch.phpProfile === "hardened" || patch.phpProfile === "laravel-dev"
        ? patch.phpProfile
        : cfg.phpProfile,
    defaultRoot: nextRoot,
    sslAutoRenew: typeof patch.sslAutoRenew === "boolean" ? patch.sslAutoRenew : cfg.sslAutoRenew,
    blowfishSecret: patch.rotateBlowfishSecret ? randomBytes(32).toString("hex") : cfg.blowfishSecret,
    hosts: nextHosts,
  }
  const saved = saveDevServerConfig(next)
  if (existsSync(join(prefix, "etc", "apache2"))) {
    writeAllDevServerConfigs(prefix, saved)
  }
  emitUpdated({ action: "settings.updated" })
  return saved
}

// ================= SAFE LOG READER (STRICT ALLOWLIST — ZERO TRAVERSAL) =================

export function readDevServerLogs(
  service: DevServerLogService,
  options: { host?: string; lines?: number; prefix?: string } = {},
): { path: string; lines: string[]; exists: boolean } {
  const p = resolve(options.prefix || getDevServerPrefix())
  const logRoot = join(p, "var", "log")
  const maxLines = Math.min(500, Math.max(10, Math.floor(Number(options.lines) || 120)))

  let filePath: string
  if (service === "apache") {
    filePath = join(logRoot, "apache2", "error.log")
  } else if (service === "php-fpm") {
    filePath = join(logRoot, "php-fpm.log")
  } else if (service === "mariadb") {
    filePath = join(logRoot, "mariadb.log")
  } else if (service === "host") {
    const slug = validateHostSlug(String(options.host || ""))
    filePath = join(logRoot, "apache2", `${slug}-error.log`)
  } else {
    throw new Error(`Unsupported log service: ${String(service)}`)
  }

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
  let filePath: string
  if (service === "apache") filePath = join(logRoot, "apache2", "error.log")
  else if (service === "php-fpm") filePath = join(logRoot, "php-fpm.log")
  else if (service === "mariadb") filePath = join(logRoot, "mariadb.log")
  else if (service === "host") {
    const slug = validateHostSlug(String(options.host || ""))
    filePath = join(logRoot, "apache2", `${slug}-error.log`)
  } else {
    throw new Error(`Unsupported log service: ${String(service)}`)
  }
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
  const pkgAllow = new Set<string>(["apache2", "php", "php-fpm", "php-gd", "mariadb", "composer", "openssl-tool"])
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
    '  else if (cmd === "overview") res = await call("GET", "/api/experimental/devserver/v2/overview");',
    '  else if (cmd === "server") {',
    '    const engine = args[1] || "apache2";',
    '    const action = args[2] || "switch";',
    '    res = await call("POST", "/api/experimental/devserver/webserver", { engine, action });',
    '  } else if (cmd === "php") {',
    '    const sub = args[1] || "list";',
    '    const ver = args[2] || "8.5";',
    '    if (sub === "list") res = await call("GET", "/api/experimental/devserver/php");',
    '    else if (sub === "use") res = await call("POST", "/api/experimental/devserver/php/default", { version: ver });',
    '    else if (sub === "install") res = await call("POST", "/api/experimental/devserver/php/install", { version: ver });',
    '    else if (sub === "start") res = await call("POST", "/api/experimental/devserver/php/start", { version: ver });',
    '    else if (sub === "stop") res = await call("POST", "/api/experimental/devserver/php/stop", { version: ver });',
    '    else throw new Error("Usage: dds php <list|use|install|start|stop> [8.1..8.5]");',
    '  } else if (cmd === "site") {',
    '    const sub = args[1] || "list";',
    '    if (sub === "list") res = await call("GET", "/api/experimental/devserver/sites");',
    '    else if (sub === "detect") res = await call("POST", "/api/experimental/devserver/sites/detect", { dir: path.resolve(args[2] || ".") });',
    '    else if (sub === "start" || sub === "stop" || sub === "restart") {',
    '      res = await call("POST", "/api/experimental/devserver/sites/" + encodeURIComponent(args[2] || "default") + "/process", { action: sub });',
    '    } else if (sub === "rm") {',
    '      res = await call("DELETE", "/api/experimental/devserver/sites/" + encodeURIComponent(args[2] || ""));',
    '    } else if (sub === "add") {',
    '      res = await call("POST", "/api/experimental/devserver/sites", { name: args[2], kind: args[3] || "php", port: Number(args[4] || 8081), root: path.resolve(args[5] || ".") });',
    '    } else throw new Error("Usage: dds site <list|add|detect|start|stop|restart|rm>");',
    '  } else if (cmd === "db") {',
    '    const engine = args[1];',
    '    if (!engine || engine === "list") res = await call("GET", "/api/experimental/devserver/databases");',
    '    else res = await call("POST", "/api/experimental/devserver/databases/" + encodeURIComponent(engine) + "/control", { action: args[2] || "start" });',
    '  } else if (cmd === "playwright") {',
    '    const sub = args[1] || "status";',
    '    if (sub === "status") res = await call("GET", "/api/experimental/devserver/playwright/status");',
    '    else if (sub === "install") res = await call("POST", "/api/experimental/devserver/playwright/install", {});',
    '    else if (sub === "close") res = await call("POST", "/api/experimental/devserver/playwright/close", {});',
    '    else throw new Error("Usage: dds playwright <status|install|close>");',
    '  } else if (cmd === "start" || cmd === "start-ssl" || cmd === "stop" || cmd === "restart") {',
    '    res = await call("POST", "/api/experimental/devserver/service", { action: cmd, target: args[1] || "all" });',
    '  } else if (cmd === "hosts") res = await call("GET", "/api/experimental/devserver/hosts");',
    '  else if (cmd === "root") {',
    '    if (!args[1]) throw new Error("Usage: dds root <path>");',
    '    res = await call("PUT", "/api/experimental/devserver/settings", { defaultRoot: path.resolve(args[1]) });',
    '  } else if (cmd === "logs") {',
    '    const svc = encodeURIComponent(args[1] || "apache");',
    '    const lines = encodeURIComponent(args[2] || "80");',
    '    res = await call("GET", "/api/experimental/devserver/logs?service=" + svc + "&lines=" + lines);',
    "  } else {",
    '    console.log("Usage: dds <status|overview|server <engine> <action>|php <list|use|install|start|stop>|site <list|add|detect|start|stop|rm>|db [engine] [action]|playwright <status|install|close>|start|start-ssl|stop|restart|hosts|root <path>|logs [svc]>");',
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
