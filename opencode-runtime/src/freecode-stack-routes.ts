/**
 * Universal Stack v2 REST Router (`next24.md` Phase 7 — zero-gap verified)
 *
 * Self-contained auth-guarded handler plugged into `freecode-extensions.ts`.
 */
import type { IncomingMessage, ServerResponse } from "node:http"
import {
  backupDatabaseEngine,
  installDatabaseEngine,
  listDatabasesStatus,
  startDatabaseEngine,
  stopDatabaseEngine,
  validateDbEngine,
} from "./freecode-databases"
import {
  discoverSqliteFiles,
  runMemcachedCommand,
  runMongoQuery,
  runPostgresQuery,
  runRedisCommand,
  runSqliteQuery,
  runSurrealQuery,
} from "./freecode-db-explorer"
import { listDbUiStatus, startDbUiController, stopDbUiController, type DbUiControllerId } from "./freecode-dbui"
import { getDevServerPrefix } from "./freecode-devserver"
import {
  installStaticPhpVersion,
  listPhpVersions,
  setDefaultPhpVersion,
  startPhpFpmVersion,
  stopPhpFpmVersion,
} from "./freecode-php-versions"
import { installTermuxChromium } from "./freecode-playwright-installer"
import { closePlaywrightSession, getPlaywrightStatus } from "./freecode-playwright-mcp"
import { readSiteProcessPid, startSiteProcess, stopSiteProcess } from "./freecode-process-runner"
import {
  detectProjectPreset,
  loadStackConfig,
  normalizeAbsoluteDir,
  publicStackConfig,
  saveStackConfig,
  validatePhpVersion,
  validateSiteSlug,
  validateStackPort,
  validateUpstreamUrl,
  validateWebServerEngine,
  type StackSiteConfig,
  type StackSiteKind,
} from "./freecode-stack-config"
import {
  extractOfflineComponentViaBridge,
  listOfflineComponentsViaBridge,
  removeOfflineComponentViaBridge,
} from "./freecode-offline-components"
import {
  applyWebServerConfigsSafely,
  reloadWebServerEngine,
  startWebServerEngine,
  stopWebServerEngine,
} from "./freecode-webserver-adapters"

const V2_OVERVIEW_RE = /^\/api\/experimental\/devserver\/v2\/overview\/?$/
const V2_WEBSERVER_RE = /^\/api\/experimental\/devserver\/webserver\/?$/
const V2_PHP_RE = /^\/api\/experimental\/devserver\/php\/?$/
const V2_PHP_DEFAULT_RE = /^\/api\/experimental\/devserver\/php\/default\/?$/
const V2_PHP_INSTALL_RE = /^\/api\/experimental\/devserver\/php\/install\/?$/
const V2_PHP_START_RE = /^\/api\/experimental\/devserver\/php\/start\/?$/
const V2_PHP_STOP_RE = /^\/api\/experimental\/devserver\/php\/stop\/?$/
const V2_SITES_RE = /^\/api\/experimental\/devserver\/sites\/?$/
const V2_SITES_DETECT_RE = /^\/api\/experimental\/devserver\/sites\/detect\/?$/
const V2_SITE_ITEM_RE = /^\/api\/experimental\/devserver\/sites\/([^/]+)\/?$/
const V2_SITE_PROCESS_RE = /^\/api\/experimental\/devserver\/sites\/([^/]+)\/process\/?$/
const V2_DBS_RE = /^\/api\/experimental\/devserver\/databases\/?$/
const V2_DB_CONTROL_RE = /^\/api\/experimental\/devserver\/databases\/([^/]+)\/control\/?$/
const V2_DB_QUERY_RE = /^\/api\/experimental\/devserver\/databases\/([^/]+)\/query\/?$/
const V2_SQLITE_DISCOVER_RE = /^\/api\/experimental\/devserver\/databases\/sqlite\/discover\/?$/
const V2_DBUI_RE = /^\/api\/experimental\/devserver\/dbui\/?$/
const V2_DBUI_CONTROL_RE = /^\/api\/experimental\/devserver\/dbui\/([^/]+)\/control\/?$/
const V2_PW_STATUS_RE = /^\/api\/experimental\/devserver\/playwright\/status\/?$/
const V2_PW_INSTALL_RE = /^\/api\/experimental\/devserver\/playwright\/install\/?$/
const V2_PW_CLOSE_RE = /^\/api\/experimental\/devserver\/playwright\/close\/?$/
const V2_COMPONENTS_RE = /^\/api\/experimental\/devserver\/components\/?$/
const V2_COMPONENTS_EXTRACT_RE = /^\/api\/experimental\/devserver\/components\/extract\/?$/
const V2_COMPONENTS_REMOVE_RE = /^\/api\/experimental\/devserver\/components\/remove\/?$/

