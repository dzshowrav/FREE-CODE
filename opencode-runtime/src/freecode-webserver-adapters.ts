/**
 * FREE-CODE Pluggable Web Server Adapters (`next24.md` Phase 2)
 *
 * Unified config generators + native syntax validators + atomic safe-swap for:
 * - `apache2` (dynamic MPM, proxy_fcgi, proxy_wstunnel, conditional SSL)
 * - `nginx` (all temp/pid paths under `$PREFIX/var`, WebSocket proxy, conditional SSL)
 * - `lighttpd` (lowest RAM, FastCGI + Proxy + conditional SSL)
 * - `caddy` (`auto_https off` on loopback, explicit TLS cert/key, zero Let's Encrypt hang)
 *
 * Hard guarantee: ZERO hardcoded `/data/data/com.termux/files/usr` paths!
 */
import { execFile, spawn } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import {
  resolveSiteDocRoot,
  type StackConfigV2,
  type StackSiteConfig,
  type WebServerEngine,
} from "./freecode-stack-config"

export interface WebServerConfigFile {
  targetPath: string
  content: string
  mode?: number
}

export interface WebServerValidationResult {
  ok: boolean
  validator: string
  output: string
}

export function getPhpFpmSocketPath(prefix: string, phpVersion: string): string {
  const p = resolve(prefix)
  // Keep default 8.5 socket compatible with existing freecode-devserver.ts
  if (phpVersion === "8.5" || !phpVersion) {
    return join(p, "var", "run", "php-fpm.sock")
  }
  return join(p, "var", "run", `php-fpm-${phpVersion}.sock`)
}

function getBindHost(cfg: StackConfigV2): string {
  return cfg.bindMode === "lan" ? "0.0.0.0" : "127.0.0.1"
}

function getSslFiles(prefix: string): { certPath: string; keyPath: string; exists: boolean } {
  const p = resolve(prefix)
  const certPath = join(p, "etc", "apache2", "server.crt")
  const keyPath = join(p, "etc", "apache2", "server.key")
  return { certPath, keyPath, exists: existsSync(certPath) && existsSync(keyPath) }
}

function escQuoted(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/"/g, '\\"')
}

function detectApacheMpm(prefix: string): { moduleName: string; fileName: string } {
  const modDir = join(resolve(prefix), "libexec", "apache2")
  if (existsSync(join(modDir, "mod_mpm_prefork.so"))) {
    return { moduleName: "mpm_prefork_module", fileName: "mod_mpm_prefork.so" }
  }
  if (existsSync(join(modDir, "mod_mpm_worker.so"))) {
    return { moduleName: "mpm_worker_module", fileName: "mod_mpm_worker.so" }
  }
  if (existsSync(join(modDir, "mod_mpm_event.so"))) {
    return { moduleName: "mpm_event_module", fileName: "mod_mpm_event.so" }
  }
  return { moduleName: "mpm_prefork_module", fileName: "mod_mpm_prefork.so" }
}

function upstreamToWsUrl(upstreamUrl: string): string {
  if (upstreamUrl.startsWith("https://")) return "wss://" + upstreamUrl.slice("https://".length)
  if (upstreamUrl.startsWith("http://")) return "ws://" + upstreamUrl.slice("http://".length)
  return upstreamUrl
}

function siteUpstream(site: StackSiteConfig): string {
  return (site.upstreamUrl || "http://127.0.0.1:3000").replace(/\/+$/, "")
}

// ================= APACHE2 ADAPTER =================

