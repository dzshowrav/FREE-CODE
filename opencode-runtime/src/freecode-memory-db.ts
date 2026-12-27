/**
 * next9.md Step 1: Zero-Token Memory Database (`~/.config/opencode/memory/memory.db`)
 *
 * Separate SQLite + FTS5 database (NOT OpenCode's opencode.db) with:
 * - PRAGMA journal_mode = WAL & PRAGMA synchronous = FULL (crash-safe durability)
 * - Scoped directories (`USER.md`, `global.md`, `device.md`, `projects/`, `languages/`, `frameworks/`, `categories/`)
 * - Auto-seeded `.gitignore` keeping `memory.db*` out of Git
 * - FTS5 virtual tables (`events_fts`, `memory_fts`) kept synced by SQLite triggers
 * - User override: NO secret removal on raw `events.content` (kept app-private & Git-ignored)
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const DEFAULT_PROMPT_CHAR_CAP = 2000
export const MEMORY_SCOPES = [
  "user",
  "global",
  "device",
  "project",
  "language",
  "framework",
  "category",
  "target",
  "session",
] as const

export type MemoryScope = (typeof MEMORY_SCOPES)[number]

export interface MemoryDbStatus {
  rootDir: string
  dbPath: string
  journalMode: string
  synchronous: number
  fts5Ready: boolean
  promptCharCap: number
  bengaliFlagEnabled: boolean
  mcpSyncEnabled: boolean
  counts: {
    sessions: number
    events: number
    proposals: number
    pendingProposals: number
    entries: number
    links: number
    mcpOutbox: number
  }
  scopes: readonly MemoryScope[]
}

const DEFAULT_USER_MD = `# User Preferences

## Hard rules
- When writing Bengali, never use Bengali script. Always write romanized Bengali (Banglish) in English letters.
`

const DEFAULT_MEMORY_GITIGNORE = `# Never commit raw zero-token memory SQLite database (may contain verbatim logs)
memory.db
memory.db-wal
memory.db-shm
`

export function getZeroTokenMemoryRoot(): string {
  if (process.env.FREECODE_MEMORY_DIR?.trim()) {
    return process.env.FREECODE_MEMORY_DIR.trim()
  }
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "memory")
}

export function getMemoryDbPath(): string {
  return join(getZeroTokenMemoryRoot(), "memory.db")
}

export function ensureMemoryLayout(): { rootDir: string; dbPath: string } {
  const rootDir = getZeroTokenMemoryRoot()
  mkdirSync(rootDir, { recursive: true })
  for (const sub of ["projects", "languages", "frameworks", "categories", "skills"]) {
    mkdirSync(join(rootDir, sub), { recursive: true })
  }
  const userMd = join(rootDir, "USER.md")
  if (!existsSync(userMd)) {
    writeFileSync(userMd, DEFAULT_USER_MD, "utf8")
  }
  for (const [file, heading] of [
    ["global.md", "# Global Rules\n"],
    ["device.md", "# Device & Android Quirks\n"],
  ] as const) {
    const p = join(rootDir, file)
    if (!existsSync(p)) writeFileSync(p, heading, "utf8")
  }
  const gi = join(rootDir, ".gitignore")
  if (!existsSync(gi)) {
    writeFileSync(gi, DEFAULT_MEMORY_GITIGNORE, "utf8")
  } else {
    const txt = readFileSync(gi, "utf8")
    if (!txt.includes("memory.db")) {
      writeFileSync(gi, `${txt.trimEnd()}\n${DEFAULT_MEMORY_GITIGNORE}`, "utf8")
    }
  }
  return { rootDir, dbPath: join(rootDir, "memory.db") }
}

type SqliteLike = {
  exec: (sql: string) => void
  prepare: (sql: string) => {
    run: (...args: Array<string | number | null>) => { changes?: number | bigint; lastInsertRowid?: number | bigint }
    get: (...args: Array<string | number | null>) => Record<string, unknown> | undefined
    all?: (...args: Array<string | number | null>) => Array<Record<string, unknown>>
  }
  close: () => void
}

async function openMemorySqlite(dbPath: string): Promise<SqliteLike> {
  // Works seamlessly on Node 22+/24+ (`node:sqlite`) AND Bun (`bun:sqlite`)
  try {
    const mod = (await import("node:sqlite")) as { DatabaseSync?: new (p: string) => SqliteLike }
    if (mod.DatabaseSync) return new mod.DatabaseSync(dbPath)
  } catch {
    // Fallback for Bun smoke tests
  }
  const bunMod = (await import("bun:sqlite" as string)) as { Database: new (p: string) => SqliteLike }
  return new bunMod.Database(dbPath)
}

export async function initMemoryDb(): Promise<{ rootDir: string; dbPath: string; fts5Ready: boolean }> {
  const { rootDir, dbPath } = ensureMemoryLayout()
  const db = await openMemorySqlite(dbPath)
  let fts5Ready = false
  try {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;

      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_path TEXT NOT NULL DEFAULT '',
        external_id TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL REFERENCES sessions(id),
        kind TEXT NOT NULL,
        content TEXT NOT NULL,
        exit_code INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_zm_events_session ON events(session_id, created_at);

      CREATE TABLE IF NOT EXISTS proposals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER,
        target TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'global',
        scope_key TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_zm_proposals_status ON proposals(status, created_at);

      CREATE TABLE IF NOT EXISTS memory_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL,
        scope_key TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        aliases TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        session_id INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_zm_entries_scope ON memory_entries(scope, scope_key);

      CREATE TABLE IF NOT EXISTS memory_links (
        from_id INTEGER NOT NULL REFERENCES memory_entries(id) ON DELETE CASCADE,
        to_id INTEGER NOT NULL REFERENCES memory_entries(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        PRIMARY KEY (from_id, to_id, kind)
      );

      CREATE TABLE IF NOT EXISTS mcp_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_id INTEGER NOT NULL REFERENCES memory_entries(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memory_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)

    // Default settings (idempotent)
    const ins = db.prepare("INSERT OR IGNORE INTO memory_settings (key, value) VALUES (?, ?)")
    ins.run("prompt_char_cap", String(DEFAULT_PROMPT_CHAR_CAP))
    ins.run("bengali_flag_enabled", "1")
    ins.run("mcp_sync_enabled", "0")

    // FTS5 virtual tables + automatic sync triggers
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
        content,
        content='events',
        content_rowid='id',
        tokenize='porter unicode61'
      );
      CREATE TRIGGER IF NOT EXISTS trg_events_ai AFTER INSERT ON events BEGIN
        INSERT INTO events_fts(rowid, content) VALUES (new.id, new.content);
      END;
      CREATE TRIGGER IF NOT EXISTS trg_events_ad AFTER DELETE ON events BEGIN
        INSERT INTO events_fts(events_fts, rowid, content) VALUES ('delete', old.id, old.content);
      END;
      CREATE TRIGGER IF NOT EXISTS trg_events_au AFTER UPDATE ON events BEGIN
        INSERT INTO events_fts(events_fts, rowid, content) VALUES ('delete', old.id, old.content);
        INSERT INTO events_fts(rowid, content) VALUES (new.id, new.content);
      END;

      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
        title,
        aliases,
        tags,
        content,
        scope,
        scope_key,
        content='memory_entries',
        content_rowid='id',
        tokenize='porter unicode61'
      );
      CREATE TRIGGER IF NOT EXISTS trg_entries_ai AFTER INSERT ON memory_entries BEGIN
        INSERT INTO memory_fts(rowid, title, aliases, tags, content, scope, scope_key)
        VALUES (new.id, new.title, new.aliases, new.tags, new.content, new.scope, new.scope_key);
      END;
      CREATE TRIGGER IF NOT EXISTS trg_entries_ad AFTER DELETE ON memory_entries BEGIN
        INSERT INTO memory_fts(memory_fts, rowid, title, aliases, tags, content, scope, scope_key)
        VALUES ('delete', old.id, old.title, old.aliases, old.tags, old.content, old.scope, old.scope_key);
      END;
      CREATE TRIGGER IF NOT EXISTS trg_entries_au AFTER UPDATE ON memory_entries BEGIN
        INSERT INTO memory_fts(memory_fts, rowid, title, aliases, tags, content, scope, scope_key)
        VALUES ('delete', old.id, old.title, old.aliases, old.tags, old.content, old.scope, old.scope_key);
        INSERT INTO memory_fts(rowid, title, aliases, tags, content, scope, scope_key)
        VALUES (new.id, new.title, new.aliases, new.tags, new.content, new.scope, new.scope_key);
      END;
    `)
    fts5Ready = true
  } finally {
    db.close()
  }
  return { rootDir, dbPath, fts5Ready }
}

function getSetting(db: SqliteLike, key: string, fallback: string): string {
  const row = db.prepare("SELECT value FROM memory_settings WHERE key = ?").get(key)
  return row && typeof row.value === "string" ? row.value : fallback
}

function countTable(db: SqliteLike, sql: string): number {
  const row = db.prepare(sql).get()
  return Number(row?.c ?? 0)
}

export async function getMemoryDbStatus(): Promise<MemoryDbStatus> {
  const { rootDir, dbPath, fts5Ready } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const jmRow = db.prepare("PRAGMA journal_mode").get()
    const syncRow = db.prepare("PRAGMA synchronous").get()
    const promptCharCap = Math.max(0, Number.parseInt(getSetting(db, "prompt_char_cap", String(DEFAULT_PROMPT_CHAR_CAP)), 10) || 0)
    const bengaliFlagEnabled = getSetting(db, "bengali_flag_enabled", "1") === "1"
    const mcpSyncEnabled = getSetting(db, "mcp_sync_enabled", "0") === "1"
    return {
      rootDir,
      dbPath,
      journalMode: String(jmRow?.journal_mode || "unknown"),
      synchronous: Number(syncRow?.synchronous ?? -1),
      fts5Ready,
      promptCharCap,
      bengaliFlagEnabled,
      mcpSyncEnabled,
      counts: {
        sessions: countTable(db, "SELECT COUNT(*) AS c FROM sessions"),
        events: countTable(db, "SELECT COUNT(*) AS c FROM events"),
        proposals: countTable(db, "SELECT COUNT(*) AS c FROM proposals"),
        pendingProposals: countTable(db, "SELECT COUNT(*) AS c FROM proposals WHERE status = 'pending'"),
        entries: countTable(db, "SELECT COUNT(*) AS c FROM memory_entries"),
        links: countTable(db, "SELECT COUNT(*) AS c FROM memory_links"),
        mcpOutbox: countTable(db, "SELECT COUNT(*) AS c FROM mcp_outbox"),
      },
      scopes: MEMORY_SCOPES,
    }
  } finally {
    db.close()
  }
}

export type MemoryEventKind = "user" | "assistant" | "command" | "output" | "error"

export interface MemoryEventRecord {
  id: number
  sessionId: number
  sessionExternalId?: string
  kind: MemoryEventKind
  content: string
  exitCode: number | null
  createdAt: number
}

export interface MemoryProposalRecord {
  id: number
  sessionId: number | null
  target: "memory" | "user" | "skill"
  scope: MemoryScope
  scopeKey: string
  content: string
  status: "pending" | "approved" | "rejected"
  createdAt: number
}

function tokenizeCommand(cmd: string): string[] {
  return cmd
    .toLowerCase()
    .replace(/[;&|><()"'`]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^-+$/.test(t))
}

function normalizeCommandKey(cmd: string): string {
  return cmd.trim().replace(/\s+/g, " ")
}

function baseCommandBin(token: string): string {
  const leaf = token.split("/").pop() || token
  if (leaf === "apt-get") return "apt"
  return leaf
}

function areCommandsSimilar(failedCmd: string, fixedCmd: string): boolean {
  const a = normalizeCommandKey(failedCmd)
  const b = normalizeCommandKey(fixedCmd)
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) return false
  const ta = tokenizeCommand(a)
  const tb = tokenizeCommand(b)
  if (ta.length === 0 || tb.length === 0) return false
  const sameBin = baseCommandBin(ta[0]) === baseCommandBin(tb[0])
  if (!sameBin) return false
  if (ta.length === 1 || tb.length === 1) return true
  const sa = new Set(ta)
  const sb = new Set(tb)
  let overlap = 0
  for (const tok of sa) {
    if (sb.has(tok)) overlap++
  }
  const union = new Set([...sa, ...sb]).size
  return union > 0 && overlap / union >= 0.25
}

function mapProposalRow(r: Record<string, unknown>): MemoryProposalRecord {
  const targetRaw = String(r.target || "memory")
  const target: "memory" | "user" | "skill" =
    targetRaw === "user" || targetRaw === "skill" ? targetRaw : "memory"
  const statusRaw = String(r.status || "pending")
  const status: "pending" | "approved" | "rejected" =
    statusRaw === "approved" || statusRaw === "rejected" ? statusRaw : "pending"
  return {
    id: Number(r.id),
    sessionId: r.session_id == null ? null : Number(r.session_id),
    target,
    scope: normalizeScope(String(r.scope || "global")),
    scopeKey: String(r.scope_key || ""),
    content: String(r.content || ""),
    status,
    createdAt: Number(r.created_at || 0),
  }
}

function detectProposalsAfterCommandSuccess(
  db: SqliteLike,
  sessionId: number,
  succeededRaw: string,
): MemoryProposalRecord[] {
  const created: MemoryProposalRecord[] = []
  const succeeded = normalizeCommandKey(succeededRaw)
  if (!succeeded) return created

  const existsStmt = db.prepare(
    "SELECT id FROM proposals WHERE target = ? AND content = ? AND status IN ('pending', 'approved') LIMIT 1",
  )
  const insertStmt = db.prepare(
    "INSERT INTO proposals (session_id, target, scope, scope_key, content, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
  )

  const recentStmt = db.prepare(
    "SELECT id, content, exit_code FROM events WHERE session_id = ? AND kind = 'command' ORDER BY id DESC LIMIT 12",
  )
  const recentRows = recentStmt.all ? recentStmt.all(sessionId) : []

  // Rule 1: A command fails, then a similar one succeeds -> propose fix as memory entry
  const lastFailed = recentRows
    .slice(1)
    .find((r) => typeof r.exit_code === "number" && Number(r.exit_code) !== 0)
  if (lastFailed) {
    const failedCmd = normalizeCommandKey(String(lastFailed.content || ""))
    if (failedCmd && areCommandsSimilar(failedCmd, succeeded)) {
      const text = `Fix for \`${failedCmd}\` -> \`${succeeded}\``
      if (!existsStmt.get("memory", text)) {
        const sug = suggestScopeFromText(`${failedCmd} ${succeeded}`)
        const now = Date.now()
        const ins = insertStmt.run(sessionId, "memory", sug.scope, sug.scopeKey, text, now)
        created.push({
          id: Number(ins.lastInsertRowid),
          sessionId,
          target: "memory",
          scope: sug.scope,
          scopeKey: sug.scopeKey,
          content: text,
          status: "pending",
          createdAt: now,
        })
      }
    }
  }

  // Rule 2: The same command sequence (2+ consecutive exit-0 commands) appears in 3 distinct sessions -> propose as skill
  const sessionOkStmt = db.prepare(
    "SELECT content FROM events WHERE session_id = ? AND kind = 'command' AND exit_code = 0 ORDER BY id ASC LIMIT 60",
  )
  const sessionOkRows = sessionOkStmt.all ? sessionOkStmt.all(sessionId) : []
  const dedupSessionCmds: string[] = []
  for (const r of sessionOkRows) {
    const c = normalizeCommandKey(String(r.content || ""))
    if (!c) continue
    if (dedupSessionCmds[dedupSessionCmds.length - 1] !== c) dedupSessionCmds.push(c)
  }
  if (dedupSessionCmds.length >= 2) {
    const prevCmd = dedupSessionCmds[dedupSessionCmds.length - 2]
    const lastCmd = dedupSessionCmds[dedupSessionCmds.length - 1]
    if (prevCmd && lastCmd && prevCmd !== lastCmd) {
      const candStmt = db.prepare(
        "SELECT DISTINCT session_id FROM events WHERE kind = 'command' AND exit_code = 0 AND LOWER(TRIM(content)) = LOWER(?)",
      )
      const candidateSessions = candStmt.all ? candStmt.all(lastCmd) : []
      let matchSessions = 0
      const pairStmt = db.prepare(
        "SELECT content FROM events WHERE session_id = ? AND kind = 'command' AND exit_code = 0 ORDER BY id ASC LIMIT 80",
      )
      for (const srow of candidateSessions) {
        const sid = Number(srow.session_id)
        const pairRows = pairStmt.all ? pairStmt.all(sid) : []
        const cmds = pairRows
          .map((x) => normalizeCommandKey(String(x.content || "")))
          .filter((c, i, arr) => c && (i === 0 || arr[i - 1] !== c))
        let hasPair = false
        for (let i = 0; i < cmds.length - 1; i++) {
          if (cmds[i].toLowerCase() === prevCmd.toLowerCase() && cmds[i + 1].toLowerCase() === lastCmd.toLowerCase()) {
            hasPair = true
            break
          }
        }
        if (hasPair) matchSessions++
      }
      if (matchSessions >= 3) {
        const pairLabel = `${prevCmd} -> ${lastCmd}`
        const dupRow = db
          .prepare(
            "SELECT id FROM proposals WHERE target = 'skill' AND content LIKE ? AND status IN ('pending', 'approved') LIMIT 1",
          )
          .get(`%${pairLabel}`)
        if (!dupRow) {
          const text = `Repeated workflow (${matchSessions} sessions): ${pairLabel}`
          const now = Date.now()
          const ins = insertStmt.run(sessionId, "skill", "global", "", text, now)
          created.push({
            id: Number(ins.lastInsertRowid),
            sessionId,
            target: "skill",
            scope: "global",
            scopeKey: "",
            content: text,
            status: "pending",
            createdAt: now,
          })
        }
      }
    }
  }

  return created
}

export async function logMemoryEvent(input: {
  sessionExternalId?: string
  projectPath?: string
  kind: MemoryEventKind
  content: string
  exitCode?: number | null
}): Promise<{ id: number; sessionId: number; createdProposals: MemoryProposalRecord[] }> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const extId = (input.sessionExternalId || "default").trim() || "default"
    const proj = (input.projectPath || "").trim()
    let sessRow = db
      .prepare("SELECT id FROM sessions WHERE external_id = ? ORDER BY id DESC LIMIT 1")
      .get(extId)
    let sessionId: number
    if (sessRow && Number(sessRow.id) > 0) {
      sessionId = Number(sessRow.id)
    } else {
      const insSess = db
        .prepare("INSERT INTO sessions (project_path, external_id, created_at) VALUES (?, ?, ?)")
        .run(proj, extId, Date.now())
      sessionId = Number(insSess.lastInsertRowid)
    }
    const validKind: MemoryEventKind =
      input.kind === "user" ||
      input.kind === "assistant" ||
      input.kind === "command" ||
      input.kind === "output" ||
      input.kind === "error"
        ? input.kind
        : "output"
    const exitCodeNum = typeof input.exitCode === "number" ? Math.round(input.exitCode) : null
    const rawContent = String(input.content ?? "")
    // Stored verbatim (NO secret removal — user override in next9.md)
    const insEv = db
      .prepare(
        "INSERT INTO events (session_id, kind, content, exit_code, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(sessionId, validKind, rawContent, exitCodeNum, Date.now())
    const createdProposals =
      validKind === "command" && exitCodeNum === 0
        ? detectProposalsAfterCommandSuccess(db, sessionId, rawContent)
        : []
    return { id: Number(insEv.lastInsertRowid), sessionId, createdProposals }
  } finally {
    db.close()
  }
}

export async function listRecentMemoryEvents(opts?: {
  sessionExternalId?: string
  kind?: string
  limit?: number
}): Promise<MemoryEventRecord[]> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const limit = Math.max(1, Math.min(200, Number(opts?.limit || 50)))
    const conds: string[] = []
    const params: Array<string | number | null> = []
    if (opts?.sessionExternalId?.trim()) {
      conds.push("s.external_id = ?")
      params.push(opts.sessionExternalId.trim())
    }
    if (opts?.kind?.trim()) {
      conds.push("e.kind = ?")
      params.push(opts.kind.trim())
    }
    const where = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : ""
    const sql = `
      SELECT e.id, e.session_id, s.external_id, e.kind, e.content, e.exit_code, e.created_at
      FROM events e
      JOIN sessions s ON s.id = e.session_id
      ${where}
      ORDER BY e.id DESC
      LIMIT ?
    `
    params.push(limit)
    const stmt = db.prepare(sql)
    const rows = stmt.all ? stmt.all(...params) : []
    return rows.map((r) => ({
      id: Number(r.id),
      sessionId: Number(r.session_id),
      sessionExternalId: r.external_id ? String(r.external_id) : undefined,
      kind: String(r.kind) as MemoryEventKind,
      content: String(r.content ?? ""),
      exitCode: r.exit_code !== null && r.exit_code !== undefined ? Number(r.exit_code) : null,
      createdAt: Number(r.created_at ?? 0),
    }))
  } finally {
    db.close()
  }
}

export interface MemoryEntryRecord {
  id: number
  scope: MemoryScope
  scopeKey: string
  title: string
  aliases: string
  tags: string
  content: string
  pinned: boolean
  sessionId: number | null
  createdAt: number
}

function getScopedFileCapBytes(): number {
  const fromEnv = Number(process.env.FREECODE_MEMORY_CAP_BYTES || 0)
  if (Number.isFinite(fromEnv) && fromEnv > 0) return Math.round(fromEnv)
  return 64 * 1024
}

function sanitizeKey(raw: string): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "general"
}

export function normalizeScope(raw?: string): MemoryScope {
  const s = (raw || "").trim().toLowerCase()
  return (MEMORY_SCOPES as readonly string[]).includes(s) ? (s as MemoryScope) : "global"
}

export function suggestScopeFromText(text: string): { scope: MemoryScope; scopeKey: string } {
  const lower = text.toLowerCase()
  if (/\b(kotlin|gradle|\.kt)\b/.test(lower)) return { scope: "language", scopeKey: "kotlin" }
  if (/\b(typescript|javascript|node|npm|tsx|jsx)\b/.test(lower)) return { scope: "language", scopeKey: "javascript" }
  if (/\b(python|pip|pytest|fastapi)\b/.test(lower)) return { scope: "language", scopeKey: "python" }
  if (/\b(php|composer|artisan)\b/.test(lower)) return { scope: "language", scopeKey: "php" }
  if (/\b(laravel)\b/.test(lower)) return { scope: "framework", scopeKey: "laravel" }
  if (/\b(react|vite|tailwind|capacitor)\b/.test(lower)) return { scope: "framework", scopeKey: "react" }
  if (/\b(termux|android|adb|sdcard|prefix|scoped storage)\b/.test(lower)) return { scope: "device", scopeKey: "android" }
  if (/\b(apk|dex|smali|frida|ghidra|reverse)\b/.test(lower)) return { scope: "category", scopeKey: "reverse-engineering" }
  if (/\b(ci|github actions|workflow|release|tag|deploy)\b/.test(lower)) return { scope: "category", scopeKey: "ci-cd" }
  if (/\b(banglish|bengali|prefer|always call|reply in)\b/.test(lower)) return { scope: "user", scopeKey: "" }
  return { scope: "global", scopeKey: "" }
}

export function parseRememberCommand(raw: string): {
  text: string
  scope?: MemoryScope
  scopeKey?: string
  hard: boolean
  me: boolean
} {
  let rest = String(raw || "").trim()
  let hard = false
  let me = false
  let scope: MemoryScope | undefined
  let scopeKey: string | undefined

  while (rest.startsWith("--")) {
    if (rest.startsWith("--hard")) {
      hard = true
      rest = rest.slice("--hard".length).trim()
    } else if (rest.startsWith("--me")) {
      me = true
      scope = "user"
      scopeKey = ""
      rest = rest.slice("--me".length).trim()
    } else if (rest.startsWith("--scope")) {
      const m = rest.match(/^--scope(?:=|\s+)([^\s]+)\s*([\s\S]*)$/)
      if (!m) break
      const spec = m[1]
      const colonIdx = spec.indexOf(":")
      if (colonIdx !== -1) {
        scope = normalizeScope(spec.slice(0, colonIdx))
        scopeKey = sanitizeKey(spec.slice(colonIdx + 1))
      } else {
        scope = normalizeScope(spec)
        scopeKey = ""
      }
      rest = m[2].trim()
    } else {
      break
    }
  }
  if (hard) {
    scope = "user"
    scopeKey = ""
  }
  return { text: rest, scope, scopeKey, hard, me }
}

export function resolveScopedMarkdownPath(rootDir: string, scope: MemoryScope, scopeKey: string, projectKey = "default"): string {
  if (scope === "user") return join(rootDir, "USER.md")
  if (scope === "global") return join(rootDir, "global.md")
  if (scope === "device") return join(rootDir, "device.md")
  if (scope === "project") return join(rootDir, "projects", sanitizeKey(scopeKey || projectKey), "project.md")
  if (scope === "target") return join(rootDir, "projects", sanitizeKey(projectKey), "targets", `${sanitizeKey(scopeKey)}.md`)
  if (scope === "language") return join(rootDir, "languages", `${sanitizeKey(scopeKey)}.md`)
  if (scope === "framework") return join(rootDir, "frameworks", `${sanitizeKey(scopeKey)}.md`)
  if (scope === "category") return join(rootDir, "categories", `${sanitizeKey(scopeKey)}.md`)
  return join(rootDir, "global.md")
}

export function parseHardRulesFromMarkdown(userMd: string): string[] {
  const lines = userMd.split(/\r?\n/)
  const rules: string[] = []
  let inSection = false
  for (const line of lines) {
    if (/^##\s+Hard rules\b/i.test(line.trim())) {
      inSection = true
      continue
    }
    if (inSection && /^##\s+/.test(line.trim())) {
      break
    }
    if (inSection) {
      const m = line.match(/^\s*[-*]\s+(.*\S)\s*$/)
      if (m) rules.push(m[1])
    }
  }
  return rules
}

export function getHardRules(): string[] {
  const { rootDir } = ensureMemoryLayout()
  const p = join(rootDir, "USER.md")
  if (!existsSync(p)) return []
  return parseHardRulesFromMarkdown(readFileSync(p, "utf8"))
}

export async function rememberMemoryEntry(input: {
  text: string
  scope?: string
  scopeKey?: string
  title?: string
  aliases?: string
  tags?: string
  hard?: boolean
  pinned?: boolean
  sessionExternalId?: string
  projectPath?: string
  replaceHardRuleIndex?: number
  bypassFileCap?: boolean
}): Promise<{
  ok: boolean
  queuedAsProposal?: boolean
  proposalId?: number
  overflow?: boolean
  hardRules?: string[]
  entry?: MemoryEntryRecord
  suggestedScope?: { scope: MemoryScope; scopeKey: string }
  filePath?: string
  error?: string
}> {
  const text = String(input.text || "").trim()
  if (!text) return { ok: false, error: "Memory text is required" }

  const { rootDir, dbPath } = await initMemoryDb()
  const isHard = Boolean(input.hard)
  const suggested = suggestScopeFromText(text)
  const scope: MemoryScope = isHard ? "user" : input.scope ? normalizeScope(input.scope) : suggested.scope
  const scopeKey = isHard ? "" : input.scope ? sanitizeKey(input.scopeKey || "") : suggested.scopeKey
  const projectKey = input.projectPath ? sanitizeKey(input.projectPath.split("/").filter(Boolean).pop() || "default") : "default"

  const db = await openMemorySqlite(dbPath)
  try {
    const capChars = Math.max(0, Number.parseInt(getSetting(db, "prompt_char_cap", String(DEFAULT_PROMPT_CHAR_CAP)), 10) || 0)

    // Hard rules go under USER.md `## Hard rules` and NEVER drop silently
    if (isHard) {
      const userPath = join(rootDir, "USER.md")
      const cur = existsSync(userPath) ? readFileSync(userPath, "utf8") : DEFAULT_USER_MD
      const curRules = parseHardRulesFromMarkdown(cur)
      let nextRules = [...curRules]
      if (typeof input.replaceHardRuleIndex === "number" && input.replaceHardRuleIndex >= 0 && input.replaceHardRuleIndex < curRules.length) {
        nextRules[input.replaceHardRuleIndex] = text
      } else {
        if (!curRules.includes(text)) nextRules.push(text)
      }
      const totalHardChars = nextRules.map((r) => `- ${r}`).join("\n").length
      if (capChars > 0 && totalHardChars > capChars) {
        return {
          ok: false,
          overflow: true,
          hardRules: curRules,
          error: `Hard rules (${totalHardChars} chars) exceed prompt cap (${capChars} chars) — choose a rule to replace.`,
        }
      }
      const nextMd = `# User Preferences\n\n## Hard rules\n${nextRules.map((r) => `- ${r}`).join("\n")}\n`
      writeFileSync(userPath, nextMd, "utf8")
    }

    const targetPath = resolveScopedMarkdownPath(rootDir, scope, scopeKey, projectKey)
    mkdirSync(join(targetPath, ".."), { recursive: true })
    const entryLine = `- ${text}\n`
    const existingContent = !isHard && existsSync(targetPath) ? readFileSync(targetPath, "utf8") : ""
    const capBytes = getScopedFileCapBytes()

    // File full -> queue as pending proposal (never drop!)
    if (!isHard && !input.bypassFileCap && Buffer.byteLength(existingContent + entryLine, "utf8") > capBytes) {
      const ins = db
        .prepare(
          "INSERT INTO proposals (session_id, target, scope, scope_key, content, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
        )
        .run(null, scope === "user" ? "user" : "memory", scope, scopeKey, text, Date.now())
      return {
        ok: true,
        queuedAsProposal: true,
        proposalId: Number(ins.lastInsertRowid),
        filePath: targetPath,
        suggestedScope: suggested,
      }
    }

    if (!isHard) {
      const header = existingContent ? existingContent : `# ${scope}${scopeKey ? `: ${scopeKey}` : ""}\n\n`
      const sep = header.endsWith("\n") ? "" : "\n"
      writeFileSync(targetPath, `${header}${sep}${entryLine}`, "utf8")
    }

    const title = (input.title || text.slice(0, 56)).trim()
    const now = Date.now()
    const ins = db
      .prepare(
        `INSERT INTO memory_entries (scope, scope_key, title, aliases, tags, content, pinned, session_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        scope,
        scopeKey,
        title,
        String(input.aliases || "").trim(),
        String(input.tags || (isHard ? "hard-rule" : "")).trim(),
        text,
        isHard || input.pinned ? 1 : 0,
        now,
      )
    const entryId = Number(ins.lastInsertRowid)
    // If optional Memory MCP sync is enabled, queue copy into mcp_outbox (local always saved first)
    const mcpEnabledRow = db.prepare("SELECT value FROM memory_settings WHERE key = 'mcp_sync_enabled'").get()
    const mcpServerRow = db.prepare("SELECT value FROM memory_settings WHERE key = 'mcp_server_name'").get()
    if (!isHard && String(mcpEnabledRow?.value ?? "") === "1" && String(mcpServerRow?.value ?? "").trim()) {
      const rawAllowed = String(db.prepare("SELECT value FROM memory_settings WHERE key = 'mcp_allowed_scopes'").get()?.value ?? "")
      const allowedList = rawAllowed
        ? rawAllowed.split(",").map((s) => s.trim()).filter(Boolean)
        : ["global", "device", "project", "language", "framework", "category"]
      if (allowedList.includes(scope)) {
        db.prepare("INSERT INTO mcp_outbox (entry_id, server, attempts, created_at) VALUES (?, ?, 0, ?)").run(
          entryId,
          String(mcpServerRow?.value ?? "").trim(),
          now,
        )
      }
    }
    try {
      commitMemorySnapshot(`memory: ${isHard ? "hard-rule" : scope}${scopeKey ? `:${scopeKey}` : ""} - ${title}`)
    } catch {
      // Non-fatal if git is unavailable
    }
    return {
      ok: true,
      filePath: targetPath,
      suggestedScope: suggested,
      entry: {
        id: entryId,
        scope,
        scopeKey,
        title,
        aliases: String(input.aliases || "").trim(),
        tags: String(input.tags || (isHard ? "hard-rule" : "")).trim(),
        content: text,
        pinned: isHard || Boolean(input.pinned),
        sessionId: null,
        createdAt: now,
      },
    }
  } finally {
    db.close()
  }
}

export async function listMemoryEntries(opts?: {
  scope?: string
  scopeKey?: string
  limit?: number
}): Promise<MemoryEntryRecord[]> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const limit = Math.max(1, Math.min(200, Number(opts?.limit || 100)))
    const conds: string[] = []
    const params: Array<string | number | null> = []
    if (opts?.scope?.trim()) {
      conds.push("scope = ?")
      params.push(normalizeScope(opts.scope))
    }
    if (opts?.scopeKey?.trim()) {
      conds.push("scope_key = ?")
      params.push(sanitizeKey(opts.scopeKey))
    }
    const where = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : ""
    const stmt = db.prepare(
      `SELECT id, scope, scope_key, title, aliases, tags, content, pinned, session_id, created_at
       FROM memory_entries ${where} ORDER BY pinned DESC, id DESC LIMIT ?`,
    )
    const rows = stmt.all ? stmt.all(...params, limit) : []
    return rows.map((r) => ({
      id: Number(r.id),
      scope: normalizeScope(String(r.scope || "global")),
      scopeKey: String(r.scope_key || ""),
      title: String(r.title || ""),
      aliases: String(r.aliases || ""),
      tags: String(r.tags || ""),
      content: String(r.content || ""),
      pinned: Number(r.pinned) === 1,
      sessionId: r.session_id !== null && r.session_id !== undefined ? Number(r.session_id) : null,
      createdAt: Number(r.created_at ?? 0),
    }))
  } finally {
    db.close()
  }
}

export async function moveMemoryEntry(
  id: number,
  nextScopeRaw: string,
  nextScopeKeyRaw = "",
): Promise<{ ok: boolean; error?: string; scope?: MemoryScope; scopeKey?: string }> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const nextScope = normalizeScope(nextScopeRaw)
    const nextKey = sanitizeKey(nextScopeKeyRaw)
    const res = db
      .prepare("UPDATE memory_entries SET scope = ?, scope_key = ? WHERE id = ?")
      .run(nextScope, nextKey, id)
    if (Number(res.changes ?? 0) === 0) return { ok: false, error: "Memory entry not found" }
    return { ok: true, scope: nextScope, scopeKey: nextKey }
  } finally {
    db.close()
  }
}

export function buildSafeFtsQuery(raw: string): string {
  const tokens = String(raw || "")
    .replace(/["'^*()\-:+./\\]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 12)
  if (tokens.length === 0) return ""
  return tokens.map((t) => `"${t}"*`).join(" AND ")
}

export function parseSearchCommand(raw: string): {
  query: string
  scope?: MemoryScope
  scopeKey?: string
} {
  let rest = String(raw || "").trim()
  let scope: MemoryScope | undefined
  let scopeKey: string | undefined
  const m = rest.match(/^--scope(?:=|\s+)([^\s]+)\s*([\s\S]*)$/)
  if (m) {
    const spec = m[1]
    const idx = spec.indexOf(":")
    if (idx !== -1) {
      scope = normalizeScope(spec.slice(0, idx))
      scopeKey = sanitizeKey(spec.slice(idx + 1))
    } else {
      scope = normalizeScope(spec)
      scopeKey = ""
    }
    rest = m[2].trim()
  }
  return { query: rest, scope, scopeKey }
}

export async function searchMemoryAndHistory(opts: {
  query: string
  scope?: string
  scopeKey?: string
  limit?: number
}): Promise<{
  query: string
  memoryHits: Array<MemoryEntryRecord & { rank: number }>
  eventHits: Array<MemoryEventRecord & { rank: number }>
}> {
  const ftsQuery = buildSafeFtsQuery(opts.query)
  if (!ftsQuery) return { query: opts.query, memoryHits: [], eventHits: [] }
  const limit = Math.max(1, Math.min(50, Number(opts.limit || 20)))
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const memConds = ["memory_fts MATCH ?"]
    const memParams: Array<string | number | null> = [ftsQuery]
    if (opts.scope?.trim()) {
      memConds.push("m.scope = ?")
      memParams.push(normalizeScope(opts.scope))
    }
    if (opts.scopeKey?.trim()) {
      memConds.push("m.scope_key = ?")
      memParams.push(sanitizeKey(opts.scopeKey))
    }
    memParams.push(limit)
    const memStmt = db.prepare(`
      SELECT m.id, m.scope, m.scope_key, m.title, m.aliases, m.tags, m.content, m.pinned, m.session_id, m.created_at,
             bm25(memory_fts) AS rank
      FROM memory_fts
      JOIN memory_entries m ON m.id = memory_fts.rowid
      WHERE ${memConds.join(" AND ")}
      ORDER BY m.pinned DESC, rank ASC, m.id DESC
      LIMIT ?
    `)
    const memRows = memStmt.all ? memStmt.all(...memParams) : []

    const evStmt = db.prepare(`
      SELECT e.id, e.session_id, s.external_id, e.kind, e.content, e.exit_code, e.created_at,
             bm25(events_fts) AS rank
      FROM events_fts
      JOIN events e ON e.id = events_fts.rowid
      JOIN sessions s ON s.id = e.session_id
      WHERE events_fts MATCH ?
      ORDER BY rank ASC, e.id DESC
      LIMIT ?
    `)
    const evRows = evStmt.all ? evStmt.all(ftsQuery, limit) : []

    return {
      query: opts.query,
      memoryHits: memRows.map((r) => ({
        id: Number(r.id),
        scope: normalizeScope(String(r.scope || "global")),
        scopeKey: String(r.scope_key || ""),
        title: String(r.title || ""),
        aliases: String(r.aliases || ""),
        tags: String(r.tags || ""),
        content: String(r.content || ""),
        pinned: Number(r.pinned) === 1,
        sessionId: r.session_id !== null && r.session_id !== undefined ? Number(r.session_id) : null,
        createdAt: Number(r.created_at ?? 0),
        rank: Number(r.rank ?? 0),
      })),
      eventHits: evRows.map((r) => ({
        id: Number(r.id),
        sessionId: Number(r.session_id),
        sessionExternalId: r.external_id ? String(r.external_id) : undefined,
        kind: String(r.kind) as MemoryEventKind,
        content: String(r.content ?? ""),
        exitCode: r.exit_code !== null && r.exit_code !== undefined ? Number(r.exit_code) : null,
        createdAt: Number(r.created_at ?? 0),
        rank: Number(r.rank ?? 0),
      })),
    }
  } finally {
    db.close()
  }
}

import { registerCoreMcpTool } from "./freecode-core-mcp"

const SCOPE_ORDER: Record<MemoryScope, number> = {
  session: 0,
  target: 1,
  project: 2,
  framework: 3,
  language: 4,
  category: 5,
  device: 6,
  global: 7,
  user: 8,
}

export function detectBengaliScript(text: string): {
  hasBengali: boolean
  count: number
  sample: string
} {
  const matches = String(text || "").match(/[\u0980-\u09FF]+/g)
  if (!matches || matches.length === 0) {
    return { hasBengali: false, count: 0, sample: "" }
  }
  const count = matches.reduce((sum, m) => sum + m.length, 0)
  return {
    hasBengali: true,
    count,
    sample: matches.slice(0, 3).join(" ").slice(0, 40),
  }
}

export async function linkMemoryEntries(
  fromId: number,
  toId: number,
  kind: "requires" | "related" = "requires",
): Promise<{ ok: boolean }> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const safeKind = kind === "related" ? "related" : "requires"
    db.prepare(
      "INSERT OR IGNORE INTO memory_links (from_id, to_id, kind) VALUES (?, ?, ?)",
    ).run(fromId, toId, safeKind)
    return { ok: true }
  } finally {
    db.close()
  }
}

export async function getMemoryEntryById(id: number): Promise<MemoryEntryRecord | null> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const r = db
      .prepare(
        `SELECT id, scope, scope_key, title, aliases, tags, content, pinned, session_id, created_at
         FROM memory_entries WHERE id = ?`,
      )
      .get(id)
    if (!r) return null
    return {
      id: Number(r.id),
      scope: normalizeScope(String(r.scope || "global")),
      scopeKey: String(r.scope_key || ""),
      title: String(r.title || ""),
      aliases: String(r.aliases || ""),
      tags: String(r.tags || ""),
      content: String(r.content || ""),
      pinned: Number(r.pinned) === 1,
      sessionId: r.session_id !== null && r.session_id !== undefined ? Number(r.session_id) : null,
      createdAt: Number(r.created_at ?? 0),
    }
  } finally {
    db.close()
  }
}

export async function buildMemoryPromptContext(opts: {
  query: string
  activeScopes?: Array<{ scope: string; scopeKey?: string }>
  projectPath?: string
}): Promise<{
  text: string
  charCount: number
  capChars: number
  hardRulesCount: number
  loadedEntryIds: number[]
  expandedLinkIds: number[]
}> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const capChars = Math.max(
      0,
      Number.parseInt(getSetting(db, "prompt_char_cap", String(DEFAULT_PROMPT_CHAR_CAP)), 10) || 0,
    )
    if (capChars === 0) {
      return { text: "", charCount: 0, capChars: 0, hardRulesCount: 0, loadedEntryIds: [], expandedLinkIds: [] }
    }

    const sections: string[] = []
    let used = 0
    const pushIfFits = (chunk: string): boolean => {
      if (!chunk) return false
      const sep = sections.length > 0 ? "\n\n" : ""
      if (used + sep.length + chunk.length > capChars) return false
      sections.push(chunk)
      used += sep.length + chunk.length
      return true
    }

    // 1. Hard rules ALWAYS go first (even with zero matching memory)
    const hardRules = getHardRules()
    let hardRulesCount = 0
    if (hardRules.length > 0) {
      const lines = ["[Hard rules]"]
      for (const r of hardRules) {
        const candidate = [...lines, `- ${r}`].join("\n")
        if (used + candidate.length <= capChars) {
          lines.push(`- ${r}`)
          hardRulesCount++
        }
      }
      if (hardRulesCount > 0) pushIfFits(lines.join("\n"))
    }

    // 2. Partial retrieval via FTS5 across all chunks
    const activeSet = new Set(
      (opts.activeScopes || []).map((s) => `${normalizeScope(s.scope)}:${sanitizeKey(s.scopeKey || "")}`),
    )
    const ftsQuery = buildSafeFtsQuery(opts.query)
    const loadedEntryIds: number[] = []
    const expandedLinkIds: number[] = []
    const seenIds = new Set<number>()
    let matchedRows: Array<Record<string, unknown>> = []

    if (ftsQuery) {
      const stmt = db.prepare(`
        SELECT m.id, m.scope, m.scope_key, m.title, m.aliases, m.tags, m.content, m.pinned, m.created_at,
               bm25(memory_fts) AS rank
        FROM memory_fts
        JOIN memory_entries m ON m.id = memory_fts.rowid
        WHERE memory_fts MATCH ?
        ORDER BY m.pinned DESC, rank ASC, m.id DESC
        LIMIT 20
      `)
      matchedRows = stmt.all ? stmt.all(ftsQuery) : []
    }

    // Sort by pinned -> active scope match -> narrower scope priority -> BM25 rank -> recency
    matchedRows.sort((a, b) => {
      const pinDiff = Number(b.pinned) - Number(a.pinned)
      if (pinDiff !== 0) return pinDiff
      const sa = normalizeScope(String(a.scope || "global"))
      const sb = normalizeScope(String(b.scope || "global"))
      const ka = sanitizeKey(String(a.scope_key || ""))
      const kb = sanitizeKey(String(b.scope_key || ""))
      const aActive = activeSet.has(`${sa}:${ka}`) || activeSet.has(`${sa}:`) ? 0 : 1
      const bActive = activeSet.has(`${sb}:${kb}`) || activeSet.has(`${sb}:`) ? 0 : 1
      if (aActive !== bActive) return aActive - bActive
      const priDiff = (SCOPE_ORDER[sa] ?? 9) - (SCOPE_ORDER[sb] ?? 9)
      if (priDiff !== 0) return priDiff
      const rankDiff = Number(a.rank ?? 0) - Number(b.rank ?? 0)
      if (Math.abs(rankDiff) > 0.0001) return rankDiff
      return Number(b.created_at ?? 0) - Number(a.created_at ?? 0)
    })

    // Filter out conflicting non-active language scopes when caller specified active language scope(s)
    const activeLangs = new Set(
      (opts.activeScopes || [])
        .filter((s) => normalizeScope(s.scope) === "language" && s.scopeKey)
        .map((s) => sanitizeKey(s.scopeKey || "")),
    )

    const memLines: string[] = []
    for (const r of matchedRows) {
      const id = Number(r.id)
      if (seenIds.has(id)) continue
      const sc = normalizeScope(String(r.scope || "global"))
      const sk = sanitizeKey(String(r.scope_key || ""))
      if (sc === "language" && activeLangs.size > 0 && sk && !activeLangs.has(sk)) continue
      const tag = sk ? `${sc}:${sk}` : sc
      const line = `- [#${id} ${tag}] ${String(r.content || "")}`
      const block = ["[Memory]", ...memLines, line].join("\n")
      const sepLen = sections.length > 0 ? 2 : 0
      if (used + sepLen + block.length > capChars) continue
      memLines.push(line)
      seenIds.add(id)
      loadedEntryIds.push(id)

      // Expand `requires` links only when budget allows
      const linkStmt = db.prepare(`
        SELECT m.id, m.scope, m.scope_key, m.content
        FROM memory_links l
        JOIN memory_entries m ON m.id = l.to_id
        WHERE l.from_id = ? AND l.kind = 'requires'
      `)
      const linked = linkStmt.all ? linkStmt.all(id) : []
      for (const lr of linked) {
        const lid = Number(lr.id)
        if (seenIds.has(lid)) continue
        const lsc = normalizeScope(String(lr.scope || "global"))
        const lsk = sanitizeKey(String(lr.scope_key || ""))
        const ltag = lsk ? `${lsc}:${lsk}` : lsc
        const lline = `- [#${lid} ${ltag} req] ${String(lr.content || "")}`
        const lblock = ["[Memory]", ...memLines, lline].join("\n")
        if (used + sepLen + lblock.length > capChars) break
        memLines.push(lline)
        seenIds.add(lid)
        expandedLinkIds.push(lid)
      }
    }

    if (memLines.length > 0) {
      pushIfFits(["[Memory]", ...memLines].join("\n"))
    }

    const text = sections.join("\n\n").slice(0, capChars)
    return {
      text,
      charCount: text.length,
      capChars,
      hardRulesCount,
      loadedEntryIds,
      expandedLinkIds,
    }
  } finally {
    db.close()
  }
}

export function registerZeroTokenMemoryMcpTools(): void {
  registerCoreMcpTool(
    {
      name: "memory_get",
      description:
        "Fetch one specific zero-token memory chunk by numeric ID (use only when a prompt snippet references another ID).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const id = Number(args.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error("Valid numeric memory id required")
      const entry = await getMemoryEntryById(Math.round(id))
      if (!entry) throw new Error(`Memory entry #${id} not found`)
      return entry
    },
  )
}

export async function saveSkillFromSession(input: {
  name: string
  sessionExternalId?: string
  description?: string
  scope?: string
  scopeKey?: string
}): Promise<{ ok: boolean; name?: string; path?: string; commandCount?: number; error?: string }> {
  const safeName = sanitizeKey(input.name)
  if (!safeName || safeName === "general") {
    return { ok: false, error: "Valid skill name required (e.g. deploy-app)" }
  }
  const { rootDir, dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  let commands: string[] = []
  try {
    const extId = (input.sessionExternalId || "").trim()
    const stmt = extId
      ? db.prepare(`
          SELECT e.content FROM events e
          JOIN sessions s ON s.id = e.session_id
          WHERE s.external_id = ? AND e.kind = 'command' AND e.exit_code = 0
          ORDER BY e.id ASC LIMIT 30
        `)
      : db.prepare(`
          SELECT content FROM events
          WHERE kind = 'command' AND exit_code = 0
          ORDER BY id DESC LIMIT 20
        `)
    const rows = stmt.all ? (extId ? stmt.all(extId) : stmt.all()) : []
    commands = rows
      .map((r) => String(r.content || "").trim())
      .filter((c, i, arr) => c && arr.indexOf(c) === i)
  } finally {
    db.close()
  }

  const scope = input.scope ? normalizeScope(input.scope) : "global"
  const scopeKey = input.scopeKey ? sanitizeKey(input.scopeKey) : ""
  const desc = (input.description || `Workflow skill saved from ${commands.length} successful command(s)`).trim()
  const steps =
    commands.length > 0
      ? commands.map((c, idx) => `${idx + 1}. \`${c.replace(/`/g, "\\`")}\``).join("\n")
      : "1. # No exit-0 commands captured in this session yet — add steps here."
  const md = [
    "---",
    `name: ${safeName}`,
    `description: ${desc}`,
    `scope: ${scope}${scopeKey ? `:${scopeKey}` : ""}`,
    "---",
    "",
    `# ${safeName}`,
    "",
    desc,
    "",
    "## Steps",
    steps,
    "",
  ].join("\n")

  const skillDir = join(rootDir, "skills", safeName)
  mkdirSync(skillDir, { recursive: true })
  const skillPath = join(skillDir, "SKILL.md")
  writeFileSync(skillPath, md, "utf8")

  // Also mirror into OpenCode auto-discovered skills dir when using default root
  if (!process.env.FREECODE_MEMORY_DIR?.trim()) {
    const cfgDir =
      process.env.OPENCODE_CONFIG_DIR?.trim() ||
      join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
    const mirrorDir = join(cfgDir, "skills", safeName)
    mkdirSync(mirrorDir, { recursive: true })
    writeFileSync(join(mirrorDir, "SKILL.md"), md, "utf8")
  }

  await rememberMemoryEntry({
    text: `Skill ${safeName}: ${desc}`,
    scope,
    scopeKey,
    title: `Skill: ${safeName}`,
    tags: `skill,${safeName}`,
    aliases: safeName.replace(/-/g, " "),
  }).catch(() => {})

  try {
    commitMemorySnapshot(`skill: save ${safeName}`)
  } catch {
    // Non-fatal if git is unavailable
  }

  return { ok: true, name: safeName, path: skillPath, commandCount: commands.length }
}

// next9.md Step 7: Proposals listing & approval/rejection
export async function listMemoryProposals(opts?: {
  status?: "pending" | "approved" | "rejected" | "all"
  limit?: number
}): Promise<MemoryProposalRecord[]> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const limit = Math.max(1, Math.min(200, Number(opts?.limit || 50)))
    const status = opts?.status || "all"
    const stmt =
      status === "all"
        ? db.prepare("SELECT * FROM proposals ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC LIMIT ?")
        : db.prepare("SELECT * FROM proposals WHERE status = ? ORDER BY id DESC LIMIT ?")
    const rows = stmt.all ? (status === "all" ? stmt.all(limit) : stmt.all(status, limit)) : []
    return rows.map((r) => mapProposalRow(r))
  } finally {
    db.close()
  }
}

export async function resolveMemoryProposal(
  id: number,
  decision: "approved" | "rejected",
): Promise<{
  ok: boolean
  proposal?: MemoryProposalRecord
  savedEntryId?: number
  savedSkillPath?: string
  error?: string
}> {
  const numId = Math.round(Number(id))
  if (!Number.isFinite(numId) || numId <= 0) {
    return { ok: false, error: "Valid numeric proposal ID required" }
  }
  const { rootDir, dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  let proposal: MemoryProposalRecord | null = null
  try {
    const row = db.prepare("SELECT * FROM proposals WHERE id = ?").get(numId)
    if (!row) return { ok: false, error: `Proposal #${numId} not found` }
    const current = mapProposalRow(row)
    if (current.status !== "pending") {
      return { ok: false, proposal: current, error: `Proposal #${numId} is already ${current.status}` }
    }
    db.prepare("UPDATE proposals SET status = ? WHERE id = ?").run(decision, numId)
    proposal = { ...current, status: decision }
  } finally {
    db.close()
  }

  if (decision === "rejected") {
    return { ok: true, proposal }
  }

  if (proposal.target === "skill") {
    const afterColon = proposal.content.includes(": ")
      ? proposal.content.split(": ").slice(1).join(": ")
      : proposal.content
    const cmds = afterColon
      .split(/\s*->\s*/)
      .map((s) => s.trim())
      .filter(Boolean)
    const slugBase = (cmds[0] || `workflow-${proposal.id}`).replace(/[^a-zA-Z0-9]+/g, "-").slice(0, 28)
    const safeName = sanitizeKey(`auto-${slugBase}-${proposal.id}`)
    const steps =
      cmds.length > 0
        ? cmds.map((c, idx) => `${idx + 1}. \`${c.replace(/`/g, "\\`")}\``).join("\n")
        : `1. ${proposal.content}`
    const md = [
      "---",
      `name: ${safeName}`,
      `description: ${proposal.content}`,
      "scope: global",
      "---",
      "",
      `# ${safeName}`,
      "",
      proposal.content,
      "",
      "## Steps",
      steps,
      "",
    ].join("\n")
    const skillDir = join(rootDir, "skills", safeName)
    mkdirSync(skillDir, { recursive: true })
    const skillPath = join(skillDir, "SKILL.md")
    writeFileSync(skillPath, md, "utf8")
    if (!process.env.FREECODE_MEMORY_DIR?.trim()) {
      const cfgDir =
        process.env.OPENCODE_CONFIG_DIR?.trim() ||
        join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
      const mirrorDir = join(cfgDir, "skills", safeName)
      mkdirSync(mirrorDir, { recursive: true })
      writeFileSync(join(mirrorDir, "SKILL.md"), md, "utf8")
    }
    const mem = await rememberMemoryEntry({
      text: `Skill ${safeName}: ${proposal.content}`,
      scope: "global",
      title: `Skill: ${safeName}`,
      tags: `skill,approved-proposal,${safeName}`,
      aliases: safeName.replace(/-/g, " "),
      bypassFileCap: true,
    })
    try {
      commitMemorySnapshot(`proposal: approve skill ${safeName}`)
    } catch {
      // Non-fatal if git is unavailable
    }
    return { ok: true, proposal, savedEntryId: mem.entry?.id, savedSkillPath: skillPath }
  }

  const saved = await rememberMemoryEntry({
    text: proposal.content,
    scope: proposal.target === "user" ? "user" : proposal.scope,
    scopeKey: proposal.scopeKey,
    tags: "approved-proposal",
    bypassFileCap: true,
  })
  return { ok: true, proposal, savedEntryId: saved.entry?.id }
}

