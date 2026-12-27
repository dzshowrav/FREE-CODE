/**
 * Phase 2 (next8.md): Backend Root Workspace Registry, Directory Browser & Real `git clone`
 *
 * Single source of truth: `~/.config/opencode/workspaces.json` (mirrored on Android in
 * SharedPreferences by BootstrapManager.kt for instant cold boot).
 * Uses atomic temp -> rename writes and NEVER deletes user files on disk when removing
 * a workspace entry from the registry.
 */
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs"
import type http from "node:http"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"

export interface WorkspaceEntry {
  id: string
  name: string
  path: string
  source: "default" | "folder" | "clone"
  repoUrl?: string
  lastOpenedAt: number
  pinned: boolean
  exists: boolean
  writable: boolean
}

export interface WorkspaceState {
  version: number
  activeRoot: string
  activeName: string
  firstRunCompleted: boolean
  lastSelectedAt: number
  workspaces: WorkspaceEntry[]
}

export interface StorageStatusSnapshot {
  granted: boolean
  readable: boolean
  writable: boolean
  sharedPath: string
  homeStoragePath: string
  homeDir: string
  workspaceDir: string
  workspaceName?: string
  sdCards: string[]
  osRestricted: string[]
  apiLevel: number
  error?: string
  updatedAt: number
}

type StoredDoc = {
  version: number
  activeRoot: string
  activeName: string
  firstRunCompleted: boolean
  lastSelectedAt: number
  workspaces: Array<{
    id: string
    name: string
    path: string
    source?: "default" | "folder" | "clone"
    repoUrl?: string
    lastOpenedAt?: number
    pinned?: boolean
  }>
}

let storageSnapshot: StorageStatusSnapshot | null = null

export function getWorkspacesFilePath(): string {
  if (process.env.FREECODE_WORKSPACES_PATH?.trim()) {
    return process.env.FREECODE_WORKSPACES_PATH.trim()
  }
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "workspaces.json")
}

function getDefaultWorkspaceDir(): string {
  return join(homedir(), "workspace")
}

function expandHomePath(raw: string): string {
  const trimmed = String(raw || "").trim()
  if (!trimmed) return ""
  if (trimmed === "~") return homedir()
  if (trimmed.startsWith("~/")) return join(homedir(), trimmed.slice(2))
  return resolve(trimmed)
}

function probeDir(dirPath: string): { exists: boolean; writable: boolean } {
  try {
    if (!dirPath || !existsSync(dirPath)) return { exists: false, writable: false }
    if (!statSync(dirPath).isDirectory()) return { exists: false, writable: false }
    try {
      accessSync(dirPath, constants.W_OK)
      return { exists: true, writable: true }
    } catch {
      return { exists: true, writable: false }
    }
  } catch {
    return { exists: false, writable: false }
  }
}

