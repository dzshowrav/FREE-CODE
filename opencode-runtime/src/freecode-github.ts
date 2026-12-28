/**
 * next19.md Phase 4: Remote GitHub REST Client & Actions/PR/Issue/Release Service
 *
 * - API Version: `2022-11-28`
 * - In-memory ETag / `If-None-Match` LRU cache (`304 Not Modified` costs 0 quota)
 * - Scoped per active account so multi-account switches never leak cached private data
 * - `401` immediately flips vault status to `needs_reauth` and notifies SSE listener
 * - Strict token redaction on all errors & CI logs
 */
import { execFile } from "node:child_process"
import {
  getActiveGithubToken,
  getPublicGithubAuthStatus,
  markActiveAccountNeedsReauth,
  redactGithubToken,
  type GithubAuthStatusSnapshot,
} from "./freecode-github-auth"
import { getGitStatus } from "./freecode-git"

const GITHUB_API_BASE = "https://api.github.com"
const GITHUB_API_VERSION = "2022-11-28"
const MAX_ETAG_ENTRIES = 120
const MAX_CI_LOG_BYTES = 64_000

export interface GithubRateLimitInfo {
  limit: number
  remaining: number
  resetAt: number
}

export interface GithubRepoItem {
  id: number
  name: string
  fullName: string
  description: string
  private: boolean
  defaultBranch: string
  htmlUrl: string
  cloneUrl: string
  stars: number
  openIssues: number
  language: string
  updatedAt: string
}

export interface GithubPrItem {
  number: number
  title: string
  state: string
  draft: boolean
  author: string
  headRef: string
  baseRef: string
  htmlUrl: string
  body: string
  comments: number
  createdAt: string
  updatedAt: string
  mergeable?: boolean | null
}

export interface GithubPrFileItem {
  filename: string
  status: string
  additions: number
  deletions: number
  patch: string
}

export interface GithubIssueItem {
  number: number
  title: string
  state: string
  author: string
  labels: string[]
  htmlUrl: string
  body: string
  comments: number
  createdAt: string
  updatedAt: string
}

export interface GithubCiRunItem {
  id: number
  name: string
  workflowId: number
  headBranch: string
  headSha: string
  status: string
  conclusion: string | null
  event: string
  htmlUrl: string
  runNumber: number
  createdAt: string
  updatedAt: string
}

export interface GithubCiJobItem {
  id: number
  name: string
  status: string
  conclusion: string | null
  startedAt: string
  completedAt: string
  steps: Array<{ name: string; status: string; conclusion: string | null }>
}

export interface GithubReleaseItem {
  id: number
  tagName: string
  name: string
  body: string
  draft: boolean
  prerelease: boolean
  htmlUrl: string
  publishedAt: string
}

interface EtagCacheEntry {
  etag: string
  data: unknown
  rateLimit?: GithubRateLimitInfo
}

const etagCache = new Map<string, EtagCacheEntry>()
let lastRateLimit: GithubRateLimitInfo | null = null

export function clearGithubEtagCache(): void {
  etagCache.clear()
}

export function getGithubRateLimit(): GithubRateLimitInfo | null {
  return lastRateLimit
}

export function isValidOwnerRepo(ownerRepo: string): boolean {
  const clean = String(ownerRepo || "").trim()
  if (!clean) return false
  const parts = clean.split("/")
  if (parts.length !== 2) return false
  const [owner, repo] = parts
  if (owner === "." || owner === ".." || repo === "." || repo === "..") return false
  if (owner.startsWith(".") || owner.endsWith(".") || repo.endsWith(".")) return false
  return /^[A-Za-z0-9_.-]{1,100}$/.test(owner) && /^[A-Za-z0-9_.-]{1,100}$/.test(repo)
}

export async function resolveOwnerRepo(cwd: string, explicit?: string): Promise<string> {
  const cleaned = String(explicit || "").trim()
  if (cleaned) {
    if (!isValidOwnerRepo(cleaned)) throw new Error("Invalid owner/repo format")
    return cleaned
  }
  const st = await getGitStatus(cwd)
  if (!st.ownerRepo || !isValidOwnerRepo(st.ownerRepo)) {
    throw new Error("No GitHub origin repository detected in current workspace")
  }
  return st.ownerRepo
}