export interface MemoryGitCommit {
  hash: string
  shortHash: string
  message: string
  timestamp: number
}

function runMemoryGit(rootDir: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 8000,
  })
}

function isGitMissingError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code
  const msg = String((err as Error | undefined)?.message || "")
  return code === "ENOENT" || /ENOENT|not found|not recognized/i.test(msg)
}

function ensureMemoryGitRepo(rootDir: string): { ok: boolean; gitAvailable: boolean; error?: string } {
  const gitignorePath = join(rootDir, ".gitignore")
  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, DEFAULT_MEMORY_GITIGNORE + "\n", "utf8")
  } else {
    const cur = readFileSync(gitignorePath, "utf8")
    if (!cur.includes("memory.db")) {
      writeFileSync(gitignorePath, `${cur.trimEnd()}\n${DEFAULT_MEMORY_GITIGNORE}\n`, "utf8")
    }
  }
  try {
    if (!existsSync(join(rootDir, ".git"))) {
      runMemoryGit(rootDir, ["init"])
      runMemoryGit(rootDir, ["config", "user.name", "FREE-CODE"])
      runMemoryGit(rootDir, ["config", "user.email", "memory@freecode.local"])
    }
    return { ok: true, gitAvailable: true }
  } catch (err) {
    if (isGitMissingError(err)) {
      return { ok: false, gitAvailable: false, error: "git is not installed on this device" }
    }
    return { ok: false, gitAvailable: true, error: (err as Error).message || "git init failed" }
  }
}