export async function handleStackV2Route(ctx: {
  req: IncomingMessage
  res: ServerResponse
  method: string
  urlPath: string
  url: URL
  isAuthorized: () => boolean
  sendJson: (res: ServerResponse, code: number, payload: unknown) => void
  readJsonBody: (req: IncomingMessage) => Promise<Record<string, unknown>>
  emitEvent: (eventType: string, payload: Record<string, unknown>) => void
}): Promise<boolean> {
  const { req, res, method, urlPath, url, isAuthorized, sendJson, readJsonBody, emitEvent } = ctx
  const prefix = getDevServerPrefix()
  const emit = (scope: string, action: string, extra: Record<string, unknown> = {}) => {
    emitEvent("freecode.devserver.updated", { scope, action, ...extra, ts: Date.now() })
  }

  const matches =
    V2_OVERVIEW_RE.test(urlPath) ||
    V2_WEBSERVER_RE.test(urlPath) ||
    V2_PHP_RE.test(urlPath) ||
    V2_PHP_DEFAULT_RE.test(urlPath) ||
    V2_PHP_INSTALL_RE.test(urlPath) ||
    V2_PHP_START_RE.test(urlPath) ||
    V2_PHP_STOP_RE.test(urlPath) ||
    V2_SITES_RE.test(urlPath) ||
    V2_SITES_DETECT_RE.test(urlPath) ||
    V2_SITE_ITEM_RE.test(urlPath) ||
    V2_SITE_PROCESS_RE.test(urlPath) ||
    V2_DBS_RE.test(urlPath) ||
    V2_DB_CONTROL_RE.test(urlPath) ||
    V2_DB_QUERY_RE.test(urlPath) ||
    V2_SQLITE_DISCOVER_RE.test(urlPath) ||
    V2_DBUI_RE.test(urlPath) ||
    V2_DBUI_CONTROL_RE.test(urlPath) ||
    V2_PW_STATUS_RE.test(urlPath) ||
    V2_PW_INSTALL_RE.test(urlPath) ||
    V2_PW_CLOSE_RE.test(urlPath) ||
    V2_COMPONENTS_RE.test(urlPath) ||
    V2_COMPONENTS_EXTRACT_RE.test(urlPath) ||
    V2_COMPONENTS_REMOVE_RE.test(urlPath)

  if (!matches) return false
  if (!isAuthorized()) {
    sendJson(res, 401, { error: "Unauthorized" })
    return true
  }

  try {
    if (method === "GET" && V2_OVERVIEW_RE.test(urlPath)) {
      const cfg = loadStackConfig()
      const [phpVersions, databases] = await Promise.all([listPhpVersions(prefix), listDatabasesStatus(prefix)])
      sendJson(res, 200, {
        data: {
          config: publicStackConfig(cfg),
          phpVersions,
          databases,
          dbUis: listDbUiStatus(prefix, cfg.defaultPort, cfg.bindMode === "lan" ? "localhost" : "127.0.0.1"),
          playwright: getPlaywrightStatus(prefix),
          siteProcesses: cfg.sites.map((s) => ({ name: s.name, pid: readSiteProcessPid(prefix, s.name) })),
        },
      })
      return true
    }

    if (method === "POST" && V2_WEBSERVER_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const cfg = loadStackConfig()
      const engine = validateWebServerEngine(String(body.engine || cfg.activeWebServer))
      const action = String(body.action || "switch").trim().toLowerCase()
      if (action === "stop") {
        await stopWebServerEngine(prefix, engine)
        emit("webserver", "stopped", { engine })
        sendJson(res, 200, { ok: true, engine, action })
        return true
      }
      if (action === "start") {
        // Auto-start pinned PHP-FPM minors used by active PHP sites
        const phpMinors = new Set(cfg.sites.filter((s) => s.kind === "php").map((s) => s.phpVersion))
        for (const minor of phpMinors) {
          await startPhpFpmVersion(prefix, minor, cfg.phpProfile)
        }
        const out = await startWebServerEngine(engine, prefix, cfg)
        if (out.ok) {
          cfg.activeWebServer = engine
          saveStackConfig(cfg)
        }
        emit("webserver", "started", { engine, ok: out.ok })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      if (action === "restart") {
        await stopWebServerEngine(prefix, engine)
        const out = await startWebServerEngine(engine, prefix, cfg)
        emit("webserver", "restarted", { engine, ok: out.ok })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      if (action === "reload") {
        const out = await reloadWebServerEngine(engine, prefix, cfg)
        emit("webserver", "reloaded", { engine, ok: out.ok })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      cfg.activeWebServer = engine
      const applied = await applyWebServerConfigsSafely(engine, prefix, cfg)
      if (!applied.ok) {
        sendJson(res, 400, applied)
        return true
      }
      saveStackConfig(cfg)
      emit("webserver", "switched", { engine })
      sendJson(res, 200, { ok: true, engine, written: applied.written })
      return true
    }

    if (method === "GET" && V2_PHP_RE.test(urlPath)) {
      sendJson(res, 200, { data: await listPhpVersions(prefix) })
      return true
    }
    if (method === "POST" && V2_PHP_DEFAULT_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const ver = validatePhpVersion(String(body.version || ""))
      const out = setDefaultPhpVersion(prefix, ver)
      emit("php", "default_changed", { version: ver })
      sendJson(res, 200, out)
      return true
    }
    if (method === "POST" && V2_PHP_INSTALL_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const ver = validatePhpVersion(String(body.version || ""))
      const out = await installStaticPhpVersion(prefix, ver, (msg, pct) => {
        emit("php", "install.progress", { version: ver, msg, pct })
      })
      emit("php", "installed", { version: ver, ok: out.ok })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }
    if (method === "POST" && V2_PHP_START_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const cfg = loadStackConfig()
      const ver = validatePhpVersion(String(body.version || cfg.defaultPhpVersion))
      const out = await startPhpFpmVersion(prefix, ver, cfg.phpProfile)
      emit("php", "started", { version: ver, ok: out.ok })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }
    if (method === "POST" && V2_PHP_STOP_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const ver = validatePhpVersion(String(body.version || "8.5"))
      await stopPhpFpmVersion(prefix, ver)
      emit("php", "stopped", { version: ver })
      sendJson(res, 200, { ok: true, minor: ver })
      return true
    }

    if (method === "POST" && V2_SITES_DETECT_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      sendJson(res, 200, { data: detectProjectPreset(String(body.dir || "")) })
      return true
    }

    if (method === "GET" && V2_SITES_RE.test(urlPath)) {
      const cfg = loadStackConfig()
      sendJson(res, 200, { data: cfg.sites })
      return true
    }
    if (method === "POST" && V2_SITES_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const cfg = loadStackConfig()
      const name = validateSiteSlug(String(body.name || ""))
      if (cfg.sites.some((s) => s.name === name)) {
        sendJson(res, 409, { error: `Site "${name}" already exists.` })
        return true
      }
      const kind: StackSiteKind = body.kind === "proxy" || body.kind === "static" ? body.kind : "php"
      const port = validateStackPort(Number(body.port || cfg.defaultPort + cfg.sites.length))
      const newSite: StackSiteConfig = {
        name,
        kind,
        port,
        sslPort: validateStackPort(Number(body.sslPort || port + 363)),
        ssl: Boolean(body.ssl),
        root: body.root ? normalizeAbsoluteDir(String(body.root)) : cfg.sites[0].root,
        framework: typeof body.framework === "string" ? (body.framework as StackSiteConfig["framework"]) : "auto",
        phpVersion: validatePhpVersion(String(body.phpVersion || cfg.defaultPhpVersion)),
        upstreamUrl: validateUpstreamUrl(String(body.upstreamUrl || "")),
        command: typeof body.command === "string" ? body.command.trim() : "",
        cwd: body.cwd ? normalizeAbsoluteDir(String(body.cwd)) : "",
        envFile: typeof body.envFile === "string" ? body.envFile.trim() : "",
        autoStartProcess: Boolean(body.autoStartProcess),
      }
      cfg.sites.push(newSite)
      saveStackConfig(cfg)
      emit("site", "created", { site: name })
      sendJson(res, 201, { ok: true, site: newSite })
      return true
    }

    const siteItemMatch = V2_SITE_ITEM_RE.exec(urlPath)
    if (siteItemMatch && !V2_SITES_DETECT_RE.test(urlPath) && (method === "PATCH" || method === "DELETE")) {
      const slug = validateSiteSlug(decodeURIComponent(siteItemMatch[1]))
      const cfg = loadStackConfig()
      const idx = cfg.sites.findIndex((s) => s.name === slug)
      if (idx === -1) {
        sendJson(res, 404, { error: `Site "${slug}" not found.` })
        return true
      }
      if (method === "DELETE") {
        if (slug === "default") {
          sendJson(res, 400, { error: "Cannot delete the default site." })
          return true
        }
        await stopSiteProcess(prefix, slug)
        cfg.sites.splice(idx, 1)
        saveStackConfig(cfg)
        emit("site", "deleted", { site: slug })
        sendJson(res, 200, { ok: true, site: slug })
        return true
      }
      const body = await readJsonBody(req)
      const cur = cfg.sites[idx]
      const updated: StackSiteConfig = {
        ...cur,
        ...(body.kind === "php" || body.kind === "proxy" || body.kind === "static" ? { kind: body.kind } : {}),
        ...(body.port !== undefined ? { port: validateStackPort(Number(body.port)) } : {}),
        ...(body.ssl !== undefined ? { ssl: Boolean(body.ssl) } : {}),
        ...(body.root ? { root: normalizeAbsoluteDir(String(body.root)) } : {}),
        ...(body.phpVersion ? { phpVersion: validatePhpVersion(String(body.phpVersion)) } : {}),
        ...(body.upstreamUrl !== undefined ? { upstreamUrl: validateUpstreamUrl(String(body.upstreamUrl)) } : {}),
        ...(typeof body.command === "string" ? { command: body.command.trim() } : {}),
      }
      cfg.sites[idx] = updated
      saveStackConfig(cfg)
      emit("site", "updated", { site: slug })
      sendJson(res, 200, { ok: true, site: updated })
      return true
    }

    const siteProcMatch = V2_SITE_PROCESS_RE.exec(urlPath)
    if (method === "POST" && siteProcMatch) {
      const slug = validateSiteSlug(decodeURIComponent(siteProcMatch[1]))
      const body = await readJsonBody(req)
      const action = String(body.action || "start")
      const cfg = loadStackConfig()
      const site = cfg.sites.find((s) => s.name === slug)
      if (!site) {
        sendJson(res, 404, { error: `Site "${slug}" not found.` })
        return true
      }
      if (action === "stop") {
        await stopSiteProcess(prefix, slug)
        emit("site", "process.stopped", { site: slug })
        sendJson(res, 200, { ok: true, site: slug, running: false })
        return true
      }
      if (action === "restart") await stopSiteProcess(prefix, slug)
      const out = await startSiteProcess({ slug, command: site.command, cwd: site.cwd || site.root, prefix })
      emit("site", "process.started", { site: slug, ok: out.ok })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }

    if (method === "GET" && V2_DBS_RE.test(urlPath)) {
      sendJson(res, 200, { data: await listDatabasesStatus(prefix) })
      return true
    }

    const dbCtrlMatch = V2_DB_CONTROL_RE.exec(urlPath)
    if (method === "POST" && dbCtrlMatch) {
      const engine = validateDbEngine(decodeURIComponent(dbCtrlMatch[1]))
      const body = await readJsonBody(req)
      const action = String(body.action || "start")
      if (action === "stop") {
        await stopDatabaseEngine(prefix, engine)
        emit("database", "stopped", { engine })
        sendJson(res, 200, { ok: true, engine, action })
        return true
      }
      if (action === "install") {
        const inst = await installDatabaseEngine(prefix, engine, (line) => {
          emit("database", "install.progress", { engine, line })
        })
        emit("database", "installed", { engine, ok: inst.ok })
        sendJson(res, inst.ok ? 200 : 400, inst)
        return true
      }
      if (action === "backup") {
        const bk = await backupDatabaseEngine(prefix, engine, {
          dbName: typeof body.dbName === "string" ? body.dbName : undefined,
          sqlitePath: typeof body.sqlitePath === "string" ? body.sqlitePath : undefined,
        })
        emit("database", "backup", { engine, ok: bk.ok })
        sendJson(res, bk.ok ? 200 : 400, bk)
        return true
      }
      if (action === "restart") await stopDatabaseEngine(prefix, engine)
      const out = await startDatabaseEngine(prefix, engine)
      emit("database", action, { engine, ok: out.ok })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }

    if (method === "GET" && V2_SQLITE_DISCOVER_RE.test(urlPath)) {
      const dir = url.searchParams.get("dir") || ""
      sendJson(res, 200, { files: discoverSqliteFiles(dir) })
      return true
    }

    const dbQueryMatch = V2_DB_QUERY_RE.exec(urlPath)
    if (method === "POST" && dbQueryMatch) {
      const engine = validateDbEngine(decodeURIComponent(dbQueryMatch[1]))
      const body = await readJsonBody(req)
      const confirm = body.confirm === true
      if (engine === "redis" || engine === "valkey") {
        const args = Array.isArray(body.args)
          ? body.args.map(String)
          : String(body.query || "").trim().split(/\s+/).filter(Boolean)
        const out = await runRedisCommand({ port: engine === "valkey" ? 6380 : 6379, args, confirm })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      if (engine === "memcached") {
        const out = await runMemcachedCommand({ command: String(body.query || "stats"), confirm })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      if (engine === "surreal") {
        const out = await runSurrealQuery({ sql: String(body.query || ""), confirm })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      if (engine === "postgresql") {
        const out = await runPostgresQuery({
          prefix,
          database: typeof body.database === "string" ? body.database : undefined,
          sql: String(body.query || ""),
          confirm,
        })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      if (engine === "mongodb") {
        const out = await runMongoQuery({
          prefix,
          database: typeof body.database === "string" ? body.database : undefined,
          script: String(body.query || ""),
          confirm,
        })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      if (engine === "sqlite") {
        const out = await runSqliteQuery({
          prefix,
          filePath: String(body.filePath || ""),
          allowedRoot: String(body.allowedRoot || ""),
          sql: String(body.query || ""),
          confirm,
        })
        sendJson(res, out.ok ? 200 : 400, out)
        return true
      }
      sendJson(res, 400, { error: `Use /api/experimental/devserver/db for ${engine}` })
      return true
    }

    if (method === "GET" && V2_DBUI_RE.test(urlPath)) {
      const cfg = loadStackConfig()
      sendJson(res, 200, { data: listDbUiStatus(prefix, cfg.defaultPort) })
      return true
    }
    const dbUiMatch = V2_DBUI_CONTROL_RE.exec(urlPath)
    if (method === "POST" && dbUiMatch) {
      const id = decodeURIComponent(dbUiMatch[1]) as DbUiControllerId
      const body = await readJsonBody(req)
      const action = String(body.action || "open")
      if (action === "stop") {
        await stopDbUiController(prefix, id)
        emit("dbui", "stopped", { id })
        sendJson(res, 200, { ok: true, id })
        return true
      }
      const out = await startDbUiController(prefix, id)
      emit("dbui", "opened", { id, ok: out.ok, url: out.url })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }

    if (method === "GET" && V2_PW_STATUS_RE.test(urlPath)) {
      sendJson(res, 200, { data: getPlaywrightStatus(prefix) })
      return true
    }
    if (method === "POST" && V2_PW_INSTALL_RE.test(urlPath)) {
      const out = await installTermuxChromium(prefix, (msg, pct, line) => {
        emit("playwright", "install.progress", { msg, pct, line })
      })
      emit("playwright", "installed", { ok: out.ok })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }
    if (method === "POST" && V2_PW_CLOSE_RE.test(urlPath)) {
      await closePlaywrightSession()
      emit("playwright", "closed", {})
      sendJson(res, 200, { ok: true })
      return true
    }

    // ─── Modular Offline Components (next25.md Phase 3) ───
    if (method === "GET" && V2_COMPONENTS_RE.test(urlPath)) {
      const snap = await listOfflineComponentsViaBridge(prefix)
      sendJson(res, snap.ok ? 200 : 500, snap)
      return true
    }
    if (method === "POST" && V2_COMPONENTS_EXTRACT_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const id = String(body.id || "").trim().toLowerCase()
      emit("components", "extract.start", { id })
      const out = await extractOfflineComponentViaBridge(id)
      emit("components", "extracted", { id, ok: out.ok, extracted: out.extracted ?? [], totalInstalledBytes: out.totalInstalledBytes })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }
    if (method === "POST" && V2_COMPONENTS_REMOVE_RE.test(urlPath)) {
      const body = await readJsonBody(req)
      const id = String(body.id || "").trim().toLowerCase()
      const out = await removeOfflineComponentViaBridge(id)
      emit("components", "removed", { id, ok: out.ok, freedBytes: out.freedBytes, totalInstalledBytes: out.totalInstalledBytes })
      sendJson(res, out.ok ? 200 : 400, out)
      return true
    }

    return false
  } catch (err) {
    sendJson(res, 400, { error: (err as Error).message || "Stack v2 operation failed" })
    return true
  }
}