function parseRateLimit(headers: Headers): GithubRateLimitInfo | undefined {
  const rem = headers.get("x-ratelimit-remaining")
  const lim = headers.get("x-ratelimit-limit")
  const rst = headers.get("x-ratelimit-reset")
  if (rem === null || lim === null) return undefined
  const info: GithubRateLimitInfo = {
    limit: Number(lim) || 0,
    remaining: Number(rem) || 0,
    resetAt: rst ? Number(rst) * 1000 : 0,
  }
  lastRateLimit = info
  return info
}

function setEtagCache(key: string, entry: EtagCacheEntry): void {
  if (etagCache.has(key)) etagCache.delete(key)
  etagCache.set(key, entry)
  if (etagCache.size > MAX_ETAG_ENTRIES) {
    const oldest = etagCache.keys().next().value
    if (oldest !== undefined) etagCache.delete(oldest)
  }
}

export function sanitizeCiLogTail(rawLog: string, maxBytes = MAX_CI_LOG_BYTES, extraTokens: string[] = []): string {
  // Strip ANSI escape codes + redact tokens
  const stripped = String(rawLog || "").replace(/\x1B\[[0-9;]*[A-Za-z]/g, "")
  const redacted = redactGithubToken(stripped, extraTokens)
  const buf = Buffer.from(redacted, "utf8")
  if (buf.byteLength <= maxBytes) return redacted
  return "...[truncated earlier logs]\n" + buf.subarray(buf.byteLength - maxBytes).toString("utf8")
}

export function buildReleaseChangelog(opts: {
  ownerRepo: string
  prevTag?: string
  nextTag: string
  commits: Array<{ sha: string; message: string; author?: string }>
}): string {
  const bullets = opts.commits.map((c) => {
    const subject = (c.message || "").split(/\r?\n/)[0].trim() || "chore: update"
    const shortSha = (c.sha || "").slice(0, 7)
    const authorPart = c.author ? ` by @${c.author}` : ""
    const linkPart = shortSha && isValidOwnerRepo(opts.ownerRepo)
      ? ` ([${shortSha}](https://github.com/${opts.ownerRepo}/commit/${shortSha}))`
      : shortSha
        ? ` (${shortSha})`
        : ""
    return `* ${subject}${authorPart}${linkPart}`
  })
  const lines = ["## What's Changed", ...(bullets.length > 0 ? bullets : ["* Maintenance release"])]
  if (opts.prevTag && isValidOwnerRepo(opts.ownerRepo)) {
    lines.push("", `**Full Changelog**: https://github.com/${opts.ownerRepo}/compare/${opts.prevTag}...${opts.nextTag}`)
  }
  return lines.join("\n")
}

export interface GithubRequestOptions {
  method?: string
  body?: unknown
  accept?: string
  rawText?: boolean
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void
}

export interface GithubRequestResult<T = unknown> {
  data: T
  fromCache: boolean
  rateLimit: GithubRateLimitInfo | null
}

export async function githubRequest<T = unknown>(
  apiPath: string,
  opts: GithubRequestOptions = {},
): Promise<GithubRequestResult<T>> {
  const token = getActiveGithubToken()
  if (!token) {
    throw new Error("GitHub is not connected. Sign in from the GitHub sidebar panel first.")
  }
  const method = (opts.method || "GET").toUpperCase()
  const url = apiPath.startsWith("http") ? apiPath : `${GITHUB_API_BASE}${apiPath}`
  const statusSnap = getPublicGithubAuthStatus()
  const cacheKey = `${statusSnap.activeAccount?.id || "anon"}:${url}`
  const cached = method === "GET" && !opts.rawText ? etagCache.get(cacheKey) : undefined

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: opts.accept || "application/vnd.github+json",
    "X-GitHub-Api-Version": GITHUB_API_VERSION,
    "User-Agent": "FREE-CODE-Runtime",
  }
  if (cached?.etag) {
    headers["If-None-Match"] = cached.etag
  }
  let bodyStr: string | undefined
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json"
    bodyStr = JSON.stringify(opts.body)
  }

  const res = await fetch(url, { method, headers, body: bodyStr })
  const rl = parseRateLimit(res.headers) ?? lastRateLimit

  if (res.status === 304 && cached) {
    setEtagCache(cacheKey, cached)
    return { data: cached.data as T, fromCache: true, rateLimit: rl }
  }

  if (res.status === 401) {
    const nextAuth = markActiveAccountNeedsReauth()
    clearGithubEtagCache()
    opts.onAuthChanged?.(nextAuth)
    throw new Error("GitHub token expired or revoked — reconnect required.")
  }

  if (res.status === 403 || res.status === 429) {
    const errText = await res.text().catch(() => "")
    const isRate = res.status === 429 || rl?.remaining === 0 || /rate limit/i.test(errText)
    if (isRate) {
      const resetMin = rl?.resetAt ? Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 60_000)) : 5
      throw new Error(`GitHub API rate limit reached. Try again in ~${resetMin}m.`)
    }
    throw new Error(redactGithubToken(`GitHub access denied (HTTP ${res.status}): ${errText || res.statusText}`, [token]))
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    throw new Error(redactGithubToken(`GitHub API error (HTTP ${res.status}): ${errText || res.statusText}`, [token]))
  }

  if (res.status === 204) {
    return { data: undefined as T, fromCache: false, rateLimit: rl }
  }

  if (opts.rawText) {
    const text = await res.text()
    return { data: text as T, fromCache: false, rateLimit: rl }
  }

  const data = (await res.json()) as T
  const etag = res.headers.get("etag")
  if (method === "GET" && etag) {
    setEtagCache(cacheKey, { etag, data, rateLimit: rl ?? undefined })
  }
  return { data, fromCache: false, rateLimit: rl }
}