export function generateApacheV2Configs(prefix: string, cfg: StackConfigV2): WebServerConfigFile[] {
  const p = resolve(prefix)
  const bindHost = getBindHost(cfg)
  const ssl = getSslFiles(p)
  const mpm = detectApacheMpm(p)
  const listenPorts = new Set<number>([cfg.defaultPort])
  for (const s of cfg.sites) {
    listenPorts.add(s.port)
    if (s.ssl && ssl.exists) listenPorts.add(s.sslPort)
  }
  const hasProxy = cfg.sites.some((s) => s.kind === "proxy")
  const listenLines = Array.from(listenPorts).sort((a, b) => a - b).map((pt) => `Listen ${bindHost}:${pt}`).join("\n")

  const defaultSite = cfg.sites.find((s) => s.name === "default") ?? cfg.sites[0]
  const { docRoot: defaultDoc } = resolveSiteDocRoot(defaultSite)
  const dbuiRoot = join(p, "share", "freecode-devserver", "dbui")
  const adminerDir = join(dbuiRoot, "adminer")
  const pmaDir = join(dbuiRoot, "phpmyadmin")
  const praDir = join(dbuiRoot, "phpredisadmin")

  const httpdConf = [
    "# Managed by FREE-CODE Stack Engine v2 (Apache2)",
    `ServerRoot "${escQuoted(p)}"`,
    `ServerName localhost:${cfg.defaultPort}`,
    `PidFile "${escQuoted(join(p, "var", "run", "apache2.pid"))}"`,
    "",
    listenLines,
    "",
    `LoadModule ${mpm.moduleName} libexec/apache2/${mpm.fileName}`,
    "LoadModule authn_core_module libexec/apache2/mod_authn_core.so",
    "LoadModule authz_core_module libexec/apache2/mod_authz_core.so",
    "LoadModule authz_host_module libexec/apache2/mod_authz_host.so",
    "LoadModule dir_module libexec/apache2/mod_dir.so",
    "LoadModule mime_module libexec/apache2/mod_mime.so",
    "LoadModule log_config_module libexec/apache2/mod_log_config.so",
    "LoadModule unixd_module libexec/apache2/mod_unixd.so",
    "LoadModule alias_module libexec/apache2/mod_alias.so",
    "LoadModule headers_module libexec/apache2/mod_headers.so",
    "LoadModule env_module libexec/apache2/mod_env.so",
    "LoadModule setenvif_module libexec/apache2/mod_setenvif.so",
    "LoadModule rewrite_module libexec/apache2/mod_rewrite.so",
    "LoadModule proxy_module libexec/apache2/mod_proxy.so",
    "LoadModule proxy_fcgi_module libexec/apache2/mod_proxy_fcgi.so",
    ...(hasProxy
      ? [
          "LoadModule proxy_http_module libexec/apache2/mod_proxy_http.so",
          "LoadModule proxy_wstunnel_module libexec/apache2/mod_proxy_wstunnel.so",
        ]
      : []),
    "LoadModule socache_shmcb_module libexec/apache2/mod_socache_shmcb.so",
    "LoadModule ssl_module libexec/apache2/mod_ssl.so",
    "",
    `DocumentRoot "${escQuoted(defaultDoc)}"`,
    `<Directory "${escQuoted(defaultDoc)}">`,
    "    Options Indexes FollowSymLinks",
    "    AllowOverride All",
    "    Require all granted",
    "</Directory>",
    "",
    "DirectoryIndex index.php index.html index.htm",
    `TypesConfig "${escQuoted(join(p, "etc", "apache2", "mime.types"))}"`,
    `ErrorLog "${escQuoted(join(p, "var", "log", "apache2", "error.log"))}"`,
    "LogLevel warn",
    `CustomLog "${escQuoted(join(p, "var", "log", "apache2", "access.log"))}" combined`,
    "",
    "IncludeOptional etc/apache2/conf.d/*.conf",
    "",
  ].join("\n")

  const sslConf =
    cfg.sites.some((s) => s.ssl) && ssl.exists
      ? [
          "# Managed by FREE-CODE Stack Engine v2 — TLS 1.2/1.3",
          "SSLProtocol -all +TLSv1.2 +TLSv1.3",
          "SSLHonorCipherOrder on",
          `SSLCertificateFile "${escQuoted(ssl.certPath)}"`,
          `SSLCertificateKeyFile "${escQuoted(ssl.keyPath)}"`,
          `SSLSessionCache "shmcb:${escQuoted(join(p, "var", "run", "ssl_scache"))}(512000)"`,
          "",
        ].join("\n")
      : "# SSL disabled until server.crt and server.key are generated and a site enables ssl\n"

  const dbAliases = [
    `    Alias /adminer "${escQuoted(adminerDir)}"`,
    `    Alias /db/adminer "${escQuoted(adminerDir)}"`,
    `    Alias /phpmyadmin "${escQuoted(pmaDir)}"`,
    `    Alias /db/phpmyadmin "${escQuoted(pmaDir)}"`,
    `    Alias /db/redis "${escQuoted(praDir)}"`,
    `    <Directory "${escQuoted(dbuiRoot)}">`,
    "        AllowOverride All",
    "        Require all granted",
    "    </Directory>",
    `    ProxyPass /db/pgweb/ http://127.0.0.1:8088/`,
    `    ProxyPassReverse /db/pgweb/ http://127.0.0.1:8088/`,
    `    ProxyPass /db/mongo/ http://127.0.0.1:8089/`,
    `    ProxyPassReverse /db/mongo/ http://127.0.0.1:8089/`,
  ].join("\n")

  const blocks: string[] = ["# Managed by FREE-CODE Stack Engine v2 — Sites"]
  for (const s of cfg.sites) {
    const emitBlock = (port: number, isSsl: boolean) => {
      const fpmSock = escQuoted(getPhpFpmSocketPath(p, s.phpVersion))
      const errLog = escQuoted(join(p, "var", "log", "apache2", `${s.name}-error.log`))
      const accLog = escQuoted(join(p, "var", "log", "apache2", `${s.name}-access.log`))
      const sslLines = isSsl
        ? [
            "    SSLEngine on",
            `    SSLCertificateFile "${escQuoted(ssl.certPath)}"`,
            `    SSLCertificateKeyFile "${escQuoted(ssl.keyPath)}"`,
          ]
        : []
      if (s.kind === "proxy") {
        const up = siteUpstream(s)
        const ws = upstreamToWsUrl(up)
        blocks.push(
          [
            `<VirtualHost *:${port}>`,
            `    ServerName ${s.name}.localhost`,
            ...sslLines,
            "    ProxyPreserveHost On",
            '    RewriteEngine On',
            '    RewriteCond %{HTTP:Upgrade} =websocket [NC]',
            `    RewriteRule /(.*) ${ws}/$1 [P,L]`,
            `    ProxyPass / ${up}/`,
            `    ProxyPassReverse / ${up}/`,
            `    ErrorLog "${errLog}"`,
            `    CustomLog "${accLog}" combined`,
            "</VirtualHost>",
            "",
          ].join("\n"),
        )
        return
      }
      const { docRoot } = resolveSiteDocRoot(s)
      blocks.push(
        [
          `<VirtualHost *:${port}>`,
          `    ServerName ${s.name}.localhost`,
          `    DocumentRoot "${escQuoted(docRoot)}"`,
          ...sslLines,
          `    <Directory "${escQuoted(docRoot)}">`,
          "        Options Indexes FollowSymLinks",
          "        AllowOverride All",
          "        Require all granted",
          "    </Directory>",
          ...(s.kind === "php"
            ? [
                "    <FilesMatch \\.php$>",
                `        SetHandler "proxy:unix:${fpmSock}|fcgi://localhost/"`,
                "    </FilesMatch>",
              ]
            : []),
          dbAliases,
          `    ErrorLog "${errLog}"`,
          `    CustomLog "${accLog}" combined`,
          "</VirtualHost>",
          "",
        ].join("\n"),
      )
    }
    emitBlock(s.port, false)
    if (s.ssl && ssl.exists) emitBlock(s.sslPort, true)
  }

  return [
    { targetPath: join(p, "etc", "apache2", "httpd.conf"), content: httpdConf, mode: 0o644 },
    { targetPath: join(p, "etc", "apache2", "conf.d", "freecode-ssl.conf"), content: sslConf, mode: 0o644 },
    { targetPath: join(p, "etc", "apache2", "conf.d", "dds-vhosts.conf"), content: blocks.join("\n"), mode: 0o644 },
  ]
}

