/**
 * Phase 5 (next7.md): Tappable Mobile-First Choice Cards (`ask_user_input`)
 *
 * Persists every prompt in SQLite (`freecode_prompts`), waits up to 5 minutes
 * in memory via a lightweight waiter Map, and gracefully flips to `pending_async`
 * on timeout or app restart so submitting later automatically resumes the session
 * by forwarding a concise formatted reply to `/api/session/:id/prompt`.
 */
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { registerCoreMcpTool } from "./freecode-core-mcp"

export interface PromptOption {
  label: string
  value: string
  description?: string
}

export interface PromptQuestion {
  id: string
  prompt: string
  options: PromptOption[]
  multiSelect?: boolean
  allowOther?: boolean
}

export type PromptStatus = "pending" | "answered" | "dismissed" | "pending_async"

export interface PromptRecord {
  id: string
  sessionID: string
  questions: PromptQuestion[]
  answers: Record<string, string | string[]>
  status: PromptStatus
  createdAt: number
  resolvedAt: number | null
}

type SqliteDb = {
  prepare: (sql: string) => {
    run: (...args: Array<string | number>) => { changes?: number | bigint }
    all?: (...args: Array<string | number>) => Array<Record<string, unknown>>
    get: (...args: Array<string | number>) => Record<string, unknown> | undefined
  }
  close: () => void
}

type WaitResult = {
  status: "answered" | "dismissed"
  answers: Record<string, string | string[]>
}

const DEFAULT_WAIT_MS = 300_000
const activeWaiters = new Map<string, (res: WaitResult) => void>()

export function clearPendingPromptWaiters(): void {
  activeWaiters.clear()
}

