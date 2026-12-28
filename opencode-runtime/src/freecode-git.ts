/**
 * next19.md Phase 3: Safe Local Git Backend
 *
 * All Git operations use `execFile("git", [...])` exclusively — ZERO shell injection.
 * Every response honors workspace root (`cwd`), bounds diff size, blocks unsafe flags
 * (`--force` push requires `confirmForce: true`), and redacts GitHub tokens from stderr.
 */
import { execFile } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { isAbsolute, normalize, resolve, sep } from "node:path"
import { getActiveGithubToken, redactGithubToken } from "./freecode-github-auth"

export interface GitFileEntry {
  path: string
  oldPath?: string
  code: string
  group: "staged" | "unstaged" | "untracked" | "conflict"
}

export interface GitStatusSnapshot {
  isRepo: boolean
  branch: string
  upstream: string
  ahead: number
  behind: number
  remoteUrl: string
  ownerRepo: string
  staged: GitFileEntry[]
  unstaged: GitFileEntry[]
  untracked: GitFileEntry[]
  conflicts: GitFileEntry[]
  totalChanges: number
  dirty: boolean
  branches: string[]
  updatedAt: number
}

export interface GitDiffResult {
  path: string
  staged: boolean
  diff: string
  truncated: boolean
}

export interface GitCommitEntry {
  hash: string
  shortHash: string
  author: string
  email: string
  dateIso: string
  relativeTime: string
  subject: string
}

export interface GitStashEntry {
  index: number
  ref: string
  message: string
}

export interface GitOpResult {
  ok: boolean
  stdout: string
  stderr: string
  code: number
}

const MAX_DIFF_BYTES = 120_000
const MAX_EXEC_BUFFER = 2 * 1024 * 1024

function runGit(args: string[], cwd: string, timeoutMs = 20_000): Promise<GitOpResult> {
  const token = getActiveGithubToken()
  const extraTokens = token ? [token] : []
  return new Promise((resolvePromise) => {
    execFile(
      "git",
      args,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: MAX_EXEC_BUFFER,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
        },
      },
      (err, stdout, stderr) => {
        const outStr = redactGithubToken(String(stdout || ""), extraTokens)
        const errStr = redactGithubToken(String(stderr || ""), extraTokens)
        const rawCode = (err as { code?: number | string } | null)?.code
        const code = err ? (typeof rawCode === "number" ? rawCode : 1) : 0
        resolvePromise({
          ok: !err,
          stdout: outStr,
          stderr: errStr || (err ? redactGithubToken(err.message, extraTokens) : ""),
          code,
        })
      },
    )
  })
}

export function isValidBranchName(name: string): boolean {
  const clean = name.trim()
  if (!clean || clean.length > 120) return false
  if (clean.startsWith("-") || clean.startsWith("/") || clean.endsWith("/") || clean.endsWith(".")) return false
  if (clean.includes("..") || clean.includes("//") || clean.includes("@{") || clean.endsWith(".lock")) return false
  return /^[A-Za-z0-9._/-]+$/.test(clean)
}

export function sanitizeRepoRelPath(rawPath: string, repoRoot: string): string | null {
  const trimmed = String(rawPath || "").replace(/\0/g, "").trim()
  if (!trimmed || trimmed.startsWith("-")) return null
  if (isAbsolute(trimmed)) return null
  const norm = normalize(trimmed).replace(/\\/g, "/")
  if (!norm || norm === "." || norm.startsWith("..") || norm.includes("/../")) return null
  const full = resolve(repoRoot, norm)
  const rootResolved = resolve(repoRoot)
  if (full !== rootResolved && !full.startsWith(rootResolved + sep)) return null
  return norm
}

