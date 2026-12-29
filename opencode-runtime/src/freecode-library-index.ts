/**
 * Persistent Incremental Multi-Ecosystem Library Auto-Indexer (next23.md Phase 2).
 *
 * Stores atomic JSON snapshots under ~/.cache/freecode/library-index/<ecosystem>.json
 * (or $FREECODE_CACHE_DIR / $XDG_CACHE_HOME) so searches across 10,000+ entries run
 * in <5ms offline and never lose results to GitHub rate-limits.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const LIBRARY_ECOSYSTEMS = ["mcp", "skills", "plugins", "agents", "tools"] as const
export type LibraryEcosystem = (typeof LIBRARY_ECOSYSTEMS)[number]

export const README_CACHE_TTL_MS = 6 * 60 * 60 * 1000 // 6h
export const REGISTRY_FULL_SYNC_TTL_MS = 24 * 60 * 60 * 1000 // 24h
export const INCREMENTAL_SYNC_TTL_MS = 30 * 60 * 1000 // 30m
export const INDEX_SCHEMA_VERSION = 1

export interface LibraryIndexSnapshot<T = Record<string, unknown>> {
  schemaVersion: 1
  ecosystem: LibraryEcosystem
  lastFullSyncAt: number
  lastIncrementalSyncAt: number
  lastPushedCursor?: string
  sourceCounts: Record<string, number>
  lastError?: string
  items: T[]
}

export interface LibraryEcosystemStatus {
  ecosystem: LibraryEcosystem
  count: number
  lastFullSyncAt: number
  lastIncrementalSyncAt: number
  lastSyncAt: number
  lastPushedCursor?: string
  syncing: boolean
  sourceCounts: Record<string, number>
  lastError?: string
}

export interface LibraryIndexStatusReport {
  ecosystems: Record<LibraryEcosystem, LibraryEcosystemStatus>
  totalCount: number
  anySyncing: boolean
  lastSyncAt: number
}

export type LibrarySyncMode = "full" | "incremental"

export interface LibrarySyncContext {
  ecosystem: LibraryEcosystem
  mode: LibrarySyncMode
  lastPushedCursor?: string
  existingCount: number
}

export type LibrarySyncRunner = (ctx: LibrarySyncContext) => Promise<{
  items?: Array<Record<string, unknown>>
  replaceAll?: boolean
  sourceCounts?: Record<string, number>
  lastPushedCursor?: string
  rateLimited?: boolean
  error?: string
  getKey?: (item: Record<string, unknown>) => string
} | void>

type EventEmitterFn = (type: string, data: Record<string, unknown>) => unknown

interface CachedEcosystemEntry {
  snapshot: LibraryIndexSnapshot<Record<string, unknown>>
  haystacks: string[]
}

const memoryCache = new Map<LibraryEcosystem, CachedEcosystemEntry>()
const syncRunners = new Map<LibraryEcosystem, LibrarySyncRunner>()
const inFlightSyncs = new Map<LibraryEcosystem, Promise<LibraryEcosystemStatus>>()
const debounceTimers = new Map<LibraryEcosystem, ReturnType<typeof setTimeout>>()
const lastErrors = new Map<LibraryEcosystem, string>()

let customEventEmitter: EventEmitterFn | null = null
let customBaseDirForTest: string | null = null

export function setLibraryIndexEventEmitter(fn: EventEmitterFn | null): void {
  customEventEmitter = fn
}

export function setLibraryIndexDirForTest(dir: string | null): void {
  customBaseDirForTest = dir
  memoryCache.clear()
}

export function resetLibraryIndexForTest(): void {
  for (const t of debounceTimers.values()) clearTimeout(t)
  debounceTimers.clear()
  inFlightSyncs.clear()
  syncRunners.clear()
  lastErrors.clear()
  memoryCache.clear()
  customBaseDirForTest = null
  customEventEmitter = null
}

export function isLibraryEcosystem(raw: unknown): raw is LibraryEcosystem {
  return typeof raw === "string" && (LIBRARY_ECOSYSTEMS as readonly string[]).includes(raw)
}

export function resolveLibraryIndexDir(): string {
  if (customBaseDirForTest) return customBaseDirForTest
  const explicit = process.env.FREECODE_CACHE_DIR?.trim()
  if (explicit) return join(explicit, "library-index")
  const xdg = process.env.XDG_CACHE_HOME?.trim()
  if (xdg) return join(xdg, "freecode", "library-index")
  return join(homedir(), ".cache", "freecode", "library-index")
}

function snapshotPath(ecosystem: LibraryEcosystem): string {
  return join(resolveLibraryIndexDir(), `${ecosystem}.json`)
}

function emptySnapshot<T = Record<string, unknown>>(ecosystem: LibraryEcosystem): LibraryIndexSnapshot<T> {
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    ecosystem,
    lastFullSyncAt: 0,
    lastIncrementalSyncAt: 0,
    sourceCounts: {},
    items: [],
  }
}

function buildHaystack(item: Record<string, unknown>): string {
  const parts: string[] = []
  for (const key of [
    "name",
    "id",
    "description",
    "source",
    "repoSlug",
    "packageName",
    "category",
    "replaces",
    "runtime",
    "transport",
    "format",
    "compatibility",
  ]) {
    const val = item[key]
    if (typeof val === "string" && val) parts.push(val)
  }
  if (Array.isArray(item.sources)) {
    for (const s of item.sources) {
      if (typeof s === "string" && s) parts.push(s)
    }
  }
  if (Array.isArray(item.tags)) {
    for (const t of item.tags) {
      if (typeof t === "string" && t) parts.push(t)
    }
  }
  return parts.join(" ").toLowerCase()
}

function defaultItemKey(item: Record<string, unknown>): string {
  if (typeof item.id === "string" && item.id.trim()) return item.id.trim().toLowerCase()
  if (typeof item.repoSlug === "string" && item.repoSlug.trim()) return item.repoSlug.trim().toLowerCase()
  if (typeof item.packageName === "string" && item.packageName.trim()) return item.packageName.trim().toLowerCase()
  if (typeof item.url === "string" && item.url.trim()) return item.url.trim().toLowerCase()
  return String(item.name || "").trim().toLowerCase()
}

function computeSourceCounts(items: Array<Record<string, unknown>>): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const item of items) {
    const srcs = Array.isArray(item.sources) && item.sources.length > 0
      ? item.sources
      : typeof item.source === "string" && item.source
        ? [item.source]
        : []
    for (const s of srcs) {
      if (typeof s !== "string") continue
      const k = s.trim()
      if (!k) continue
      counts[k] = (counts[k] || 0) + 1
    }
  }
  return counts
}

function writeSnapshotAtomic(snapshot: LibraryIndexSnapshot<Record<string, unknown>>): void {
  const dir = resolveLibraryIndexDir()
  mkdirSync(dir, { recursive: true })
  const target = snapshotPath(snapshot.ecosystem)
  const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(snapshot), "utf8")
    renameSync(tmp, target)
  } catch (err) {
    try {
      if (existsSync(tmp)) unlinkSync(tmp)
    } catch {
      // ignore cleanup error
    }
    throw err
  }
}

export function readIndexSnapshot<T = Record<string, unknown>>(
  ecosystem: LibraryEcosystem,
): LibraryIndexSnapshot<T> {
  const cached = memoryCache.get(ecosystem)
  if (cached) return cached.snapshot as unknown as LibraryIndexSnapshot<T>

  const file = snapshotPath(ecosystem)
  if (!existsSync(file)) {
    const empty = emptySnapshot<Record<string, unknown>>(ecosystem)
    memoryCache.set(ecosystem, { snapshot: empty, haystacks: [] })
    return empty as unknown as LibraryIndexSnapshot<T>
  }

  try {
    const raw = readFileSync(file, "utf8")
    const parsed = JSON.parse(raw) as Partial<LibraryIndexSnapshot<Record<string, unknown>>>
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.schemaVersion !== INDEX_SCHEMA_VERSION ||
      !Array.isArray(parsed.items)
    ) {
      const empty = emptySnapshot<Record<string, unknown>>(ecosystem)
      memoryCache.set(ecosystem, { snapshot: empty, haystacks: [] })
      return empty as unknown as LibraryIndexSnapshot<T>
    }
    const items = parsed.items.filter(
      (it): it is Record<string, unknown> => Boolean(it && typeof it === "object"),
    )
    const snap: LibraryIndexSnapshot<Record<string, unknown>> = {
      schemaVersion: INDEX_SCHEMA_VERSION,
      ecosystem,
      lastFullSyncAt: typeof parsed.lastFullSyncAt === "number" ? parsed.lastFullSyncAt : 0,
      lastIncrementalSyncAt: typeof parsed.lastIncrementalSyncAt === "number" ? parsed.lastIncrementalSyncAt : 0,
      ...(typeof parsed.lastPushedCursor === "string" && parsed.lastPushedCursor
        ? { lastPushedCursor: parsed.lastPushedCursor }
        : {}),
      sourceCounts:
        parsed.sourceCounts && typeof parsed.sourceCounts === "object"
          ? (parsed.sourceCounts as Record<string, number>)
          : computeSourceCounts(items),
      ...(typeof parsed.lastError === "string" && parsed.lastError ? { lastError: parsed.lastError } : {}),
      items,
    }
    memoryCache.set(ecosystem, {
      snapshot: snap,
      haystacks: items.map(buildHaystack),
    })
    return snap as unknown as LibraryIndexSnapshot<T>
  } catch {
    // Corrupt JSON snapshot — recover cleanly without crashing
    const empty = emptySnapshot<Record<string, unknown>>(ecosystem)
    memoryCache.set(ecosystem, { snapshot: empty, haystacks: [] })
    return empty as unknown as LibraryIndexSnapshot<T>
  }
}

export function upsertIndexItems<T extends Record<string, unknown>>(
  ecosystem: LibraryEcosystem,
  incoming: T[],
  opts: {
    mode?: LibrarySyncMode
    replaceAll?: boolean
    sourceCounts?: Record<string, number>
    lastPushedCursor?: string
    lastError?: string
    getKey?: (item: T) => string
    emit?: boolean
  } = {},
): LibraryIndexSnapshot<T> {
  const existing = readIndexSnapshot<T>(ecosystem)
  const keyFn = opts.getKey || (defaultItemKey as (item: T) => string)
  const now = Date.now()

  let nextItems: T[]
  if (opts.replaceAll) {
    const map = new Map<string, T>()
    for (const item of incoming) {
      const k = keyFn(item)
      if (!k) continue
      map.set(k, item)
    }
    nextItems = Array.from(map.values())
  } else {
    const map = new Map<string, T>()
    for (const item of existing.items) {
      const k = keyFn(item)
      if (!k) continue
      map.set(k, item)
    }
    for (const item of incoming) {
      const k = keyFn(item)
      if (!k) continue
      const prev = map.get(k)
      if (prev) {
        const mergedSources = Array.from(
          new Set([
            ...(Array.isArray(prev.sources) ? prev.sources : []),
            ...(Array.isArray(item.sources) ? item.sources : []),
          ].filter((s): s is string => typeof s === "string" && s.length > 0)),
        )
        map.set(k, {
          ...prev,
          ...item,
          ...(mergedSources.length > 0 ? { sources: mergedSources } : {}),
        } as T)
      } else {
        map.set(k, item)
      }
    }
    nextItems = Array.from(map.values())
  }

  const nextCursor = opts.lastPushedCursor || existing.lastPushedCursor
  const isFull = opts.mode === "full" || opts.replaceAll === true
  const nextSnapshot: LibraryIndexSnapshot<Record<string, unknown>> = {
    schemaVersion: INDEX_SCHEMA_VERSION,
    ecosystem,
    lastFullSyncAt: isFull ? now : existing.lastFullSyncAt,
    lastIncrementalSyncAt: now,
    ...(nextCursor ? { lastPushedCursor: nextCursor } : {}),
    sourceCounts: opts.sourceCounts || computeSourceCounts(nextItems),
    ...(opts.lastError ? { lastError: opts.lastError } : {}),
    items: nextItems,
  }

  if (opts.lastError) lastErrors.set(ecosystem, opts.lastError)
  else lastErrors.delete(ecosystem)

  memoryCache.set(ecosystem, {
    snapshot: nextSnapshot,
    haystacks: nextItems.map(buildHaystack),
  })
  writeSnapshotAtomic(nextSnapshot)

  if (opts.emit !== false) {
    emitIndexUpdated(ecosystem)
  }
  return nextSnapshot as unknown as LibraryIndexSnapshot<T>
}

export function searchLocalIndex<T extends Record<string, unknown>>(
  ecosystem: LibraryEcosystem,
  q = "",
  opts: {
    filterFn?: (item: T) => boolean
    limit?: number
    offset?: number
  } = {},
): { items: T[]; total: number } {
  const snap = readIndexSnapshot<T>(ecosystem)
  const cached = memoryCache.get(ecosystem)
  const haystacks = cached ? cached.haystacks : snap.items.map(buildHaystack)
  const tokens = String(q || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  const filterFn = opts.filterFn
  const offset = Math.max(0, opts.offset || 0)
  const limit = opts.limit && opts.limit > 0 ? opts.limit : snap.items.length

  const matches: T[] = []
  let total = 0

  for (let i = 0; i < snap.items.length; i++) {
    if (tokens.length > 0) {
      const h = haystacks[i] || ""
      let ok = true
      for (let t = 0; t < tokens.length; t++) {
        if (!h.includes(tokens[t])) {
          ok = false
          break
        }
      }
      if (!ok) continue
    }
    const item = snap.items[i]
    if (filterFn && !filterFn(item)) continue
    if (total >= offset && matches.length < limit) {
      matches.push(item)
    }
    total++
  }

  return { items: matches, total }
}

export function getEcosystemStatus(ecosystem: LibraryEcosystem): LibraryEcosystemStatus {
  const snap = readIndexSnapshot(ecosystem)
  const lastSyncAt = Math.max(snap.lastFullSyncAt || 0, snap.lastIncrementalSyncAt || 0)
  const err = lastErrors.get(ecosystem) || snap.lastError
  return {
    ecosystem,
    count: snap.items.length,
    lastFullSyncAt: snap.lastFullSyncAt || 0,
    lastIncrementalSyncAt: snap.lastIncrementalSyncAt || 0,
    lastSyncAt,
    ...(snap.lastPushedCursor ? { lastPushedCursor: snap.lastPushedCursor } : {}),
    syncing: inFlightSyncs.has(ecosystem),
    sourceCounts: snap.sourceCounts || {},
    ...(err ? { lastError: err } : {}),
  }
}

export function getLibraryIndexStatus(): LibraryIndexStatusReport {
  const ecosystems = {} as Record<LibraryEcosystem, LibraryEcosystemStatus>
  let totalCount = 0
  let anySyncing = false
  let lastSyncAt = 0
  for (const eco of LIBRARY_ECOSYSTEMS) {
    const st = getEcosystemStatus(eco)
    ecosystems[eco] = st
    totalCount += st.count
    if (st.syncing) anySyncing = true
    if (st.lastSyncAt > lastSyncAt) lastSyncAt = st.lastSyncAt
  }
  return { ecosystems, totalCount, anySyncing, lastSyncAt }
}

function emitIndexUpdated(ecosystem: LibraryEcosystem | "all"): void {
  if (!customEventEmitter) return
  try {
    customEventEmitter("freecode.library.index.updated", {
      ecosystem,
      status: getLibraryIndexStatus(),
      updatedAt: Date.now(),
    })
  } catch {
    // never let SSE emit break indexing
  }
}

export function registerLibrarySyncRunner(
  ecosystem: LibraryEcosystem,
  runner: LibrarySyncRunner,
): void {
  syncRunners.set(ecosystem, runner)
}

export function shouldSyncEcosystem(
  ecosystem: LibraryEcosystem,
  opts: { mode?: LibrarySyncMode; ttlMs?: number; now?: number } = {},
): boolean {
  const st = getEcosystemStatus(ecosystem)
  const now = opts.now ?? Date.now()
  if (st.count === 0) return true
  const mode = opts.mode || "incremental"
  const ttl =
    opts.ttlMs ??
    (mode === "full"
      ? ecosystem === "mcp"
        ? REGISTRY_FULL_SYNC_TTL_MS
        : README_CACHE_TTL_MS
      : INCREMENTAL_SYNC_TTL_MS)
  const refTime = mode === "full" ? st.lastFullSyncAt : st.lastSyncAt
  return now - refTime >= ttl
}

export async function runLibrarySync(
  target: LibraryEcosystem | "all" = "all",
  opts: { mode?: LibrarySyncMode; force?: boolean; runner?: LibrarySyncRunner } = {},
): Promise<LibraryIndexStatusReport> {
  const targets: LibraryEcosystem[] = target === "all" ? [...LIBRARY_ECOSYSTEMS] : [target]

  await Promise.all(
    targets.map(async (eco) => {
      const existingPromise = inFlightSyncs.get(eco)
      if (existingPromise) {
        await existingPromise
        return
      }
      const runner = opts.runner || syncRunners.get(eco)
      if (!runner) return

      const st = getEcosystemStatus(eco)
      const mode: LibrarySyncMode =
        opts.mode || (st.count === 0 ? "full" : shouldSyncEcosystem(eco, { mode: "full" }) ? "full" : "incremental")

      if (!opts.force && !shouldSyncEcosystem(eco, { mode })) {
        return
      }

      const task = (async (): Promise<LibraryEcosystemStatus> => {
        emitIndexUpdated(eco)
        try {
          const result = await runner({
            ecosystem: eco,
            mode,
            lastPushedCursor: st.lastPushedCursor,
            existingCount: st.count,
          })
          if (result) {
            if (Array.isArray(result.items)) {
              upsertIndexItems(eco, result.items, {
                mode,
                replaceAll: result.replaceAll,
                sourceCounts: result.sourceCounts,
                lastPushedCursor: result.lastPushedCursor,
                lastError: result.error,
                getKey: result.getKey,
                emit: false,
              })
            } else if (result.error) {
              lastErrors.set(eco, result.error)
            } else {
              lastErrors.delete(eco)
            }
          }
        } catch (err) {
          lastErrors.set(eco, (err as Error)?.message || "Library sync failed")
        } finally {
          inFlightSyncs.delete(eco)
          emitIndexUpdated(eco)
        }
        return getEcosystemStatus(eco)
      })()

      inFlightSyncs.set(eco, task)
      await task
    }),
  )

  return getLibraryIndexStatus()
}

export function scheduleBackgroundSync(
  ecosystem: LibraryEcosystem,
  runner?: LibrarySyncRunner,
  opts: { debounceMs?: number; ttlMs?: number; mode?: LibrarySyncMode } = {},
): boolean {
  if (runner) syncRunners.set(ecosystem, runner)
  if (!syncRunners.has(ecosystem)) return false
  if (inFlightSyncs.has(ecosystem)) return false
  if (!shouldSyncEcosystem(ecosystem, { mode: opts.mode, ttlMs: opts.ttlMs })) return false
  if (debounceTimers.has(ecosystem)) return false

  const delay = Math.max(0, opts.debounceMs ?? 250)
  const timer = setTimeout(() => {
    debounceTimers.delete(ecosystem)
    void runLibrarySync(ecosystem, { mode: opts.mode }).catch(() => {})
  }, delay)
  if (typeof (timer as { unref?: () => void }).unref === "function") {
    ;(timer as { unref?: () => void }).unref()
  }
  debounceTimers.set(ecosystem, timer)
  return true
}
