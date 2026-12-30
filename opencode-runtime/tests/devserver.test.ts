import { afterEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer as createNetServer } from "node:net"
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
  findFreePort,
  generateHttpdConf,
  generateHttpdSslConf,
  generateLighttpdConf,
  generateMariaDbCnf,
  generateNginxConf,
  generatePhpFpmConf,
  generatePhpIni,
  generatePhpMyAdminConfig,
  generateVhostsConf,
  getDevServerStatus,
  loadDevServerConfig,
  normalizeAndValidateRoot,
  parseTryCloudflareUrl,
  readDevServerLogs,
  updateDevServerHost,
  updateDevServerSettings,
  validateDatabaseName,
  validateHostSlug,
  validatePort,
  withPortAllocLock,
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
      engine: "apache",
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

    // MariaDB Android-safe socket-only ([mariadbd] section for Termux MariaDB 13+)
    expect(maria).toContain("[mariadbd]")
    expect(maria).toContain("skip-networking")
    expect(maria).toContain(`datadir = ${join(syntheticPrefix, "var", "lib", "mysql")}`)
    expect(maria).toContain(`log-error = ${join(syntheticPrefix, "var", "log", "mariadb.log")}`)
    expect(cfg.autoOpenBrowser).toBe(true)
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
      "DEVSERVER_TUNNEL_RE",
      "DEVSERVER_TUNNEL_START_RE",
      "DEVSERVER_TUNNEL_STOP_RE",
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
    for (const cmd of ["status", "start", "start-ssl", "stop", "restart", "reload", "use", "port", "browser", "tunnel", "hosts", "root", "logs"]) {
      expect(content).toContain(`"${cmd}"`)
    }
    const extSrc = readFileSync(join(import.meta.dir, "../src/freecode-extensions.ts"), "utf8")
    expect(extSrc).toContain("ensureDdsCliWrapper()")
    expect(parseTryCloudflareUrl("INF |  https://warm-sunset-42.trycloudflare.com  |")).toBe(
      "https://warm-sunset-42.trycloudflare.com",
    )
    expect(parseTryCloudflareUrl("https://evil.example.com/fake")).toBeNull()
  })

  it("generates isolated Nginx & Lighttpd configs and auto-picks free parallel ports (next24.md Phase 2)", async () => {
    const { home } = setupTmp()
    const syntheticPrefix = "/data/data/dev.freecode.app/files/usr"
    const laravelDir = join(home, "api-app")
    mkdirSync(join(laravelDir, "public"), { recursive: true })
    writeFileSync(join(laravelDir, "artisan"), "#!/usr/bin/env php\n")
    writeFileSync(join(laravelDir, "public", "index.php"), "<?php echo 'ok';\n")

    const cfg = createDefaultDevServerConfig("/data/data/dev.freecode.app/files/home/workspace/htdocs")
    cfg.hosts.push({
      name: "api",
      engine: "nginx",
      port: 8091,
      sslPort: 8491,
      root: laravelDir,
      ssl: false,
      framework: "auto",
    })
    cfg.hosts.push({
      name: "mini",
      engine: "lighttpd",
      port: 8092,
      sslPort: 8492,
      root: laravelDir,
      ssl: false,
      framework: "auto",
    })

    const nginx = generateNginxConf(syntheticPrefix, cfg)
    const light = generateLighttpdConf(syntheticPrefix, cfg)
    const httpd = generateHttpdConf(syntheticPrefix, cfg)

    // Zero hardcoded com.termux & zero root `user` directive
    expect(nginx.replaceAll(laravelDir, "/app")).not.toContain("com.termux")
    expect(light.replaceAll(laravelDir, "/app")).not.toContain("com.termux")
    expect(nginx).not.toMatch(/^\s*user\s+/m)
    expect(nginx).toContain(`client_body_temp_path "${join(syntheticPrefix, "tmp", "nginx", "body")}"`)
    expect(nginx).toContain("try_files $uri $uri/ /index.php?$query_string;")
    expect(nginx).toContain(`fastcgi_pass unix:${join(syntheticPrefix, "var", "run", "php-fpm.sock")};`)
    expect(nginx).toContain("listen 127.0.0.1:8091;")
    expect(nginx).not.toContain("listen 127.0.0.1:8092;")

    // Apache only listens to apache hosts; Lighttpd skips mod_openssl without cert
    expect(httpd).not.toContain("Listen 127.0.0.1:8091")
    expect(httpd).not.toContain("Listen 127.0.0.1:8092")
    expect(light).not.toContain("mod_openssl")
    expect(light).toContain(`url.rewrite-if-not-file = ( "^/(.*)$" => "/index.php/$1" )`)
    expect(light).toContain(`"socket" => "${join(syntheticPrefix, "var", "run", "php-fpm.sock")}"`)

    // Real TCP probe + serialized mutex auto-fallback test
    const blocker = createNetServer()
    await new Promise<void>((res) => blocker.listen(0, "127.0.0.1", res))
    const addr = blocker.address()
    const busyPort = typeof addr === "object" && addr ? addr.port : 18080
    try {
      const [p1, p2] = await Promise.all([
        withPortAllocLock(() => findFreePort(busyPort, "127.0.0.1", { autoPort: true })),
        withPortAllocLock(() => findFreePort(busyPort, "127.0.0.1", { autoPort: true })),
      ])
      expect(p1.autoFallback).toBe(true)
      expect(p1.port).toBeGreaterThan(busyPort)
      expect(p1.reason).toContain("busy")
      expect(p2.port).toBeGreaterThan(busyPort)

      await expect(findFreePort(busyPort, "127.0.0.1", { autoPort: false })).rejects.toThrow(/already in use/i)
    } finally {
      await new Promise<void>((res) => blocker.close(() => res()))
    }
  })
})