export function parseGithubOwnerRepo(remoteUrl: string): string {
  const url = String(remoteUrl || "").trim()
  if (!url) return ""
  const httpsMatch = url.match(/^https?:\/\/(?:[^@]+@)?github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i)
  if (httpsMatch) return `${httpsMatch[1]}/${httpsMatch[2]}`
  const sshShort = url.match(/^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i)
  if (sshShort) return `${sshShort[1]}/${sshShort[2]}`
  const sshFull = url.match(/^ssh:\/\/(?:[^@]+@)?github\.com(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i)
  if (sshFull) return `${sshFull[1]}/${sshFull[2]}`
  return ""
}

export function parsePorcelainV2Branch(lines: string[]): {
  branch: string
  upstream: string
  ahead: number
  behind: number
} {
  let branch = ""
  let upstream = ""
  let ahead = 0
  let behind = 0
  for (const line of lines) {
    if (line.startsWith("# branch.head ")) {
      const val = line.slice("# branch.head ".length).trim()
      branch = val === "(detached)" ? "HEAD" : val
    } else if (line.startsWith("# branch.upstream ")) {
      upstream = line.slice("# branch.upstream ".length).trim()
    } else if (line.startsWith("# branch.ab ")) {
      const m = line.match(/\+(\d+)\s+-(\d+)/)
      if (m) {
        ahead = Number(m[1] || 0)
        behind = Number(m[2] || 0)
      }
    }
  }
  return { branch: branch || "main", upstream, ahead, behind }
}

export async function getGitStatus(cwd: string): Promise<GitStatusSnapshot> {
  if (!cwd || !existsSync(cwd)) {
    return {
      isRepo: false,
      branch: "",
      upstream: "",
      ahead: 0,
      behind: 0,
      remoteUrl: "",
      ownerRepo: "",
      staged: [],
      unstaged: [],
      untracked: [],
      conflicts: [],
      totalChanges: 0,
      dirty: false,
      branches: [],
      updatedAt: Date.now(),
    }
  }

  const probe = await runGit(["rev-parse", "--is-inside-work-tree"], cwd)
  if (!probe.ok || probe.stdout.trim() !== "true") {
    return {
      isRepo: false,
      branch: "",
      upstream: "",
      ahead: 0,
      behind: 0,
      remoteUrl: "",
      ownerRepo: "",
      staged: [],
      unstaged: [],
      untracked: [],
      conflicts: [],
      totalChanges: 0,
      dirty: false,
      branches: [],
      updatedAt: Date.now(),
    }
  }

  const [statusRes, remoteRes, branchesRes] = await Promise.all([
    runGit(["status", "--porcelain=v2", "--branch", "-uall"], cwd),
    runGit(["remote", "get-url", "origin"], cwd),
    runGit(["branch", "--format=%(refname:short)"], cwd),
  ])

  const lines = statusRes.ok ? statusRes.stdout.split(/\r?\n/).filter(Boolean) : []
  const meta = parsePorcelainV2Branch(lines)

  const staged: GitFileEntry[] = []
  const unstaged: GitFileEntry[] = []
  const untracked: GitFileEntry[] = []
  const conflicts: GitFileEntry[] = []

  for (const line of lines) {
    if (line.startsWith("#")) continue
    if (line.startsWith("? ")) {
      const path = line.slice(2).trim()
      if (path) untracked.push({ path, code: "?", group: "untracked" })
      continue
    }
    if (line.startsWith("u ")) {
      // Unmerged entry: u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
      const parts = line.split(" ")
      const xy = parts[1] || "UU"
      const path = parts.slice(10).join(" ").trim()
      if (path) conflicts.push({ path, code: xy, group: "conflict" })
      continue
    }
    if (line.startsWith("1 ")) {
      // Ordinary changed entry: 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
      const parts = line.split(" ")
      const xy = parts[1] || ".."
      const path = parts.slice(8).join(" ").trim()
      if (!path) continue
      const x = xy[0] || "."
      const y = xy[1] || "."
      if (x !== ".") staged.push({ path, code: x, group: "staged" })
      if (y !== ".") unstaged.push({ path, code: y, group: "unstaged" })
      continue
    }
    if (line.startsWith("2 ")) {
      // Rename/copy entry: 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\t<origPath>
      const tabIdx = line.indexOf("\t")
      const left = tabIdx >= 0 ? line.slice(0, tabIdx) : line
      const oldPath = tabIdx >= 0 ? line.slice(tabIdx + 1).trim() : undefined
      const parts = left.split(" ")
      const xy = parts[1] || "R."
      const path = parts.slice(9).join(" ").trim()
      if (!path) continue
      const x = xy[0] || "."
      const y = xy[1] || "."
      if (x !== ".") staged.push({ path, oldPath, code: x, group: "staged" })
      if (y !== ".") unstaged.push({ path, oldPath, code: y, group: "unstaged" })
    }
  }

  const remoteUrl = remoteRes.ok ? remoteRes.stdout.trim() : ""
  const branches = branchesRes.ok
    ? branchesRes.stdout
        .split(/\r?\n/)
        .map((b) => b.trim())
        .filter(Boolean)
    : [meta.branch]

  const totalChanges = new Set([
    ...staged.map((f) => f.path),
    ...unstaged.map((f) => f.path),
    ...untracked.map((f) => f.path),
    ...conflicts.map((f) => f.path),
  ]).size

  return {
    isRepo: true,
    branch: meta.branch,
    upstream: meta.upstream,
    ahead: meta.ahead,
    behind: meta.behind,
    remoteUrl,
    ownerRepo: parseGithubOwnerRepo(remoteUrl),
    staged,
    unstaged,
    untracked,
    conflicts,
    totalChanges,
    dirty: totalChanges > 0,
    branches: branches.length > 0 ? branches : [meta.branch],
    updatedAt: Date.now(),
  }
}

export async function getGitDiff(cwd: string, rawPath: string, staged: boolean): Promise<GitDiffResult> {
  const rel = sanitizeRepoRelPath(rawPath, cwd)
  if (!rel) throw new Error("Invalid file path")

  const args = staged ? ["diff", "--cached", "--", rel] : ["diff", "--", rel]
  let res = await runGit(args, cwd)
  if (!res.ok) throw new Error(res.stderr || "Failed to read diff")

  // For untracked files show preview via --no-index
  if (!res.stdout.trim() && !staged) {
    const untrackedCheck = await runGit(["ls-files", "--others", "--exclude-standard", "--", rel], cwd)
    if (untrackedCheck.ok && untrackedCheck.stdout.trim()) {
      res = await runGit(["diff", "--no-index", "--", "/dev/null", rel], cwd)
    }
  }

  const raw = res.stdout || ""
  const truncated = Buffer.byteLength(raw, "utf8") > MAX_DIFF_BYTES
  const diff = truncated ? Buffer.from(raw, "utf8").subarray(0, MAX_DIFF_BYTES).toString("utf8") : raw
  return { path: rel, staged, diff, truncated }
}

export async function stagePaths(cwd: string, paths: string[] | "all"): Promise<GitStatusSnapshot> {
  if (paths === "all") {
    const res = await runGit(["add", "-A"], cwd)
    if (!res.ok) throw new Error(res.stderr || "Failed to stage all files")
  } else {
    const safe = paths.map((p) => sanitizeRepoRelPath(p, cwd)).filter((p): p is string => Boolean(p))
    if (safe.length === 0) throw new Error("No valid file paths to stage")
    const res = await runGit(["add", "--", ...safe], cwd)
    if (!res.ok) throw new Error(res.stderr || "Failed to stage files")
  }
  return getGitStatus(cwd)
}

export async function unstagePaths(cwd: string, paths: string[] | "all"): Promise<GitStatusSnapshot> {
  if (paths === "all") {
    const res = await runGit(["reset", "HEAD"], cwd)
    if (!res.ok) {
      // Unborn HEAD fallback
      const rmRes = await runGit(["rm", "--cached", "-r", "."], cwd)
      if (!rmRes.ok) throw new Error(res.stderr || "Failed to unstage all files")
    }
  } else {
    const safe = paths.map((p) => sanitizeRepoRelPath(p, cwd)).filter((p): p is string => Boolean(p))
    if (safe.length === 0) throw new Error("No valid file paths to unstage")
    const res = await runGit(["reset", "HEAD", "--", ...safe], cwd)
    if (!res.ok) {
      const rmRes = await runGit(["rm", "--cached", "--", ...safe], cwd)
      if (!rmRes.ok) throw new Error(res.stderr || "Failed to unstage files")
    }
  }
  return getGitStatus(cwd)
}

export async function discardPaths(cwd: string, paths: string[]): Promise<GitStatusSnapshot> {
  const safe = paths.map((p) => sanitizeRepoRelPath(p, cwd)).filter((p): p is string => Boolean(p))
  if (safe.length === 0) throw new Error("No valid file paths to discard")

  const status = await getGitStatus(cwd)
  const untrackedSet = new Set(status.untracked.map((f) => f.path))
  const tracked = safe.filter((p) => !untrackedSet.has(p))
  const untracked = safe.filter((p) => untrackedSet.has(p))

  if (tracked.length > 0) {
    const res = await runGit(["checkout", "--", ...tracked], cwd)
    if (!res.ok) throw new Error(res.stderr || "Failed to discard tracked changes")
  }
  for (const rel of untracked) {
    const full = resolve(cwd, rel)
    const rootResolved = resolve(cwd)
    if (full.startsWith(rootResolved + sep) && existsSync(full)) {
      rmSync(full, { recursive: true, force: true })
    }
  }
  return getGitStatus(cwd)
}

export async function commitChanges(cwd: string, message: string): Promise<{ hash: string; status: GitStatusSnapshot }> {
  const cleanMsg = String(message || "").trim()
  if (!cleanMsg) throw new Error("Commit message is required")

  const st = await getGitStatus(cwd)
  if (st.staged.length === 0) throw new Error("No staged changes to commit")

  const [nameCheck, emailCheck] = await Promise.all([
    runGit(["config", "--get", "user.name"], cwd),
    runGit(["config", "--get", "user.email"], cwd),
  ])
  const extraArgs: string[] = []
  if (!nameCheck.ok || !nameCheck.stdout.trim()) {
    extraArgs.push("-c", "user.name=FREE-CODE User")
  }
  if (!emailCheck.ok || !emailCheck.stdout.trim()) {
    extraArgs.push("-c", "user.email=freecode@users.noreply.github.com")
  }

  const res = await runGit([...extraArgs, "commit", "-m", cleanMsg], cwd)
  if (!res.ok) throw new Error(res.stderr || res.stdout || "Commit failed")
  const hashRes = await runGit(["rev-parse", "--short", "HEAD"], cwd)
  return { hash: hashRes.ok ? hashRes.stdout.trim() : "", status: await getGitStatus(cwd) }
}

export function buildDeterministicCommitMessage(files: GitFileEntry[], diffText = ""): string {
  if (files.length === 0) return "chore: update workspace files"
  const paths = files.map((f) => f.path.toLowerCase())
  const allDocs = paths.every((p) => p.endsWith(".md") || p.startsWith("docs/"))
  const allTests = paths.every((p) => p.includes("test") || p.includes("spec"))
  const hasFixWord = /\b(fix|bug|error|crash|stale|guard|fallback|patch|prevent)\b/i.test(diffText)
  const hasNewFile = files.some((f) => f.code === "A")

  const type = allDocs
    ? "docs"
    : allTests
      ? "test"
      : hasFixWord
        ? "fix"
        : hasNewFile
          ? "feat"
          : "chore"

  const firstParts = files[0].path.split("/")
  const scopeRaw = firstParts.length > 1 ? firstParts[0].replace(/[^a-zA-Z0-9_-]/g, "") : ""
  const scope = scopeRaw && scopeRaw.length <= 16 ? `(${scopeRaw})` : ""

  if (files.length === 1) {
    const verb = files[0].code === "A" ? "add" : files[0].code === "D" ? "remove" : "update"
    return `${type}${scope}: ${verb} ${firstParts[firstParts.length - 1]}`
  }
  const primary = firstParts[firstParts.length - 1]
  return `${type}${scope}: update ${primary} and ${files.length - 1} more file${files.length - 1 === 1 ? "" : "s"}`
}

export async function generateCommitMessage(cwd: string): Promise<{ message: string; source: "deterministic" }> {
  const st = await getGitStatus(cwd)
  const targetFiles = st.staged.length > 0 ? st.staged : [...st.unstaged, ...st.untracked]
  const diffRes = await runGit(
    st.staged.length > 0 ? ["diff", "--cached", "--unified=0"] : ["diff", "--unified=0"],
    cwd,
  )
  const message = buildDeterministicCommitMessage(targetFiles, diffRes.stdout.slice(0, 8_000))
  return { message, source: "deterministic" }
}

export async function pullRepo(cwd: string): Promise<{ output: string; status: GitStatusSnapshot }> {
  const res = await runGit(["pull", "--ff-only"], cwd, 45_000)
  if (!res.ok) throw new Error(res.stderr || res.stdout || "Git pull failed")
  return { output: (res.stdout || res.stderr || "Already up to date.").trim(), status: await getGitStatus(cwd) }
}

export async function pushRepo(
  cwd: string,
  opts: { force?: boolean; confirmForce?: boolean } = {},
): Promise<{ output: string; status: GitStatusSnapshot }> {
  if (opts.force && !opts.confirmForce) {
    throw new Error("Force push blocked: explicit confirmForce is required.")
  }
  const st = await getGitStatus(cwd)
  if (!st.isRepo) throw new Error("Not a Git repository")

  const args = ["push"]
  if (opts.force && opts.confirmForce) {
    args.push("--force-with-lease")
  }
  if (!st.upstream && st.branch && st.branch !== "HEAD") {
    args.push("-u", "origin", st.branch)
  }
  const res = await runGit(args, cwd, 60_000)
  if (!res.ok) throw new Error(res.stderr || res.stdout || "Git push failed")
  return { output: (res.stdout || res.stderr || "Pushed successfully.").trim(), status: await getGitStatus(cwd) }
}

export async function getGitLog(cwd: string, limit = 40): Promise<GitCommitEntry[]> {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 40))
  const sepUnit = "\x1f"
  const sepRec = "\x1e"
  const fmt = `%H${sepUnit}%h${sepUnit}%an${sepUnit}%ae${sepUnit}%aI${sepUnit}%ar${sepUnit}%s${sepRec}`
  const res = await runGit(["log", `-n`, String(safeLimit), `--pretty=format:${fmt}`], cwd)
  if (!res.ok || !res.stdout.trim()) return []
  return res.stdout
    .split(sepRec)
    .map((r) => r.trim())
    .filter(Boolean)
    .map((rec) => {
      const [hash, shortHash, author, email, dateIso, relativeTime, subject] = rec.split(sepUnit)
      return {
        hash: hash || "",
        shortHash: shortHash || "",
        author: author || "",
        email: email || "",
        dateIso: dateIso || "",
        relativeTime: relativeTime || "",
        subject: subject || "",
      }
    })
}