// ================= NGINX ADAPTER =================

export function generateNginxV2Configs(prefix: string, cfg: StackConfigV2): WebServerConfigFile[] {
  const p = resolve(prefix)
  const bindHost = getBindHost(cfg)
  const ssl = getSslFiles(p)
  const tmpRoot = join(p, "var", "tmp", "nginx")
  const dbuiRoot = join(p, "share", "freecode-devserver", "dbui")

  const serverBlocks: string[] = []
  for (const s of cfg.sites) {
    const fpmSock = getPhpFpmSocketPath(p, s.phpVersion)
    const { docRoot } = resolveSiteDocRoot(s)
    const listenLines = [`    listen ${bindHost}:${s.port};`]
    const sslLines: string[] = []
    if (s.ssl && ssl.exists) {
      listenLines.push(`    listen ${bindHost}:${s.sslPort} ssl;`)
      sslLines.push(
        `    ssl_certificate "${escQuoted(ssl.certPath)}";`,
        `    ssl_certificate_key "${escQuoted(ssl.keyPath)}";`,
        "    ssl_protocols TLSv1.2 TLSv1.3;",
      )
    }
    const dbLocations = [
      `    location /db/adminer/ { alias "${escQuoted(join(dbuiRoot, "adminer"))}/"; index index.php; }`,
      `    location /db/phpmyadmin/ { alias "${escQuoted(join(dbuiRoot, "phpmyadmin"))}/"; index index.php; }`,
      `    location /db/redis/ { alias "${escQuoted(join(dbuiRoot, "phpredisadmin"))}/"; index index.php; }`,
      "    location /db/pgweb/ { proxy_pass http://127.0.0.1:8088/; proxy_set_header Host $host; }",
      "    location /db/mongo/ { proxy_pass http://127.0.0.1:8089/; proxy_set_header Host $host; }",
    ]
    if (s.kind === "proxy") {
      const up = siteUpstream(s)
      serverBlocks.push(
        [
          "server {",
          ...listenLines,
          `    server_name ${s.name}.localhost localhost;`,
          ...sslLines,
          "    location / {",
          `        proxy_pass ${up};`,
          "        proxy_http_version 1.1;",
          "        proxy_set_header Upgrade $http_upgrade;",
          '        proxy_set_header Connection "upgrade";',
          "        proxy_set_header Host $host;",
          "        proxy_set_header X-Real-IP $remote_addr;",
          "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
          "        proxy_set_header X-Forwarded-Proto $scheme;",
          "    }",
          ...dbLocations,
          "}",
          "",
        ].join("\n"),
      )
    } else if (s.kind === "static") {
      serverBlocks.push(
        [
          "server {",
          ...listenLines,
          `    server_name ${s.name}.localhost localhost;`,
          ...sslLines,
          `    root "${escQuoted(docRoot)}";`,
          "    index index.html index.htm;",
          "    location / { try_files $uri $uri/ /index.html; }",
          ...dbLocations,
          "}",
          "",
        ].join("\n"),
      )
    } else {
      serverBlocks.push(
        [
          "server {",
          ...listenLines,
          `    server_name ${s.name}.localhost localhost;`,
          ...sslLines,
          `    root "${escQuoted(docRoot)}";`,
          "    index index.php index.html index.htm;",
          "    location / { try_files $uri $uri/ /index.php?$query_string; }",
          "    location ~ \\.php$ {",
          `        fastcgi_pass unix:${fpmSock};`,
          "        fastcgi_index index.php;",
          "        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;",
          `        include "${escQuoted(join(p, "etc", "nginx", "fastcgi_params"))}";`,
          "    }",
          ...dbLocations,
          "}",
          "",
        ].join("\n"),
      )
    }
  }

  const conf = [
    "# Managed by FREE-CODE Stack Engine v2 (Nginx — Termux-safe temp paths)",
    "worker_processes 1;",
    `pid "${escQuoted(join(p, "var", "run", "nginx.pid"))}";`,
    `error_log "${escQuoted(join(p, "var", "log", "nginx", "error.log"))}";`,
    "",
    "events { worker_connections 256; }",
    "",
    "http {",
    `    include "${escQuoted(join(p, "etc", "nginx", "mime.types"))}";`,
    "    default_type application/octet-stream;",
    `    access_log "${escQuoted(join(p, "var", "log", "nginx", "access.log"))}";`,
    `    client_body_temp_path "${escQuoted(join(tmpRoot, "body"))}";`,
    `    proxy_temp_path "${escQuoted(join(tmpRoot, "proxy"))}";`,
    `    fastcgi_temp_path "${escQuoted(join(tmpRoot, "fastcgi"))}";`,
    `    uwsgi_temp_path "${escQuoted(join(tmpRoot, "uwsgi"))}";`,
    `    scgi_temp_path "${escQuoted(join(tmpRoot, "scgi"))}";`,
    "    sendfile on;",
    "    keepalive_timeout 30;",
    "    client_max_body_size 64m;",
    "",
    ...serverBlocks,
    "}",
    "",
  ].join("\n")

  return [{ targetPath: join(p, "etc", "nginx", "freecode.conf"), content: conf, mode: 0o644 }]
}

