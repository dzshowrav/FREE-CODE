/**
 * FREE-CODE Isolated Side-by-Side 5x PHP Version Pool (`next24.md` Phase 3)
 *
 * Manages PHP 8.5, 8.4, 8.3, 8.2, 8.1 (plus optional 7.4) in completely isolated
 * `$PREFIX/opt/php/<ver>/` directories using verified static musl aarch64 builds
 * from `https://dl.static-php.dev/static-php-cli/bulk/` — ZERO Termux `.so` clashes
 * and NEVER overwrites Termux's package-managed `$PREFIX/bin/php`!
 */
import { execFile } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import {
  loadStackConfig,
  matchPhpConstraintToMinor,
  saveStackConfig,
  STACK_PHP_VERSIONS,
  validatePhpVersion,
  type StackPhpProfile,
  type StackPhpVersion,
} from "./freecode-stack-config"
import { getPhpFpmSocketPath } from "./freecode-webserver-adapters"

export const STATIC_PHP_BASE_URL = "https://dl.static-php.dev/static-php-cli/bulk/"
const ALLOWED_PHP_HOSTS = new Set(["dl.static-php.dev"])

/** Live-verified latest static-php-cli aarch64 builds per minor (checked 2026-12-30). */
export const PINNED_STATIC_PHP_BUILDS: Record<Exclude<StackPhpVersion, "7.4">, string> = {
  "8.5": "8.5.8",
  "8.4": "8.4.23",
  "8.3": "8.3.32",
  "8.2": "8.2.32",
  "8.1": "8.1.34",
}

export interface PhpVersionInfo {
  minor: StackPhpVersion
  installed: boolean
  native: boolean
  fullVersion: string
  phpBin: string | null
  fpmBin: string | null
  socketPath: string
  pidFile: string
  running: boolean
  pid: number | null
  isDefault: boolean
  extensions: string[]
}

export interface PhpInstallResult {
  ok: boolean
  minor: StackPhpVersion
  fullVersion: string
  extensions: string[]
  logs: string[]
  error?: string
}

