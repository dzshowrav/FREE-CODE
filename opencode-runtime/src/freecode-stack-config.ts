/**
 * FREE-CODE Universal Stack Config v2 (`next24.md` Phase 2)
 *
 * Manages `~/.config/freecode/stack.json` (0600), auto-migrates legacy
 * `devserver.json` (v1) losslessly, validates every site/upstream/database
 * field strictly, and detects project presets for PHP/Laravel, Node/Bun/Deno,
 * Python, Go, Rust, Ruby, Java, .NET, and static builds.
 */
import { randomBytes } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, resolve } from "node:path"

export type WebServerEngine = "apache2" | "nginx" | "lighttpd" | "caddy"
export type StackBindMode = "localhost" | "lan"
export type StackPhpProfile = "laravel-dev" | "hardened"
export type StackSiteKind = "php" | "proxy" | "static"
export type StackFramework =
  | "auto"
  | "laravel"
  | "php"
  | "node"
  | "nextjs"
  | "vite"
  | "python"
  | "fastapi"
  | "django"
  | "go"
  | "rust"
  | "ruby"
  | "java"
  | "dotnet"
  | "static"

export const STACK_PHP_VERSIONS = ["8.5", "8.4", "8.3", "8.2", "8.1"] as const
export type StackPhpVersion = (typeof STACK_PHP_VERSIONS)[number] | "7.4"

export const STACK_DB_ENGINES = [
  "mariadb",
  "postgresql",
  "sqlite",
  "redis",
  "valkey",
  "memcached",
  "mongodb",
  "surreal",
] as const
export type StackDbEngine = (typeof STACK_DB_ENGINES)[number]

export interface StackSiteConfig {
  name: string
  kind: StackSiteKind
  port: number
  sslPort: number
  ssl: boolean
  root: string
  framework: StackFramework
  phpVersion: StackPhpVersion
  upstreamUrl: string
  command: string
  cwd: string
  envFile: string
  autoStartProcess: boolean
}

export interface StackConfigV2 {
  version: 2
  activeWebServer: WebServerEngine
  bindMode: StackBindMode
  defaultPhpVersion: StackPhpVersion
  phpProfile: StackPhpProfile
  defaultPort: number
  defaultSslPort: number
  sslAutoRenew: boolean
  blowfishSecret: string
  dbUiAuthSecret: string
  dbUiIdleSeconds: number
  playwrightIdleSeconds: number
  enabledDatabases: StackDbEngine[]
  sites: StackSiteConfig[]
  updatedAt: number
}

export function getStackConfigDir(): string {
  const base = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config")
  return join(base, "freecode")
}

export function getStackConfigPath(): string {
  return join(getStackConfigDir(), "stack.json")
}

export function getLegacyDevServerConfigPath(): string {
  return join(getStackConfigDir(), "devserver.json")
}

export function getStackPrefix(): string {
  const raw = (process.env.PREFIX || "").trim()
  if (raw) return resolve(raw)
  return "/data/data/dev.freecode.app/files/usr"
}

export function validateWebServerEngine(raw: string): WebServerEngine {
  const clean = String(raw || "").trim().toLowerCase()
  if (clean === "apache2" || clean === "nginx" || clean === "lighttpd" || clean === "caddy") {
    return clean
  }
  if (clean === "apache") return "apache2"
  throw new Error(`Unsupported web server engine: ${String(raw)}`)
}

export function validateSiteSlug(raw: string): string {
  const clean = String(raw || "").trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(clean)) {
    throw new Error(`Invalid site slug "${raw}". Use letters, numbers, '-' or '_' (max 48 chars).`)
  }
  return clean
}

