/**
 * Tiny shared utilities for FREE-CODE's 3 separate live libraries:
 *  - MCP Library (`freecode-marketplace.ts`)
 *  - Skills Library (`freecode-skills-catalog.ts`)
 *  - Plugins Library (`freecode-plugins-catalog.ts`)
 *
 * Strictly generic helpers only — zero domain mixing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { getActiveCredentialForGit } from "./freecode-github-auth"

export const CATALOG_CACHE_TTL_MS = 30 * 60 * 1000
export const AWESOME_CACHE_TTL_MS = 6 * 60 * 60 * 1000

const memoryCache = new Map<string, { ts: number; data: unknown }>()

function getCacheFile(namespace: string, key: string): string {
  const safeNs = namespace.replace(/[^a-zA-Z0-9_-]/g, "_") || "default"
  const dir = join(homedir(), ".cache", "freecode", safeNs)
  mkdirSync(dir, { recursive: true })
  const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80)
  return join(dir, `${safeKey}.json`)
}

export function readCatalogCache<T>(
  namespace: string,
  key: string,
  ttlMs = CATALOG_CACHE_TTL_MS,
): T | null {
  const memKey = `${namespace}:${key}`
  const mem = memoryCache.get(memKey)
  if (mem && Date.now() - mem.ts < ttlMs) {
    return mem.data as T
  }
  try {
    const file = getCacheFile(namespace, key)
    if (!existsSync(file)) return null
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { ts: number; data: T }
    if (typeof parsed?.ts === "number" && Date.now() - parsed.ts < ttlMs && parsed.data !== undefined) {
      memoryCache.set(memKey, parsed)
      return parsed.data
    }
  } catch {
    // Ignore corrupt/stale cache entries
  }
  return null
}

export function writeCatalogCache<T>(namespace: string, key: string, data: T): void {
  const payload = { ts: Date.now(), data }
  memoryCache.set(`${namespace}:${key}`, payload)
  try {
    writeFileSync(getCacheFile(namespace, key), JSON.stringify(payload), "utf8")
  } catch {
    // Cache persistence is best-effort
  }
}

export function normalizeGithubRepoKey(rawUrl?: string): string | null {
  if (!rawUrl) return null
  const m = rawUrl.match(/github\.com\/([^/\s#?]+)\/([^/\s#?]+)/i)
  if (!m) return null
  const owner = m[1].toLowerCase()
  const repo = m[2].replace(/\.git$/i, "").toLowerCase()
  if (!owner || !repo || repo === "tree" || repo === "blob") return null
  return `${owner}/${repo}`
}

export function isSafeGithubSlug(slug: string): boolean {
  return /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(slug.trim())
}

export function buildGithubHeaders(accept = "application/vnd.github+json"): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "FREE-CODE-Android-App",
  }
  const cred = getActiveCredentialForGit()
  if (cred?.token) {
    headers.Authorization = `Bearer ${cred.token}`
  }
  return headers
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 6000,
): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

export function extractEnvHints(text: string, limit = 12): string[] {
  const envHints: string[] = []
  const matches = String(text || "").match(/\b[A-Z][A-Z0-9_]{2,}(?:_API_KEY|_TOKEN|_SECRET|_PASSWORD)\b/g) || []
  for (const m of matches) {
    if (!envHints.includes(m)) envHints.push(m)
    if (envHints.length >= limit) break
  }
  return envHints
}
