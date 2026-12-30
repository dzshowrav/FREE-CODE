/**
 * Universal Stack v2, Multi-PHP, Multi-DB, DB Controllers & Playwright AI Tools (`next24.md` Phase 7)
 *
 * Registers 23 permission-gated tools in `freecode-core` MCP on top of the existing 18
 * `devserver_*` tools (41 total), emitting `freecode.devserver.updated` SSE on writes.
 */
import { registerCoreMcpTool } from "./freecode-core-mcp"
import { backupDatabaseEngine, installDatabaseEngine, listDatabasesStatus, startDatabaseEngine, stopDatabaseEngine, validateDbEngine } from "./freecode-databases"
import { runMemcachedCommand, runMongoQuery, runPostgresQuery, runRedisCommand, runSqliteQuery, runSurrealQuery } from "./freecode-db-explorer"
import { listDbUiStatus, startDbUiController, stopDbUiController, type DbUiControllerId } from "./freecode-dbui"
import {
  extractOfflineComponentViaBridge,
  listOfflineComponentsViaBridge,
  removeOfflineComponentViaBridge,
} from "./freecode-offline-components"
import { getDevServerPrefix } from "./freecode-devserver"
import { installStaticPhpVersion, listPhpVersions, setDefaultPhpVersion } from "./freecode-php-versions"
import {
  invokePlaywrightTool,
  PLAYWRIGHT_TOOL_NAMES,
  type PlaywrightToolName,
} from "./freecode-playwright-mcp"
import {
  detectProjectPreset,
  loadStackConfig,
  publicStackConfig,
  saveStackConfig,
  validatePhpVersion,
  validateWebServerEngine,
} from "./freecode-stack-config"
import { applyWebServerConfigsSafely } from "./freecode-webserver-adapters"

export type StackPermissionMode = "readonly" | "ask" | "full"

export const STACK_V2_TOOL_NAMES = [
  "stack_overview",
  "stack_set_webserver",
  "stack_detect_project",
  "stack_php_list",
  "stack_php_use",
  "stack_php_install",
  "stack_db_list",
  "stack_db_control",
  "stack_db_backup",
  "stack_dbui_control",
  "stack_explorer_query",
  "stack_component_list",
  "stack_component_extract",
  "stack_component_remove",
  ...PLAYWRIGHT_TOOL_NAMES,
] as const

function guardWrite(mode: StackPermissionMode, confirm: unknown, label: string): void {
  if (mode === "readonly") throw new Error(`Blocked in Read Only mode: cannot ${label}.`)
  if (mode === "ask" && confirm !== true) {
    throw new Error(`Confirmation required in Ask mode: re-call with confirm: true to ${label}.`)
  }
}