// ================= LIGHTTPD ADAPTER =================

export function generateLighttpdV2Configs(prefix: string, cfg: StackConfigV2): WebServerConfigFile[] {
  const p = resolve(prefix)
  const bindHost = getBindHost(cfg)
  const ssl = getSslFiles(p)
  const defaultSite = cfg.sites.find((s) => s.name === "default") ?? cfg.sites[0]
  const { docRoot } = resolveSiteDocRoot(defaultSite)
  const fpmSock = getPhpFpmSocketPath(p, defaultSite.phpVersion)
  const hasSsl = cfg.sites.some((s) => s.ssl) && ssl.exists

  const lines = [
    "# Managed by FREE-CODE Stack Engine v2 (Lighttpd)",
    `server.document-root = "${escQuoted(docRoot)}"`,
    `server.bind = "${bindHost}"`,
    `server.port = ${cfg.defaultPort}`,
    `server.pid-file = "${escQuoted(join(p, "var", "run", "lighttpd.pid"))}"`,
    `server.errorlog = "${escQuoted(join(p, "var", "log", "lighttpd", "error.log"))}"`,
    `server.upload-dirs = ( "${escQuoted(join(p, "var", "tmp", "lighttpd"))}" )`,
    'index-file.names = ( "index.php", "index.html", "index.htm" )',
    'server.modules = ( "mod_access", "mod_alias", "mod_fastcgi", "mod_proxy", "mod_rewrite"' +
      (hasSsl ? ', "mod_openssl"' : "") +
      " )",
    "",
    `alias.url += ( "/db/adminer/" => "${escQuoted(join(p, "share", "freecode-devserver", "dbui", "adminer"))}/" )`,
    `alias.url += ( "/db/phpmyadmin/" => "${escQuoted(join(p, "share", "freecode-devserver", "dbui", "phpmyadmin"))}/" )`,
    `alias.url += ( "/db/redis/" => "${escQuoted(join(p, "share", "freecode-devserver", "dbui", "phpredisadmin"))}/" )`,
    "",
    "fastcgi.server = ( \".php\" => ((",
    `    "socket" => "${escQuoted(fpmSock)}",`,
    '    "broken-scriptfilename" => "enable"',
    ")))",
    "",
  ]

  for (const s of cfg.sites) {
    if (s.kind === "proxy") {
      const parsed = new URL(siteUpstream(s))
      lines.push(
        `$SERVER["socket"] == "${bindHost}:${s.port}" {`,
        `    proxy.server = ( "" => (( "host" => "${parsed.hostname}", "port" => ${parsed.port || 80} )) )`,
        "}",
        "",
      )
    } else if (s.port !== cfg.defaultPort) {
      const { docRoot: sd } = resolveSiteDocRoot(s)
      lines.push(
        `$SERVER["socket"] == "${bindHost}:${s.port}" {`,
        `    server.document-root = "${escQuoted(sd)}"`,
        "}",
        "",
      )
    }
  }

  if (hasSsl) {
    lines.push(
      `$SERVER["socket"] == "${bindHost}:${cfg.defaultSslPort}" {`,
      "    ssl.engine = \"enable\"",
      `    ssl.pemfile = "${escQuoted(ssl.certPath)}"`,
      `    ssl.privkey = "${escQuoted(ssl.keyPath)}"`,
      "}",
      "",
    )
  }

  return [{ targetPath: join(p, "etc", "lighttpd", "freecode.conf"), content: lines.join("\n"), mode: 0o644 }]
}

