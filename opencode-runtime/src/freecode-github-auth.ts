/**
 * next19.md Phase 2: Unified GitHub Auth Vault & Bidirectional `gh` Sync
 *
 * Single source of truth for Frontend Manual UI, AI Tools, `git` credential helper,
 * and terminal `gh` CLI:
 * - Stored atomically at `~/.config/opencode/github-auth.json` (mode `0600`)
 * - Raw tokens NEVER returned by public status endpoints, NEVER written to `.git/config`
 * - Supports:
 *   1. OAuth Device Flow ("Continue with GitHub" — zero client_secret!)
 *   2. Fine-grained / classic PAT
 *   3. Import from terminal `gh` (`~/.config/gh/hosts.yml` / `gh auth token`)
 * - Reverse `fs.watch` detects terminal `gh auth login` / `gh auth logout` and emits SSE
 */
import { execFile } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

export type GithubAuthSource = "device" | "pat" | "gh-cli"
export type GithubAccountStatus = "connected" | "needs_reauth"

export interface GithubAccountPublic {
  id: string
  login: string
  name: string
  email: string
  avatarUrl: string
  scopes: string[]
  source: GithubAuthSource
  status: GithubAccountStatus
  updatedAt: number
}

interface StoredGithubAccount extends GithubAccountPublic {
  token: string
}

interface GithubAuthVaultFile {
  version: 1
  activeAccountId: string | null
  oauthClientId: string
  accounts: StoredGithubAccount[]
  updatedAt: number
}

export interface GithubAuthStatusSnapshot {
  connected: boolean
  status: "disconnected" | "connected" | "needs_reauth"
  activeAccount: GithubAccountPublic | null
  accounts: GithubAccountPublic[]
  oauthConfigured: boolean
  oauthClientIdHint: string
  ghCliAvailable: boolean
  updatedAt: number
  error?: string
}

export interface DeviceFlowStartResult {
  flowId: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export interface DeviceFlowPollResult {
  status: "pending" | "slow_down" | "authorized" | "expired" | "denied" | "error"
  interval?: number
  error?: string
  authStatus?: GithubAuthStatusSnapshot
}

interface PendingDeviceFlow {
  flowId: string
  deviceCode: string
  userCode: string
  verificationUri: string
  clientId: string
  expiresAt: number
  intervalSec: number
  lastPollAt: number
  cancelled: boolean
}

const DEFAULT_DEVICE_SCOPES = "repo workflow read:user user:email read:org"
const GITHUB_API_VERSION = "2022-11-28"
const TOKEN_PATTERN = /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g

const pendingFlows = new Map<string, PendingDeviceFlow>()
let watcherStarted = false
let lastGhSignature = ""

export function getGithubAuthFilePath(): string {
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "github-auth.json")
}

export function getGhHostsFilePath(): string {
  const cfgHome = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config")
  return join(cfgHome, "gh", "hosts.yml")
}

export function redactGithubToken(input: string, extraTokens: string[] = []): string {
  let out = String(input || "").replace(TOKEN_PATTERN, "[REDACTED]")
  for (const tok of extraTokens) {
    if (tok && tok.length >= 8) {
      out = out.split(tok).join("[REDACTED]")
    }
  }
  return out
}

function readVault(): GithubAuthVaultFile {
  const fp = getGithubAuthFilePath()
  if (!existsSync(fp)) {
    return {
      version: 1,
      activeAccountId: null,
      oauthClientId: "",
      accounts: [],
      updatedAt: Date.now(),
    }
  }
  try {
    const parsed = JSON.parse(readFileSync(fp, "utf8")) as Partial<GithubAuthVaultFile>
    const accounts = Array.isArray(parsed.accounts)
      ? parsed.accounts.filter((a): a is StoredGithubAccount => Boolean(a && a.id && a.login && a.token))
      : []
    return {
      version: 1,
      activeAccountId: typeof parsed.activeAccountId === "string" ? parsed.activeAccountId : (accounts[0]?.id ?? null),
      oauthClientId: typeof parsed.oauthClientId === "string" ? parsed.oauthClientId.trim() : "",
      accounts,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    }
  } catch {
    return {
      version: 1,
      activeAccountId: null,
      oauthClientId: "",
      accounts: [],
      updatedAt: Date.now(),
    }
  }
}