// next9.md Step 8: Git history & /memory undo (never tracks memory.db*)
export function commitMemorySnapshot(message: string): {
  ok: boolean
  gitAvailable: boolean
  committed?: boolean
  hash?: string
  message?: string
  error?: string
} {
  const { rootDir } = ensureMemoryLayout()
  const init = ensureMemoryGitRepo(rootDir)
  if (!init.ok) return init
  try {
    runMemoryGit(rootDir, ["add", "-A"])
    // Hard safeguard: never stage raw SQLite DB files
    try {
      runMemoryGit(rootDir, ["reset", "--", "memory.db", "memory.db-wal", "memory.db-shm"])
    } catch {
      // Ignore if not staged or no HEAD yet
    }
    const status = runMemoryGit(rootDir, ["status", "--porcelain"]).trim()
    if (!status) {
      return { ok: true, gitAvailable: true, committed: false }
    }
    const safeMsg = String(message || "memory: snapshot").replace(/[\r\n]+/g, " ").slice(0, 120)
    runMemoryGit(rootDir, ["commit", "-m", safeMsg])
    const hash = runMemoryGit(rootDir, ["rev-parse", "HEAD"]).trim()
    return { ok: true, gitAvailable: true, committed: true, hash, message: safeMsg }
  } catch (err) {
    if (isGitMissingError(err)) {
      return { ok: false, gitAvailable: false, error: "git is not installed on this device" }
    }
    return { ok: false, gitAvailable: true, error: (err as Error).message || "git commit failed" }
  }
}

