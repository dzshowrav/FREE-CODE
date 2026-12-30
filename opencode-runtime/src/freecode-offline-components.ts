/**
 * Modular Offline Component Pack Bridge Client (`next25.md` Phase 3)
 *
 * Talks to `OpencodeAgentService.ensureAndroidBridgeServer()` using `X-FreeCode-Token`
 * so REST API callers and AI MCP tools can list, extract (0 MB internet!), and safely
 * remove per-component schema v3 archives with live SSE sync.
 *
 * When `FREECODE_ANDROID_BRIDGE` is unavailable (desktop/unit tests), `listOfflineComponents`
 * reads `$PREFIX/share/freecode-devserver/devserver-pack.json` + ownership JSON files directly.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

export interface OfflineComponentItem {
  id: string
  label: string
  category: string
  archive: string
  compressedBytes: number
  uncompressedBytes: number
  dependsOn: string[]
  requiredBinaries: string[]
  hidden: boolean
  installed: boolean
  managed: boolean
  bundledInApk: boolean
  installedFiles: number
  installedBytes: number
  installedAt: number
  blockedBy: string[]
}

export interface OfflineComponentsSnapshot {
  ok: boolean
  edition: string
  schemaVersion: number
  format: string
  totalInstalledBytes: number
  components: OfflineComponentItem[]
  source?: "android-bridge" | "disk-fallback"
  error?: string
}

export interface OfflineComponentActionResult {
  ok: boolean
  id: string
  alreadyInstalled?: boolean
  extracted?: string[]
  extractedBytes?: number
  removed?: boolean
  removedFiles?: number
  freedBytes?: number
  skippedProtected?: number
  blockedBy?: string[]
  totalInstalledBytes?: number
  error?: string
}

export const SAFE_COMPONENT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/

function getBridgeConfig(): { url: string; token: string } | null {
  const url = process.env.FREECODE_ANDROID_BRIDGE?.trim().replace(/\/+$/, "") || ""
  const token = process.env.FREECODE_ANDROID_TOKEN?.trim() || ""
  if (!url || !token) return null
  try {
    const parsed = new URL(url)
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") return null
  } catch {
    return null
  }
  return { url, token }
}

function readLocalManifestFallback(prefix: string): OfflineComponentsSnapshot {
  const manifestPath = join(prefix, "share", "freecode-devserver", "devserver-pack.json")
  if (!existsSync(manifestPath)) {
    return {
      ok: true,
      edition: "lite",
      schemaVersion: 0,
      format: "tar.zst",
      totalInstalledBytes: 0,
      components: [],
      source: "disk-fallback",
    }
  }
  try {
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      edition?: string
      schemaVersion?: number
      format?: string
      components?: Array<Record<string, unknown>>
    }
    const compDir = join(prefix, "var", "lib", "freecode", "components")
    const owned = new Map<string, { files: number; bytes: number; installedAt: number }>()
    let totalInstalledBytes = 0
    if (existsSync(compDir)) {
      for (const fname of readdirSync(compDir)) {
        if (!fname.endsWith(".json")) continue
        try {
          const obj = JSON.parse(readFileSync(join(compDir, fname), "utf8")) as {
            id?: string
            uncompressedBytes?: number
            installedAt?: number
            files?: unknown[]
          }
          const cid = String(obj.id || fname.slice(0, -5)).toLowerCase()
          const bytes = Math.max(0, Number(obj.uncompressedBytes ?? 0))
          owned.set(cid, {
            files: Array.isArray(obj.files) ? obj.files.length : 0,
            bytes,
            installedAt: Number(obj.installedAt ?? 0),
          })
          totalInstalledBytes += bytes
        } catch {}
      }
    }
    const comps = Array.isArray(raw.components) ? raw.components : []
    const installedSet = new Set<string>()
    for (const c of comps) {
      const cid = String(c.id || "").trim().toLowerCase()
      const reqs = Array.isArray(c.requiredBinaries) ? (c.requiredBinaries as string[]) : []
      const binsOk = reqs.length === 0 || reqs.every((r) => !r.includes("..") && existsSync(join(prefix, r)))
      if ((owned.has(cid) && binsOk) || (reqs.length > 0 && binsOk)) installedSet.add(cid)
    }
    const items: OfflineComponentItem[] = comps
      .map((c) => {
        const cid = String(c.id || "").trim().toLowerCase()
        if (!SAFE_COMPONENT_ID_RE.test(cid)) return null
        const deps = Array.isArray(c.dependsOn) ? c.dependsOn.map((d) => String(d).toLowerCase()) : []
        const reqs = Array.isArray(c.requiredBinaries) ? c.requiredBinaries.map((r) => String(r)) : []
        const own = owned.get(cid)
        const binsOk = reqs.length === 0 || reqs.every((r) => !r.includes("..") && existsSync(join(prefix, r)))
        const installed = Boolean((own && binsOk) || (reqs.length > 0 && binsOk))
        const blockedBy = comps
          .filter((other) => {
            const oid = String(other.id || "").trim().toLowerCase()
            if (!oid || oid === cid || !installedSet.has(oid)) return false
            const odeps = Array.isArray(other.dependsOn) ? other.dependsOn.map((d) => String(d).toLowerCase()) : []
            return odeps.includes(cid)
          })
          .map((other) => String(other.id || "").trim().toLowerCase())
          .sort()
        return {
          id: cid,
          label: String(c.label || cid),
          category: String(c.category || "other"),
          archive: String(c.archive || ""),
          compressedBytes: Math.max(0, Number(c.compressedBytes ?? 0)),
          uncompressedBytes: Math.max(0, Number(c.uncompressedBytes ?? 0)),
          dependsOn: deps,
          requiredBinaries: reqs,
          hidden: Boolean(c.hidden),
          installed,
          managed: Boolean(own),
          bundledInApk: String(c.archive || "").trim().length > 0,
          installedFiles: own?.files ?? 0,
          installedBytes: own?.bytes ?? 0,
          installedAt: own?.installedAt ?? 0,
          blockedBy,
        }
      })
      .filter((x): x is OfflineComponentItem => x !== null)
    return {
      ok: true,
      edition: String(raw.edition || "lite"),
      schemaVersion: Number(raw.schemaVersion ?? 0),
      format: String(raw.format || "tar.zst"),
      totalInstalledBytes,
      components: items,
      source: "disk-fallback",
    }
  } catch (err) {
    return {
      ok: false,
      edition: "lite",
      schemaVersion: 0,
      format: "tar.zst",
      totalInstalledBytes: 0,
      components: [],
      source: "disk-fallback",
      error: (err as Error).message,
    }
  }
}

export async function listOfflineComponentsViaBridge(prefix: string): Promise<OfflineComponentsSnapshot> {
  const cfg = getBridgeConfig()
  if (!cfg) return readLocalManifestFallback(prefix)
  try {
    const res = await fetch(`${cfg.url}/devserver/components`, {
      method: "GET",
      headers: { "X-FreeCode-Token": cfg.token },
      signal: AbortSignal.timeout(8_000),
    })
    const data = (await res.json()) as OfflineComponentsSnapshot
    return { ...data, source: "android-bridge" }
  } catch {
    return readLocalManifestFallback(prefix)
  }
}

export async function extractOfflineComponentViaBridge(componentId: string): Promise<OfflineComponentActionResult> {
  const cid = String(componentId || "").trim().toLowerCase()
  if (!SAFE_COMPONENT_ID_RE.test(cid)) {
    return { ok: false, id: cid, error: `Invalid component id: ${componentId}` }
  }
  const cfg = getBridgeConfig()
  if (!cfg) {
    return {
      ok: false,
      id: cid,
      error: "Android offline bridge unavailable outside the FREE-CODE Android app.",
    }
  }
  try {
    const res = await fetch(`${cfg.url}/devserver/components/extract`, {
      method: "POST",
      headers: {
        "X-FreeCode-Token": cfg.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: cid }),
      signal: AbortSignal.timeout(60_000),
    })
    return (await res.json()) as OfflineComponentActionResult
  } catch (err) {
    return { ok: false, id: cid, error: (err as Error).message || "Offline extract bridge call failed" }
  }
}

export async function removeOfflineComponentViaBridge(componentId: string): Promise<OfflineComponentActionResult> {
  const cid = String(componentId || "").trim().toLowerCase()
  if (!SAFE_COMPONENT_ID_RE.test(cid)) {
    return { ok: false, id: cid, removed: false, error: `Invalid component id: ${componentId}` }
  }
  const cfg = getBridgeConfig()
  if (!cfg) {
    return {
      ok: false,
      id: cid,
      removed: false,
      error: "Android offline bridge unavailable outside the FREE-CODE Android app.",
    }
  }
  try {
    const res = await fetch(`${cfg.url}/devserver/components/remove`, {
      method: "POST",
      headers: {
        "X-FreeCode-Token": cfg.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: cid }),
      signal: AbortSignal.timeout(30_000),
    })
    return (await res.json()) as OfflineComponentActionResult
  } catch (err) {
    return { ok: false, id: cid, removed: false, error: (err as Error).message || "Offline remove bridge call failed" }
  }
}
