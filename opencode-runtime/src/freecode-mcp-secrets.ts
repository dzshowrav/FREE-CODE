/**
 * next14.md Phase 1: Private `0600` MCP Secrets Vault
 *
 * Keeps raw MCP API keys, Bearer tokens, env vars, and custom HTTP headers out of
 * shared storage and out of API GET responses:
 * - Stored atomically (tmp + rename) at `~/.config/opencode/mcp-secrets.json` (mode `0600`)
 * - GET responses always return masked values (`"••••••••"`) + key names only
 * - Denylist blocks overwriting critical runtime vars (`PATH`, `HOME`, `PREFIX`, `LD_LIBRARY_PATH`, ...)
 * - Supports injecting `env` (local stdio) and `headers` (remote HTTP/SSE) + `{env:VAR}` resolution
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const MASKED_SECRET_VALUE = "••••••••"

const BLOCKED_ENV_KEYS = new Set([
  "PATH",
  "HOME",
  "PREFIX",
  "TMPDIR",
  "LD_LIBRARY_PATH",
  "LD_PRELOAD",
  "SHELL",
  "ENV",
  "BASH_ENV",
  "OPENCODE_CONFIG_DIR",
  "FREECODE_ANDROID_TOKEN",
  "FREECODE_ANDROID_BRIDGE",
])

export interface ServerSecretEntry {
  env: Record<string, string>
  headers: Record<string, string>
}

interface SecretsVaultFile {
  version: 1
  servers: Record<string, ServerSecretEntry>
  updatedAt: number
}

export interface MaskedSecretField {
  key: string
  masked: string
  configured: boolean
}

export interface MaskedServerSecrets {
  server: string
  env: MaskedSecretField[]
  headers: MaskedSecretField[]
}

export interface DiagnosedAuthError {
  isAuthError: boolean
  isNeedsAuth: boolean
  hint?: string
}

export function getMcpSecretsFilePath(): string {
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "mcp-secrets.json")
}

export function maskSecretValue(_value?: string): string {
  return MASKED_SECRET_VALUE
}

function isBlockedEnvKey(key: string): boolean {
  return BLOCKED_ENV_KEYS.has(key.trim().toUpperCase())
}

function normalizeServerKey(name: string): string {
  return String(name || "").trim()
}

function readVault(): SecretsVaultFile {
  const filePath = getMcpSecretsFilePath()
  if (!existsSync(filePath)) {
    return { version: 1, servers: {}, updatedAt: Date.now() }
  }
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as Partial<SecretsVaultFile>
    const servers: Record<string, ServerSecretEntry> = {}
    if (raw.servers && typeof raw.servers === "object") {
      for (const [name, entry] of Object.entries(raw.servers)) {
        if (!entry || typeof entry !== "object") continue
        const env: Record<string, string> = {}
        const headers: Record<string, string> = {}
        if (entry.env && typeof entry.env === "object") {
          for (const [k, v] of Object.entries(entry.env)) {
            if (typeof v === "string" && k.trim() && !isBlockedEnvKey(k)) {
              env[k.trim()] = v
            }
          }
        }
        if (entry.headers && typeof entry.headers === "object") {
          for (const [k, v] of Object.entries(entry.headers)) {
            if (typeof v === "string" && k.trim()) {
              headers[k.trim()] = v
            }
          }
        }
        servers[name] = { env, headers }
      }
    }
    return {
      version: 1,
      servers,
      updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
    }
  } catch {
    return { version: 1, servers: {}, updatedAt: Date.now() }
  }
}

function writeVault(vault: SecretsVaultFile): void {
  const filePath = getMcpSecretsFilePath()
  mkdirSync(join(filePath, ".."), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  const next: SecretsVaultFile = {
    version: 1,
    servers: vault.servers,
    updatedAt: Date.now(),
  }
  writeFileSync(tmpPath, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", mode: 0o600 })
  try {
    chmodSync(tmpPath, 0o600)
  } catch {
    // ignore on filesystems without POSIX chmod
  }
  renameSync(tmpPath, filePath)
  try {
    chmodSync(filePath, 0o600)
  } catch {
    // ignore on filesystems without POSIX chmod
  }
}

export function listMaskedMcpSecrets(serverName: string): MaskedServerSecrets {
  const key = normalizeServerKey(serverName)
  const vault = readVault()
  const entry = vault.servers[key]
  if (!entry) {
    return { server: key, env: [], headers: [] }
  }
  return {
    server: key,
    env: Object.entries(entry.env).map(([k, v]) => ({
      key: k,
      masked: maskSecretValue(v),
      configured: v.length > 0,
    })),
    headers: Object.entries(entry.headers).map(([k, v]) => ({
      key: k,
      masked: maskSecretValue(v),
      configured: v.length > 0,
    })),
  }
}

export function listMcpSecretsSummary(): Record<string, { envCount: number; headerCount: number; total: number }> {
  const vault = readVault()
  const out: Record<string, { envCount: number; headerCount: number; total: number }> = {}
  for (const [name, entry] of Object.entries(vault.servers)) {
    const envCount = Object.values(entry.env).filter((v) => v.length > 0).length
    const headerCount = Object.values(entry.headers).filter((v) => v.length > 0).length
    const total = envCount + headerCount
    if (total > 0) {
      out[name] = { envCount, headerCount, total }
    }
  }
  return out
}

export function getRawMcpServerSecrets(serverName: string): ServerSecretEntry {
  const key = normalizeServerKey(serverName)
  const vault = readVault()
  const entry = vault.servers[key]
  if (!entry) return { env: {}, headers: {} }
  return {
    env: { ...entry.env },
    headers: { ...entry.headers },
  }
}

export function setMcpServerSecrets(
  serverName: string,
  patch: {
    env?: Record<string, string | null | undefined>
    headers?: Record<string, string | null | undefined>
  },
): MaskedServerSecrets {
  const key = normalizeServerKey(serverName)
  if (!key) throw new Error("Server name is required")

  const vault = readVault()
  const cur: ServerSecretEntry = vault.servers[key]
    ? { env: { ...vault.servers[key].env }, headers: { ...vault.servers[key].headers } }
    : { env: {}, headers: {} }

  if (patch.env && typeof patch.env === "object") {
    for (const [k, rawVal] of Object.entries(patch.env)) {
      const envKey = k.trim()
      if (!envKey) continue
      if (isBlockedEnvKey(envKey)) {
        throw new Error(`Blocked protected environment variable: ${envKey}`)
      }
      if (rawVal === null) {
        delete cur.env[envKey]
      } else if (typeof rawVal === "string" && rawVal.length > 0 && rawVal !== MASKED_SECRET_VALUE) {
        cur.env[envKey] = rawVal
        process.env[envKey] = rawVal
      }
    }
  }

  if (patch.headers && typeof patch.headers === "object") {
    for (const [k, rawVal] of Object.entries(patch.headers)) {
      const hdrKey = k.trim()
      if (!hdrKey) continue
      if (rawVal === null) {
        delete cur.headers[hdrKey]
      } else if (typeof rawVal === "string" && rawVal.length > 0 && rawVal !== MASKED_SECRET_VALUE) {
        cur.headers[hdrKey] = rawVal
      }
    }
  }

  if (Object.keys(cur.env).length === 0 && Object.keys(cur.headers).length === 0) {
    delete vault.servers[key]
  } else {
    vault.servers[key] = cur
  }

  writeVault(vault)
  return listMaskedMcpSecrets(key)
}

export function deleteMcpServerSecrets(
  serverName: string,
  keys?: { env?: string[]; headers?: string[] },
): MaskedServerSecrets {
  const key = normalizeServerKey(serverName)
  if (!key) return { server: "", env: [], headers: [] }

  const vault = readVault()
  const cur = vault.servers[key]
  if (!cur) return { server: key, env: [], headers: [] }

  if (!keys || (!keys.env && !keys.headers)) {
    delete vault.servers[key]
    writeVault(vault)
    return { server: key, env: [], headers: [] }
  }

  for (const k of keys.env || []) {
    delete cur.env[k.trim()]
  }
  for (const k of keys.headers || []) {
    delete cur.headers[k.trim()]
  }
  if (Object.keys(cur.env).length === 0 && Object.keys(cur.headers).length === 0) {
    delete vault.servers[key]
  } else {
    vault.servers[key] = cur
  }
  writeVault(vault)
  return listMaskedMcpSecrets(key)
}

function resolveEnvTemplates(str: string, envMap: Record<string, string>): string {
  return str.replace(/\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, varName: string) => {
    if (varName in envMap) return envMap[varName]
    if (typeof process.env[varName] === "string") return process.env[varName] as string
    return _m
  })
}

export function applyMcpSecretsToConfig(
  serverName: string,
  cfg: Record<string, unknown>,
): Record<string, unknown> {
  const entry = getRawMcpServerSecrets(serverName)
  const hasEnv = Object.keys(entry.env).length > 0
  const hasHeaders = Object.keys(entry.headers).length > 0
  if (!hasEnv && !hasHeaders) return cfg

  const next: Record<string, unknown> = { ...cfg }

  // Populate process.env for `{env:VAR}` expansion in upstream runtime (skipping blocked vars)
  for (const [k, v] of Object.entries(entry.env)) {
    if (!isBlockedEnvKey(k)) {
      process.env[k] = v
    }
  }

  if (cfg.type === "remote") {
    const curHeaders =
      typeof cfg.headers === "object" && cfg.headers !== null
        ? { ...(cfg.headers as Record<string, string>) }
        : {}
    // Resolve `{env:VAR}` templates in existing headers using vault values first
    for (const [hk, hv] of Object.entries(curHeaders)) {
      if (typeof hv === "string") {
        curHeaders[hk] = resolveEnvTemplates(hv, entry.env)
      }
    }
    // Merge explicit vault headers on top
    for (const [hk, hv] of Object.entries(entry.headers)) {
      curHeaders[hk] = resolveEnvTemplates(hv, entry.env)
    }
    if (Object.keys(curHeaders).length > 0) {
      next.headers = curHeaders
    }
    return next
  }

  // Local stdio server: inject vault env cleanly into `environment` (OpenCode native) and `env` if already used
  if (hasEnv) {
    const targetField =
      typeof cfg.env === "object" && cfg.env !== null && !cfg.environment ? "env" : "environment"
    const curEnv =
      typeof cfg[targetField] === "object" && cfg[targetField] !== null
        ? { ...(cfg[targetField] as Record<string, string>) }
        : {}
    for (const [k, v] of Object.entries(entry.env)) {
      if (!isBlockedEnvKey(k)) {
        curEnv[k] = v
      }
    }
    next[targetField] = curEnv
  }
  return next
}

export function diagnoseAuthError(errText: string): DiagnosedAuthError {
  const raw = String(errText || "").trim()
  if (!raw) return { isAuthError: false, isNeedsAuth: false }

  const isNeedsAuth = /\bneeds_auth\b/i.test(raw) || /oauth.*required|sign\s*in\s*required|authentication\s+required/i.test(raw)
  const isAuthError =
    /\b401\b/.test(raw) ||
    /\b403\b/.test(raw) ||
    /\bunauthorized\b/i.test(raw) ||
    /invalid\s+(?:api[\s_-]?key|token|bearer)/i.test(raw) ||
    /missing\s+(?:api[\s_-]?key|token|auth)/i.test(raw)

  if (isNeedsAuth) {
    return {
      isAuthError: true,
      isNeedsAuth: true,
      hint: "Sign in required — tap Authenticate to complete OAuth.",
    }
  }
  if (isAuthError) {
    return {
      isAuthError: true,
      isNeedsAuth: false,
      hint: "Missing or invalid API key — tap Keys to configure.",
    }
  }
  return { isAuthError: false, isNeedsAuth: false }
}