export function registerStackMcpTools(opts: {
  getPermissionMode?: () => StackPermissionMode
  emitEvent?: (eventType: string, payload: Record<string, unknown>) => void
}): void {
  const getMode = (): StackPermissionMode => opts.getPermissionMode?.() ?? "ask"
  const emit = (scope: string, action: string, extra: Record<string, unknown> = {}) => {
    try {
      opts.emitEvent?.("freecode.devserver.updated", { scope, action, ...extra, ts: Date.now() })
    } catch {}
  }

  registerCoreMcpTool(
    {
      name: "stack_overview",
      description: "Get full universal Dev Server v2 overview: active web server, 5x PHP versions, all 8 databases, DB UIs, and Playwright status.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => {
      const prefix = getDevServerPrefix()
      const cfg = loadStackConfig()
      const [phpVersions, databases] = await Promise.all([listPhpVersions(prefix), listDatabasesStatus(prefix)])
      return {
        config: publicStackConfig(cfg),
        phpVersions,
        databases,
        dbUis: listDbUiStatus(prefix, cfg.defaultPort),
      }
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_set_webserver",
      description: "Switch active web server engine (apache2, nginx, lighttpd, caddy) with atomic validator check.",
      inputSchema: {
        type: "object",
        properties: {
          engine: { type: "string", enum: ["apache2", "nginx", "lighttpd", "caddy"] },
          confirm: { type: "boolean" },
        },
        required: ["engine"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const engine = validateWebServerEngine(String(args.engine || ""))
      guardWrite(getMode(), args.confirm, `switch web server to ${engine}`)
      const prefix = getDevServerPrefix()
      const cfg = loadStackConfig()
      cfg.activeWebServer = engine
      const applied = await applyWebServerConfigsSafely(engine, prefix, cfg)
      if (!applied.ok) return { ok: false, validator: applied.validator, output: applied.output }
      saveStackConfig(cfg)
      emit("webserver", "switched", { engine })
      return { ok: true, engine, written: applied.written }
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_detect_project",
      description: "Inspect a project directory (composer.json, package.json, requirements.txt, go.mod, Cargo.toml) and suggest PHP version, site kind, proxy port, command & DBs.",
      inputSchema: {
        type: "object",
        properties: { dir: { type: "string" } },
        required: ["dir"],
        additionalProperties: false,
      },
    },
    async (args) => detectProjectPreset(String(args.dir || "")),
  )

  registerCoreMcpTool(
    {
      name: "stack_php_list",
      description: "List isolated PHP versions (8.5, 8.4, 8.3, 8.2, 8.1) with install/running state & extensions.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => ({ versions: await listPhpVersions(getDevServerPrefix()) }),
  )

  registerCoreMcpTool(
    {
      name: "stack_php_use",
      description: "Select default PHP minor (8.5, 8.4, 8.3, 8.2, 8.1) via non-destructive fc-php shim.",
      inputSchema: {
        type: "object",
        properties: {
          version: { type: "string", enum: ["8.5", "8.4", "8.3", "8.2", "8.1"] },
          confirm: { type: "boolean" },
        },
        required: ["version"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const ver = validatePhpVersion(String(args.version || ""))
      guardWrite(getMode(), args.confirm, `set default PHP version to ${ver}`)
      const res = setDefaultPhpVersion(getDevServerPrefix(), ver)
      emit("php", "default_changed", { version: ver })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_php_install",
      description: "Download & smoke-test an isolated static PHP version (8.1–8.5) into $PREFIX/opt/php/<ver>/.",
      inputSchema: {
        type: "object",
        properties: {
          version: { type: "string", enum: ["8.5", "8.4", "8.3", "8.2", "8.1"] },
          confirm: { type: "boolean" },
        },
        required: ["version"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const ver = validatePhpVersion(String(args.version || ""))
      guardWrite(getMode(), args.confirm, `install isolated PHP ${ver}`)
      const res = await installStaticPhpVersion(getDevServerPrefix(), ver)
      emit("php", "installed", { version: ver, ok: res.ok })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_db_list",
      description: "List status of all 8 databases (mariadb, postgresql, sqlite, redis, valkey, memcached, mongodb, surreal).",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => ({ databases: await listDatabasesStatus(getDevServerPrefix()) }),
  )

  registerCoreMcpTool(
    {
      name: "stack_db_control",
      description: "Start, stop, or restart any supported database engine.",
      inputSchema: {
        type: "object",
        properties: {
          engine: { type: "string" },
          action: { type: "string", enum: ["start", "stop", "restart", "install"] },
          confirm: { type: "boolean" },
        },
        required: ["engine", "action"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const engine = validateDbEngine(String(args.engine || ""))
      const action = String(args.action || "start")
      guardWrite(getMode(), args.confirm, `${action} database ${engine}`)
      const prefix = getDevServerPrefix()
      if (action === "stop") {
        await stopDatabaseEngine(prefix, engine)
        emit("database", "stopped", { engine })
        return { ok: true, engine, action }
      }
      if (action === "install") {
        const res = await installDatabaseEngine(prefix, engine, (line) => {
          emit("database", "install.progress", { engine, line })
        })
        emit("database", "installed", { engine, ok: res.ok })
        return res
      }
      if (action === "restart") await stopDatabaseEngine(prefix, engine)
      const res = await startDatabaseEngine(prefix, engine)
      emit("database", action, { engine, ok: res.ok })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_db_backup",
      description: "Create a timestamped backup for mariadb, postgresql, sqlite, redis, or valkey.",
      inputSchema: {
        type: "object",
        properties: {
          engine: { type: "string" },
          dbName: { type: "string" },
          sqlitePath: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["engine"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const engine = validateDbEngine(String(args.engine || ""))
      guardWrite(getMode(), args.confirm, `backup database ${engine}`)
      const res = await backupDatabaseEngine(getDevServerPrefix(), engine, {
        dbName: typeof args.dbName === "string" ? args.dbName : undefined,
        sqlitePath: typeof args.sqlitePath === "string" ? args.sqlitePath : undefined,
      })
      emit("database", "backup", { engine, ok: res.ok })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_dbui_control",
      description: "Start or stop a lightweight DB web controller (phpmyadmin, adminer, pgweb, phpredisadmin, mongo-express).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", enum: ["phpmyadmin", "adminer", "pgweb", "phpredisadmin", "mongo-express"] },
          action: { type: "string", enum: ["open", "stop"] },
          confirm: { type: "boolean" },
        },
        required: ["id", "action"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const id = String(args.id || "") as DbUiControllerId
      const action = String(args.action || "open")
      guardWrite(getMode(), args.confirm, `${action} DB UI ${id}`)
      const prefix = getDevServerPrefix()
      if (action === "stop") {
        await stopDbUiController(prefix, id)
        emit("dbui", "stopped", { id })
        return { ok: true, id, action }
      }
      const res = await startDbUiController(prefix, id)
      emit("dbui", "opened", { id, ok: res.ok, url: res.url })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_explorer_query",
      description: "Run a safe loopback query against sqlite, redis, valkey, memcached, or surreal (destructive requires confirm: true).",
      inputSchema: {
        type: "object",
        properties: {
          engine: { type: "string", enum: ["sqlite", "redis", "valkey", "memcached", "surreal", "postgresql", "mongodb"] },
          query: { type: "string" },
          database: { type: "string" },
          args: { type: "array", items: { type: "string" } },
          filePath: { type: "string" },
          allowedRoot: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["engine"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const engine = String(args.engine || "")
      const mode = getMode()
      if (mode === "readonly") throw new Error("Blocked in Read Only mode: cannot execute DB Explorer queries.")
      const prefix = getDevServerPrefix()
      const confirm = args.confirm === true
      if (engine === "redis" || engine === "valkey") {
        const cmdArgs = Array.isArray(args.args) ? args.args.map(String) : String(args.query || "").trim().split(/\s+/).filter(Boolean)
        return runRedisCommand({ port: engine === "valkey" ? 6380 : 6379, args: cmdArgs, confirm })
      }
      if (engine === "memcached") {
        return runMemcachedCommand({ command: String(args.query || "stats"), confirm })
      }
      if (engine === "surreal") {
        return runSurrealQuery({ sql: String(args.query || ""), confirm })
      }
      if (engine === "postgresql") {
        return runPostgresQuery({
          prefix,
          database: typeof args.database === "string" ? args.database : undefined,
          sql: String(args.query || ""),
          confirm,
        })
      }
      if (engine === "mongodb") {
        return runMongoQuery({
          prefix,
          database: typeof args.database === "string" ? args.database : undefined,
          script: String(args.query || ""),
          confirm,
        })
      }
      if (engine === "sqlite") {
        return runSqliteQuery({
          prefix,
          filePath: String(args.filePath || ""),
          allowedRoot: String(args.allowedRoot || ""),
          sql: String(args.query || ""),
          confirm,
        })
      }
      return { ok: false, error: `Unsupported explorer engine: ${engine}` }
    },
  )

  // Register all 3 modular offline component tools (next25.md Phase 3)
  registerCoreMcpTool(
    {
      name: "stack_component_list",
      description: "List modular offline Dev Server components bundled in the APK (schema v3), their disk install status, size, and active dependents.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => listOfflineComponentsViaBridge(getDevServerPrefix()),
  )

  registerCoreMcpTool(
    {
      name: "stack_component_extract",
      description: "Extract a single modular offline component (e.g. nginx, apache2, php-core, mariadb, postgresql, redis, adminer, phpmyadmin, pgweb, playwright-js) from the APK with 0 MB internet.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const id = String(args.id || "").trim().toLowerCase()
      guardWrite(getMode(), args.confirm, `extract offline component '${id}'`)
      emit("components", "extract.start", { id })
      const out = await extractOfflineComponentViaBridge(id)
      emit("components", "extracted", { id, ok: out.ok, extracted: out.extracted ?? [], totalInstalledBytes: out.totalInstalledBytes })
      return out
    },
  )

  registerCoreMcpTool(
    {
      name: "stack_component_remove",
      description: "Safely remove an extracted modular offline component to free disk space. Preserves all DB data directories, user projects, and shared libraries required by other installed components.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const id = String(args.id || "").trim().toLowerCase()
      guardWrite(getMode(), args.confirm, `remove offline component '${id}'`)
      const out = await removeOfflineComponentViaBridge(id)
      emit("components", "removed", { id, ok: out.ok, freedBytes: out.freedBytes, totalInstalledBytes: out.totalInstalledBytes })
      return out
    },
  )

  // Register all 12 Termux-native Playwright MCP tools
  for (const name of PLAYWRIGHT_TOOL_NAMES) {
    registerCoreMcpTool(
      {
        name,
        description: `Termux-native headless Playwright tool: ${name} (lazy Chromium, max 3 tabs, 180s idle auto-close).`,
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string" },
            selector: { type: "string" },
            value: { type: "string" },
            key: { type: "string" },
            js: { type: "string" },
            fullPage: { type: "boolean" },
            confirm: { type: "boolean" },
          },
          additionalProperties: true,
        },
      },
      async (args) => {
        if (name === "playwright_install") {
          emit("playwright", "install.progress", { msg: "Starting Termux Chromium install...", pct: 5 })
        }
        const res = await invokePlaywrightTool(getDevServerPrefix(), name as PlaywrightToolName, args, getMode())
        if (name === "playwright_install" || name === "playwright_close") {
          emit("playwright", name, { ok: Boolean(res.ok) })
        }
        return res
      },
    )
  }
}
