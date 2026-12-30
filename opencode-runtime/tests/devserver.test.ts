import { afterEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CORE_SSE_EVENTS } from "../src/freecode-core-mcp"
import {
  clearDevServerLogs,
  createDefaultDevServerConfig,
  createDevServerHost,
  deleteDevServerHost,
  detectApacheMpmModule,
  dropDevServerDatabase,
  ensureDdsCliWrapper,
  generateHttpdConf,
  generateHttpdSslConf,
  generateMariaDbCnf,
  generatePhpFpmConf,
  generatePhpIni,
  generatePhpMyAdminConfig,
  generateVhostsConf,
  getDevServerStatus,
  isPortInUse,
  isTcpPortOpen,
  loadDevServerConfig,
  normalizeAndValidateRoot,
  readDevServerLogs,
  readLogTail,
  updateDevServerHost,
  updateDevServerSettings,
  validateDatabaseName,
  validateHostSlug,
  validatePort,
  waitForServiceReady,
} from "../src/freecode-devserver"

const origXdg = process.env.XDG_CONFIG_HOME
const origPrefix = process.env.PREFIX
let tmpDir = ""

function setupTmp() {
  tmpDir = mkdtempSync(join(tmpdir(), "fc-devserver-test-"))
  process.env.XDG_CONFIG_HOME = join(tmpDir, "config")
  process.env.PREFIX = join(tmpDir, "usr")
  mkdirSync(process.env.XDG_CONFIG_HOME, { recursive: true })
  mkdirSync(process.env.PREFIX, { recursive: true })
  return { prefix: process.env.PREFIX, home: tmpDir }
}

afterEach(() => {
  if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = origXdg
  if (origPrefix === undefined) delete process.env.PREFIX
  else process.env.PREFIX = origPrefix
  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true })
    tmpDir = ""
  }
})