// ================= CADDY ADAPTER =================

export function generateCaddyV2Configs(prefix: string, cfg: StackConfigV2): WebServerConfigFile[] {
  const p = resolve(prefix)
  const bindHost = getBindHost(cfg)
  const ssl = getSslFiles(p)
  const dbuiRoot = join(p, "share", "freecode-devserver", "dbui")

  const blocks: string[] = [
    "# Managed by FREE-CODE Stack Engine v2 (Caddy — auto_https off on loopback)",
    "{",
    "    auto_https off",
    "    admin off",
    `    persist_config off`,
    "}",
    "",
  ]

  for (const s of cfg.sites) {
    const fpmSock = getPhpFpmSocketPath(p, s.phpVersion)
    const { docRoot } = resolveSiteDocRoot(s)
    const emitCaddySite = (port: number, isSsl: boolean) => {
      const scheme = isSsl ? "https" : "http"
      blocks.push(`${scheme}://localhost:${port} {`)
      blocks.push(`    bind ${bindHost}`)
      if (isSsl) {
        blocks.push(`    tls "${escQuoted(ssl.certPath)}" "${escQuoted(ssl.keyPath)}"`)
      }
      blocks.push(`    handle_path /db/pgweb/* { reverse_proxy 127.0.0.1:8088 }`)
      blocks.push(`    handle_path /db/mongo/* { reverse_proxy 127.0.0.1:8089 }`)
      if (s.kind === "proxy") {
        blocks.push(`    reverse_proxy ${siteUpstream(s)}`)
      } else if (s.kind === "static") {
        blocks.push(`    root * "${escQuoted(docRoot)}"`)
        blocks.push("    try_files {path} /index.html")
        blocks.push("    file_server")
      } else {
        blocks.push(`    handle_path /db/adminer/* { root * "${escQuoted(join(dbuiRoot, "adminer"))}" ; php_fastcgi unix/${fpmSock} ; file_server }`)
        blocks.push(`    handle_path /db/phpmyadmin/* { root * "${escQuoted(join(dbuiRoot, "phpmyadmin"))}" ; php_fastcgi unix/${fpmSock} ; file_server }`)
        blocks.push(`    handle_path /db/redis/* { root * "${escQuoted(join(dbuiRoot, "phpredisadmin"))}" ; php_fastcgi unix/${fpmSock} ; file_server }`)
        blocks.push(`    root * "${escQuoted(docRoot)}"`)
        blocks.push(`    php_fastcgi unix/${fpmSock}`)
        blocks.push("    file_server")
      }
      blocks.push("}", "")
    }
    emitCaddySite(s.port, false)
    if (s.ssl && ssl.exists) emitCaddySite(s.sslPort, true)
  }

  return [{ targetPath: join(p, "etc", "caddy", "Caddyfile"), content: blocks.join("\n"), mode: 0o644 }]
}