function writeVault(vault: GithubAuthVaultFile): void {
  const fp = getGithubAuthFilePath()
  mkdirSync(dirname(fp), { recursive: true })
  const tmp = `${fp}.tmp`
  const next: GithubAuthVaultFile = {
    version: 1,
    activeAccountId: vault.activeAccountId,
    oauthClientId: vault.oauthClientId.trim(),
    accounts: vault.accounts,
    updatedAt: Date.now(),
  }
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", mode: 0o600 })
  try {
    chmodSync(tmp, 0o600)
  } catch {
    // Non-POSIX fallback
  }
  renameSync(tmp, fp)
  try {
    chmodSync(fp, 0o600)
  } catch {
    // Non-POSIX fallback
  }
}

function stripToken(acc: StoredGithubAccount): GithubAccountPublic {
  return {
    id: acc.id,
    login: acc.login,
    name: acc.name,
    email: acc.email,
    avatarUrl: acc.avatarUrl,
    scopes: acc.scopes,
    source: acc.source,
    status: acc.status,
    updatedAt: acc.updatedAt,
  }
}

function resolveOauthClientId(override?: string): string {
  if (override && override.trim()) return override.trim()
  const vault = readVault()
  if (vault.oauthClientId) return vault.oauthClientId
  return process.env.FREECODE_GITHUB_CLIENT_ID?.trim() || process.env.GITHUB_OAUTH_CLIENT_ID?.trim() || ""
}

function isGhCliPresent(): boolean {
  const prefix = process.env.PREFIX || ""
  if (prefix && existsSync(join(prefix, "bin", "gh"))) return true
  return existsSync(getGhHostsFilePath())
}

export function getPublicGithubAuthStatus(error?: string): GithubAuthStatusSnapshot {
  const vault = readVault()
  const active =
    vault.accounts.find((a) => a.id === vault.activeAccountId) ??
    vault.accounts[0] ??
    null
  const clientId = resolveOauthClientId()
  const hint = clientId ? `${clientId.slice(0, 6)}…${clientId.slice(-4)}` : ""
  return {
    connected: Boolean(active && active.status === "connected"),
    status: !active ? "disconnected" : active.status === "needs_reauth" ? "needs_reauth" : "connected",
    activeAccount: active ? stripToken(active) : null,
    accounts: vault.accounts.map(stripToken),
    oauthConfigured: Boolean(clientId),
    oauthClientIdHint: hint,
    ghCliAvailable: isGhCliPresent(),
    updatedAt: vault.updatedAt,
    ...(error ? { error: redactGithubToken(error) } : {}),
  }
}

export function setOauthClientId(clientId: string): GithubAuthStatusSnapshot {
  const vault = readVault()
  vault.oauthClientId = clientId.trim()
  writeVault(vault)
  return getPublicGithubAuthStatus()
}

export function getActiveGithubToken(): string | null {
  const vault = readVault()
  const active =
    vault.accounts.find((a) => a.id === vault.activeAccountId) ??
    vault.accounts[0] ??
    null
  if (!active || active.status !== "connected") return null
  return active.token || null
}

export function getActiveCredentialForGit(host: string): { username: string; token: string } | null {
  const cleanHost = String(host || "github.com").trim().toLowerCase()
  if (cleanHost !== "github.com" && !cleanHost.endsWith(".github.com")) return null
  const token = getActiveGithubToken()
  if (!token) return null
  return { username: "x-access-token", token }
}

export function markActiveAccountNeedsReauth(): GithubAuthStatusSnapshot {
  const vault = readVault()
  const idx = vault.accounts.findIndex((a) => a.id === vault.activeAccountId)
  if (idx >= 0) {
    vault.accounts[idx] = {
      ...vault.accounts[idx],
      status: "needs_reauth",
      updatedAt: Date.now(),
    }
    writeVault(vault)
  }
  return getPublicGithubAuthStatus("GitHub token expired or revoked — reconnect required.")
}