export function listMemoryHistory(limit = 20): {
  ok: boolean
  gitAvailable: boolean
  commits: MemoryGitCommit[]
  error?: string
} {
  const { rootDir } = ensureMemoryLayout()
  if (!existsSync(join(rootDir, ".git"))) {
    const check = ensureMemoryGitRepo(rootDir)
    if (!check.ok) return { ok: false, gitAvailable: check.gitAvailable, commits: [], error: check.error }
  }
  try {
    const safeLimit = Math.max(1, Math.min(100, Math.round(Number(limit) || 20)))
    const out = runMemoryGit(rootDir, [
      "log",
      "-n",
      String(safeLimit),
      "--pretty=format:%H%x1f%h%x1f%s%x1f%ct",
    ]).trim()
    if (!out) return { ok: true, gitAvailable: true, commits: [] }
    const commits: MemoryGitCommit[] = out
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [hash, shortHash, message, ct] = line.split("\x1f")
        return { hash, shortHash, message, timestamp: Number(ct || 0) * 1000 }
      })
    return { ok: true, gitAvailable: true, commits }
  } catch (err) {
    const msg = String((err as Error)?.message || "")
    if (/does not have any commits yet|unknown revision/i.test(msg)) {
      return { ok: true, gitAvailable: true, commits: [] }
    }
    if (isGitMissingError(err)) {
      return { ok: false, gitAvailable: false, commits: [], error: "git is not installed on this device" }
    }
    return { ok: false, gitAvailable: true, commits: [], error: msg || "git log failed" }
  }
}