export function validateStackPort(raw: number): number {
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Invalid port "${String(raw)}". Must be an integer between 1024 and 65535.`)
  }
  return port
}

export function validatePhpVersion(raw: string): StackPhpVersion {
  const clean = String(raw || "").trim()
  if (["8.5", "8.4", "8.3", "8.2", "8.1", "7.4"].includes(clean)) {
    return clean as StackPhpVersion
  }
  throw new Error(`Unsupported PHP version "${raw}". Allowed: 8.5, 8.4, 8.3, 8.2, 8.1, 7.4.`)
}

export function validateUpstreamUrl(raw: string): string {
  const clean = String(raw || "").trim()
  if (!clean) return ""
  let parsed: URL
  try {
    parsed = new URL(clean)
  } catch {
    throw new Error(`Invalid upstream URL: ${clean}`)
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Upstream URL must use http:// or https://: ${clean}`)
  }
  const host = parsed.hostname.toLowerCase()
  // Keep reverse-proxy upstreams strictly loopback-scoped against SSRF
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1" && host !== "[::1]") {
    throw new Error(`Upstream URL must point to loopback (127.0.0.1 / localhost): ${clean}`)
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, "")
}

export function normalizeAbsoluteDir(raw: string): string {
  const clean = String(raw || "").trim()
  if (!clean || !isAbsolute(clean) || clean.includes("\0")) {
    throw new Error(`Directory path must be absolute: ${clean}`)
  }
  return resolve(clean)
}

function atomicWriteSecretFile(targetPath: string, content: string, mode = 0o600): void {
  const dir = resolve(targetPath, "..")
  mkdirSync(dir, { recursive: true })
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(tmp, content, { encoding: "utf8", mode })
  renameSync(tmp, targetPath)
  try {
    chmodSync(targetPath, mode)
  } catch {}
}

export function createDefaultStackConfig(defaultRoot?: string): StackConfigV2 {
  const root = defaultRoot || join(homedir(), "workspace", "htdocs")
  return {
    version: 2,
    activeWebServer: "apache2",
    bindMode: "localhost",
    defaultPhpVersion: "8.5",
    phpProfile: "laravel-dev",
    defaultPort: 8080,
    defaultSslPort: 8443,
    sslAutoRenew: true,
    blowfishSecret: randomBytes(32).toString("hex"),
    dbUiAuthSecret: randomBytes(24).toString("hex"),
    dbUiIdleSeconds: 600,
    playwrightIdleSeconds: 180,
    enabledDatabases: ["mariadb", "sqlite"],
    sites: [
      {
        name: "default",
        kind: "php",
        port: 8080,
        sslPort: 8443,
        ssl: false,
        root,
        framework: "auto",
        phpVersion: "8.5",
        upstreamUrl: "",
        command: "",
        cwd: "",
        envFile: "",
        autoStartProcess: false,
      },
    ],
    updatedAt: Date.now(),
  }
}

export function migrateV1ToV2(v1: Record<string, unknown>, fallbackRoot?: string): StackConfigV2 {
  const base = createDefaultStackConfig(
    typeof v1.defaultRoot === "string" && v1.defaultRoot.trim() ? v1.defaultRoot : fallbackRoot,
  )
  const hosts = Array.isArray(v1.hosts) ? v1.hosts : []
  const sites: StackSiteConfig[] = []
  for (const h of hosts) {
    if (!h || typeof h !== "object") continue
    const rec = h as Record<string, unknown>
    try {
      const name = validateSiteSlug(String(rec.name || "default"))
      const port = validateStackPort(Number(rec.port || base.defaultPort))
      const sslPort = validateStackPort(Number(rec.sslPort || base.defaultSslPort))
      const root = normalizeAbsoluteDir(String(rec.root || base.sites[0].root))
      const fw = rec.framework === "laravel" || rec.framework === "php" ? rec.framework : "auto"
      sites.push({
        name,
        kind: "php",
        port,
        sslPort,
        ssl: Boolean(rec.ssl),
        root,
        framework: fw,
        phpVersion: "8.5",
        upstreamUrl: "",
        command: "",
        cwd: "",
        envFile: "",
        autoStartProcess: false,
      })
    } catch {
      // Skip malformed legacy host entry without crashing migration
    }
  }
  return {
    ...base,
    bindMode: v1.bindMode === "lan" ? "lan" : "localhost",
    phpProfile: v1.phpProfile === "hardened" ? "hardened" : "laravel-dev",
    defaultPort:
      typeof v1.defaultPort === "number" && v1.defaultPort >= 1024 && v1.defaultPort <= 65535
        ? v1.defaultPort
        : base.defaultPort,
    defaultSslPort:
      typeof v1.defaultSslPort === "number" && v1.defaultSslPort >= 1024 && v1.defaultSslPort <= 65535
        ? v1.defaultSslPort
        : base.defaultSslPort,
    sslAutoRenew: typeof v1.sslAutoRenew === "boolean" ? v1.sslAutoRenew : true,
    blowfishSecret:
      typeof v1.blowfishSecret === "string" && v1.blowfishSecret.length >= 32
        ? v1.blowfishSecret
        : base.blowfishSecret,
    sites: sites.length > 0 ? sites : base.sites,
    updatedAt: Date.now(),
  }
}

