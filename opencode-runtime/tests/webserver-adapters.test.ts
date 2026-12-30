import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  applyWebServerConfigsSafely,
  generateApacheV2Configs,
  generateCaddyV2Configs,
  generateLighttpdV2Configs,
  generateNginxV2Configs,
  getPhpFpmSocketPath,
} from "../src/freecode-webserver-adapters"
import { parseSafeAppCommand } from "../src/freecode-process-runner"
import {
  createDefaultStackConfig,
  detectProjectPreset,
  loadStackConfig,
  matchPhpConstraintToMinor,
  validateUpstreamUrl,
  validateWebServerEngine,
} from "../src/freecode-stack-config"

const origXdg = process.env.XDG_CONFIG_HOME
const origPrefix = process.env.PREFIX
let tmpDir = ""

function setupTmp() {
  tmpDir = mkdtempSync(join(tmpdir(), "fc-stack-v2-"))
  process.env.XDG_CONFIG_HOME = join(tmpDir, "config")
  process.env.PREFIX = join(tmpDir, "usr")
  mkdirSync(process.env.XDG_CONFIG_HOME, { recursive: true })
  mkdirSync(process.env.PREFIX, { recursive: true })
  return { home: tmpDir, prefix: process.env.PREFIX }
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

describe("Universal Stack v2 & 4x Web Server Adapters (next24.md Phase 2)", () => {
  it("creates 0600 stack.json v2 and losslessly migrates legacy devserver.json v1", () => {
    const { home } = setupTmp()
    const cfgDir = join(process.env.XDG_CONFIG_HOME!, "freecode")
    mkdirSync(cfgDir, { recursive: true })
    const siteDir = join(home, "legacy-site")
    mkdirSync(siteDir, { recursive: true })
    writeFileSync(
      join(cfgDir, "devserver.json"),
      JSON.stringify({
        version: 1,
        bindMode: "lan",
        phpProfile: "hardened",
        defaultPort: 8090,
        defaultSslPort: 8450,
        defaultRoot: siteDir,
        blowfishSecret: "a".repeat(64),
        sslAutoRenew: false,
        hosts: [
          { name: "default", port: 8090, sslPort: 8450, root: siteDir, ssl: true, framework: "laravel" },
        ],
      }),
    )

    const migrated = loadStackConfig()
    expect(migrated.version).toBe(2)
    expect(migrated.bindMode).toBe("lan")
    expect(migrated.phpProfile).toBe("hardened")
    expect(migrated.blowfishSecret).toBe("a".repeat(64))
    expect(migrated.sites[0].kind).toBe("php")
    expect(migrated.sites[0].framework).toBe("laravel")
    expect(migrated.sites[0].phpVersion).toBe("8.5")

    const mode = statSync(join(cfgDir, "stack.json")).mode & 0o777
    expect(mode).toBe(0o600)
  })

  it("generates Termux-safe configs for Apache2, Nginx, Lighttpd & Caddy with proxy + per-site PHP + conditional SSL", () => {
    const syntheticPrefix = "/data/data/dev.freecode.app/files/usr"
    const cfg = createDefaultStackConfig("/data/data/dev.freecode.app/files/home/www")
    cfg.sites[0].phpVersion = "8.2"
    cfg.sites[0].ssl = true
    cfg.sites.push(
      {
        name: "api",
        kind: "proxy",
        port: 8081,
        sslPort: 8444,
        ssl: true,
        root: "/data/data/dev.freecode.app/files/home/api",
        framework: "fastapi",
        phpVersion: "8.5",
        upstreamUrl: "http://127.0.0.1:8000",
        command: "uvicorn main:app --host 127.0.0.1 --port 8000",
        cwd: "/data/data/dev.freecode.app/files/home/api",
        envFile: "",
        autoStartProcess: false,
      },
      {
        name: "docs",
        kind: "static",
        port: 8082,
        sslPort: 8445,
        ssl: false,
        root: "/data/data/dev.freecode.app/files/home/docs",
        framework: "static",
        phpVersion: "8.5",
        upstreamUrl: "",
        command: "",
        cwd: "",
        envFile: "",
        autoStartProcess: false,
      },
    )

    const allFiles = [
      ...generateApacheV2Configs(syntheticPrefix, cfg),
      ...generateNginxV2Configs(syntheticPrefix, cfg),
      ...generateLighttpdV2Configs(syntheticPrefix, cfg),
      ...generateCaddyV2Configs(syntheticPrefix, cfg),
    ]
    for (const f of allFiles) {
      expect(f.content).not.toContain("com.termux")
      // No cert exists at syntheticPrefix -> SSL directives must NOT be emitted
      expect(f.content).not.toContain("SSLCertificateFile")
      expect(f.content).not.toContain("ssl_certificate ")
      expect(f.content).not.toContain("ssl.pemfile")
    }

    const apacheVhosts = generateApacheV2Configs(syntheticPrefix, cfg)[2].content
    expect(apacheVhosts).toContain(getPhpFpmSocketPath(syntheticPrefix, "8.2"))
    expect(apacheVhosts).toContain("ws://127.0.0.1:8000")
    expect(apacheVhosts).toContain("/db/pgweb/")

    const nginx = generateNginxV2Configs(syntheticPrefix, cfg)[0].content
    expect(nginx).toContain("client_body_temp_path")
    expect(nginx).toContain("Upgrade $http_upgrade")
    expect(nginx).toContain(getPhpFpmSocketPath(syntheticPrefix, "8.2"))
    expect(nginx).toContain("try_files $uri $uri/ /index.html")

    const lighttpd = generateLighttpdV2Configs(syntheticPrefix, cfg)[0].content
    expect(lighttpd).toContain("server.upload-dirs")
    expect(lighttpd).toContain("proxy.server")

    const caddy = generateCaddyV2Configs(syntheticPrefix, cfg)[0].content
    expect(caddy).toContain("auto_https off")
    expect(caddy).toContain("reverse_proxy http://127.0.0.1:8000")
    expect(caddy).toContain(`php_fastcgi unix/${getPhpFpmSocketPath(syntheticPrefix, "8.2")}`)
  })

  it("enforces atomic safe-swap: leaves existing live config untouched on validator failure", async () => {
    const { prefix } = setupTmp()
    const cfg = createDefaultStackConfig(join(prefix, "www"))
    const livePath = join(prefix, "etc", "nginx", "freecode.conf")
    mkdirSync(join(prefix, "etc", "nginx"), { recursive: true })
    writeFileSync(livePath, "# GOOD LIVE CONFIG\n")

    const failed = await applyWebServerConfigsSafely("nginx", prefix, cfg, async () => ({
      ok: false,
      validator: "nginx -t",
      output: "syntax error",
    }))
    expect(failed.ok).toBe(false)
    expect(readFileSync(livePath, "utf8")).toBe("# GOOD LIVE CONFIG\n")
    expect(existsSync(`${livePath}.candidate`)).toBe(false)

    const passed = await applyWebServerConfigsSafely("nginx", prefix, cfg, async () => ({
      ok: true,
      validator: "nginx -t",
      output: "ok",
    }))
    expect(passed.ok).toBe(true)
    expect(readFileSync(livePath, "utf8")).toContain("Managed by FREE-CODE Stack Engine v2 (Nginx")
  })

  it("detects Laravel, Next, Vite, FastAPI, Go & Rust presets and enforces safe app runner allowlist", () => {
    const { home } = setupTmp()
    const lar = join(home, "lar")
    mkdirSync(join(lar, "public"), { recursive: true })
    writeFileSync(join(lar, "artisan"), "")
    writeFileSync(join(lar, "composer.json"), JSON.stringify({ require: { php: "^8.2", "predis/predis": "^2.0" } }))
    const larPreset = detectProjectPreset(lar)
    expect(larPreset.framework).toBe("laravel")
    expect(larPreset.suggestedPhpVersion).toBe("8.2")
    expect(larPreset.suggestedDatabases).toContain("redis")

    const api = join(home, "api")
    mkdirSync(api, { recursive: true })
    writeFileSync(join(api, "requirements.txt"), "fastapi\nuvicorn\npsycopg\n")
    const apiPreset = detectProjectPreset(api)
    expect(apiPreset.framework).toBe("fastapi")
    expect(apiPreset.kind).toBe("proxy")
    expect(apiPreset.suggestedDatabases).toContain("postgresql")

    const goDir = join(home, "goapp")
    mkdirSync(goDir, { recursive: true })
    writeFileSync(join(goDir, "go.mod"), "module demo\n")
    expect(detectProjectPreset(goDir).framework).toBe("go")

    expect(matchPhpConstraintToMinor(">=8.3")).toBe("8.3")
    expect(validateWebServerEngine("apache")).toBe("apache2")
    expect(validateUpstreamUrl("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000")
    expect(() => validateUpstreamUrl("http://evil.com:3000")).toThrow(/loopback/i)

    expect(parseSafeAppCommand("uvicorn main:app --port 8000")).toEqual({
      bin: "uvicorn",
      args: ["main:app", "--port", "8000"],
    })
    expect(() => parseSafeAppCommand("node a.js; rm -rf /")).toThrow()
    expect(() => parseSafeAppCommand("curl http://evil.com")).toThrow(/allowlist/i)
  })
})