export function undoLastMemoryCommit(): {
  ok: boolean
  gitAvailable: boolean
  revertedHash?: string
  revertedMessage?: string
  currentHash?: string
  error?: string
} {
  const { rootDir } = ensureMemoryLayout()
  const hist = listMemoryHistory(5)
  if (!hist.ok) return { ok: false, gitAvailable: hist.gitAvailable, error: hist.error }
  if (hist.commits.length < 2) {
    return { ok: false, gitAvailable: true, error: "Nothing earlier to undo yet" }
  }
  const latest = hist.commits[0]
  try {
    runMemoryGit(rootDir, ["revert", "--no-edit", "HEAD"])
    const currentHash = runMemoryGit(rootDir, ["rev-parse", "HEAD"]).trim()
    return {
      ok: true,
      gitAvailable: true,
      revertedHash: latest.shortHash,
      revertedMessage: latest.message,
      currentHash,
    }
  } catch (err) {
    try {
      runMemoryGit(rootDir, ["revert", "--abort"])
    } catch {
      // Ignore abort failure
    }
    return { ok: false, gitAvailable: true, error: (err as Error).message || "git revert failed" }
  }
}

// next9.md Step 10: Durability & Daily Backup/Restore (WAL-checkpointed + SHA-256 manifest)
const ONE_DAY_MS = 24 * 60 * 60 * 1000