function normalizeDoc(raw: unknown): StoredDoc {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const listRaw = Array.isArray(obj.workspaces) ? obj.workspaces : []
  const seenPaths = new Set<string>()
  const workspaces: StoredDoc["workspaces"] = []
  for (const item of listRaw) {
    if (!item || typeof item !== "object") continue
    const rec = item as Record<string, unknown>
    const p = expandHomePath(String(rec.path || ""))
    if (!p || seenPaths.has(p)) continue
    seenPaths.add(p)
    const src = rec.source === "clone" || rec.source === "default" ? rec.source : "folder"
    workspaces.push({
      id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `ws_${randomBytes(4).toString("hex")}`,
      name: typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : basename(p) || "workspace",
      path: p,
      source: src,
      ...(typeof rec.repoUrl === "string" && rec.repoUrl.trim() ? { repoUrl: rec.repoUrl.trim() } : {}),
      lastOpenedAt: Number(rec.lastOpenedAt || 0) || Date.now(),
      pinned: Boolean(rec.pinned),
    })
  }

  let activeRoot = expandHomePath(String(obj.activeRoot || process.env.FREECODE_ACTIVE_ROOT || ""))
  const defDir = getDefaultWorkspaceDir()
  if (workspaces.length === 0) {
    const seedPath = activeRoot || defDir
    workspaces.push({
      id: "ws_default",
      name: basename(seedPath) || "workspace",
      path: seedPath,
      source: "default",
      lastOpenedAt: Date.now(),
      pinned: false,
    })
    activeRoot = seedPath
  } else if (activeRoot && !seenPaths.has(activeRoot)) {
    workspaces.unshift({
      id: `ws_${randomBytes(4).toString("hex")}`,
      name: typeof obj.activeName === "string" && obj.activeName.trim() ? obj.activeName.trim() : basename(activeRoot) || "workspace",
      path: activeRoot,
      source: "folder",
      lastOpenedAt: Date.now(),
      pinned: false,
    })
  } else if (!activeRoot) {
    activeRoot = workspaces[0].path
  }

  const activeEntry = workspaces.find((w) => w.path === activeRoot)
  const activeName =
    typeof obj.activeName === "string" && obj.activeName.trim()
      ? obj.activeName.trim()
      : activeEntry?.name || basename(activeRoot) || "workspace"

  return {
    version: 1,
    activeRoot,
    activeName,
    firstRunCompleted: Boolean(obj.firstRunCompleted),
    lastSelectedAt: Number(obj.lastSelectedAt || 0) || Date.now(),
    workspaces,
  }
}

function readStoredDoc(): StoredDoc {
  const file = getWorkspacesFilePath()
  if (!existsSync(file)) {
    return normalizeDoc({})
  }
  try {
    const txt = readFileSync(file, "utf8")
    if (!txt.trim()) return normalizeDoc({})
    return normalizeDoc(JSON.parse(txt))
  } catch {
    return normalizeDoc({})
  }
}

function writeStoredDoc(doc: StoredDoc): void {
  const file = getWorkspacesFilePath()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  const payload = JSON.stringify(doc, null, 2) + "\n"
  writeFileSync(tmp, payload, "utf8")
  renameSync(tmp, file)
}

function hydrateState(doc: StoredDoc): WorkspaceState {
  const sorted = [...doc.workspaces].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
    return (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0)
  })
  return {
    version: 1,
    activeRoot: doc.activeRoot,
    activeName: doc.activeName,
    firstRunCompleted: doc.firstRunCompleted,
    lastSelectedAt: doc.lastSelectedAt,
    workspaces: sorted.map((w) => {
      const status = probeDir(w.path)
      return {
        id: w.id,
        name: w.name,
        path: w.path,
        source: w.source || "folder",
        repoUrl: w.repoUrl,
        lastOpenedAt: w.lastOpenedAt || 0,
        pinned: Boolean(w.pinned),
        exists: status.exists,
        writable: status.writable,
      }
    }),
  }
}

export function getWorkspaceState(): WorkspaceState {
  return hydrateState(readStoredDoc())
}

export function getActiveRootDir(fallback?: string): string {
  const doc = readStoredDoc()
  if (doc.activeRoot) {
    const status = probeDir(doc.activeRoot)
    if (status.exists) return doc.activeRoot
  }
  const envRoot = process.env.FREECODE_ACTIVE_ROOT?.trim()
  if (envRoot && probeDir(envRoot).exists) return envRoot
  return fallback || process.cwd()
}

export function resolveRequestRootDir(req: http.IncomingMessage, fallback?: string): string {
  const rawHdr = req.headers["x-opencode-directory"]
  if (typeof rawHdr === "string" && rawHdr.trim()) {
    try {
      const decoded = decodeURIComponent(rawHdr.trim())
      const expanded = expandHomePath(decoded)
      if (expanded && probeDir(expanded).exists) return expanded
    } catch {
      // Ignore malformed header and fall through to active root
    }
  }
  return getActiveRootDir(fallback)
}