// ── Repos ────────────────────────────────────────────────────────────────────
export async function listMyRepos(
  opts: { query?: string; perPage?: number; onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void } = {},
): Promise<GithubRequestResult<GithubRepoItem[]>> {
  const perPage = Math.max(1, Math.min(100, Number(opts.perPage || 40)))
  const raw = await githubRequest<Array<Record<string, unknown>>>(
    `/user/repos?sort=updated&per_page=${perPage}&affiliation=owner,collaborator,organization_member`,
    { onAuthChanged: opts.onAuthChanged },
  )
  const q = (opts.query || "").trim().toLowerCase()
  const items: GithubRepoItem[] = raw.data
    .map((r) => ({
      id: Number(r.id || 0),
      name: String(r.name || ""),
      fullName: String(r.full_name || ""),
      description: String(r.description || ""),
      private: Boolean(r.private),
      defaultBranch: String(r.default_branch || "main"),
      htmlUrl: String(r.html_url || ""),
      cloneUrl: String(r.clone_url || ""),
      stars: Number(r.stargazers_count || 0),
      openIssues: Number(r.open_issues_count || 0),
      language: String(r.language || ""),
      updatedAt: String(r.updated_at || ""),
    }))
    .filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q))
  return { data: items, fromCache: raw.fromCache, rateLimit: raw.rateLimit }
}