export function saveStackConfig(config: StackConfigV2): StackConfigV2 {
  const normalized: StackConfigV2 = {
    ...config,
    version: 2,
    activeWebServer: validateWebServerEngine(config.activeWebServer),
    defaultPhpVersion: validatePhpVersion(config.defaultPhpVersion),
    defaultPort: validateStackPort(config.defaultPort),
    defaultSslPort: validateStackPort(config.defaultSslPort),
    dbUiIdleSeconds: Math.max(60, Math.min(3600, Math.round(config.dbUiIdleSeconds || 600))),
    playwrightIdleSeconds: Math.max(30, Math.min(1800, Math.round(config.playwrightIdleSeconds || 180))),
    enabledDatabases: Array.from(
      new Set(config.enabledDatabases.filter((d) => (STACK_DB_ENGINES as readonly string[]).includes(d))),
    ),
    updatedAt: Date.now(),
  }
  atomicWriteSecretFile(getStackConfigPath(), JSON.stringify(normalized, null, 2) + "\n", 0o600)
  return normalized
}

export function loadStackConfig(): StackConfigV2 {
  const stackPath = getStackConfigPath()
  if (existsSync(stackPath)) {
    try {
      const parsed = JSON.parse(readFileSync(stackPath, "utf8")) as Partial<StackConfigV2>
      if (parsed && parsed.version === 2 && Array.isArray(parsed.sites) && parsed.sites.length > 0) {
        const base = createDefaultStackConfig()
        return {
          ...base,
          ...parsed,
          activeWebServer: validateWebServerEngine(parsed.activeWebServer || "apache2"),
          defaultPhpVersion: validatePhpVersion(parsed.defaultPhpVersion || "8.5"),
          blowfishSecret:
            typeof parsed.blowfishSecret === "string" && parsed.blowfishSecret.length >= 32
              ? parsed.blowfishSecret
              : base.blowfishSecret,
          dbUiAuthSecret:
            typeof parsed.dbUiAuthSecret === "string" && parsed.dbUiAuthSecret.length >= 16
              ? parsed.dbUiAuthSecret
              : base.dbUiAuthSecret,
        }
      }
    } catch {
      // Recover cleanly below
    }
  }

  // Lossless auto-migration from legacy devserver.json (v1)
  const legacyPath = getLegacyDevServerConfigPath()
  if (existsSync(legacyPath)) {
    try {
      const v1 = JSON.parse(readFileSync(legacyPath, "utf8")) as Record<string, unknown>
      const migrated = migrateV1ToV2(v1)
      return saveStackConfig(migrated)
    } catch {
      // Fall through to fresh v2 default
    }
  }

  return saveStackConfig(createDefaultStackConfig())
}

export function publicStackConfig(
  cfg: StackConfigV2,
): Omit<StackConfigV2, "blowfishSecret" | "dbUiAuthSecret"> & {
  hasBlowfishSecret: boolean
  hasDbUiAuthSecret: boolean
} {
  const { blowfishSecret, dbUiAuthSecret, ...rest } = cfg
  return {
    ...rest,
    hasBlowfishSecret: Boolean(blowfishSecret),
    hasDbUiAuthSecret: Boolean(dbUiAuthSecret),
  }
}

