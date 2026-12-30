/**
 * Dedicated Permission-Gated AI Dev Server Tools (`freecode-core` MCP, next21.md Phase 5).
 *
 * Registers all 21 Dev Server tools:
 *   - Read (5):        devserver_status, devserver_list_hosts, devserver_read_logs, devserver_list_databases,
 *                      devserver_tunnel_status
 *   - Write (13):      devserver_install_stack, devserver_start, devserver_stop, devserver_restart,
 *                      devserver_create_host, devserver_update_host, devserver_set_root,
 *                      devserver_set_settings, devserver_generate_ssl, devserver_create_database, devserver_sql_query,
 *                      devserver_tunnel_start, devserver_tunnel_stop
 *   - Destructive (3): devserver_delete_host, devserver_drop_database, devserver_uninstall
 *
 * Permission rules:
 *   - `readonly`: blocks all write & destructive tools (allows all 5 reads).
 *   - `ask`:      requires explicit `confirm: true` on write & destructive tools.
 *   - `full`:     write tools execute directly; destructive tools ALWAYS require `confirm: true`.
 */
import { existsSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { registerCoreMcpTool } from "./freecode-core-mcp"
import {
  controlDevServerService,
  createDevServerDatabase,
  createDevServerHost,
  deleteDevServerHost,
  dropDevServerDatabase,
  generateSelfSignedSsl,
  getDevServerConfigPath,
  getDevServerPrefix,
  getDevServerStatus,
  installDevServerPackages,
  isWebEngine,
  listDevServerDatabases,
  listDevServerTunnels,
  readDevServerLogs,
  runDevServerSql,
  startDevServerTunnel,
  stopDevServerTunnel,
  updateDevServerHost,
  updateDevServerSettings,
  type DevServerBindMode,
  type DevServerEnginePorts,
  type DevServerFramework,
  type DevServerLogService,
  type DevServerMode,
  type DevServerPhpProfile,
  type DevServerServiceTarget,
  type DevServerWebEngine,
} from "./freecode-devserver"

export type DevServerPermissionMode = "readonly" | "ask" | "full"

export const ALL_21_DEVSERVER_TOOL_NAMES = [
  // Read (5)
  "devserver_status",
  "devserver_list_hosts",
  "devserver_read_logs",
  "devserver_list_databases",
  "devserver_tunnel_status",
  // Write (13)
  "devserver_install_stack",
  "devserver_start",
  "devserver_stop",
  "devserver_restart",
  "devserver_create_host",
  "devserver_update_host",
  "devserver_set_root",
  "devserver_set_settings",
  "devserver_generate_ssl",
  "devserver_create_database",
  "devserver_sql_query",
  "devserver_tunnel_start",
  "devserver_tunnel_stop",
  // Destructive (3)
  "devserver_delete_host",
  "devserver_drop_database",
  "devserver_uninstall",
] as const

/** @deprecated Alias kept for backward compatibility with older tests */
export const ALL_18_DEVSERVER_TOOL_NAMES = ALL_21_DEVSERVER_TOOL_NAMES

function checkWritePermission(mode: DevServerPermissionMode, confirm: unknown, actionLabel: string): void {
  if (mode === "readonly") {
    throw new Error(`Blocked in Read Only mode: cannot ${actionLabel}.`)
  }
  if (mode === "ask" && confirm !== true) {
    throw new Error(`Confirmation required in Ask mode: re-call with confirm: true after user approval to ${actionLabel}.`)
  }
}

function checkDestructivePermission(mode: DevServerPermissionMode, confirm: unknown, actionLabel: string): void {
  if (mode === "readonly") {
    throw new Error(`Blocked in Read Only mode: cannot ${actionLabel}.`)
  }
  if (confirm !== true) {
    throw new Error(`Explicit confirm: true is ALWAYS required (even in Full mode) to ${actionLabel}.`)
  }
}

function jsonText<T>(payload: T): T {
  return payload
}

function safeTarget(raw: unknown): DevServerServiceTarget {
  const s = String(raw || "all").trim()
  if (s === "apache" || s === "nginx" || s === "lighttpd" || s === "php-fpm" || s === "mariadb" || s === "lite") {
    return s
  }
  return "all"
}

export interface RegisterDevServerMcpOptions {
  getPermissionMode: () => DevServerPermissionMode
}

export function registerDevServerMcpTools(opts: RegisterDevServerMcpOptions): void {
  const getMode = () => opts.getPermissionMode()

  // ---------------- READ TOOLS (4) ----------------

  registerCoreMcpTool(
    {
      name: "devserver_status",
      description:
        "Inspect live FREE-CODE Dev Server status (Apache2, Nginx, Lighttpd, Lite php -S, PHP-FPM, MariaDB, versions, PIDs, preferred/active ports, auto-fallback hints, SSL expiry, edition pack, hosts & DB UI URLs).",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => jsonText(await getDevServerStatus()),
  )

  registerCoreMcpTool(
    {
      name: "devserver_list_hosts",
      description: "List all configured Dev Server virtual hosts with effective document roots (auto-Laravel public/) and URLs.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => {
      const status = await getDevServerStatus()
      return jsonText({ hosts: status.effectiveHosts })
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_read_logs",
      description: "Read tail lines from Apache, Nginx, Lighttpd, Lite, PHP-FPM, MariaDB, Cloudflare tunnel, or per-host error logs (strict allowlist).",
      inputSchema: {
        type: "object",
        properties: {
          service: { type: "string", enum: ["apache", "nginx", "lighttpd", "lite", "php-fpm", "mariadb", "cloudflared", "host"] },
          host: { type: "string", description: "Required when service is 'host'" },
          lines: { type: "number", description: "Max tail lines (10-500, default 120)" },
        },
        required: ["service"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const service = String(args.service || "apache") as DevServerLogService
      const host = typeof args.host === "string" ? args.host : undefined
      const lines = typeof args.lines === "number" ? args.lines : 120
      return jsonText(readDevServerLogs(service, { host, lines }))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_list_databases",
      description: "List MariaDB databases over the local Unix socket.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => jsonText(await listDevServerDatabases()),
  )

  // ---------------- CONTROL / WRITE TOOLS (11) ----------------

  registerCoreMcpTool(
    {
      name: "devserver_install_stack",
      description: "Install or update allowlisted Dev Server packages (apache2, nginx, lighttpd, php, php-fpm, php-gd, mariadb, composer, openssl-tool, adminer, phpmyadmin, cloudflared).",
      inputSchema: {
        type: "object",
        properties: {
          packages: { type: "array", items: { type: "string" } },
          confirm: { type: "boolean" },
        },
        required: ["packages"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const pkgs = Array.isArray(args.packages) ? args.packages.map(String) : []
      checkWritePermission(getMode(), args.confirm, `install Dev Server packages (${pkgs.join(", ")})`)
      return jsonText(await installDevServerPackages(pkgs))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_start",
      description: "Start Dev Server services in parallel (all, apache, nginx, lighttpd, php-fpm, mariadb, or lite). Automatically picks a free port when autoPort is enabled. Optionally enable SSL.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string", enum: ["all", "apache", "nginx", "lighttpd", "php-fpm", "mariadb", "lite"] },
          ssl: { type: "boolean" },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const target = safeTarget(args.target)
      checkWritePermission(getMode(), args.confirm, `start Dev Server (${target})`)
      const action = args.ssl === true ? "start-ssl" : "start"
      return jsonText(await controlDevServerService(action, target))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_stop",
      description: "Stop Dev Server services cleanly (SIGTERM -> wait -> SIGKILL fallback).",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string", enum: ["all", "apache", "nginx", "lighttpd", "php-fpm", "mariadb", "lite"] },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const target = safeTarget(args.target)
      checkWritePermission(getMode(), args.confirm, `stop Dev Server (${target})`)
      return jsonText(await controlDevServerService("stop", target))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_restart",
      description: "Restart Dev Server services cleanly and regenerate configs from devserver.json.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string", enum: ["all", "apache", "nginx", "lighttpd", "php-fpm", "mariadb", "lite"] },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const target = safeTarget(args.target)
      checkWritePermission(getMode(), args.confirm, `restart Dev Server (${target})`)
      return jsonText(await controlDevServerService("restart", target))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_create_host",
      description: "Create a virtual host assigned to apache, nginx, lighttpd, or lite (auto-detects Laravel public/ when framework='auto') and reload that engine.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          engine: { type: "string", enum: ["apache", "nginx", "lighttpd", "lite"] },
          port: { type: "number" },
          sslPort: { type: "number" },
          root: { type: "string" },
          ssl: { type: "boolean" },
          framework: { type: "string", enum: ["auto", "laravel", "php"] },
          confirm: { type: "boolean" },
        },
        required: ["name", "root"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const name = String(args.name || "")
      checkWritePermission(getMode(), args.confirm, `create virtual host "${name}"`)
      const created = createDevServerHost({
        name,
        engine: isWebEngine(args.engine) ? (args.engine as DevServerWebEngine) : undefined,
        port: args.port !== undefined ? Number(args.port) : undefined,
        sslPort: args.sslPort !== undefined ? Number(args.sslPort) : undefined,
        root: String(args.root || ""),
        ssl: Boolean(args.ssl),
        framework: (args.framework === "laravel" || args.framework === "php" ? args.framework : "auto") as DevServerFramework,
      })
      const createdHost = created.hosts[created.hosts.length - 1]
      const reloadTarget = (createdHost?.engine && createdHost.engine !== "lite" ? createdHost.engine : "apache") as DevServerServiceTarget
      await controlDevServerService("reload", reloadTarget).catch(() => {})
      return jsonText(await getDevServerStatus())
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_update_host",
      description: "Update engine, port, SSL port, document root, SSL flag, or framework for an existing virtual host.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          engine: { type: "string", enum: ["apache", "nginx", "lighttpd", "lite"] },
          port: { type: "number" },
          sslPort: { type: "number" },
          root: { type: "string" },
          ssl: { type: "boolean" },
          framework: { type: "string", enum: ["auto", "laravel", "php"] },
          confirm: { type: "boolean" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const name = String(args.name || "")
      checkWritePermission(getMode(), args.confirm, `update virtual host "${name}"`)
      updateDevServerHost(name, {
        engine: isWebEngine(args.engine) ? (args.engine as DevServerWebEngine) : undefined,
        port: args.port !== undefined ? Number(args.port) : undefined,
        sslPort: args.sslPort !== undefined ? Number(args.sslPort) : undefined,
        root: typeof args.root === "string" ? args.root : undefined,
        ssl: typeof args.ssl === "boolean" ? args.ssl : undefined,
        framework:
          args.framework === "laravel" || args.framework === "php" || args.framework === "auto"
            ? (args.framework as DevServerFramework)
            : undefined,
      })
      await controlDevServerService("reload", "all").catch(() => {})
      return jsonText(await getDevServerStatus())
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_set_root",
      description: "Change the default Dev Server document root and reload Apache.",
      inputSchema: {
        type: "object",
        properties: {
          root: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["root"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const root = String(args.root || "")
      checkWritePermission(getMode(), args.confirm, `set default document root to "${root}"`)
      updateDevServerSettings({ defaultRoot: root })
      await controlDevServerService("reload", "apache").catch(() => {})
      return jsonText(await getDevServerStatus())
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_set_settings",
      description: "Update Dev Server defaultEngine ('apache'|'nginx'|'lighttpd'|'lite'), autoPort, enginePorts, mode, bindMode ('localhost'|'lan'), phpProfile ('laravel-dev'|'hardened'), sslAutoRenew, or rotateBlowfishSecret.",
      inputSchema: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["lamp", "lite"] },
          defaultEngine: { type: "string", enum: ["apache", "nginx", "lighttpd", "lite"] },
          autoPort: { type: "boolean" },
          enginePorts: { type: "object" },
          bindMode: { type: "string", enum: ["localhost", "lan"] },
          phpProfile: { type: "string", enum: ["laravel-dev", "hardened"] },
          sslAutoRenew: { type: "boolean" },
          autoOpenBrowser: { type: "boolean" },
          rotateBlowfishSecret: { type: "boolean" },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      checkWritePermission(getMode(), args.confirm, "update Dev Server settings")
      updateDevServerSettings({
        mode: args.mode === "lite" || args.mode === "lamp" ? (args.mode as DevServerMode) : undefined,
        defaultEngine: isWebEngine(args.defaultEngine) ? (args.defaultEngine as DevServerWebEngine) : undefined,
        autoPort: typeof args.autoPort === "boolean" ? args.autoPort : undefined,
        enginePorts:
          args.enginePorts && typeof args.enginePorts === "object"
            ? (args.enginePorts as Partial<DevServerEnginePorts>)
            : undefined,
        bindMode:
          args.bindMode === "lan" || args.bindMode === "localhost"
            ? (args.bindMode as DevServerBindMode)
            : undefined,
        phpProfile:
          args.phpProfile === "hardened" || args.phpProfile === "laravel-dev"
            ? (args.phpProfile as DevServerPhpProfile)
            : undefined,
        sslAutoRenew: typeof args.sslAutoRenew === "boolean" ? args.sslAutoRenew : undefined,
        autoOpenBrowser: typeof args.autoOpenBrowser === "boolean" ? args.autoOpenBrowser : undefined,
        rotateBlowfishSecret: Boolean(args.rotateBlowfishSecret),
      })
      await controlDevServerService("reload", "all").catch(() => {})
      return jsonText(await getDevServerStatus())
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_generate_ssl",
      description: "Generate or renew a self-signed TLS 1.2/1.3 localhost certificate.",
      inputSchema: {
        type: "object",
        properties: { confirm: { type: "boolean" } },
        additionalProperties: false,
      },
    },
    async (args) => {
      checkWritePermission(getMode(), args.confirm, "generate/renew Dev Server SSL certificate")
      const res = await generateSelfSignedSsl()
      if (res.ok) await controlDevServerService("reload", "all").catch(() => {})
      return jsonText(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_create_database",
      description: "Create a UTF8MB4 MariaDB database via the local Unix socket.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const name = String(args.name || "")
      checkWritePermission(getMode(), args.confirm, `create database "${name}"`)
      return jsonText(await createDevServerDatabase(name))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_sql_query",
      description: "Execute a SQL query against local MariaDB via Unix socket (bounded output).",
      inputSchema: {
        type: "object",
        properties: {
          sql: { type: "string" },
          database: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["sql"],
        additionalProperties: false,
      },
    },
    async (args) => {
      checkWritePermission(getMode(), args.confirm, "execute SQL query on MariaDB")
      return jsonText(
        await runDevServerSql(
          String(args.sql || ""),
          typeof args.database === "string" ? args.database : undefined,
        ),
      )
    },
  )

  // ---------------- DESTRUCTIVE TOOLS (3 — ALWAYS REQUIRE confirm: true) ----------------

  registerCoreMcpTool(
    {
      name: "devserver_delete_host",
      description: "Delete a custom virtual host (cannot delete 'default'). ALWAYS requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["name", "confirm"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const name = String(args.name || "")
      checkDestructivePermission(getMode(), args.confirm, `delete virtual host "${name}"`)
      deleteDevServerHost(name)
      await controlDevServerService("reload", "apache").catch(() => {})
      return jsonText(await getDevServerStatus())
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_drop_database",
      description: "Drop a MariaDB database (protects system schemas). ALWAYS requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          confirm: { type: "boolean" },
        },
        required: ["name", "confirm"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const name = String(args.name || "")
      checkDestructivePermission(getMode(), args.confirm, `drop database "${name}"`)
      return jsonText(await dropDevServerDatabase(name))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_tunnel_status",
      description: "Inspect cloudflared installation status and all live trycloudflare.com public HTTPS tunnels.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => {
      const status = await getDevServerStatus()
      return jsonText({ cloudflared: status.cloudflared, tunnels: listDevServerTunnels() })
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_tunnel_start",
      description: "Start a free trycloudflare.com public HTTPS quick tunnel for a local Dev Server engine or virtual host (requires on-demand cloudflared ~6.5 MB).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Engine ('apache'|'nginx'|'lighttpd'|'lite') or host slug" },
          port: { type: "number", description: "Optional explicit local port (1024-65535)" },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const id = typeof args.id === "string" && args.id.trim() ? args.id.trim() : undefined
      const port = args.port !== undefined ? Number(args.port) : undefined
      checkWritePermission(getMode(), args.confirm, `start public trycloudflare.com tunnel (${id || "default"})`)
      return jsonText(await startDevServerTunnel({ id, port }))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_tunnel_stop",
      description: "Stop one or all active trycloudflare.com public tunnels.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Tunnel id or 'all' (default 'all')" },
          confirm: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    async (args) => {
      const id = typeof args.id === "string" && args.id.trim() ? args.id.trim() : "all"
      checkWritePermission(getMode(), args.confirm, `stop public trycloudflare.com tunnel (${id})`)
      return jsonText(await stopDevServerTunnel(id))
    },
  )

  registerCoreMcpTool(
    {
      name: "devserver_uninstall",
      description: "Stop all Dev Server services and remove managed config state (never deletes project files or DB data). ALWAYS requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: { confirm: { type: "boolean" } },
        required: ["confirm"],
        additionalProperties: false,
      },
    },
    async (args) => {
      checkDestructivePermission(getMode(), args.confirm, "stop and reset Dev Server managed configuration")
      await controlDevServerService("stop", "all")
      const prefix = getDevServerPrefix()
      const cfgPath = getDevServerConfigPath()
      const vhostsPath = join(prefix, "etc", "apache2", "conf.d", "dds-vhosts.conf")
      const removed: string[] = []
      for (const f of [cfgPath, vhostsPath]) {
        if (existsSync(f)) {
          unlinkSync(f)
          removed.push(f)
        }
      }
      return jsonText({ ok: true, removed, note: "Project folders and MariaDB datadir were preserved." })
    },
  )
}