export function openOrCreateWorkspace(input: {
  name?: string
  path: string
  createIfMissing?: boolean
  source?: "default" | "folder" | "clone"
  repoUrl?: string
}): WorkspaceState {
  const expanded = expandHomePath(input.path)
  if (!expanded) throw new Error("Directory path is required")
  if (!existsSync(expanded)) {
    if (input.createIfMissing !== false) {
      mkdirSync(expanded, { recursive: true })
    } else {
      throw new Error(`Directory does not exist: ${expanded}`)
    }
  }
  if (!statSync(expanded).isDirectory()) {
    throw new Error(`Path is not a directory: ${expanded}`)
  }

  const label = (input.name || "").trim() || basename(expanded) || "workspace"
  const now = Date.now()
  const doc = readStoredDoc()
  const existing = doc.workspaces.find((w) => w.path === expanded)
  if (existing) {
    existing.name = label
    existing.lastOpenedAt = now
    if (input.repoUrl) existing.repoUrl = input.repoUrl
    if (input.source) existing.source = input.source
  } else {
    doc.workspaces.unshift({
      id: `ws_${randomBytes(5).toString("hex")}`,
      name: label,
      path: expanded,
      source: input.source || "folder",
      ...(input.repoUrl ? { repoUrl: input.repoUrl } : {}),
      lastOpenedAt: now,
      pinned: false,
    })
  }
  doc.activeRoot = expanded
  doc.activeName = label
  doc.firstRunCompleted = true
  doc.lastSelectedAt = now
  writeStoredDoc(doc)
  return hydrateState(doc)
}

export function selectActiveWorkspace(input: { id?: string; path?: string }): WorkspaceState {
  const doc = readStoredDoc()
  const target = input.id
    ? doc.workspaces.find((w) => w.id === input.id)
    : input.path
      ? doc.workspaces.find((w) => w.path === expandHomePath(input.path || ""))
      : undefined
  if (!target) {
    if (input.path) {
      return openOrCreateWorkspace({ path: input.path, createIfMissing: false })
    }
    throw new Error("Workspace not found")
  }
  const now = Date.now()
  target.lastOpenedAt = now
  doc.activeRoot = target.path
  doc.activeName = target.name
  doc.firstRunCompleted = true
  doc.lastSelectedAt = now
  writeStoredDoc(doc)
  return hydrateState(doc)
}

export function updateWorkspaceEntry(
  id: string,
  patch: { name?: string; pinned?: boolean },
): WorkspaceState {
  const doc = readStoredDoc()
  const entry = doc.workspaces.find((w) => w.id === id)
  if (!entry) throw new Error("Workspace not found")
  if (typeof patch.name === "string" && patch.name.trim()) {
    entry.name = patch.name.trim().slice(0, 80)
    if (doc.activeRoot === entry.path) doc.activeName = entry.name
  }
  if (typeof patch.pinned === "boolean") {
    entry.pinned = patch.pinned
  }
  writeStoredDoc(doc)
  return hydrateState(doc)
}

export function removeWorkspaceEntry(id: string): WorkspaceState {
  const doc = readStoredDoc()
  const idx = doc.workspaces.findIndex((w) => w.id === id)
  if (idx === -1) throw new Error("Workspace not found")
  const [removed] = doc.workspaces.splice(idx, 1)
  if (removed && doc.activeRoot === removed.path) {
    if (doc.workspaces.length > 0) {
      doc.activeRoot = doc.workspaces[0].path
      doc.activeName = doc.workspaces[0].name
    } else {
      doc.activeRoot = ""
      doc.activeName = ""
    }
  }
  writeStoredDoc(doc)
  return hydrateState(doc)
}

export function markWelcomeDismissed(firstRunCompleted = true): WorkspaceState {
  const doc = readStoredDoc()
  doc.firstRunCompleted = firstRunCompleted
  writeStoredDoc(doc)
  return hydrateState(doc)
}