describe("Core Dev Server Engine (next21.md Phase 3)", () => {
  it("persists 0600 devserver.json with random 32-byte blowfishSecret and localhost default", () => {
    setupTmp()
    const cfg = loadDevServerConfig()
    expect(cfg.mode).toBe("lamp")
    expect(cfg.bindMode).toBe("localhost")
    expect(cfg.phpProfile).toBe("laravel-dev")
    expect(cfg.blowfishSecret).toMatch(/^[0-9a-f]{64}$/)
    expect(cfg.hosts[0].name).toBe("default")

    const cfgPath = join(process.env.XDG_CONFIG_HOME!, "freecode", "devserver.json")
    const mode = statSync(cfgPath).mode & 0o777
    expect(mode).toBe(0o600)

    const second = createDefaultDevServerConfig()
    expect(second.blowfishSecret).not.toBe(cfg.blowfishSecret)
  })

  it("generates dynamic $PREFIX configs with zero hardcoded com.termux strings", () => {
    const { home } = setupTmp()
    const syntheticPrefix = "/data/data/dev.freecode.app/files/usr"
    const laravelDir = join(home, "my-laravel")
    mkdirSync(join(laravelDir, "public"), { recursive: true })
    writeFileSync(join(laravelDir, "artisan"), "#!/usr/bin/env php\n")
    writeFileSync(join(laravelDir, "public", "index.php"), "<?php echo 'ok';\n")

    const cfg = createDefaultDevServerConfig("/data/data/dev.freecode.app/files/home/workspace/htdocs")
    cfg.hosts.push({
      name: "shop",
      port: 8081,
      sslPort: 8444,
      root: laravelDir,
      ssl: true,
      framework: "auto",
    })

    const httpd = generateHttpdConf(syntheticPrefix, cfg)
    const ssl = generateHttpdSslConf(syntheticPrefix, cfg)
    const vhosts = generateVhostsConf(syntheticPrefix, cfg)
    const phpDev = generatePhpIni(syntheticPrefix, cfg)
    const phpHard = generatePhpIni(syntheticPrefix, { ...cfg, phpProfile: "hardened" })
    const fpm = generatePhpFpmConf(syntheticPrefix)
    const maria = generateMariaDbCnf(syntheticPrefix)
    const pma = generatePhpMyAdminConfig(syntheticPrefix, cfg)

    for (const content of [httpd, ssl, vhosts.replaceAll(laravelDir, "/app"), phpDev, phpHard, fpm, maria, pma]) {
      expect(content).not.toContain("com.termux")
    }

    // Bug #2 fix: IncludeOptional present; localhost bind default
    expect(httpd).toContain("IncludeOptional etc/apache2/conf.d/*.conf")
    expect(httpd).toContain("Listen 127.0.0.1:8080")
    expect(httpd).toContain("Listen 127.0.0.1:8081")
    expect(httpd).not.toContain("Listen 0.0.0.0")

    // Opt-in LAN mode binds 0.0.0.0
    expect(generateHttpdConf(syntheticPrefix, { ...cfg, bindMode: "lan" })).toContain("Listen 0.0.0.0:8080")

    // Auto-Laravel public/ docroot detection
    expect(vhosts).toContain(`DocumentRoot "${join(laravelDir, "public")}"`)

    // SSL config must NOT reference missing cert files (breaks plain HTTP httpd -t)
    expect(ssl).toContain("SSL disabled until server.crt and server.key are generated")
    expect(ssl).not.toContain("SSLCertificateFile")

    // When cert & key exist, emit full TLS 1.2/1.3 config
    const { prefix: realTmpPrefix } = setupTmp()
    const sslDir = join(realTmpPrefix, "etc", "apache2")
    mkdirSync(sslDir, { recursive: true })
    writeFileSync(join(sslDir, "server.crt"), "dummy-cert")
    writeFileSync(join(sslDir, "server.key"), "dummy-key")
    const sslActive = generateHttpdSslConf(realTmpPrefix, cfg)
    expect(sslActive).toContain("TLSv1.2 +TLSv1.3")
    expect(sslActive).toContain(`SSLCertificateFile "${join(sslDir, "server.crt")}"`)
    expect(sslActive).toContain(`SSLCertificateKeyFile "${join(sslDir, "server.key")}"`)

    // Apache MPM auto-detection: prefer prefork, fall back to worker / event
    const modDir = join(realTmpPrefix, "libexec", "apache2")
    mkdirSync(modDir, { recursive: true })
    expect(detectApacheMpmModule(realTmpPrefix).fileName).toBe("mod_mpm_prefork.so")
    writeFileSync(join(modDir, "mod_mpm_worker.so"), "")
    expect(detectApacheMpmModule(realTmpPrefix).fileName).toBe("mod_mpm_worker.so")
    writeFileSync(join(modDir, "mod_mpm_prefork.so"), "")
    expect(detectApacheMpmModule(realTmpPrefix).fileName).toBe("mod_mpm_prefork.so")
    expect(generateHttpdConf(realTmpPrefix, cfg)).toContain("LoadModule mpm_prefork_module libexec/apache2/mod_mpm_prefork.so")

    // PHP profiles (Bug #3 fix)
    expect(phpDev).toContain("allow_url_fopen = On")
    expect(phpDev).toContain("disable_functions =")
    expect(phpDev).toContain(`opcache.lockfile_path = "${join(syntheticPrefix, "tmp")}"`)
    expect(phpHard).toContain("allow_url_fopen = Off")
    expect(phpHard).toContain("proc_open")

    // MariaDB Android-safe socket-only
    expect(maria).toContain("skip-networking")
    expect(maria).toContain(`datadir = ${join(syntheticPrefix, "var", "lib", "mysql")}`)
    expect(fpm).toContain("pm = ondemand")
    expect(pma).toContain(cfg.blowfishSecret)
    expect(pma).not.toContain("fbd91d09")
  })

  it("validates slugs, ports, paths, host CRUD and blocks log traversal", async () => {
    const { prefix, home } = setupTmp()
    expect(validateHostSlug("My_App-1")).toBe("my_app-1")
    expect(() => validateHostSlug("../evil")).toThrow()
    expect(() => validatePort(80)).toThrow()
    expect(() => validatePort(70000)).toThrow()
    expect(() => normalizeAndValidateRoot("relative/path")).toThrow()

    const siteA = join(home, "site-a")
    createDevServerHost({ name: "site-a", port: 8085, root: `  ${siteA}  ` }, prefix)
    expect(() => createDevServerHost({ name: "site-b", port: 8085, root: siteA }, prefix)).toThrow()
    expect(() => deleteDevServerHost("default", prefix)).toThrow()

    const updated = updateDevServerHost("site-a", { port: 8090, ssl: true }, prefix)
    expect(updated.hosts.find((h) => h.name === "site-a")?.port).toBe(8090)

    const rotated = updateDevServerSettings({ bindMode: "lan", rotateBlowfishSecret: true }, prefix)
    expect(rotated.bindMode).toBe("lan")
    expect(rotated.blowfishSecret).toMatch(/^[0-9a-f]{64}$/)

    const statusSnap = await getDevServerStatus(prefix)
    expect(statusSnap.lastInstall).toBeDefined()
    expect(statusSnap.lastInstall.running).toBe(false)
    expect(Array.isArray(statusSnap.lastInstall.lines)).toBe(true)
    expect(statusSnap.services.lite.ready).toBe(false)
    expect(statusSnap.lastActionError).toBeNull()

    const afterDel = deleteDevServerHost("site-a", prefix)
    expect(afterDel.hosts.some((h) => h.name === "site-a")).toBe(false)

    // Safe log reader
    mkdirSync(join(prefix, "var", "log", "apache2"), { recursive: true })
    writeFileSync(join(prefix, "var", "log", "apache2", "error.log"), "line1\nline2\n")
    const logs = readDevServerLogs("apache", { prefix, lines: 10 })
    expect(logs.exists).toBe(true)
    expect(logs.lines).toEqual(["line1", "line2"])
    expect(() => readDevServerLogs("host", { host: "../../etc/passwd", prefix })).toThrow()
    const cleared = clearDevServerLogs("apache", { prefix })
    expect(cleared.ok).toBe(true)
    expect(readDevServerLogs("apache", { prefix }).lines).toEqual([])
    expect(() => clearDevServerLogs("host", { host: "../../etc/passwd", prefix })).toThrow()
  })

  it("validates DB names, protects system schemas & wires all 8 auth-guarded REST routes + SSE (next21.md Phase 4)", async () => {
    expect(validateDatabaseName("shop_db_1")).toBe("shop_db_1")
    expect(() => validateDatabaseName("bad; DROP TABLE x")).toThrow()
    await expect(dropDevServerDatabase("mysql")).rejects.toThrow(/System database/i)
    await expect(dropDevServerDatabase("information_schema")).rejects.toThrow(/System database/i)

    expect(CORE_SSE_EVENTS).toContain("freecode.devserver.updated")
    const extSrc = readFileSync(join(import.meta.dir, "../src/freecode-extensions.ts"), "utf8")
    expect(extSrc).toContain("setDevServerEventEmitter(emitCustomSseEvent)")
    for (const reName of [
      "DEVSERVER_STATUS_RE",
      "DEVSERVER_INSTALL_RE",
      "DEVSERVER_SERVICE_RE",
      "DEVSERVER_HOSTS_RE",
      "DEVSERVER_HOST_ITEM_RE",
      "DEVSERVER_SETTINGS_RE",
      "DEVSERVER_LOGS_RE",
      "DEVSERVER_DB_RE",
    ]) {
      expect(extSrc).toContain(reName)
    }
    expect(extSrc).toContain("Explicit confirm: true is required to drop a database.")
  })

  it("writes executable $PREFIX/bin/dds thin loopback CLI bridge (next21.md Phase 6)", () => {
    const { home } = setupTmp()
    const cliPrefix = join(home, "freecode-usr")
    const binPath = ensureDdsCliWrapper(cliPrefix)
    expect(binPath).toBe(join(cliPrefix, "bin", "dds"))
    const content = readFileSync(binPath!, "utf8")
    expect(statSync(binPath!).mode & 0o111).toBeGreaterThan(0)
    expect(content.startsWith(`#!${join(cliPrefix, "bin", "node")}\n`)).toBe(true)
    expect(content).not.toContain("/usr/bin/env")
    expect(content.replaceAll(cliPrefix, "/fc")).not.toContain("com.termux")
    for (const cmd of ["status", "start", "start-ssl", "stop", "restart", "hosts", "root", "logs"]) {
      expect(content).toContain(`"${cmd}"`)
    }
    const extSrc = readFileSync(join(import.meta.dir, "../src/freecode-extensions.ts"), "utf8")
    expect(extSrc).toContain("ensureDdsCliWrapper()")
  })
  it("catches early-exit crashes with log tail and detects busy TCP ports (next24.md Phase 0.5)", async () => {
    const { prefix } = setupTmp()
    const logFile = join(prefix, "var", "log", "php-lite.log")
    const pidFile = join(prefix, "var", "run", "php-lite.pid")
    mkdirSync(join(prefix, "var", "log"), { recursive: true })
    mkdirSync(join(prefix, "var", "run"), { recursive: true })
    writeFileSync(logFile, "line-a\nFatal error: address already in use\n")

    expect(readLogTail(logFile, 1)).toBe("Fatal error: address already in use")

    const early = await waitForServiceReady({
      name: "PHP Lite",
      pidFile,
      host: "127.0.0.1",
      port: 19999,
      logPath: logFile,
      getExitInfo: () => ({ exited: true, code: 1, signal: null }),
      timeoutMs: 3000,
    })
    expect(early.ok).toBe(false)
    expect(early.error).toContain("exited immediately")
    expect(early.error).toContain("address already in use")

    // Verify real TCP busy-port detection & readiness probe
    const { createServer } = await import("node:net")
    const srv = createServer()
    await new Promise<void>((res) => srv.listen(0, "127.0.0.1", res))
    const addr = srv.address() as { port: number }
    try {
      expect(await isPortInUse("127.0.0.1", addr.port)).toBe(true)
      expect(await isTcpPortOpen("127.0.0.1", addr.port, 300)).toBe(true)
      writeFileSync(pidFile, `${process.pid}\n`)
      const ready = await waitForServiceReady({
        name: "Test HTTP",
        pidFile,
        host: "127.0.0.1",
        port: addr.port,
        timeoutMs: 1000,
      })
      expect(ready.ok).toBe(true)
      expect(ready.pid).toBe(process.pid)
    } finally {
      await new Promise<void>((res) => srv.close(() => res()))
    }
    expect(await isPortInUse("127.0.0.1", addr.port)).toBe(false)
  })
})