export async function createGithubRepo(
  input: { name: string; description?: string; private?: boolean; autoInit?: boolean },
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubRepoItem> {
  const cleanName = String(input.name || "").trim()
  if (!cleanName || !/^[A-Za-z0-9_.-]{1,100}$/.test(cleanName)) {
    throw new Error("Valid repository name required")
  }
  const res = await githubRequest<Record<string, unknown>>("/user/repos", {
    method: "POST",
    body: {
      name: cleanName,
      description: input.description || "",
      private: input.private === true,
      auto_init: input.autoInit !== false,
    },
    onAuthChanged,
  })
  clearGithubEtagCache()
  const r = res.data
  return {
    id: Number(r.id || 0),
    name: String(r.name || ""),
    fullName: String(r.full_name || ""),
    description: String(r.description || ""),
    private: Boolean(r.private),
    defaultBranch: String(r.default_branch || "main"),
    htmlUrl: String(r.html_url || ""),
    cloneUrl: String(r.clone_url || ""),
    stars: Number(r.stargazers_count || 0),
    openIssues: Number(r.open_issues_count || 0),
    language: String(r.language || ""),
    updatedAt: String(r.updated_at || ""),
  }
}

// ── Pull Requests ────────────────────────────────────────────────────────────
function mapPr(p: Record<string, unknown>): GithubPrItem {
  const user = (p.user || {}) as Record<string, unknown>
  const head = (p.head || {}) as Record<string, unknown>
  const base = (p.base || {}) as Record<string, unknown>
  return {
    number: Number(p.number || 0),
    title: String(p.title || ""),
    state: String(p.state || "open"),
    draft: Boolean(p.draft),
    author: String(user.login || ""),
    headRef: String(head.ref || ""),
    baseRef: String(base.ref || ""),
    htmlUrl: String(p.html_url || ""),
    body: String(p.body || ""),
    comments: Number(p.comments || 0),
    createdAt: String(p.created_at || ""),
    updatedAt: String(p.updated_at || ""),
    mergeable: typeof p.mergeable === "boolean" ? p.mergeable : null,
  }
}

export async function listPullRequests(
  ownerRepo: string,
  state: "open" | "closed" | "all" = "open",
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubRequestResult<GithubPrItem[]>> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const raw = await githubRequest<Array<Record<string, unknown>>>(
    `/repos/${ownerRepo}/pulls?state=${state}&per_page=30`,
    { onAuthChanged },
  )
  return { data: raw.data.map(mapPr), fromCache: raw.fromCache, rateLimit: raw.rateLimit }
}

export async function getPullRequest(
  ownerRepo: string,
  prNumber: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubPrItem> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/pulls/${prNumber}`, { onAuthChanged })
  return mapPr(res.data)
}

export async function getPullRequestFiles(
  ownerRepo: string,
  prNumber: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubPrFileItem[]> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const res = await githubRequest<Array<Record<string, unknown>>>(
    `/repos/${ownerRepo}/pulls/${prNumber}/files?per_page=50`,
    { onAuthChanged },
  )
  return res.data.map((f) => ({
    filename: String(f.filename || ""),
    status: String(f.status || "modified"),
    additions: Number(f.additions || 0),
    deletions: Number(f.deletions || 0),
    patch: String(f.patch || "").slice(0, 12_000),
  }))
}

export async function createPullRequest(
  ownerRepo: string,
  input: { title: string; body?: string; head: string; base: string; draft?: boolean },
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubPrItem> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  if (!input.title?.trim() || !input.head?.trim() || !input.base?.trim()) {
    throw new Error("title, head, and base are required")
  }
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/pulls`, {
    method: "POST",
    body: {
      title: input.title.trim(),
      body: input.body || "",
      head: input.head.trim(),
      base: input.base.trim(),
      draft: input.draft === true,
    },
    onAuthChanged,
  })
  clearGithubEtagCache()
  return mapPr(res.data)
}

export async function commentOnIssueOrPr(
  ownerRepo: string,
  number: number,
  body: string,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<{ id: number; htmlUrl: string }> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  if (!body.trim()) throw new Error("Comment body is required")
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/issues/${number}/comments`, {
    method: "POST",
    body: { body: body.trim() },
    onAuthChanged,
  })
  return { id: Number(res.data.id || 0), htmlUrl: String(res.data.html_url || "") }
}

export async function mergePullRequest(
  ownerRepo: string,
  prNumber: number,
  mergeMethod: "merge" | "squash" | "rebase" = "squash",
  commitTitle?: string,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<{ merged: boolean; message: string; sha: string }> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/pulls/${prNumber}/merge`, {
    method: "PUT",
    body: {
      merge_method: mergeMethod,
      ...(commitTitle?.trim() ? { commit_title: commitTitle.trim() } : {}),
    },
    onAuthChanged,
  })
  clearGithubEtagCache()
  return {
    merged: Boolean(res.data.merged),
    message: String(res.data.message || ""),
    sha: String(res.data.sha || ""),
  }
}

export async function closePullRequest(
  ownerRepo: string,
  prNumber: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubPrItem> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/pulls/${prNumber}`, {
    method: "PATCH",
    body: { state: "closed" },
    onAuthChanged,
  })
  clearGithubEtagCache()
  return mapPr(res.data)
}

// ── Issues ───────────────────────────────────────────────────────────────────
function mapIssue(i: Record<string, unknown>): GithubIssueItem {
  const user = (i.user || {}) as Record<string, unknown>
  const labels = Array.isArray(i.labels)
    ? i.labels.map((l) => (typeof l === "string" ? l : String((l as Record<string, unknown>)?.name || ""))).filter(Boolean)
    : []
  return {
    number: Number(i.number || 0),
    title: String(i.title || ""),
    state: String(i.state || "open"),
    author: String(user.login || ""),
    labels,
    htmlUrl: String(i.html_url || ""),
    body: String(i.body || ""),
    comments: Number(i.comments || 0),
    createdAt: String(i.created_at || ""),
    updatedAt: String(i.updated_at || ""),
  }
}

export async function listIssues(
  ownerRepo: string,
  state: "open" | "closed" | "all" = "open",
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubRequestResult<GithubIssueItem[]>> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const raw = await githubRequest<Array<Record<string, unknown>>>(
    `/repos/${ownerRepo}/issues?state=${state}&per_page=30`,
    { onAuthChanged },
  )
  // Exclude PRs (GitHub /issues returns both PRs and issues)
  const items = raw.data.filter((i) => !i.pull_request).map(mapIssue)
  return { data: items, fromCache: raw.fromCache, rateLimit: raw.rateLimit }
}

export async function getIssue(
  ownerRepo: string,
  number: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubIssueItem> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/issues/${number}`, { onAuthChanged })
  return mapIssue(res.data)
}