export function browseDirectories(rawPath?: string): {
  path: string
  parent: string | null
  canWrite: boolean
  dirs: Array<{ name: string; path: string }>
  quickRoots: Array<{ label: string; path: string }>
} {
  const fallback = getActiveRootDir(homedir())
  const target = expandHomePath(rawPath || fallback) || homedir()
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    throw new Error(`Directory not accessible: ${target}`)
  }
  const dirs: Array<{ name: string; path: string }> = []
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      dirs.push({ name: entry.name, path: join(target, entry.name) })
    }
  }
  dirs.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))

  const parentPath = dirname(target)
  const quickCandidates: Array<{ label: string; path: string }> = [
    { label: "Home", path: homedir() },
    { label: "Workspace", path: getDefaultWorkspaceDir() },
    { label: "Internal Storage", path: "/storage/emulated/0" },
    { label: "Downloads", path: "/storage/emulated/0/Download" },
  ]
  const quickRoots = quickCandidates.filter((q) => probeDir(q.path).exists)
  return {
    path: target,
    parent: parentPath !== target ? parentPath : null,
    canWrite: probeDir(target).writable,
    dirs: dirs.slice(0, 200),
    quickRoots,
  }
}

export function validateGitCloneUrl(rawUrl: string): string {
  const url = String(rawUrl || "").trim()
  if (!url) throw new Error("Repository URL is required")
  if (url.startsWith("-") || /[\s\r\n\0]/.test(url)) {
    throw new Error("Invalid repository URL")
  }
  const ok =
    /^https?:\/\/\S+$/i.test(url) ||
    /^ssh:\/\/\S+$/i.test(url) ||
    /^git:\/\/\S+$/i.test(url) ||
    /^git@[a-zA-Z0-9._-]+:\S+$/.test(url)
  if (!ok) {
    throw new Error("Only https://, http://, ssh://, git://, or git@ URLs are allowed")
  }
  return url
}

function checkGitBinary(): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolveDone) => {
    const proc = spawn("git", ["--version"], { stdio: "ignore", env: process.env })
    proc.on("error", () => resolveDone({ ok: false, error: "git is not installed — run `pkg install git` in Terminal." }))
    proc.on("close", (code) =>
      resolveDone(code === 0 ? { ok: true } : { ok: false, error: "git check failed — run `pkg install git` in Terminal." }),
    )
  })
}

export async function startGitCloneJob(opts: {
  url: string
  destDir: string
  folderName?: string
  emitEvent: (type: string, data: Record<string, unknown>) => void
}): Promise<{ ok: boolean; jobId?: string; repoName?: string; targetDir?: string; state?: WorkspaceState; error?: string; installHint?: string }> {
  const cleanUrl = validateGitCloneUrl(opts.url)
  const baseDest = expandHomePath(opts.destDir)
  if (!baseDest) throw new Error("Local destination directory is required")
  mkdirSync(baseDest, { recursive: true })

  const inferred = (cleanUrl.split("/").pop() || "cloned-repo").replace(/\.git$/i, "").replace(/[^a-zA-Z0-9._-]/g, "-") || "cloned-repo"
  const repoName = (opts.folderName || "").trim().replace(/[/\\]/g, "") || inferred
  const targetDir = join(baseDest, repoName)
  if (existsSync(targetDir)) {
    return { ok: false, error: `Destination already exists: ${targetDir}` }
  }

  const gitCheck = await checkGitBinary()
  if (!gitCheck.ok) {
    return { ok: false, error: gitCheck.error, installHint: "pkg install git" }
  }

  const jobId = `clone_${randomBytes(4).toString("hex")}`
  opts.emitEvent("freecode.workspace.clone.progress", {
    jobId,
    repoName,
    destDir: targetDir,
    percent: 5,
    line: `Cloning ${cleanUrl}...`,
    status: "running",
  })

  return await new Promise((resolveDone) => {
    const proc = spawn("git", ["clone", "--progress", "--", cleanUrl, targetDir], {
      cwd: baseDest,
      env: process.env,
    })
    let lastErr = ""
    let lastPct = 10

    const onChunk = (buf: Buffer) => {
      const txt = buf.toString("utf8")
      const lines = txt.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean)
      for (const line of lines) {
        const pctMatch = line.match(/(\d{1,3})%/)
        if (pctMatch) {
          lastPct = Math.min(98, Math.max(lastPct, Number(pctMatch[1])))
        }
        lastErr = line
        opts.emitEvent("freecode.workspace.clone.progress", {
          jobId,
          repoName,
          destDir: targetDir,
          percent: lastPct,
          line,
          status: "running",
        })
      }
    }

    proc.stdout?.on("data", onChunk)
    proc.stderr?.on("data", onChunk)
    proc.on("error", (err) => {
      opts.emitEvent("freecode.workspace.clone.progress", {
        jobId,
        repoName,
        destDir: targetDir,
        percent: lastPct,
        line: err.message,
        status: "error",
        error: err.message,
      })
      resolveDone({ ok: false, jobId, error: err.message })
    })
    proc.on("close", (code) => {
      if (code === 0) {
        const state = openOrCreateWorkspace({
          name: repoName,
          path: targetDir,
          createIfMissing: false,
          source: "clone",
          repoUrl: cleanUrl,
        })
        opts.emitEvent("freecode.workspace.clone.progress", {
          jobId,
          repoName,
          destDir: targetDir,
          percent: 100,
          line: `Cloned ${repoName}`,
          status: "done",
        })
        opts.emitEvent("freecode.workspace.updated", state as unknown as Record<string, unknown>)
        resolveDone({ ok: true, jobId, repoName, targetDir, state })
      } else {
        const msg = lastErr || `git clone exited with code ${code}`
        opts.emitEvent("freecode.workspace.clone.progress", {
          jobId,
          repoName,
          destDir: targetDir,
          percent: lastPct,
          line: msg,
          status: "error",
          error: msg,
        })
        resolveDone({ ok: false, jobId, error: msg })
      }
    })
  })
}