export function generateWebServerConfigs(
  engine: WebServerEngine,
  prefix: string,
  cfg: StackConfigV2,
): WebServerConfigFile[] {
  if (engine === "nginx") return generateNginxV2Configs(prefix, cfg)
  if (engine === "lighttpd") return generateLighttpdV2Configs(prefix, cfg)
  if (engine === "caddy") return generateCaddyV2Configs(prefix, cfg)
  return generateApacheV2Configs(prefix, cfg)
}

export function getWebServerBinary(prefix: string, engine: WebServerEngine): string | null {
  const p = resolve(prefix)
  const rel =
    engine === "apache2"
      ? ["bin/httpd"]
      : engine === "nginx"
        ? ["bin/nginx"]
        : engine === "lighttpd"
          ? ["bin/lighttpd"]
          : ["bin/caddy"]
  for (const r of rel) {
    const full = join(p, r)
    if (existsSync(full)) return full
  }
  return null
}

function execCheck(bin: string, args: string[], timeoutMs = 10_000): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolvePromise) => {
    execFile(bin, args, { timeout: timeoutMs, env: process.env }, (err, stdout, stderr) => {
      resolvePromise({
        ok: !err,
        output: [String(stderr || "").trim(), String(stdout || "").trim()].filter(Boolean).join("\n"),
      })
    })
  })
}