export async function createIssue(
  ownerRepo: string,
  input: { title: string; body?: string; labels?: string[] },
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubIssueItem> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  if (!input.title?.trim()) throw new Error("Issue title is required")
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/issues`, {
    method: "POST",
    body: {
      title: input.title.trim(),
      body: input.body || "",
      ...(Array.isArray(input.labels) && input.labels.length > 0 ? { labels: input.labels } : {}),
    },
    onAuthChanged,
  })
  clearGithubEtagCache()
  return mapIssue(res.data)
}

export async function updateIssue(
  ownerRepo: string,
  number: number,
  patch: { state?: "open" | "closed"; labels?: string[]; title?: string },
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubIssueItem> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/issues/${number}`, {
    method: "PATCH",
    body: patch,
    onAuthChanged,
  })
  clearGithubEtagCache()
  return mapIssue(res.data)
}

// ── Actions (CI/CD) ──────────────────────────────────────────────────────────
export async function listCiRuns(
  ownerRepo: string,
  perPage = 20,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubRequestResult<GithubCiRunItem[]>> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const raw = await githubRequest<{ workflow_runs?: Array<Record<string, unknown>> }>(
    `/repos/${ownerRepo}/actions/runs?per_page=${Math.max(1, Math.min(50, perPage))}`,
    { onAuthChanged },
  )
  const items = (raw.data.workflow_runs || []).map((r) => ({
    id: Number(r.id || 0),
    name: String(r.name || "Workflow"),
    workflowId: Number(r.workflow_id || 0),
    headBranch: String(r.head_branch || ""),
    headSha: String(r.head_sha || "").slice(0, 7),
    status: String(r.status || ""),
    conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
    event: String(r.event || ""),
    htmlUrl: String(r.html_url || ""),
    runNumber: Number(r.run_number || 0),
    createdAt: String(r.created_at || ""),
    updatedAt: String(r.updated_at || ""),
  }))
  return { data: items, fromCache: raw.fromCache, rateLimit: raw.rateLimit }
}

export async function listCiRunJobs(
  ownerRepo: string,
  runId: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubCiJobItem[]> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const res = await githubRequest<{ jobs?: Array<Record<string, unknown>> }>(
    `/repos/${ownerRepo}/actions/runs/${runId}/jobs?per_page=30`,
    { onAuthChanged },
  )
  return (res.data.jobs || []).map((j) => ({
    id: Number(j.id || 0),
    name: String(j.name || ""),
    status: String(j.status || ""),
    conclusion: typeof j.conclusion === "string" ? j.conclusion : null,
    startedAt: String(j.started_at || ""),
    completedAt: String(j.completed_at || ""),
    steps: Array.isArray(j.steps)
      ? j.steps.map((s) => {
          const st = s as Record<string, unknown>
          return {
            name: String(st.name || ""),
            status: String(st.status || ""),
            conclusion: typeof st.conclusion === "string" ? st.conclusion : null,
          }
        })
      : [],
  }))
}

export async function getCiJobLogs(
  ownerRepo: string,
  jobId: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<{ jobId: number; log: string }> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const token = getActiveGithubToken()
  const res = await githubRequest<string>(`/repos/${ownerRepo}/actions/jobs/${jobId}/logs`, {
    rawText: true,
    onAuthChanged,
  })
  return {
    jobId,
    log: sanitizeCiLogTail(res.data, MAX_CI_LOG_BYTES, token ? [token] : []),
  }
}