function assertSafePhpUrl(url: string): void {
  const parsed = new URL(url)
  if (parsed.protocol !== "https:") {
    throw new Error(`Refusing non-HTTPS PHP download URL: ${url}`)
  }
  if (!ALLOWED_PHP_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Untrusted PHP download host: ${parsed.hostname}`)
  }
}

export function getPhpArchTag(arch = process.arch): "aarch64" | "x86_64" {
  return arch === "x64" || arch === "x86_64" ? "x86_64" : "aarch64"
}

export function resolvePhpDownloadUrls(
  minor: StackPhpVersion,
  exactPatch?: string,
  arch = process.arch,
): { patch: string; cliUrl: string; fpmUrl: string } {
  const validMinor = validatePhpVersion(minor)
  if (validMinor === "7.4") {
    throw new Error("PHP 7.4 is installed from tur-repo rather than static-php.dev.")
  }
  const patch =
    exactPatch && new RegExp(`^${validMinor.replace(".", "\\.")}\\.\\d+$`).test(exactPatch)
      ? exactPatch
      : PINNED_STATIC_PHP_BUILDS[validMinor]
  const archTag = getPhpArchTag(arch)
  const cliUrl = `${STATIC_PHP_BASE_URL}php-${patch}-cli-linux-${archTag}.tar.gz`
  const fpmUrl = `${STATIC_PHP_BASE_URL}php-${patch}-fpm-linux-${archTag}.tar.gz`
  assertSafePhpUrl(cliUrl)
  assertSafePhpUrl(fpmUrl)
  return { patch, cliUrl, fpmUrl }
}

export function getPhpVersionPaths(prefix: string, minor: StackPhpVersion) {
  const p = resolve(prefix)
  const ver = validatePhpVersion(minor)
  const optDir = join(p, "opt", "php", ver)
  const etcDir = join(p, "etc", "php-multi", ver)
  return {
    optDir,
    phpBin: join(optDir, "bin", "php"),
    fpmBin: join(optDir, "bin", "php-fpm"),
    iniPath: join(etcDir, "php.ini"),
    fpmConfPath: join(etcDir, "fpm.conf"),
    socketPath: getPhpFpmSocketPath(p, ver),
    pidFile: join(p, "var", "run", ver === "8.5" ? "php-fpm.pid" : `php-fpm-${ver}.pid`),
    logPath: join(p, "var", "log", ver === "8.5" ? "php-fpm.log" : `php-fpm-${ver}.log`),
  }
}

export function generateMultiPhpIni(prefix: string, profile: StackPhpProfile = "laravel-dev"): string {
  const p = resolve(prefix)
  const tmpDir = join(p, "tmp")
  const certFile = join(p, "etc", "tls", "cert.pem")
  const isDev = profile === "laravel-dev"
  return [
    "; Managed by FREE-CODE Multi-PHP Pool (next24.md Phase 3)",
    `display_errors = ${isDev ? "On" : "Off"}`,
    "log_errors = On",
    `memory_limit = ${isDev ? "256M" : "128M"}`,
    `upload_max_filesize = ${isDev ? "64M" : "16M"}`,
    `post_max_size = ${isDev ? "64M" : "16M"}`,
    `max_execution_time = ${isDev ? "120" : "30"}`,
    `allow_url_fopen = ${isDev ? "On" : "Off"}`,
    `disable_functions = ${isDev ? "" : "exec,passthru,shell_exec,system,proc_open,popen"}`,
    `sys_temp_dir = "${tmpDir}"`,
    `opcache.enable = 1`,
    `opcache.lockfile_path = "${tmpDir}"`,
    existsSync(certFile) ? `openssl.cafile = "${certFile}"` : `; openssl.cafile = "${certFile}"`,
    "",
  ].join("\n")
}

export function generateMultiPhpFpmConf(prefix: string, minor: StackPhpVersion): string {
  const paths = getPhpVersionPaths(prefix, minor)
  return [
    "; Managed by FREE-CODE Multi-PHP Pool (next24.md Phase 3)",
    "[global]",
    `pid = ${paths.pidFile}`,
    `error_log = ${paths.logPath}`,
    "daemonize = yes",
    "",
    `[freecode-${minor.replace(".", "_")}]`,
    `listen = ${paths.socketPath}`,
    "listen.mode = 0660",
    "pm = ondemand",
    "pm.max_children = 4",
    "pm.process_idle_timeout = 30s",
    "pm.max_requests = 200",
    "clear_env = no",
    "",
  ].join("\n")
}

export function writeMultiPhpConfigs(
  prefix: string,
  minor: StackPhpVersion,
  profile: StackPhpProfile = "laravel-dev",
): { iniPath: string; fpmConfPath: string } {
  const paths = getPhpVersionPaths(prefix, minor)
  mkdirSync(resolve(paths.iniPath, ".."), { recursive: true })
  mkdirSync(resolve(paths.socketPath, ".."), { recursive: true })
  mkdirSync(resolve(paths.logPath, ".."), { recursive: true })
  mkdirSync(join(resolve(prefix), "tmp"), { recursive: true })
  writeFileSync(paths.iniPath, generateMultiPhpIni(prefix, profile), { mode: 0o644 })
  writeFileSync(paths.fpmConfPath, generateMultiPhpFpmConf(prefix, minor), { mode: 0o644 })
  return { iniPath: paths.iniPath, fpmConfPath: paths.fpmConfPath }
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

function execBin(bin: string, args: string[], timeoutMs = 8000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    execFile(bin, args, { timeout: timeoutMs, env: process.env }, (err, stdout, stderr) => {
      resolvePromise({ ok: !err, stdout: String(stdout || "").trim(), stderr: String(stderr || "").trim() })
    })
  })
}

export function resolvePhpBinaries(prefix: string, minor: StackPhpVersion): {
  phpBin: string | null
  fpmBin: string | null
  native: boolean
} {
  const p = resolve(prefix)
  const paths = getPhpVersionPaths(p, minor)
  if (existsSync(paths.phpBin) || existsSync(paths.fpmBin)) {
    return {
      phpBin: existsSync(paths.phpBin) ? paths.phpBin : null,
      fpmBin: existsSync(paths.fpmBin) ? paths.fpmBin : null,
      native: false,
    }
  }
  if (minor === "8.5") {
    const natPhp = join(p, "bin", "php")
    const natFpm = join(p, "bin", "php-fpm")
    if (existsSync(natPhp) || existsSync(natFpm)) {
      return {
        phpBin: existsSync(natPhp) ? natPhp : null,
        fpmBin: existsSync(natFpm) ? natFpm : null,
        native: true,
      }
    }
  }
  return { phpBin: null, fpmBin: null, native: false }
}

export async function probePhpBinary(phpBin: string): Promise<{ version: string; extensions: string[] }> {
  const [vRes, mRes] = await Promise.all([execBin(phpBin, ["-v"], 4000), execBin(phpBin, ["-m"], 4000)])
  const line = (vRes.stdout || vRes.stderr).split(/\r?\n/)[0] || ""
  const verMatch = line.match(/(\d+\.\d+\.\d+)/)
  const extensions = mRes.ok
    ? mRes.stdout
        .split(/\r?\n/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s && !s.startsWith("["))
    : []
  return { version: verMatch ? verMatch[1] : "", extensions }
}

export async function listPhpVersions(prefix: string): Promise<PhpVersionInfo[]> {
  const cfg = loadStackConfig()
  const out: PhpVersionInfo[] = []
  for (const minor of STACK_PHP_VERSIONS) {
    const paths = getPhpVersionPaths(prefix, minor)
    const bins = resolvePhpBinaries(prefix, minor)
    const pid = readLivePid(paths.pidFile)
    const probe = bins.phpBin ? await probePhpBinary(bins.phpBin) : { version: "", extensions: [] }
    out.push({
      minor,
      installed: Boolean(bins.phpBin || bins.fpmBin),
      native: bins.native,
      fullVersion: probe.version,
      phpBin: bins.phpBin,
      fpmBin: bins.fpmBin,
      socketPath: paths.socketPath,
      pidFile: paths.pidFile,
      running: pid !== null,
      pid,
      isDefault: cfg.defaultPhpVersion === minor,
      extensions: probe.extensions.slice(0, 80),
    })
  }
  return out
}

/**
 * Installs a lightweight `$PREFIX/bin/fc-php` shim pointing at the selected PHP minor
 * without overwriting Termux's `pkg`-managed `$PREFIX/bin/php`!
 */
export function writeFcPhpShim(prefix: string, minor: StackPhpVersion): string {
  const p = resolve(prefix)
  const ver = validatePhpVersion(minor)
  const bins = resolvePhpBinaries(p, ver)
  const target = bins.phpBin || join(p, "bin", "php")
  const shimPath = join(p, "bin", "fc-php")
  mkdirSync(join(p, "bin"), { recursive: true })
  const script = `#!/bin/sh\nexec "${target}" "$@"\n`
  writeFileSync(shimPath, script, { mode: 0o755 })
  try {
    chmodSync(shimPath, 0o755)
  } catch {}
  return shimPath
}

export function setDefaultPhpVersion(prefix: string, minor: StackPhpVersion): { ok: boolean; shimPath: string; minor: StackPhpVersion } {
  const ver = validatePhpVersion(minor)
  const cfg = loadStackConfig()
  cfg.defaultPhpVersion = ver
  saveStackConfig(cfg)
  const shimPath = writeFcPhpShim(prefix, ver)
  return { ok: true, shimPath, minor: ver }
}

export function resolveBestPhpVersionForDir(dir: string): StackPhpVersion {
  const composerPath = join(resolve(dir), "composer.json")
  if (existsSync(composerPath)) {
    try {
      const json = JSON.parse(readFileSync(composerPath, "utf8")) as { require?: Record<string, string> }
      const matched = matchPhpConstraintToMinor(json.require?.php || "")
      if (matched) return matched
    } catch {}
  }
  return loadStackConfig().defaultPhpVersion
}

export async function installStaticPhpVersion(
  prefix: string,
  minor: StackPhpVersion,
  onProgress?: (msg: string, pct: number) => void,
): Promise<PhpInstallResult> {
  const ver = validatePhpVersion(minor)
  const p = resolve(prefix)
  const paths = getPhpVersionPaths(p, ver)
  const logs: string[] = []
  const log = (msg: string, pct: number) => {
    logs.push(msg)
    onProgress?.(msg, pct)
  }

  let exactPatch = ver === "7.4" ? undefined : PINNED_STATIC_PHP_BUILDS[ver]
  if (ver === "7.4") {
    return { ok: false, minor: ver, fullVersion: "", extensions: [], logs, error: "PHP 7.4 requires tur-repo install." }
  }

  // Try discovering latest patch on dl.static-php.dev, fall back to pinned verified patch
  try {
    assertSafePhpUrl(STATIC_PHP_BASE_URL)
    const idxRes = await fetch(STATIC_PHP_BASE_URL, { headers: { "User-Agent": "FREE-CODE-PHP-Pool/1.0" } })
    if (idxRes.ok) {
      const html = await idxRes.text()
      const re = new RegExp(`php-${ver.replace(".", "\\.")}\\.(\\d+)-fpm-linux-${getPhpArchTag()}\\.tar\\.gz`, "g")
      const patches = Array.from(html.matchAll(re)).map((m) => Number.parseInt(m[1], 10)).filter(Number.isFinite)
      if (patches.length > 0) exactPatch = `${ver}.${Math.max(...patches)}`
    }
  } catch {
    log(`Using pinned verified PHP ${exactPatch} build`, 5)
  }

  const { patch, cliUrl, fpmUrl } = resolvePhpDownloadUrls(ver, exactPatch)
  const tmpDir = join(p, "tmp", `fc-php-dl-${ver}-${Date.now()}`)
  const binDir = join(paths.optDir, "bin")
  mkdirSync(tmpDir, { recursive: true })
  mkdirSync(binDir, { recursive: true })

  try {
    for (const [label, url, targetName, pctStart] of [
      ["CLI", cliUrl, "php", 15],
      ["FPM", fpmUrl, "php-fpm", 55],
    ] as const) {
      assertSafePhpUrl(url)
      log(`Downloading PHP ${patch} ${label}...`, pctStart)
      const res = await fetch(url, { headers: { "User-Agent": "FREE-CODE-PHP-Pool/1.0" } })
      if (!res.ok) throw new Error(`Failed downloading PHP ${label} (HTTP ${res.status})`)
      const tarPath = join(tmpDir, `${targetName}.tar.gz`)
      writeFileSync(tarPath, Buffer.from(await res.arrayBuffer()))
      const extractDir = join(tmpDir, `ex-${targetName}`)
      mkdirSync(extractDir, { recursive: true })
      const tarBin = existsSync(join(p, "bin", "tar")) ? join(p, "bin", "tar") : "tar"
      const ex = await execBin(tarBin, ["-xzf", tarPath, "--no-same-owner", "--no-same-permissions", "-C", extractDir], 60_000)
      if (!ex.ok) throw new Error(`Extract failed for PHP ${label}: ${ex.stderr || ex.stdout}`)
      const srcBin = join(extractDir, targetName)
      if (!existsSync(srcBin)) throw new Error(`Binary ${targetName} missing inside downloaded archive`)
      const dstBin = join(binDir, targetName)
      writeFileSync(dstBin, readFileSync(srcBin), { mode: 0o755 })
      try {
        chmodSync(dstBin, 0o755)
      } catch {}
    }

    log(`Configuring & smoke-testing PHP ${patch}...`, 85)
    const cfg = loadStackConfig()
    const { iniPath, fpmConfPath } = writeMultiPhpConfigs(p, ver, cfg.phpProfile)
    const probe = await probePhpBinary(paths.phpBin)
    if (!probe.version.startsWith(ver + ".")) {
      throw new Error(`Smoke test version mismatch: expected ${ver}.x, got "${probe.version}"`)
    }
    const fpmTest = await execBin(paths.fpmBin, ["-t", "-y", fpmConfPath, "-c", iniPath], 10_000)
    if (!fpmTest.ok) {
      throw new Error(`php-fpm -t failed: ${fpmTest.stderr || fpmTest.stdout}`)
    }
    log(`PHP ${probe.version} ready (${probe.extensions.length} extensions)`, 100)
    return { ok: true, minor: ver, fullVersion: probe.version, extensions: probe.extensions, logs }
  } catch (err) {
    return {
      ok: false,
      minor: ver,
      fullVersion: "",
      extensions: [],
      logs,
      error: (err as Error).message,
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

export async function startPhpFpmVersion(
  prefix: string,
  minor: StackPhpVersion,
  profile: StackPhpProfile = "laravel-dev",
): Promise<{ ok: boolean; minor: StackPhpVersion; pid?: number | null; socketPath: string; error?: string }> {
  const ver = validatePhpVersion(minor)
  const p = resolve(prefix)
  const paths = getPhpVersionPaths(p, ver)
  const bins = resolvePhpBinaries(p, ver)
  if (!bins.fpmBin) {
    return { ok: false, minor: ver, socketPath: paths.socketPath, error: `PHP-FPM ${ver} is not installed.` }
  }
  const existing = readLivePid(paths.pidFile)
  if (existing) return { ok: true, minor: ver, pid: existing, socketPath: paths.socketPath }

  const { iniPath, fpmConfPath } = writeMultiPhpConfigs(p, ver, profile)
  const testRes = await execBin(bins.fpmBin, ["-t", "-y", fpmConfPath, "-c", iniPath], 10_000)
  if (!testRes.ok) {
    return {
      ok: false,
      minor: ver,
      socketPath: paths.socketPath,
      error: `php-fpm ${ver} config invalid: ${testRes.stderr || testRes.stdout}`,
    }
  }
  const runRes = await execBin(bins.fpmBin, ["-y", fpmConfPath, "-c", iniPath], 10_000)
  if (!runRes.ok) {
    return {
      ok: false,
      minor: ver,
      socketPath: paths.socketPath,
      error: runRes.stderr || runRes.stdout || `Failed to start php-fpm ${ver}`,
    }
  }
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const pid = readLivePid(paths.pidFile)
    if (pid !== null && existsSync(paths.socketPath)) {
      return { ok: true, minor: ver, pid, socketPath: paths.socketPath }
    }
    await new Promise((r) => setTimeout(r, 120))
  }
  return {
    ok: false,
    minor: ver,
    socketPath: paths.socketPath,
    error: `php-fpm ${ver} did not create ${paths.socketPath} within 5s.`,
  }
}

export async function stopPhpFpmVersion(prefix: string, minor: StackPhpVersion, waitMs = 2500): Promise<void> {
  const paths = getPhpVersionPaths(prefix, minor)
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
    await new Promise((r) => setTimeout(r, 80))
  }
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
  try {
    unlinkSync(paths.pidFile)
  } catch {}
}