export async function validateWebServerConfig(
  engine: WebServerEngine,
  prefix: string,
  configPath: string,
): Promise<WebServerValidationResult> {
  const p = resolve(prefix)
  const bin = getWebServerBinary(p, engine)
  if (!bin) {
    return { ok: false, validator: engine, output: `${engine} binary not installed` }
  }
  if (engine === "apache2") {
    const res = await execCheck(bin, ["-t", "-f", configPath])
    return { ok: res.ok, validator: "httpd -t", output: res.output }
  }
  if (engine === "nginx") {
    const res = await execCheck(bin, ["-t", "-c", configPath, "-p", p])
    return { ok: res.ok, validator: "nginx -t", output: res.output }
  }
  if (engine === "lighttpd") {
    const res = await execCheck(bin, ["-tt", "-f", configPath])
    return { ok: res.ok, validator: "lighttpd -tt", output: res.output }
  }
  const res = await execCheck(bin, ["validate", "--config", configPath, "--adapter", "caddyfile"])
  return { ok: res.ok, validator: "caddy validate", output: res.output }
}

/**
 * Atomic safe-swap: writes candidate config(s) to `.candidate`, runs the native
 * syntax validator on the primary config, and ONLY replaces live configs if exit 0.
 */
export async function applyWebServerConfigsSafely(
  engine: WebServerEngine,
  prefix: string,
  cfg: StackConfigV2,
  customValidator?: (primaryCandidatePath: string) => Promise<WebServerValidationResult>,
): Promise<{ ok: boolean; validator: string; output: string; written: string[] }> {
  const p = resolve(prefix)
  // Ensure runtime dirs exist before validation
  mkdirSync(join(p, "var", "run"), { recursive: true })
  mkdirSync(join(p, "var", "log", engine === "apache2" ? "apache2" : engine), { recursive: true })
  mkdirSync(join(p, "var", "tmp", engine, "body"), { recursive: true })
  mkdirSync(join(p, "var", "tmp", engine, "proxy"), { recursive: true })
  mkdirSync(join(p, "var", "tmp", engine, "fastcgi"), { recursive: true })
  mkdirSync(join(p, "var", "tmp", engine, "uwsgi"), { recursive: true })
  mkdirSync(join(p, "var", "tmp", engine, "scgi"), { recursive: true })

  const files = generateWebServerConfigs(engine, p, cfg)
  const candidates: Array<{ file: WebServerConfigFile; tmp: string }> = []
  try {
    for (const f of files) {
      mkdirSync(resolve(f.targetPath, ".."), { recursive: true })
      const tmp = `${f.targetPath}.candidate`
      writeFileSync(tmp, f.content, { encoding: "utf8", mode: f.mode ?? 0o644 })
      candidates.push({ file: f, tmp })
    }
    const primary = candidates[0]
    const check = customValidator
      ? await customValidator(primary.tmp)
      : await validateWebServerConfig(engine, p, primary.tmp)
    if (!check.ok) {
      for (const c of candidates) rmSync(c.tmp, { force: true })
      return { ok: false, validator: check.validator, output: check.output, written: [] }
    }
    const written: string[] = []
    for (const c of candidates) {
      renameSync(c.tmp, c.file.targetPath)
      written.push(c.file.targetPath)
    }
    return { ok: true, validator: check.validator, output: check.output, written }
  } catch (err) {
    for (const c of candidates) rmSync(c.tmp, { force: true })
    return { ok: false, validator: engine, output: (err as Error).message, written: [] }
  }
}

