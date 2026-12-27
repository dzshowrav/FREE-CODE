/**
 * Phase 4 (next7.md): First-Class Output File Cards (`present_files`)
 *
 * Validates presented files against a strict secret-file denylist (after realpath
 * resolution so symlinks can never bypass it), persists entries per session in SQLite,
 * and emits live `freecode.files.presented` SSE events.
 */
import { randomBytes } from "node:crypto"
import { existsSync, realpathSync, statSync } from "node:fs"
import { basename, extname, isAbsolute, join, resolve } from "node:path"
import { registerCoreMcpTool } from "./freecode-core-mcp"

export interface PresentedFileRecord {
  id: string
  sessionID: string
  path: string
  name: string
  title: string
  description: string
  mime: string
  sizeBytes: number
  createdAt: number
}

const SECRET_FILENAME_RE =
  /^(\.env(\..+)?|.*\.(keystore|jks|pem|key|p12|pfx)|id_rsa(\.pub)?|id_ed25519(\.pub)?|credentials\.json|opencode\.db(-wal|-shm)?)$/i
const SECRET_PATH_FRAGMENTS = ["/shared_prefs/", "/.ssh/", "/.gnupg/", "/keystore"]

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".zip": "application/zip",
  ".tar": "application/x-tar",
  ".gz": "application/gzip",
  ".apk": "application/vnd.android.package-archive",
}

export function guessMimeType(filePath: string, explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim()
  return MIME_BY_EXT[extname(filePath).toLowerCase()] || "application/octet-stream"
}

export function isSecretDeniedPath(rawOrRealPath: string): boolean {
  const normalized = rawOrRealPath.replace(/\\/g, "/").toLowerCase()
  const name = basename(normalized)
  if (SECRET_FILENAME_RE.test(name)) return true
  return SECRET_PATH_FRAGMENTS.some((frag) => normalized.includes(frag))
}

export function assertSafePresentableFile(
  rawPath: string,
  baseDir?: string,
  explicitMime?: string,
): { path: string; name: string; mime: string; sizeBytes: number } {
  const trimmed = String(rawPath || "").trim()
  if (!trimmed) throw new Error("File path is required")
  const candidate = isAbsolute(trimmed) ? resolve(trimmed) : resolve(join(baseDir || process.cwd(), trimmed))
  if (isSecretDeniedPath(candidate)) {
    throw new Error(`Access denied: "${basename(candidate)}" matches secret-file denylist`)
  }
  if (!existsSync(candidate)) {
    throw new Error(`File not found: ${candidate}`)
  }
  const real = realpathSync(candidate)
  if (isSecretDeniedPath(real)) {
    throw new Error(`Access denied: "${basename(real)}" matches secret-file denylist`)
  }
  const st = statSync(real)
  if (!st.isFile()) {
    throw new Error(`Not a regular file: ${candidate}`)
  }
  return {
    path: real,
    name: basename(real),
    mime: guessMimeType(real, explicitMime),
    sizeBytes: st.size,
  }
}

type SqliteDb = {
  prepare: (sql: string) => {
    run: (...args: Array<string | number>) => { changes?: number | bigint }
    all?: (...args: Array<string | number>) => Array<Record<string, unknown>>
    get: (...args: Array<string | number>) => Record<string, unknown> | undefined
  }
  close: () => void
}

export function mapPresentedRow(row: Record<string, unknown>): PresentedFileRecord {
  const p = String(row.path || "")
  return {
    id: String(row.id || ""),
    sessionID: String(row.session_id || ""),
    path: p,
    name: basename(p),
    title: String(row.title || basename(p)),
    description: String(row.description || ""),
    mime: String(row.mime || guessMimeType(p)),
    sizeBytes: Number(row.size_bytes ?? 0),
    createdAt: Number(row.created_at ?? 0),
  }
}

export function registerPresentFilesMcpTools(deps: {
  openDb: (dbPath: string) => Promise<SqliteDb>
}): void {
  registerCoreMcpTool(
    {
      name: "present_files",
      description:
        "Present generated output files (HTML, SVG, PDF, APK, ZIP, scripts, reports) as interactive Preview/Save/Share cards in chat.",
      inputSchema: {
        type: "object",
        properties: {
          files: {
            type: "array",
            minItems: 1,
            maxItems: 10,
            items: {
              type: "object",
              properties: {
                path: { type: "string", description: "Absolute or workspace-relative file path" },
                title: { type: "string", description: "Short card title" },
                description: { type: "string", description: "Optional 1-line summary" },
                mime: { type: "string", description: "Optional MIME type" },
              },
              required: ["path"],
            },
          },
        },
        required: ["files"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const rawFiles = Array.isArray(args.files) ? args.files : []
      if (rawFiles.length === 0) throw new Error("files array must contain at least 1 entry")
      const sessionID = ctx.sessionID || "default"
      const now = Date.now()
      const presented: PresentedFileRecord[] = []

      for (const item of rawFiles.slice(0, 10)) {
        const obj = (item && typeof item === "object" ? item : {}) as Record<string, unknown>
        const safe = assertSafePresentableFile(
          String(obj.path || ""),
          process.cwd(),
          typeof obj.mime === "string" ? obj.mime : undefined,
        )
        const id = `pf_${randomBytes(6).toString("hex")}`
        presented.push({
          id,
          sessionID,
          path: safe.path,
          name: safe.name,
          title: typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : safe.name,
          description: typeof obj.description === "string" ? obj.description.trim() : "",
          mime: safe.mime,
          sizeBytes: safe.sizeBytes,
          createdAt: now,
        })
      }

      if (existsSync(ctx.dbPath)) {
        const db = await deps.openDb(ctx.dbPath)
        try {
          const stmt = db.prepare(
            `INSERT INTO freecode_presented_files (id, session_id, path, title, description, mime, size_bytes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          for (const f of presented) {
            stmt.run(f.id, f.sessionID, f.path, f.title, f.description, f.mime, f.sizeBytes, f.createdAt)
          }
        } finally {
          db.close()
        }
      }

      ctx.emitEvent("freecode.files.presented", { sessionID, files: presented })
      return { presented }
    },
  )
}