export async function rerunCiRun(
  ownerRepo: string,
  runId: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<{ ok: boolean }> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  await githubRequest(`/repos/${ownerRepo}/actions/runs/${runId}/rerun`, { method: "POST", onAuthChanged })
  clearGithubEtagCache()
  return { ok: true }
}

export async function cancelCiRun(
  ownerRepo: string,
  runId: number,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<{ ok: boolean }> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  await githubRequest(`/repos/${ownerRepo}/actions/runs/${runId}/cancel`, { method: "POST", onAuthChanged })
  clearGithubEtagCache()
  return { ok: true }
}

export async function dispatchCiWorkflow(
  ownerRepo: string,
  workflowId: string,
  ref: string,
  inputs: Record<string, unknown> = {},
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<{ ok: boolean }> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  if (!workflowId.trim() || !ref.trim()) throw new Error("workflowId and ref are required")
  await githubRequest(`/repos/${ownerRepo}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`, {
    method: "POST",
    body: { ref: ref.trim(), inputs },
    onAuthChanged,
  })
  clearGithubEtagCache()
  return { ok: true }
}

// ── Releases ─────────────────────────────────────────────────────────────────
export async function listReleases(
  ownerRepo: string,
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubRequestResult<GithubReleaseItem[]>> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const raw = await githubRequest<Array<Record<string, unknown>>>(`/repos/${ownerRepo}/releases?per_page=20`, {
    onAuthChanged,
  })
  const items = raw.data.map((r) => ({
    id: Number(r.id || 0),
    tagName: String(r.tag_name || ""),
    name: String(r.name || r.tag_name || ""),
    body: String(r.body || ""),
    draft: Boolean(r.draft),
    prerelease: Boolean(r.prerelease),
    htmlUrl: String(r.html_url || ""),
    publishedAt: String(r.published_at || ""),
  }))
  return { data: items, fromCache: raw.fromCache, rateLimit: raw.rateLimit }
}

function readLocalCommitsSinceTag(cwd: string, prevTag?: string): Promise<Array<{ sha: string; message: string; author?: string }>> {
  const range = prevTag ? [`${prevTag}..HEAD`] : ["-n", "25"]
  return new Promise((resolvePromise) => {
    execFile(
      "git",
      ["log", ...range, "--pretty=format:%h%x1f%s%x1f%an"],
      { cwd, timeout: 10_000 },
      (err, stdout) => {
        if (err || !stdout.trim()) return resolvePromise([])
        const rows = stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            const [sha, message, author] = line.split("\x1f")
            return { sha: sha || "", message: message || "", author: author || "" }
          })
          .filter((r) => r.sha)
        resolvePromise(rows)
      },
    )
  })
}

export async function createRelease(
  ownerRepo: string,
  cwd: string,
  input: {
    tagName: string
    name?: string
    body?: string
    draft?: boolean
    prerelease?: boolean
    prevTag?: string
  },
  onAuthChanged?: (snap: GithubAuthStatusSnapshot) => void,
): Promise<GithubReleaseItem> {
  if (!isValidOwnerRepo(ownerRepo)) throw new Error("Invalid owner/repo")
  const tagName = String(input.tagName || "").trim()
  if (!tagName) throw new Error("tagName is required")

  let bodyText = (input.body || "").trim()
  if (!bodyText) {
    const commits = await readLocalCommitsSinceTag(cwd, input.prevTag)
    bodyText = buildReleaseChangelog({
      ownerRepo,
      prevTag: input.prevTag,
      nextTag: tagName,
      commits,
    })
  }
  const res = await githubRequest<Record<string, unknown>>(`/repos/${ownerRepo}/releases`, {
    method: "POST",
    body: {
      tag_name: tagName,
      name: input.name?.trim() || tagName,
      body: bodyText,
      draft: input.draft === true,
      prerelease: input.prerelease === true,
    },
    onAuthChanged,
  })
  clearGithubEtagCache()
  const r = res.data
  return {
    id: Number(r.id || 0),
    tagName: String(r.tag_name || ""),
    name: String(r.name || tagName),
    body: String(r.body || ""),
    draft: Boolean(r.draft),
    prerelease: Boolean(r.prerelease),
    htmlUrl: String(r.html_url || ""),
    publishedAt: String(r.published_at || ""),
  }
}