export function getDefaultMemoryBackupDir(): string {
  const envDir = process.env.FREECODE_MEMORY_BACKUP_DIR?.trim()
  if (envDir) return envDir
  if (existsSync("/storage/emulated/0/Download")) {
    return "/storage/emulated/0/Download/FREE-CODE-memory-backup"
  }
  return join(homedir(), "FREE-CODE-memory-backup")
}

function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex")
}

function copyTreeFiltered(srcDir: string, dstDir: string, skipNames: Set<string>): number {
  let count = 0
  mkdirSync(dstDir, { recursive: true })
  for (const ent of readdirSync(srcDir, { withFileTypes: true })) {
    if (skipNames.has(ent.name)) continue
    const sp = join(srcDir, ent.name)
    const dp = join(dstDir, ent.name)
    if (ent.isDirectory()) {
      count += copyTreeFiltered(sp, dp, skipNames)
    } else if (ent.isFile()) {
      mkdirSync(dstDir, { recursive: true })
      copyFileSync(sp, dp)
      count++
    }
  }
  return count
}

export async function getMemoryBackupStatus(): Promise<{
  defaultBackupDir: string
  lastBackupAt: number | null
  lastBackupPath: string | null
  dueForDailyBackup: boolean
}> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const getVal = (k: string) =>
      String(db.prepare("SELECT value FROM memory_settings WHERE key = ?").get(k)?.value ?? "")
    const lastAtRaw = Number(getVal("last_backup_at") || 0)
    const lastBackupAt = Number.isFinite(lastAtRaw) && lastAtRaw > 0 ? lastAtRaw : null
    const lastBackupPath = getVal("last_backup_path") || null
    const dueForDailyBackup = !lastBackupAt || Date.now() - lastBackupAt >= ONE_DAY_MS
    return {
      defaultBackupDir: getDefaultMemoryBackupDir(),
      lastBackupAt,
      lastBackupPath,
      dueForDailyBackup,
    }
  } finally {
    db.close()
  }
}

export async function exportMemoryBackup(destDirRaw?: string): Promise<{
  ok: boolean
  backupDir?: string
  manifestPath?: string
  fileCount?: number
  dbSha256?: string
  createdAt?: number
  error?: string
}> {
  const backupDir = (destDirRaw || "").trim() || getDefaultMemoryBackupDir()
  const { rootDir, dbPath } = await initMemoryDb()
  const createdAt = Date.now()
  try {
    mkdirSync(backupDir, { recursive: true })
    // Checkpoint WAL so all committed rows are flushed into memory.db before copying
    const db = await openMemorySqlite(dbPath)
    let counts = { sessions: 0, events: 0, proposals: 0, entries: 0 }
    try {
      db.exec("PRAGMA wal_checkpoint(TRUNCATE);")
      const c = (sql: string) => Number(db.prepare(sql).get()?.c ?? 0)
      counts = {
        sessions: c("SELECT COUNT(*) AS c FROM sessions"),
        events: c("SELECT COUNT(*) AS c FROM events"),
        proposals: c("SELECT COUNT(*) AS c FROM proposals"),
        entries: c("SELECT COUNT(*) AS c FROM memory_entries"),
      }
    } finally {
      db.close()
    }

    const skip = new Set([".git", "memory.db", "memory.db-wal", "memory.db-shm", "backup-manifest.json"])
    const fileCount = copyTreeFiltered(rootDir, backupDir, skip)
    const dstDb = join(backupDir, "memory.db")
    copyFileSync(dbPath, dstDb)
    const dbSha256 = sha256File(dstDb)
    const manifest = {
      appId: "dev.freecode.app",
      version: 1,
      createdAt,
      fileCount: fileCount + 1,
      dbSha256,
      counts,
    }
    const manifestPath = join(backupDir, "backup-manifest.json")
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8")

    // Persist backup metadata in memory_settings
    const metaDb = await openMemorySqlite(dbPath)
    try {
      const upsert = metaDb.prepare(
        "INSERT INTO memory_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      upsert.run("last_backup_at", String(createdAt))
      upsert.run("last_backup_path", backupDir)
    } finally {
      metaDb.close()
    }

    return {
      ok: true,
      backupDir,
      manifestPath,
      fileCount: fileCount + 1,
      dbSha256,
      createdAt,
    }
  } catch (err) {
    return {
      ok: false,
      backupDir,
      error: (err as Error).message || "Backup failed (check storage permission)",
    }
  }
}

export async function restoreMemoryBackup(backupPathRaw?: string): Promise<{
  ok: boolean
  backupDir?: string
  restoredFiles?: number
  integrityCheck?: string
  counts?: { sessions: number; events: number; proposals: number; entries: number }
  error?: string
}> {
  const backupDir = (backupPathRaw || "").trim() || getDefaultMemoryBackupDir()
  const srcDb = join(backupDir, "memory.db")
  if (!existsSync(srcDb)) {
    return { ok: false, backupDir, error: `No memory.db found in ${backupDir}` }
  }
  const manifestPath = join(backupDir, "backup-manifest.json")
  if (existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { dbSha256?: string }
      if (manifest.dbSha256 && sha256File(srcDb) !== manifest.dbSha256) {
        return { ok: false, backupDir, error: "Backup checksum mismatch — memory.db appears corrupted" }
      }
    } catch (err) {
      return { ok: false, backupDir, error: `Invalid backup-manifest.json: ${(err as Error).message}` }
    }
  }

  const { rootDir, dbPath } = ensureMemoryLayout()
  try {
    // Remove stale WAL/SHM before atomic DB replace
    for (const suf of ["-wal", "-shm"]) {
      const stale = `${dbPath}${suf}`
      if (existsSync(stale)) rmSync(stale, { force: true })
    }
    const tmpDb = `${dbPath}.restore-tmp`
    copyFileSync(srcDb, tmpDb)
    renameSync(tmpDb, dbPath)

    const skip = new Set([".git", "memory.db", "memory.db-wal", "memory.db-shm", "backup-manifest.json"])
    const restoredFiles = copyTreeFiltered(backupDir, rootDir, skip)

    // Verify restored SQLite DB integrity & schema
    await initMemoryDb()
    const db = await openMemorySqlite(dbPath)
    let integrityCheck = "ok"
    let counts = { sessions: 0, events: 0, proposals: 0, entries: 0 }
    try {
      const qc = db.prepare("PRAGMA quick_check").get()
      integrityCheck = String(qc?.quick_check ?? Object.values(qc || {})[0] ?? "ok")
      if (integrityCheck.toLowerCase() !== "ok") {
        return { ok: false, backupDir, integrityCheck, error: `SQLite integrity check failed: ${integrityCheck}` }
      }
      const c = (sql: string) => Number(db.prepare(sql).get()?.c ?? 0)
      counts = {
        sessions: c("SELECT COUNT(*) AS c FROM sessions"),
        events: c("SELECT COUNT(*) AS c FROM events"),
        proposals: c("SELECT COUNT(*) AS c FROM proposals"),
        entries: c("SELECT COUNT(*) AS c FROM memory_entries"),
      }
    } finally {
      db.close()
    }

    return { ok: true, backupDir, restoredFiles: restoredFiles + 1, integrityCheck, counts }
  } catch (err) {
    return { ok: false, backupDir, error: (err as Error).message || "Restore failed" }
  }
}