export function getWebServerPidFile(prefix: string, engine: WebServerEngine): string {
  return join(resolve(prefix), "var", "run", `${engine === "apache2" ? "apache2" : engine}.pid`)
}

export function getWebServerLogFile(prefix: string, engine: WebServerEngine): string {
  return join(resolve(prefix), "var", "log", engine === "apache2" ? "apache2" : engine, "error.log")
}

function readWsPid(pidFile: string): number | null {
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

export async function stopWebServerEngine(prefix: string, engine: WebServerEngine, waitMs = 2500): Promise<void> {
  const pidFile = getWebServerPidFile(prefix, engine)
  const pid = readWsPid(pidFile)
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
        unlinkSync(pidFile)
      } catch {}
      return
    }
    await new Promise((r) => setTimeout(r, 80))
  }
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
  try {
    unlinkSync(pidFile)
  } catch {}
}

/**
 * Validates and starts ANY of the 4 supported web server engines (`apache2`, `nginx`,
 * `lighttpd`, `caddy`) with real log capture and PID tracking.
 */
export async function startWebServerEngine(
  engine: WebServerEngine,
  prefix: string,
  cfg: StackConfigV2,
): Promise<{ ok: boolean; pid?: number | null; error?: string }> {
  const p = resolve(prefix)
  const bin = getWebServerBinary(p, engine)
  if (!bin) return { ok: false, error: `${engine} is not installed.` }

  const pidFile = getWebServerPidFile(p, engine)
  const existing = readWsPid(pidFile)
  if (existing) return { ok: true, pid: existing }

  const applied = await applyWebServerConfigsSafely(engine, p, cfg)
  if (!applied.ok) {
    return { ok: false, error: `${applied.validator} failed: ${applied.output}` }
  }
  const confPath = applied.written[0]
  if (engine === "apache2" || engine === "nginx") {
    const args = engine === "apache2" ? ["-f", confPath, "-k", "start"] : ["-c", confPath, "-p", p]
    const res = await execCheck(bin, args, 10_000)
    if (!res.ok) return { ok: false, error: res.output || `Failed to start ${engine}` }
  } else {
    const logPath = getWebServerLogFile(p, engine)
    mkdirSync(resolve(logPath, ".."), { recursive: true })
    const logFd = openSync(logPath, "a")
    const args = engine === "lighttpd" ? ["-D", "-f", confPath] : ["run", "--config", confPath, "--adapter", "caddyfile"]
    const child = spawn(bin, args, {
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: process.env,
    })
    try {
      closeSync(logFd)
    } catch {}
    if (child.pid) writeFileSync(pidFile, `${child.pid}\n`, { mode: 0o644 })
    child.unref()
  }

  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const pid = readWsPid(pidFile)
    if (pid !== null) return { ok: true, pid }
    await new Promise((r) => setTimeout(r, 120))
  }
  return { ok: false, error: `${engine} did not write live PID ${pidFile} within 5s.` }
}

export async function reloadWebServerEngine(
  engine: WebServerEngine,
  prefix: string,
  cfg: StackConfigV2,
): Promise<{ ok: boolean; error?: string }> {
  const p = resolve(prefix)
  const bin = getWebServerBinary(p, engine)
  if (!bin) return { ok: false, error: `${engine} is not installed.` }
  const applied = await applyWebServerConfigsSafely(engine, p, cfg)
  if (!applied.ok) return { ok: false, error: `${applied.validator} failed: ${applied.output}` }
  const confPath = applied.written[0]
  if (engine === "apache2") {
    const res = await execCheck(bin, ["-f", confPath, "-k", "graceful"], 10_000)
    return { ok: res.ok, error: res.ok ? undefined : res.output }
  }
  if (engine === "nginx") {
    const res = await execCheck(bin, ["-c", confPath, "-p", p, "-s", "reload"], 10_000)
    return { ok: res.ok, error: res.ok ? undefined : res.output }
  }
  await stopWebServerEngine(p, engine)
  return startWebServerEngine(engine, p, cfg)
}