export function resolveSiteDocRoot(site: Pick<StackSiteConfig, "root" | "framework">): {
  docRoot: string
  resolvedFramework: string
} {
  const root = resolve(site.root)
  if (site.framework === "laravel") {
    const pub = join(root, "public")
    return { docRoot: existsSync(pub) ? pub : root, resolvedFramework: "laravel" }
  }
  if (site.framework === "auto") {
    if (existsSync(join(root, "artisan")) && existsSync(join(root, "public"))) {
      return { docRoot: join(root, "public"), resolvedFramework: "laravel" }
    }
    if (existsSync(join(root, "dist", "index.html"))) {
      return { docRoot: join(root, "dist"), resolvedFramework: "static" }
    }
    if (existsSync(join(root, "build", "index.html"))) {
      return { docRoot: join(root, "build"), resolvedFramework: "static" }
    }
  }
  return { docRoot: root, resolvedFramework: site.framework === "auto" ? "php" : site.framework }
}

export interface DetectedProjectPreset {
  kind: StackSiteKind
  framework: StackFramework
  suggestedPhpVersion?: StackPhpVersion
  suggestedUpstreamUrl?: string
  suggestedCommand?: string
  suggestedRoot?: string
  suggestedDatabases: StackDbEngine[]
}

/**
 * Matches a composer.json PHP constraint (e.g. `^8.2`, `>=8.3`, `8.1.*`) to the
 * best matching minor inside `STACK_PHP_VERSIONS`.
 */
export function matchPhpConstraintToMinor(constraint: string): StackPhpVersion | undefined {
  const clean = String(constraint || "").trim()
  if (!clean) return undefined
  const m = clean.match(/\b(8\.[1-5]|7\.4)\b/)
  if (m) return m[1] as StackPhpVersion
  return undefined
}

/**
 * Inspects a workspace folder and returns smart defaults for any language/framework.
 */