export async function maybeRunDailyMemoryBackup(): Promise<{ ran: boolean; ok?: boolean; backupDir?: string; error?: string }> {
  try {
    const st = await getMemoryBackupStatus()
    if (!st.dueForDailyBackup) return { ran: false, backupDir: st.lastBackupPath || st.defaultBackupDir }
    const out = await exportMemoryBackup(st.defaultBackupDir)
    return { ran: true, ok: out.ok, backupDir: out.backupDir, error: out.error }
  } catch (err) {
    return { ran: false, error: (err as Error).message || "Daily backup check failed" }
  }
}

// next9.md Step 11 (optional): Local loopback-only model review -> pending proposals
export const DEFAULT_LOCAL_REVIEW_ENDPOINT = "http://127.0.0.1:11434/api/chat"
export const DEFAULT_LOCAL_REVIEW_MODEL = "qwen2.5:0.5b"

export interface LocalReviewSettings {
  enabled: boolean
  endpoint: string
  model: string
}

export function isLoopbackEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false
    const host = parsed.hostname.toLowerCase()
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]"
  } catch {
    return false
  }
}

export async function getLocalReviewSettings(): Promise<LocalReviewSettings> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const getVal = (k: string) =>
      String(db.prepare("SELECT value FROM memory_settings WHERE key = ?").get(k)?.value ?? "")
    return {
      enabled: getVal("local_review_enabled") === "1",
      endpoint: getVal("local_review_endpoint") || DEFAULT_LOCAL_REVIEW_ENDPOINT,
      model: getVal("local_review_model") || DEFAULT_LOCAL_REVIEW_MODEL,
    }
  } finally {
    db.close()
  }
}

export async function updateLocalReviewSettings(
  patch: Partial<LocalReviewSettings>,
): Promise<{ ok: boolean; settings?: LocalReviewSettings; error?: string }> {
  if (typeof patch.endpoint === "string" && patch.endpoint.trim()) {
    if (!isLoopbackEndpoint(patch.endpoint.trim())) {
      return {
        ok: false,
        error: "Local review only allows loopback endpoints (http://127.0.0.1 or localhost)",
      }
    }
  }
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const upsert = db.prepare(
      "INSERT INTO memory_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    if (typeof patch.enabled === "boolean") {
      upsert.run("local_review_enabled", patch.enabled ? "1" : "0")
    }
    if (typeof patch.endpoint === "string" && patch.endpoint.trim()) {
      upsert.run("local_review_endpoint", patch.endpoint.trim())
    }
    if (typeof patch.model === "string" && patch.model.trim()) {
      upsert.run("local_review_model", patch.model.trim())
    }
  } finally {
    db.close()
  }
  return { ok: true, settings: await getLocalReviewSettings() }
}

function parseReviewJsonArray(rawText: string): Array<{ target: "memory" | "user" | "skill"; scope?: string; content: string }> {
  const cleaned = String(rawText || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim()
  const start = cleaned.indexOf("[")
  const end = cleaned.lastIndexOf("]")
  if (start === -1 || end === -1 || end <= start) return []
  try {
    const arr = JSON.parse(cleaned.slice(start, end + 1)) as unknown
    if (!Array.isArray(arr)) return []
    const out: Array<{ target: "memory" | "user" | "skill"; scope?: string; content: string }> = []
    for (const item of arr.slice(0, 5)) {
      if (!item || typeof item !== "object") continue
      const rec = item as Record<string, unknown>
      const content = String(rec.content ?? "").trim()
      if (!content || content.length < 4) continue
      const tRaw = String(rec.target || "memory").toLowerCase()
      const target: "memory" | "user" | "skill" =
        tRaw === "user" || tRaw === "skill" ? tRaw : "memory"
      out.push({
        target,
        scope: typeof rec.scope === "string" ? rec.scope : undefined,
        content: content.slice(0, 400),
      })
    }
    return out
  } catch {
    return []
  }
}

export async function reviewSessionWithLocalModel(opts?: {
  sessionExternalId?: string
  endpoint?: string
  model?: string
  fetchImpl?: typeof fetch
}): Promise<{
  ok: boolean
  offlineServerUnavailable?: boolean
  createdProposals: MemoryProposalRecord[]
  rawReplyPreview?: string
  error?: string
}> {
  const settings = await getLocalReviewSettings()
  const endpoint = (opts?.endpoint || settings.endpoint || DEFAULT_LOCAL_REVIEW_ENDPOINT).trim()
  const model = (opts?.model || settings.model || DEFAULT_LOCAL_REVIEW_MODEL).trim()
  if (!isLoopbackEndpoint(endpoint)) {
    return {
      ok: false,
      createdProposals: [],
      error: "Local review blocked non-loopback URL (must be 127.0.0.1 / localhost)",
    }
  }

  const events = await listRecentMemoryEvents({
    sessionExternalId: opts?.sessionExternalId,
    limit: 40,
  })
  if (events.length === 0) {
    return { ok: true, createdProposals: [], rawReplyPreview: "" }
  }
  const transcript = events
    .slice()
    .reverse()
    .map((e) => `[${e.kind}${e.exitCode != null ? ` exit=${e.exitCode}` : ""}] ${e.content.slice(0, 240)}`)
    .join("\n")
    .slice(-4000)

  const prompt = [
    "Review this finished coding session and extract up to 5 durable lessons or repeatable workflows.",
    'Return ONLY a JSON array of objects: [{"target":"memory"|"user"|"skill","scope":"device"|"project"|"language"|"framework"|"category"|"global","content":"concise lesson"}]',
    "Do NOT output hard rules or prose outside the JSON array. Return [] if nothing worth saving.",
    "",
    transcript,
  ].join("\n")

  const isOpenAiCompat = /\/v1\/chat\/completions\/?$/i.test(endpoint)
  const payload = isOpenAiCompat
    ? { model, messages: [{ role: "user", content: prompt }], temperature: 0.1 }
    : { model, messages: [{ role: "user", content: prompt }], stream: false }

  const doFetch = opts?.fetchImpl || globalThis.fetch
  let rawReply = ""
  try {
    const res = await doFetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      return {
        ok: false,
        offlineServerUnavailable: res.status >= 500,
        createdProposals: [],
        error: `Local model server returned HTTP ${res.status}`,
      }
    }
    const json = (await res.json()) as Record<string, unknown>
    if (typeof (json.message as Record<string, unknown> | undefined)?.content === "string") {
      rawReply = String((json.message as Record<string, unknown>).content)
    } else if (typeof json.response === "string") {
      rawReply = json.response
    } else if (Array.isArray(json.choices)) {
      const first = json.choices[0] as Record<string, unknown> | undefined
      rawReply = String((first?.message as Record<string, unknown> | undefined)?.content ?? first?.text ?? "")
    }
  } catch (err) {
    return {
      ok: false,
      offlineServerUnavailable: true,
      createdProposals: [],
      error: `Local model server unavailable at ${endpoint}: ${(err as Error).message}`,
    }
  }

  const parsed = parseReviewJsonArray(rawReply)
  if (parsed.length === 0) {
    return { ok: true, createdProposals: [], rawReplyPreview: rawReply.slice(0, 200) }
  }

  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  const createdProposals: MemoryProposalRecord[] = []
  try {
    const sessionId = events[0]?.sessionId ?? null
    const existsStmt = db.prepare(
      "SELECT id FROM proposals WHERE target = ? AND content = ? AND status IN ('pending', 'approved') LIMIT 1",
    )
    const insertStmt = db.prepare(
      "INSERT INTO proposals (session_id, target, scope, scope_key, content, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
    )
    for (const item of parsed) {
      if (existsStmt.get(item.target, item.content)) continue
      const sug = suggestScopeFromText(item.content)
      const scope = item.target === "user" ? "user" : item.scope ? normalizeScope(item.scope) : sug.scope
      const scopeKey = scope === "user" || scope === "global" ? "" : sug.scopeKey
      const now = Date.now()
      const ins = insertStmt.run(sessionId, item.target, scope, scopeKey, item.content, now)
      createdProposals.push({
        id: Number(ins.lastInsertRowid),
        sessionId,
        target: item.target,
        scope,
        scopeKey,
        content: item.content,
        status: "pending",
        createdAt: now,
      })
    }
  } finally {
    db.close()
  }

  return { ok: true, createdProposals, rawReplyPreview: rawReply.slice(0, 200) }
}

// next9.md Optional Memory MCP (`mcp_outbox`) — off by default, local always wins,
// secret-redaction applied ONLY to outbound remote MCP payloads (raw local events stay verbatim).
export interface MemoryMcpConfig {
  enabled: boolean
  server: string
  allowedScopes: MemoryScope[]
  isRemote: boolean
}

export interface McpOutboxRecord {
  id: number
  entryId: number
  server: string
  attempts: number
  createdAt: number
}

function redactForOutboundMcp(text: string): string {
  return String(text || "")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, "[REDACTED]")
    .replace(/((?:api[_-]?key|token|secret|password)\s*[:=]\s*['"]?)[^\s'",;]+/gi, "$1[REDACTED]")
}

export async function getMemoryMcpConfig(): Promise<MemoryMcpConfig> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const getVal = (k: string) =>
      String(db.prepare("SELECT value FROM memory_settings WHERE key = ?").get(k)?.value ?? "")
    const rawScopes = getVal("mcp_allowed_scopes")
    const allowedScopes = rawScopes
      ? rawScopes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => normalizeScope(s))
      : (["global", "device", "project", "language", "framework", "category"] as MemoryScope[])
    return {
      enabled: getVal("mcp_sync_enabled") === "1",
      server: getVal("mcp_server_name"),
      allowedScopes,
      isRemote: getVal("mcp_server_remote") === "1",
    }
  } finally {
    db.close()
  }
}

export async function updateMemoryMcpConfig(patch: Partial<MemoryMcpConfig>): Promise<MemoryMcpConfig> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const upsert = db.prepare(
      "INSERT INTO memory_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    if (typeof patch.enabled === "boolean") upsert.run("mcp_sync_enabled", patch.enabled ? "1" : "0")
    if (typeof patch.server === "string") upsert.run("mcp_server_name", patch.server.trim())
    if (Array.isArray(patch.allowedScopes)) {
      upsert.run("mcp_allowed_scopes", patch.allowedScopes.map((s) => normalizeScope(String(s))).join(","))
    }
    if (typeof patch.isRemote === "boolean") upsert.run("mcp_server_remote", patch.isRemote ? "1" : "0")
  } finally {
    db.close()
  }
  return await getMemoryMcpConfig()
}