export async function createBranch(
  cwd: string,
  name: string,
  checkout = true,
): Promise<GitStatusSnapshot> {
  const clean = name.trim()
  if (!isValidBranchName(clean)) throw new Error("Invalid branch name")
  const args = checkout ? ["checkout", "-b", clean] : ["branch", clean]
  const res = await runGit(args, cwd)
  if (!res.ok) throw new Error(res.stderr || "Failed to create branch")
  return getGitStatus(cwd)
}

export async function deleteBranch(
  cwd: string,
  name: string,
  force = false,
): Promise<GitStatusSnapshot> {
  const clean = name.trim()
  if (!isValidBranchName(clean)) throw new Error("Invalid branch name")
  const res = await runGit(["branch", force ? "-D" : "-d", clean], cwd)
  if (!res.ok) throw new Error(res.stderr || "Failed to delete branch")
  return getGitStatus(cwd)
}

export async function mergeBranch(cwd: string, name: string): Promise<{ output: string; status: GitStatusSnapshot }> {
  const clean = name.trim()
  if (!isValidBranchName(clean)) throw new Error("Invalid branch name")
  const res = await runGit(["merge", clean], cwd)
  if (!res.ok) throw new Error(res.stderr || res.stdout || "Merge failed")
  return { output: (res.stdout || "Merged cleanly.").trim(), status: await getGitStatus(cwd) }
}