function execSafe(cmd: string, args: string[], timeoutMs = 6000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, env: { ...process.env } }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout || "").trim(),
        stderr: String(stderr || "").trim(),
      })
    })
  })
}

export function parseGhHostsYaml(content: string): { user?: string; token?: string } | null {
  if (!content || !content.trim()) return null
  const lines = content.split(/\r?\n/)
  let inGithub = false
  let baseIndent = -1
  let user: string | undefined
  let token: string | undefined
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0
    if (/^github\.com:\s*$/.test(line.trim()) && indent === 0) {
      inGithub = true
      baseIndent = indent
      continue
    }
    if (inGithub && indent <= baseIndent) {
      break
    }
    if (inGithub) {
      const mTok = line.match(/^\s*oauth_token:\s*(.+?)\s*$/)
      if (mTok) token = mTok[1].replace(/^['"]|['"]$/g, "").trim()
      const mUser = line.match(/^\s*user:\s*(.+?)\s*$/)
      if (mUser) user = mUser[1].replace(/^['"]|['"]$/g, "").trim()
    }
  }
  if (!token) return null
  return { user, token }
}

async function applyGitIdentity(account: { name: string; login: string; email: string }): Promise<void> {
  const gitName = account.name || account.login
  const gitEmail = account.email || `${account.login}@users.noreply.github.com`
  const curName = await execSafe("git", ["config", "--global", "--get", "user.name"])
  if (!curName.ok || !curName.stdout) {
    await execSafe("git", ["config", "--global", "user.name", gitName])
  }
  const curEmail = await execSafe("git", ["config", "--global", "--get", "user.email"])
  if (!curEmail.ok || !curEmail.stdout) {
    await execSafe("git", ["config", "--global", "user.email", gitEmail])
  }
  // Scope credential helper strictly to GitHub HTTPS so other git hosts stay untouched
  const curHelper = await execSafe("git", ["config", "--global", "--get", "credential.https://github.com.helper"])
  if (!curHelper.ok || curHelper.stdout !== "!freecode-git-cred") {
    await execSafe("git", ["config", "--global", "credential.https://github.com.helper", "!freecode-git-cred"])
  }
}

async function verifyAndSaveToken(
  token: string,
  source: GithubAuthSource,
  onChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubAuthStatusSnapshot> {
  const cleanTok = token.trim()
  if (!cleanTok) throw new Error("GitHub token is required")

  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${cleanTok}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": "FREE-CODE-Runtime",
    },
  })
  if (!userRes.ok) {
    const errText = await userRes.text().catch(() => "")
    throw new Error(redactGithubToken(`GitHub auth failed (HTTP ${userRes.status}): ${errText || userRes.statusText}`, [cleanTok]))
  }
  const userJson = (await userRes.json()) as {
    id: number
    login: string
    name?: string | null
    email?: string | null
    avatar_url?: string | null
  }
  const rawScopes = userRes.headers.get("x-oauth-scopes") || ""
  const scopes = rawScopes
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)

  let email = userJson.email?.trim() || ""
  if (!email) {
    try {
      const emailRes = await fetch("https://api.github.com/user/emails", {
        headers: {
          Authorization: `Bearer ${cleanTok}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": GITHUB_API_VERSION,
          "User-Agent": "FREE-CODE-Runtime",
        },
      })
      if (emailRes.ok) {
        const list = (await emailRes.json()) as Array<{ email: string; primary?: boolean; verified?: boolean }>
        const primary = list.find((e) => e.primary && e.verified) ?? list.find((e) => e.verified) ?? list[0]
        if (primary?.email) email = primary.email
      }
    } catch {
      // Fallback to GitHub noreply email below
    }
  }
  if (!email) {
    email = `${userJson.id}+${userJson.login}@users.noreply.github.com`
  }

  const vault = readVault()
  const acc: StoredGithubAccount = {
    id: String(userJson.id || userJson.login),
    login: userJson.login,
    name: userJson.name?.trim() || userJson.login,
    email,
    avatarUrl: userJson.avatar_url || "",
    scopes,
    source,
    status: "connected",
    token: cleanTok,
    updatedAt: Date.now(),
  }
  const existingIdx = vault.accounts.findIndex((a) => a.id === acc.id || a.login.toLowerCase() === acc.login.toLowerCase())
  if (existingIdx >= 0) vault.accounts[existingIdx] = acc
  else vault.accounts.push(acc)
  vault.activeAccountId = acc.id
  writeVault(vault)

  await applyGitIdentity(acc).catch(() => {})
  const snap = getPublicGithubAuthStatus()
  onChanged?.(snap)
  return snap
}

export async function loginWithPat(
  token: string,
  onChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubAuthStatusSnapshot> {
  return verifyAndSaveToken(token, "pat", onChanged)
}

export async function startDeviceFlow(
  clientIdOverride?: string,
  scopes = DEFAULT_DEVICE_SCOPES,
): Promise<DeviceFlowStartResult> {
  const clientId = resolveOauthClientId(clientIdOverride)
  if (!clientId) {
    throw new Error("OAuth Client ID not configured. Add one in GitHub Connect, or use Import from gh / PAT.")
  }
  if (clientIdOverride && clientIdOverride.trim()) {
    setOauthClientId(clientIdOverride.trim())
  }
  const res = await fetch("https://github.com/login/device/code", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ client_id: clientId, scope: scopes }).toString(),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    throw new Error(`Device flow failed (HTTP ${res.status}): ${body || res.statusText}`)
  }
  const data = (await res.json()) as {
    device_code?: string
    user_code?: string
    verification_uri?: string
    expires_in?: number
    interval?: number
    error_description?: string
    error?: string
  }
  if (!data.device_code || !data.user_code) {
    throw new Error(data.error_description || data.error || "GitHub did not return a device code")
  }
  const flowId = `ghdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const expiresIn = Math.max(60, Number(data.expires_in || 900))
  const interval = Math.max(5, Number(data.interval || 5))
  pendingFlows.set(flowId, {
    flowId,
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri || "https://github.com/login/device",
    clientId,
    expiresAt: Date.now() + expiresIn * 1000,
    intervalSec: interval,
    lastPollAt: 0,
    cancelled: false,
  })
  return {
    flowId,
    userCode: data.user_code,
    verificationUri: data.verification_uri || "https://github.com/login/device",
    expiresIn,
    interval,
  }
}

export async function pollDeviceFlow(
  flowId: string,
  onChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<DeviceFlowPollResult> {
  const flow = pendingFlows.get(flowId)
  if (!flow) return { status: "expired", error: "Device login session expired or cancelled." }
  if (flow.cancelled) {
    pendingFlows.delete(flowId)
    return { status: "denied", error: "Login cancelled." }
  }
  if (Date.now() > flow.expiresAt) {
    pendingFlows.delete(flowId)
    return { status: "expired", error: "Code expired. Please start login again." }
  }

  flow.lastPollAt = Date.now()
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: flow.clientId,
      device_code: flow.deviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    }).toString(),
  })
  if (!res.ok) {
    return { status: "error", error: `GitHub returned HTTP ${res.status}` }
  }
  const data = (await res.json()) as {
    access_token?: string
    error?: string
    error_description?: string
    interval?: number
  }
  if (data.access_token) {
    pendingFlows.delete(flowId)
    const snap = await verifyAndSaveToken(data.access_token, "device", onChanged)
    return { status: "authorized", authStatus: snap }
  }
  switch (data.error) {
    case "authorization_pending":
      return { status: "pending", interval: flow.intervalSec }
    case "slow_down":
      flow.intervalSec = Math.max(flow.intervalSec + 5, Number(data.interval || flow.intervalSec + 5))
      return { status: "slow_down", interval: flow.intervalSec }
    case "expired_token":
      pendingFlows.delete(flowId)
      return { status: "expired", error: "Code expired. Start again." }
    case "access_denied":
      pendingFlows.delete(flowId)
      return { status: "denied", error: "Authorization denied on GitHub." }
    default:
      pendingFlows.delete(flowId)
      return { status: "error", error: data.error_description || data.error || "Unknown OAuth error" }
  }
}

export function cancelDeviceFlow(flowId: string): boolean {
  const flow = pendingFlows.get(flowId)
  if (!flow) return false
  flow.cancelled = true
  pendingFlows.delete(flowId)
  return true
}

export async function readTokenFromGhCli(): Promise<string | null> {
  const hostsPath = getGhHostsFilePath()
  if (existsSync(hostsPath)) {
    try {
      const parsed = parseGhHostsYaml(readFileSync(hostsPath, "utf8"))
      if (parsed?.token) return parsed.token
    } catch {
      // Fallback to `gh auth token`
    }
  }
  const res = await execSafe("gh", ["auth", "token", "--hostname", "github.com"])
  return res.ok && res.stdout ? res.stdout.trim() : null
}

export async function importFromGhCli(
  onChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubAuthStatusSnapshot> {
  const token = await readTokenFromGhCli()
  if (!token) {
    throw new Error("No GitHub login found in terminal `gh`. Run `gh auth login` first.")
  }
  return verifyAndSaveToken(token, "gh-cli", onChanged)
}

export function switchGithubAccount(
  accountId: string,
  onChanged?: (snap: GithubAuthStatusSnapshot) => void,
): GithubAuthStatusSnapshot {
  const vault = readVault()
  const target = vault.accounts.find((a) => a.id === accountId || a.login === accountId)
  if (!target) throw new Error("GitHub account not found")
  vault.activeAccountId = target.id
  writeVault(vault)
  const snap = getPublicGithubAuthStatus()
  onChanged?.(snap)
  return snap
}

export async function logoutGithubAccount(
  clearGhCli = false,
  onChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubAuthStatusSnapshot> {
  const vault = readVault()
  const removed = vault.accounts.find((a) => a.id === vault.activeAccountId)
  if (removed) {
    vault.accounts = vault.accounts.filter((a) => a.id !== removed.id)
    vault.activeAccountId = vault.accounts[0]?.id ?? null
    writeVault(vault)
    if (clearGhCli && removed.source === "gh-cli") {
      await execSafe("gh", ["auth", "logout", "--hostname", "github.com", "--user", removed.login]).catch(() => {})
    }
  }
  const snap = getPublicGithubAuthStatus()
  onChanged?.(snap)
  return snap
}

/**
 * Reverse watcher: mirrors terminal `gh auth login` / `gh auth logout` into FREE-CODE's
 * unified vault and emits live SSE updates so Frontend & AI stay 100% synced.
 */
export function startGithubAuthWatcher(onChanged: (snap: GithubAuthStatusSnapshot) => void): void {
  if (watcherStarted) return
  watcherStarted = true

  let timer: ReturnType<typeof setTimeout> | null = null
  const syncNow = async () => {
    try {
      const hostsPath = getGhHostsFilePath()
      const raw = existsSync(hostsPath) ? readFileSync(hostsPath, "utf8") : ""
      if (raw === lastGhSignature) return
      lastGhSignature = raw
      const parsed = parseGhHostsYaml(raw)
      if (parsed?.token) {
        await verifyAndSaveToken(parsed.token, "gh-cli", onChanged)
      } else {
        const vault = readVault()
        const hadGhCli = vault.accounts.some((a) => a.source === "gh-cli")
        if (hadGhCli) {
          vault.accounts = vault.accounts.filter((a) => a.source !== "gh-cli")
          if (!vault.accounts.some((a) => a.id === vault.activeAccountId)) {
            vault.activeAccountId = vault.accounts[0]?.id ?? null
          }
          writeVault(vault)
          onChanged(getPublicGithubAuthStatus())
        }
      }
    } catch {
      // Non-fatal background sync
    }
  }

  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void syncNow(), 500)
  }

  // Initial silent check on boot
  void syncNow()

  const ghDir = dirname(getGhHostsFilePath())
  try {
    mkdirSync(ghDir, { recursive: true })
    watch(ghDir, (_event, filename) => {
      if (!filename || filename.includes("hosts.yml")) {
        schedule()
      }
    }).unref?.()
  } catch {
    // Watching optional if directory restricted
  }
}