export function getStorageStatusSnapshot(): StorageStatusSnapshot {
  if (storageSnapshot) return storageSnapshot
  const sharedPath = process.env.FREECODE_STORAGE_ROOT || "/storage/emulated/0"
  const activeRoot = getActiveRootDir(homedir())
  const sharedProbe = probeDir(sharedPath)
  const granted = process.env.FREECODE_STORAGE_GRANTED === "true" || sharedProbe.writable
  return {
    granted,
    readable: sharedProbe.exists,
    writable: sharedProbe.writable,
    sharedPath,
    homeStoragePath: join(homedir(), "storage"),
    homeDir: homedir(),
    workspaceDir: activeRoot,
    workspaceName: basename(activeRoot) || "workspace",
    sdCards: [],
    osRestricted: [
      "/data/data/<other-app>",
      "/storage/emulated/0/Android/data/<other-app> (Android 11+)",
      "/storage/emulated/0/Android/obb/<other-app> (Android 11+)",
    ],
    apiLevel: 0,
    updatedAt: Date.now(),
  }
}

export function updateStorageStatusSnapshot(raw: Record<string, unknown>): StorageStatusSnapshot {
  const prev = getStorageStatusSnapshot()
  storageSnapshot = {
    granted: typeof raw.granted === "boolean" ? raw.granted : prev.granted,
    readable: typeof raw.readable === "boolean" ? raw.readable : prev.readable,
    writable: typeof raw.writable === "boolean" ? raw.writable : prev.writable,
    sharedPath: typeof raw.sharedPath === "string" && raw.sharedPath ? raw.sharedPath : prev.sharedPath,
    homeStoragePath: typeof raw.homeStoragePath === "string" && raw.homeStoragePath ? raw.homeStoragePath : prev.homeStoragePath,
    homeDir: typeof raw.homeDir === "string" && raw.homeDir ? raw.homeDir : prev.homeDir,
    workspaceDir: typeof raw.workspaceDir === "string" && raw.workspaceDir ? raw.workspaceDir : prev.workspaceDir,
    workspaceName: typeof raw.workspaceName === "string" ? raw.workspaceName : prev.workspaceName,
    sdCards: Array.isArray(raw.sdCards) ? raw.sdCards.map(String) : prev.sdCards,
    osRestricted: Array.isArray(raw.osRestricted) ? raw.osRestricted.map(String) : prev.osRestricted,
    apiLevel: typeof raw.apiLevel === "number" ? raw.apiLevel : prev.apiLevel,
    ...(typeof raw.error === "string" ? { error: raw.error } : {}),
    updatedAt: Date.now(),
  }
  return storageSnapshot
}
