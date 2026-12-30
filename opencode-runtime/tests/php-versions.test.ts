import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  generateMultiPhpFpmConf,
  generateMultiPhpIni,
  getPhpVersionPaths,
  listPhpVersions,
  PINNED_STATIC_PHP_BUILDS,
  resolveBestPhpVersionForDir,
  resolvePhpDownloadUrls,
  setDefaultPhpVersion,
} from "../src/freecode-php-versions"

const origXdg = process.env.XDG_CONFIG_HOME
let tmpDir = ""

function setupTmp() {
  tmpDir = mkdtempSync(join(tmpdir(), "fc-php-multi-"))
  process.env.XDG_CONFIG_HOME = join(tmpDir, "config")
  mkdirSync(process.env.XDG_CONFIG_HOME, { recursive: true })
  return tmpDir
}

afterEach(() => {
  if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = origXdg
  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true })
    tmpDir = ""
  }
})

describe("Isolated 5x PHP Version Pool (next24.md Phase 3)", () => {
  it("resolves verified HTTPS static-php.dev URLs for all 5 PHP minors (8.1-8.5)", () => {
    for (const minor of ["8.5", "8.4", "8.3", "8.2", "8.1"] as const) {
      const urls = resolvePhpDownloadUrls(minor, undefined, "arm64")
      expect(urls.patch).toBe(PINNED_STATIC_PHP_BUILDS[minor])
      expect(urls.cliUrl).toBe(
        `https://dl.static-php.dev/static-php-cli/bulk/php-${urls.patch}-cli-linux-aarch64.tar.gz`,
      )
      expect(urls.fpmUrl).toBe(
        `https://dl.static-php.dev/static-php-cli/bulk/php-${urls.patch}-fpm-linux-aarch64.tar.gz`,
      )
    }
    expect(() => resolvePhpDownloadUrls("7.4")).toThrow(/tur-repo/i)
    expect(() => resolvePhpDownloadUrls("5.6" as any)).toThrow(/Unsupported PHP/i)
  })

  it("isolates opt dirs, sockets, PIDs, logs & generates zero hardcoded com.termux configs", () => {
    const syntheticPrefix = "/data/data/dev.freecode.app/files/usr"
    const p82 = getPhpVersionPaths(syntheticPrefix, "8.2")
    const p85 = getPhpVersionPaths(syntheticPrefix, "8.5")
    expect(p82.optDir).toBe(join(syntheticPrefix, "opt", "php", "8.2"))
    expect(p82.socketPath).toBe(join(syntheticPrefix, "var", "run", "php-fpm-8.2.sock"))
    expect(p85.socketPath).toBe(join(syntheticPrefix, "var", "run", "php-fpm.sock"))

    const iniDev = generateMultiPhpIni(syntheticPrefix, "laravel-dev")
    const iniHard = generateMultiPhpIni(syntheticPrefix, "hardened")
    const fpm82 = generateMultiPhpFpmConf(syntheticPrefix, "8.2")
    for (const s of [iniDev, iniHard, fpm82]) {
      expect(s).not.toContain("com.termux")
    }
    expect(iniDev).toContain("allow_url_fopen = On")
    expect(iniHard).toContain("allow_url_fopen = Off")
    expect(fpm82).toContain("pm = ondemand")
    expect(fpm82).toContain(p82.socketPath)
  })

  it("writes fc-php shim without touching $PREFIX/bin/php and matches composer.json constraints", async () => {
    const root = setupTmp()
    const prefix = join(root, "usr")
    const nativePhp = join(prefix, "bin", "php")
    mkdirSync(join(prefix, "bin"), { recursive: true })
    writeFileSync(nativePhp, "#!/bin/sh\necho native\n")

    const res = setDefaultPhpVersion(prefix, "8.3")
    expect(res.ok).toBe(true)
    expect(existsSync(res.shimPath)).toBe(true)
    // Termux native bin/php must stay untouched
    expect(readFileSync(nativePhp, "utf8")).toContain("native")

    const project = join(root, "proj")
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, "composer.json"), JSON.stringify({ require: { php: "^8.2" } }))
    expect(resolveBestPhpVersionForDir(project)).toBe("8.2")

    const list = await listPhpVersions(prefix)
    expect(list.length).toBe(5)
    expect(list.find((v) => v.minor === "8.3")?.isDefault).toBe(true)
  })
})