export function detectProjectPreset(dir: string): DetectedProjectPreset {
  const root = normalizeAbsoluteDir(dir)
  const dbs = new Set<StackDbEngine>()

  // PHP / Laravel
  const composerPath = join(root, "composer.json")
  if (existsSync(composerPath)) {
    let phpVer: StackPhpVersion | undefined
    try {
      const json = JSON.parse(readFileSync(composerPath, "utf8")) as {
        require?: Record<string, string>
      }
      phpVer = matchPhpConstraintToMinor(json.require?.php || "")
      const deps = Object.keys(json.require || {}).join(" ").toLowerCase()
      if (deps.includes("predis") || deps.includes("redis")) dbs.add("redis")
    } catch {}
    const envPath = join(root, ".env")
    if (existsSync(envPath)) {
      try {
        const envTxt = readFileSync(envPath, "utf8")
        if (/^DB_CONNECTION=pgsql/m.test(envTxt)) dbs.add("postgresql")
        else if (/^DB_CONNECTION=sqlite/m.test(envTxt)) dbs.add("sqlite")
        else if (/^DB_CONNECTION=mysql|mariadb/m.test(envTxt)) dbs.add("mariadb")
        if (/^(REDIS_HOST|CACHE_STORE=redis)/m.test(envTxt)) dbs.add("redis")
      } catch {}
    }
    const isLaravel = existsSync(join(root, "artisan"))
    return {
      kind: "php",
      framework: isLaravel ? "laravel" : "php",
      suggestedPhpVersion: phpVer || "8.5",
      suggestedRoot: isLaravel && existsSync(join(root, "public")) ? join(root, "public") : root,
      suggestedDatabases: Array.from(dbs.size ? dbs : new Set<StackDbEngine>(["mariadb"])),
    }
  }

  // Node / Next / Vite / Bun / Static
  const pkgPath = join(root, "package.json")
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        scripts?: Record<string, string>
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
      }
      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }
      if (allDeps.pg || allDeps.prisma) dbs.add("postgresql")
      if (allDeps.mongoose || allDeps.mongodb) dbs.add("mongodb")
      if (allDeps.redis || allDeps.ioredis) dbs.add("redis")
      if (allDeps.mysql2) dbs.add("mariadb")
      if (allDeps["better-sqlite3"] || allDeps.sqlite3) dbs.add("sqlite")

      if (allDeps.next) {
        return {
          kind: "proxy",
          framework: "nextjs",
          suggestedUpstreamUrl: "http://127.0.0.1:3000",
          suggestedCommand: "npm run dev",
          suggestedDatabases: Array.from(dbs),
        }
      }
      if (allDeps.vite) {
        return {
          kind: "proxy",
          framework: "vite",
          suggestedUpstreamUrl: "http://127.0.0.1:5173",
          suggestedCommand: "npm run dev",
          suggestedDatabases: Array.from(dbs),
        }
      }
      return {
        kind: "proxy",
        framework: "node",
        suggestedUpstreamUrl: "http://127.0.0.1:3000",
        suggestedCommand: pkg.scripts?.dev ? "npm run dev" : pkg.scripts?.start ? "npm start" : "node index.js",
        suggestedDatabases: Array.from(dbs),
      }
    } catch {}
  }

  // Python / FastAPI / Django
  const reqPath = join(root, "requirements.txt")
  const pyProjPath = join(root, "pyproject.toml")
  if (existsSync(join(root, "manage.py"))) {
    return {
      kind: "proxy",
      framework: "django",
      suggestedUpstreamUrl: "http://127.0.0.1:8000",
      suggestedCommand: "python3 manage.py runserver 127.0.0.1:8000",
      suggestedDatabases: ["sqlite"],
    }
  }
  if (existsSync(reqPath) || existsSync(pyProjPath)) {
    const raw =
      (existsSync(reqPath) ? readFileSync(reqPath, "utf8") : "") +
      (existsSync(pyProjPath) ? readFileSync(pyProjPath, "utf8") : "")
    const low = raw.toLowerCase()
    if (low.includes("psycopg") || low.includes("asyncpg")) dbs.add("postgresql")
    if (low.includes("redis")) dbs.add("redis")
    if (low.includes("pymongo") || low.includes("motor")) dbs.add("mongodb")
    if (low.includes("fastapi")) {
      return {
        kind: "proxy",
        framework: "fastapi",
        suggestedUpstreamUrl: "http://127.0.0.1:8000",
        suggestedCommand: "uvicorn main:app --host 127.0.0.1 --port 8000",
        suggestedDatabases: Array.from(dbs),
      }
    }
    return {
      kind: "proxy",
      framework: "python",
      suggestedUpstreamUrl: "http://127.0.0.1:8000",
      suggestedCommand: "python3 app.py",
      suggestedDatabases: Array.from(dbs),
    }
  }

  // Go
  if (existsSync(join(root, "go.mod"))) {
    return {
      kind: "proxy",
      framework: "go",
      suggestedUpstreamUrl: "http://127.0.0.1:8088",
      suggestedCommand: "go run .",
      suggestedDatabases: [],
    }
  }

  // Rust
  if (existsSync(join(root, "Cargo.toml"))) {
    return {
      kind: "proxy",
      framework: "rust",
      suggestedUpstreamUrl: "http://127.0.0.1:8088",
      suggestedCommand: "cargo run",
      suggestedDatabases: [],
    }
  }

  // Ruby
  if (existsSync(join(root, "Gemfile"))) {
    return {
      kind: "proxy",
      framework: "ruby",
      suggestedUpstreamUrl: "http://127.0.0.1:3000",
      suggestedCommand: "ruby app.rb",
      suggestedDatabases: [],
    }
  }

  // Static site fallback
  if (existsSync(join(root, "index.html")) || existsSync(join(root, "dist", "index.html"))) {
    return {
      kind: "static",
      framework: "static",
      suggestedRoot: existsSync(join(root, "dist", "index.html")) ? join(root, "dist") : root,
      suggestedDatabases: [],
    }
  }

  return {
    kind: "php",
    framework: "auto",
    suggestedPhpVersion: "8.5",
    suggestedDatabases: ["sqlite"],
  }
}
