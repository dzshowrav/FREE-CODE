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
  dropDevServerDatabase,
  ensureDdsCliWrapper,
  generateHttpdConf,
  generateHttpdSslConf,
  generateMariaDbCnf,
  generatePhpFpmConf,
  generatePhpIni,
  generatePhpMyAdminConfig,
  generateVhostsConf,
  loadDevServerConfig,
  normalizeAndValidateRoot,
  readDevServerLogs,
  updateDevServerHost,
  updateDevServerSettings,
  validateDatabaseName,
  validateHostSlug,
  validatePort,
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
    expect(ssl).toContain("TLSv1.2 +TLSv1.3")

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

  it("validates slugs, ports, paths, host CRUD and blocks log traversal", () => {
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
})