export async function listStashes(cwd: string): Promise<GitStashEntry[]> {
  const res = await runGit(["stash", "list", "--pretty=format:%gd%x1f%gs"], cwd)
  if (!res.ok || !res.stdout.trim()) return []
  return res.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line, index) => {
      const [ref, message] = line.split("\x1f")
      return { index, ref: ref || `stash@{${index}}`, message: message || "" }
    })
}

export async function saveStash(
  cwd: string,
  message = "",
  includeUntracked = true,
): Promise<GitStatusSnapshot> {
  const args = ["stash", "push"]
  if (includeUntracked) args.push("-u")
  if (message.trim()) args.push("-m", message.trim())
  const res = await runGit(args, cwd)
  if (!res.ok) throw new Error(res.stderr || "Failed to stash changes")
  return getGitStatus(cwd)
}

export async function popStash(cwd: string, index = 0): Promise<GitStatusSnapshot> {
  const safeIdx = Math.max(0, Math.floor(Number(index) || 0))
  const res = await runGit(["stash", "pop", `stash@{${safeIdx}}`], cwd)
  if (!res.ok) throw new Error(res.stderr || "Failed to pop stash")
  return getGitStatus(cwd)
}

export async function dropStash(cwd: string, index = 0): Promise<GitStashEntry[]> {
  const safeIdx = Math.max(0, Math.floor(Number(index) || 0))
  const res = await runGit(["stash", "drop", `stash@{${safeIdx}}`], cwd)
  if (!res.ok) throw new Error(res.stderr || "Failed to drop stash")
  return listStashes(cwd)
}

export async function initRepo(cwd: string): Promise<GitStatusSnapshot> {
  let res = await runGit(["init", "-b", "main"], cwd)
  if (!res.ok) {
    res = await runGit(["init"], cwd)
    if (!res.ok) throw new Error(res.stderr || "Failed to initialize git repository")
  }
  return getGitStatus(cwd)
}