export async function enqueueMcpOutbox(entryId: number, serverRaw?: string): Promise<{ ok: boolean; queued: boolean; id?: number; error?: string }> {
  const cfg = await getMemoryMcpConfig()
  const server = (serverRaw || cfg.server || "").trim()
  if (!server) return { ok: false, queued: false, error: "No memory MCP server configured" }
  const entry = await getMemoryEntryById(entryId)
  if (!entry) return { ok: false, queued: false, error: `Memory entry #${entryId} not found` }
  if (!cfg.allowedScopes.includes(entry.scope)) {
    return { ok: true, queued: false, error: `Scope "${entry.scope}" excluded from MCP sharing` }
  }
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const existing = db
      .prepare("SELECT id FROM mcp_outbox WHERE entry_id = ? AND server = ? LIMIT 1")
      .get(entryId, server)
    if (existing) return { ok: true, queued: true, id: Number(existing.id) }
    const ins = db
      .prepare("INSERT INTO mcp_outbox (entry_id, server, attempts, created_at) VALUES (?, ?, 0, ?)")
      .run(entryId, server, Date.now())
    return { ok: true, queued: true, id: Number(ins.lastInsertRowid) }
  } finally {
    db.close()
  }
}

export async function listMcpOutbox(): Promise<McpOutboxRecord[]> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const stmt = db.prepare("SELECT id, entry_id, server, attempts, created_at FROM mcp_outbox ORDER BY id ASC LIMIT 200")
    const rows = stmt.all ? stmt.all() : []
    return rows.map((r) => ({
      id: Number(r.id),
      entryId: Number(r.entry_id),
      server: String(r.server || ""),
      attempts: Number(r.attempts || 0),
      createdAt: Number(r.created_at || 0),
    }))
  } finally {
    db.close()
  }
}

export type MemoryMcpServerStatus = "connected" | "missing" | "offline" | "unsupported"

export interface MemoryMcpAdapter {
  saveTool: string | null
  searchTool: string | null
  detectedAt: number
}

export interface MemoryMcpProbeResult {
  status: MemoryMcpServerStatus
  server: string
  source?: "mcp" | "x_freecode_deferred_mcp"
  saveTool: string | null
  searchTool: string | null
  isRemote: boolean
  error?: string
}

const SAVE_TOOL_PRIORITY = ["create_entities", "add_memory", "save_memory", "remember", "store_memory"] as const
const SEARCH_TOOL_PRIORITY = ["search_nodes", "search_memory", "recall_memory"] as const
const ADAPTER_CACHE_TTL_MS = 60_000
const adapterCache = new Map<string, MemoryMcpAdapter>()

export function clearMemoryMcpAdapterCache(): void {
  adapterCache.clear()
}

export function buildMemoryMcpSaveArgs(
  toolName: string,
  entry: MemoryEntryRecord,
  sanitizedContent: string,
): Record<string, unknown> {
  if (toolName === "create_entities") {
    const scopeLabel = entry.scopeKey ? `${entry.scope}:${entry.scopeKey}` : entry.scope
    return {
      entities: [
        {
          name: `${scopeLabel}:${entry.id}`,
          entityType: "freecode_memory",
          observations: [sanitizedContent],
        },
      ],
    }
  }
  return {
    content: sanitizedContent,
    scope: entry.scope,
    scopeKey: entry.scopeKey,
    title: entry.title,
    tags: entry.tags,
  }
}

export async function detectMemoryMcpAdapter(
  cfg: Record<string, unknown>,
  invokeRpc: (config: Record<string, unknown>, method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>,
  opts?: { skipCache?: boolean },
): Promise<MemoryMcpAdapter> {
  const cacheKey = JSON.stringify({ u: cfg.url ?? "", c: cfg.command ?? "", a: cfg.args ?? [] })
  const cached = adapterCache.get(cacheKey)
  if (!opts?.skipCache && cached && Date.now() - cached.detectedAt < ADAPTER_CACHE_TTL_MS) {
    return cached
  }
  const rpc = await invokeRpc(cfg, "tools/list", {})
  if (rpc.error) {
    throw new Error(typeof rpc.error === "string" ? rpc.error : JSON.stringify(rpc.error))
  }
  const result = rpc.result && typeof rpc.result === "object" ? (rpc.result as Record<string, unknown>) : {}
  const rawTools = Array.isArray(result.tools) ? result.tools : []
  const names = new Set(
    rawTools
      .map((t) => (t && typeof t === "object" ? String((t as Record<string, unknown>).name || "").trim() : ""))
      .filter(Boolean),
  )
  const saveTool = SAVE_TOOL_PRIORITY.find((n) => names.has(n)) ?? null
  const searchTool = SEARCH_TOOL_PRIORITY.find((n) => names.has(n)) ?? null
  const adapter: MemoryMcpAdapter = { saveTool, searchTool, detectedAt: Date.now() }
  adapterCache.set(cacheKey, adapter)
  return adapter
}

export async function probeMemoryMcpServer(
  serverNameRaw?: string,
  opts?: {
    resolver?: (name: string) => {
      found: boolean
      source?: "mcp" | "x_freecode_deferred_mcp"
      cfg?: Record<string, unknown>
      isRemote: boolean
      error?: string
    }
    invokeRpc?: (config: Record<string, unknown>, method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>
    skipCache?: boolean
  },
): Promise<MemoryMcpProbeResult> {
  const mcpCfg = await getMemoryMcpConfig()
  const server = (serverNameRaw || mcpCfg.server || "").trim()
  if (!server) {
    return { status: "missing", server: "", saveTool: null, searchTool: null, isRemote: false, error: "No memory MCP server configured" }
  }
  const tsMod = opts?.resolver && opts?.invokeRpc ? null : await import("./freecode-tool-search")
  const resolveFn = opts?.resolver || tsMod!.resolveMcpServerConfig
  const invokeFn = opts?.invokeRpc || tsMod!.invokeMcpServerRpc
  const resolved = resolveFn(server)
  if (!resolved.found || !resolved.cfg) {
    return {
      status: "missing",
      server,
      saveTool: null,
      searchTool: null,
      isRemote: resolved.isRemote,
      error: resolved.error || `MCP server "${server}" not found`,
    }
  }
  try {
    const adapter = await detectMemoryMcpAdapter(resolved.cfg, invokeFn, { skipCache: opts?.skipCache })
    if (!adapter.saveTool && !adapter.searchTool) {
      return {
        status: "unsupported",
        server,
        source: resolved.source,
        saveTool: null,
        searchTool: null,
        isRemote: resolved.isRemote,
        error: "Server does not expose a recognized memory save/search tool",
      }
    }
    return {
      status: "connected",
      server,
      source: resolved.source,
      saveTool: adapter.saveTool,
      searchTool: adapter.searchTool,
      isRemote: resolved.isRemote,
    }
  } catch (err) {
    return {
      status: "offline",
      server,
      source: resolved.source,
      saveTool: null,
      searchTool: null,
      isRemote: resolved.isRemote,
      error: (err as Error).message || "MCP server unreachable",
    }
  }
}

export async function flushMcpOutbox(opts?: {
  server?: string
  maxAttempts?: number
  forceRemoteRedact?: boolean
  serverStatus?: MemoryMcpServerStatus
  sender?: (payload: { server: string; entry: MemoryEntryRecord; sanitizedContent: string }) => Promise<boolean>
}): Promise<{
  ok: boolean
  sent: number
  failed: number
  deadLetter: number
  remaining: number
  serverStatus: MemoryMcpServerStatus
}> {
  const cfg = await getMemoryMcpConfig()
  const items = await listMcpOutbox()
  const target = (opts?.server || cfg.server || "").trim()
  const maxAttempts = Math.max(1, Math.min(20, Math.round(Number(opts?.maxAttempts ?? 5))))
  const filtered = target ? items.filter((i) => i.server === target) : items
  const defaultStatus: MemoryMcpServerStatus = opts?.serverStatus ?? (opts?.sender ? "connected" : "missing")
  if (filtered.length === 0) {
    return { ok: true, sent: 0, failed: 0, deadLetter: 0, remaining: items.length, serverStatus: defaultStatus }
  }

  const sender = opts?.sender
  const shouldRedact = Boolean(cfg.isRemote || opts?.forceRemoteRedact)
  let sent = 0
  let failed = 0
  let deadLetter = 0
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    for (const item of filtered) {
      if (item.attempts >= maxAttempts) {
        deadLetter++
        continue
      }
      const entryRow = db.prepare("SELECT * FROM memory_entries WHERE id = ?").get(item.entryId)
      if (!entryRow) {
        db.prepare("DELETE FROM mcp_outbox WHERE id = ?").run(item.id)
        continue
      }
      const entry: MemoryEntryRecord = {
        id: Number(entryRow.id),
        scope: normalizeScope(String(entryRow.scope || "global")),
        scopeKey: String(entryRow.scope_key || ""),
        title: String(entryRow.title || ""),
        aliases: String(entryRow.aliases || ""),
        tags: String(entryRow.tags || ""),
        content: String(entryRow.content || ""),
        pinned: Number(entryRow.pinned || 0) === 1,
        sessionId: entryRow.session_id == null ? null : Number(entryRow.session_id),
        createdAt: Number(entryRow.created_at || 0),
      }
      const sanitizedContent = shouldRedact ? redactForOutboundMcp(entry.content) : entry.content
      let delivered = false
      if (sender) {
        try {
          delivered = await sender({ server: item.server, entry, sanitizedContent })
        } catch {
          delivered = false
        }
      }
      if (delivered) {
        db.prepare("DELETE FROM mcp_outbox WHERE id = ?").run(item.id)
        sent++
      } else {
        const nextAttempts = item.attempts + 1
        db.prepare("UPDATE mcp_outbox SET attempts = ? WHERE id = ?").run(nextAttempts, item.id)
        failed++
        if (nextAttempts >= maxAttempts) deadLetter++
      }
    }
    const rem = Number(db.prepare("SELECT COUNT(*) AS c FROM mcp_outbox").get()?.c ?? 0)
    const serverStatus: MemoryMcpServerStatus =
      opts?.serverStatus ?? (sent > 0 ? "connected" : sender ? "offline" : "missing")
    return { ok: true, sent, failed, deadLetter, remaining: rem, serverStatus }
  } finally {
    db.close()
  }
}

export async function updateMemoryDbSettings(patch: {
  promptCharCap?: number
  bengaliFlagEnabled?: boolean
  mcpSyncEnabled?: boolean
}): Promise<MemoryDbStatus> {
  const { dbPath } = await initMemoryDb()
  const db = await openMemorySqlite(dbPath)
  try {
    const upsert = db.prepare(
      "INSERT INTO memory_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    if (typeof patch.promptCharCap === "number" && Number.isFinite(patch.promptCharCap)) {
      const clamped = Math.max(0, Math.min(8000, Math.round(patch.promptCharCap)))
      upsert.run("prompt_char_cap", String(clamped))
    }
    if (typeof patch.bengaliFlagEnabled === "boolean") {
      upsert.run("bengali_flag_enabled", patch.bengaliFlagEnabled ? "1" : "0")
    }
    if (typeof patch.mcpSyncEnabled === "boolean") {
      upsert.run("mcp_sync_enabled", patch.mcpSyncEnabled ? "1" : "0")
    }
  } finally {
    db.close()
  }
  return await getMemoryDbStatus()
}