export function validatePromptQuestions(raw: unknown): PromptQuestion[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 4) {
    throw new Error("questions must be an array of 1 to 4 items")
  }
  const seenIds = new Set<string>()
  return raw.map((item, qIdx) => {
    if (!item || typeof item !== "object") {
      throw new Error(`question[${qIdx}] must be an object`)
    }
    const q = item as Record<string, unknown>
    const id = String(q.id ?? "").trim()
    if (!id || id.length > 64) {
      throw new Error(`question[${qIdx}].id must be 1–64 characters`)
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate question id: "${id}"`)
    }
    seenIds.add(id)

    const prompt = String(q.prompt ?? "").trim()
    if (!prompt || prompt.length > 400) {
      throw new Error(`question[${qIdx}].prompt must be 1–400 characters`)
    }
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) {
      throw new Error(`question[${qIdx}].options must contain 2 to 6 items`)
    }
    const options: PromptOption[] = q.options.map((optRaw, oIdx) => {
      if (!optRaw || typeof optRaw !== "object") {
        throw new Error(`question[${qIdx}].options[${oIdx}] must be an object`)
      }
      const o = optRaw as Record<string, unknown>
      const label = String(o.label ?? "").trim()
      const value = String(o.value ?? label).trim()
      if (!label || label.length > 100) {
        throw new Error(`question[${qIdx}].options[${oIdx}].label must be 1–100 characters`)
      }
      if (!value || value.length > 160) {
        throw new Error(`question[${qIdx}].options[${oIdx}].value must be 1–160 characters`)
      }
      const desc = typeof o.description === "string" ? o.description.trim().slice(0, 240) : ""
      return desc ? { label, value, description: desc } : { label, value }
    })

    return {
      id,
      prompt,
      options,
      ...(Boolean(q.multiSelect) ? { multiSelect: true } : {}),
      ...(Boolean(q.allowOther) ? { allowOther: true } : {}),
    }
  })
}

export function sanitizeAnswers(
  raw: unknown,
): Record<string, string | string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("answers must be an object mapping question id to string or string[]")
  }
  const out: Record<string, string | string[]> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim()
    if (!key) continue
    if (Array.isArray(v)) {
      out[key] = v
        .map((x) => String(x ?? "").trim())
        .filter(Boolean)
        .slice(0, 12)
    } else if (typeof v === "string") {
      const s = v.trim()
      if (s) out[key] = s.slice(0, 500)
    } else if (v !== undefined && v !== null) {
      const s = String(v).trim()
      if (s) out[key] = s.slice(0, 500)
    }
  }
  return out
}

export function mapPromptRow(row: Record<string, unknown>): PromptRecord {
  let questions: PromptQuestion[] = []
  let answers: Record<string, string | string[]> = {}
  try {
    const parsedQ = JSON.parse(String(row.questions_json || "[]"))
    if (Array.isArray(parsedQ)) questions = parsedQ as PromptQuestion[]
  } catch {
    questions = []
  }
  try {
    const parsedA = JSON.parse(String(row.answers_json || "{}"))
    if (parsedA && typeof parsedA === "object" && !Array.isArray(parsedA)) {
      answers = parsedA as Record<string, string | string[]>
    }
  } catch {
    answers = {}
  }
  const rawStatus = String(row.status || "pending")
  const status: PromptStatus =
    rawStatus === "answered" || rawStatus === "dismissed" || rawStatus === "pending_async"
      ? rawStatus
      : "pending"
  return {
    id: String(row.id || ""),
    sessionID: String(row.session_id || ""),
    questions,
    answers,
    status,
    createdAt: Number(row.created_at ?? 0),
    resolvedAt: row.resolved_at !== null && row.resolved_at !== undefined ? Number(row.resolved_at) : null,
  }
}

export function formatAnswersResumeMessage(
  record: PromptRecord,
  answers: Record<string, string | string[]>,
): string {
  const lines = [`User answered prompt (${record.id}):`]
  for (const q of record.questions) {
    const ans = answers[q.id]
    if (!ans || (Array.isArray(ans) && ans.length === 0)) continue
    const formatted = Array.isArray(ans)
      ? ans
          .map((val) => q.options.find((o) => o.value === val)?.label || val)
          .join(", ")
      : q.options.find((o) => o.value === ans)?.label || ans
    lines.push(`- ${q.prompt}: ${formatted}`)
  }
  return lines.join("\n")
}

export function registerPromptsMcpTools(deps: {
  openDb: (dbPath: string) => Promise<SqliteDb>
  defaultWaitMs?: number
}): void {
  const waitMs = Math.max(20, deps.defaultWaitMs ?? DEFAULT_WAIT_MS)
  registerCoreMcpTool(
    {
      name: "ask_user_input",
      description:
        "Ask the user 1-4 structured questions using tappable mobile choice cards (single-select, multi-select, or optional Other text). Waits up to 5 minutes; if unanswered, returns pending_async and the reply arrives later.",
      inputSchema: {
        type: "object",
        properties: {
          questions: {
            type: "array",
            minItems: 1,
            maxItems: 4,
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                prompt: { type: "string" },
                options: {
                  type: "array",
                  minItems: 2,
                  maxItems: 6,
                  items: {
                    type: "object",
                    properties: {
                      label: { type: "string" },
                      value: { type: "string" },
                      description: { type: "string" },
                    },
                    required: ["label", "value"],
                  },
                },
                multiSelect: { type: "boolean" },
                allowOther: { type: "boolean" },
              },
              required: ["id", "prompt", "options"],
            },
          },
        },
        required: ["questions"],
        additionalProperties: false,
      },
    },
    async (args, ctx) => {
      const questions = validatePromptQuestions(args.questions)
      const sessionID = ctx.sessionID || "default"
      const id = `pm_${randomBytes(6).toString("hex")}`
      const createdAt = Date.now()

      if (existsSync(ctx.dbPath)) {
        const db = await deps.openDb(ctx.dbPath)
        try {
          db.prepare(
            `INSERT INTO freecode_prompts (id, session_id, questions_json, answers_json, status, created_at, resolved_at)
             VALUES (?, ?, ?, '{}', 'pending', ?, NULL)`,
          ).run(id, sessionID, JSON.stringify(questions), createdAt)
        } finally {
          db.close()
        }
      }

      ctx.emitEvent("freecode.prompt.asked", {
        id,
        sessionID,
        questions,
        answers: {},
        status: "pending",
        createdAt,
        resolvedAt: null,
      })

      const outcome = await new Promise<{
        status: "answered" | "dismissed" | "pending_async"
        answers: Record<string, string | string[]>
      }>((resolve) => {
        const timer = setTimeout(() => {
          activeWaiters.delete(id)
          resolve({ status: "pending_async", answers: {} })
        }, waitMs)
        activeWaiters.set(id, (res) => {
          clearTimeout(timer)
          activeWaiters.delete(id)
          resolve(res)
        })
      })

      if (outcome.status === "pending_async" && existsSync(ctx.dbPath)) {
        const db = await deps.openDb(ctx.dbPath)
        try {
          db.prepare(
            "UPDATE freecode_prompts SET status = 'pending_async' WHERE id = ? AND status = 'pending'",
          ).run(id)
        } finally {
          db.close()
        }
      }

      return {
        id,
        sessionID,
        status: outcome.status,
        answers: outcome.answers,
        ...(outcome.status === "pending_async"
          ? { note: "User has not answered yet; their choice will arrive as a follow-up message." }
          : {}),
      }
    },
  )
}

export async function listPromptsForSession(
  openDb: (dbPath: string) => Promise<SqliteDb>,
  dbPath: string,
  sessionID: string,
): Promise<PromptRecord[]> {
  if (!existsSync(dbPath)) return []
  const db = await openDb(dbPath)
  try {
    const stmt = db.prepare(
      `SELECT id, session_id, questions_json, answers_json, status, created_at, resolved_at
       FROM freecode_prompts WHERE session_id = ? ORDER BY created_at ASC`,
    )
    const rows = stmt.all ? stmt.all(sessionID) : []
    return rows.map(mapPromptRow)
  } finally {
    db.close()
  }
}

export async function answerPromptById(opts: {
  openDb: (dbPath: string) => Promise<SqliteDb>
  dbPath: string
  id: string
  answers: unknown
  emitEvent: (type: string, data: Record<string, unknown>) => void
  onAsyncResume?: (record: PromptRecord, formattedReply: string) => Promise<void> | void
}): Promise<{ ok: boolean; status: number; data?: Record<string, unknown>; error?: string }> {
  const cleanAnswers = sanitizeAnswers(opts.answers)
  if (!existsSync(opts.dbPath)) return { ok: false, status: 404, error: "Database not initialized" }
  const db = await opts.openDb(opts.dbPath)
  let record: PromptRecord | null = null
  const resolvedAt = Date.now()
  try {
    const row = db
      .prepare(
        `SELECT id, session_id, questions_json, answers_json, status, created_at, resolved_at
         FROM freecode_prompts WHERE id = ?`,
      )
      .get(opts.id)
    if (!row) return { ok: false, status: 404, error: "Prompt not found" }
    record = mapPromptRow(row)
    if (record.status === "answered" || record.status === "dismissed") {
      return { ok: false, status: 409, error: `Prompt already ${record.status}` }
    }
    db.prepare(
      `UPDATE freecode_prompts SET answers_json = ?, status = 'answered', resolved_at = ? WHERE id = ?`,
    ).run(JSON.stringify(cleanAnswers), resolvedAt, opts.id)
  } finally {
    db.close()
  }

  const resolvedRecord: PromptRecord = {
    ...record,
    answers: cleanAnswers,
    status: "answered",
    resolvedAt,
  }

  const waiter = activeWaiters.get(opts.id)
  let asyncResumed = false
  if (waiter) {
    waiter({ status: "answered", answers: cleanAnswers })
  } else if (opts.onAsyncResume) {
    asyncResumed = true
    const text = formatAnswersResumeMessage(resolvedRecord, cleanAnswers)
    await opts.onAsyncResume(resolvedRecord, text)
  }

  opts.emitEvent("freecode.prompt.resolved", {
    ...resolvedRecord,
    asyncResumed,
  })
  return { ok: true, status: 200, data: { ...resolvedRecord, asyncResumed } }
}

export async function dismissPromptById(opts: {
  openDb: (dbPath: string) => Promise<SqliteDb>
  dbPath: string
  id: string
  emitEvent: (type: string, data: Record<string, unknown>) => void
}): Promise<{ ok: boolean; status: number; data?: Record<string, unknown>; error?: string }> {
  if (!existsSync(opts.dbPath)) return { ok: false, status: 404, error: "Database not initialized" }
  const db = await opts.openDb(opts.dbPath)
  let record: PromptRecord | null = null
  const resolvedAt = Date.now()
  try {
    const row = db
      .prepare(
        `SELECT id, session_id, questions_json, answers_json, status, created_at, resolved_at
         FROM freecode_prompts WHERE id = ?`,
      )
      .get(opts.id)
    if (!row) return { ok: false, status: 404, error: "Prompt not found" }
    record = mapPromptRow(row)
    if (record.status === "answered" || record.status === "dismissed") {
      return { ok: false, status: 409, error: `Prompt already ${record.status}` }
    }
    db.prepare(
      `UPDATE freecode_prompts SET status = 'dismissed', resolved_at = ? WHERE id = ?`,
    ).run(resolvedAt, opts.id)
  } finally {
    db.close()
  }

  const waiter = activeWaiters.get(opts.id)
  if (waiter) waiter({ status: "dismissed", answers: {} })

  const resolvedRecord: PromptRecord = {
    ...record,
    answers: {},
    status: "dismissed",
    resolvedAt,
  }
  opts.emitEvent("freecode.prompt.resolved", { ...resolvedRecord })
  return { ok: true, status: 200, data: { ...resolvedRecord } }
}
