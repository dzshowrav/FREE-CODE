/**
 * Dedicated Skills Library backend catalog (next22.md Phase 2).
 *
 * Completely separate from MCP (`freecode-marketplace.ts`) and Plugins
 * (`freecode-plugins-catalog.ts`). Reuses only generic helpers from
 * `freecode-catalog-shared.ts`.
 *
 * 4 parallel live sources:
 *  1. Official Repos (anthropics/skills, vercel-labs/agent-skills, openai/skills, obra/superpowers)
 *  2. GitHub Live Search (topic:agent-skills / agent skill)
 *  3. VoltAgent/awesome-agent-skills README.md (6h cache, zero API rate limit)
 *  4. npm Registry Search (agent skills / claude skill)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve, sep } from "node:path"
import { gunzipSync } from "node:zlib"
import {
  AWESOME_CACHE_TTL_MS,
  CATALOG_CACHE_TTL_MS,
  buildGithubHeaders,
  extractEnvHints,
  fetchWithTimeout,
  isSafeGithubSlug,
  normalizeGithubRepoKey,
  readCatalogCache,
  writeCatalogCache,
} from "./freecode-catalog-shared"
import {
  registerLibrarySyncRunner,
  scheduleBackgroundSync,
  searchLocalIndex,
  upsertIndexItems,
} from "./freecode-library-index"

export type SkillFormat = "single" | "pack"
export type SkillFilter = "all" | "official" | "single" | "pack" | "workflow" | "installed"

export interface SkillCatalogEntry {
  id: string
  name: string
  description: string
  source: string
  sources: string[]
  url: string
  repoSlug: string
  skillPath?: string
  format: SkillFormat
  category?: string
  stars?: number
  verified?: boolean
  androidReady: boolean
  requiredBins?: string[]
  envHints?: string[]
  updatedAt?: string
  installCommand?: string
}

export interface SkillDirectorySource {
  id: string
  name: string
  url: string
  notes: string
  official?: boolean
}

export interface ParsedSkillFrontmatter {
  name?: string
  description?: string
  license?: string
  triggers?: string[]
  allowedTools?: string[]
  bodyPreview: string
  requiredBins: string[]
  envHints: string[]
  rawFrontmatter?: string
}

export interface SkillInspectResult {
  url: string
  repoSlug?: string
  skillPath?: string
  branch?: string
  format: SkillFormat
  fileType: "SKILL.md" | "README.md" | "none"
  frontmatter?: ParsedSkillFrontmatter
  summary: string
  preview: string
  envHints: string[]
  requiredBins: string[]
  installMode: "direct" | "pack"
  installCommand?: string
  rawDownloadUrl?: string
  warning: string
}

export interface SkillCatalogResponse {
  items: SkillCatalogEntry[]
  directories: SkillDirectorySource[]
  officialLive: boolean
  githubLive: boolean
  awesomeLive: boolean
  npmLive: boolean
  installedSlugs: string[]
  totalItems: number
  sourceCounts: {
    official: number
    github: number
    awesome: number
    npm: number
    seed: number
  }
  nextCursor?: string
}

const CACHE_NS = "skills-catalog"
const MAX_SKILL_BYTES = 512 * 1024
const MAX_PACK_TARBALL_BYTES = 50 * 1024 * 1024
const MAX_PACK_UNZIPPED_BYTES = 160 * 1024 * 1024
const MAX_PACK_SKILLS = 200

export interface ExtractedPackSkill {
  slug: string
  relPath: string
  content: string
}

/**
 * Pure Node.js `.tar.gz` extractor that pulls ONLY regular `SKILL.md` files in memory.
 * Zero `tar`, `git`, `npx`, `/usr/bin/env`, or GitHub REST API rate-limit dependency.
 * Ignores symlinks/hardlinks/device nodes completely (zero Zip-Slip risk).
 */
async function readResponseBytesWithLimit(
  url: string,
  maxBytes: number,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; status: number; bytes?: Buffer; error?: string }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "FREE-CODE-Android-App" },
    })
    if (!res.ok) {
      res.body?.cancel().catch(() => {})
      return { ok: false, status: res.status, error: `Archive returned HTTP ${res.status}` }
    }
    const lenHeader = Number(res.headers.get("content-length") || "0")
    if (lenHeader > maxBytes) {
      res.body?.cancel().catch(() => {})
      return {
        ok: false,
        status: 413,
        error: `Archive too large (${Math.round(lenHeader / (1024 * 1024))} MB > ${Math.round(maxBytes / (1024 * 1024))} MB limit)`,
      }
    }
    if (!res.body) {
      const ab = await res.arrayBuffer()
      if (ab.byteLength > maxBytes) {
        return { ok: false, status: 413, error: `Archive exceeded ${Math.round(maxBytes / (1024 * 1024))} MB limit` }
      }
      return { ok: true, status: res.status, bytes: Buffer.from(ab) }
    }
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return {
          ok: false,
          status: 413,
          error: `Archive exceeded ${Math.round(maxBytes / (1024 * 1024))} MB safety limit`,
        }
      }
      chunks.push(value)
    }
    return { ok: true, status: res.status, bytes: Buffer.concat(chunks) }
  } catch (err) {
    const msg = (err as Error)?.name === "AbortError"
      ? `Download timed out after ${Math.round(timeoutMs / 1000)}s`
      : (err as Error)?.message || "Download failed"
    return { ok: false, status: 502, error: msg }
  } finally {
    clearTimeout(timer)
  }
}

export function extractSkillFilesFromTarGz(
  gzBuffer: Buffer,
  fallbackRepoName: string,
  maxSkills = MAX_PACK_SKILLS,
): ExtractedPackSkill[] {
  const tar = gunzipSync(gzBuffer, { maxOutputLength: MAX_PACK_UNZIPPED_BYTES })
  const out: ExtractedPackSkill[] = []
  const seenSlugs = new Set<string>()
  let offset = 0
  let pendingLongName = ""

  while (offset + 512 <= tar.length && out.length < maxSkills) {
    const header = tar.subarray(offset, offset + 512)
    // All-zero block marks end of archive
    let allZero = true
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false
        break
      }
    }
    if (allZero) break

    const readStr = (start: number, len: number): string => {
      const slice = header.subarray(start, start + len)
      const nul = slice.indexOf(0)
      return slice.subarray(0, nul >= 0 ? nul : slice.length).toString("utf8").trim()
    }

    const name = readStr(0, 100)
    const sizeOctal = readStr(124, 12).replace(/\0/g, "").trim()
    const fileSize = sizeOctal ? parseInt(sizeOctal, 8) : 0
    const typeFlag = header[156]
    const prefix = readStr(345, 155)

    const dataStart = offset + 512
    const safeSize = Number.isFinite(fileSize) && fileSize >= 0 ? fileSize : 0
    const paddedBlocks = Math.ceil(safeSize / 512) * 512
    offset = dataStart + paddedBlocks

    // GNU LongLink name ('L' = 76) for deeply nested community skill paths
    if (typeFlag === 76 && safeSize > 0 && safeSize <= 4096 && dataStart + safeSize <= tar.length) {
      pendingLongName = tar
        .subarray(dataStart, dataStart + safeSize)
        .toString("utf8")
        .replace(/\0+$/, "")
        .trim()
      continue
    }

    const fullPath = pendingLongName || (prefix ? `${prefix}/${name}` : name)
    pendingLongName = ""

    // Regular files only ('0' = 48 or '\0' = 0)
    if (typeFlag !== 0 && typeFlag !== 48) continue
    if (safeSize === 0 || safeSize > MAX_SKILL_BYTES || dataStart + safeSize > tar.length) continue
    if (!fullPath || fullPath.includes("..") || fullPath.includes("\\")) continue

    // Strip GitHub/npm single top-level wrapper dir (e.g. `skills-main/skills/pdf/SKILL.md` or `package/skills/pdf/SKILL.md`)
    const slashIdx = fullPath.indexOf("/")
    const relPath = slashIdx >= 0 ? fullPath.slice(slashIdx + 1) : fullPath
    if (!/(^|\/)SKILL\.md$/i.test(relPath)) continue

    // Derive slug from parent directory name (or repo/package name if root SKILL.md)
    const segments = relPath.split("/").filter(Boolean)
    const rawSlug = segments.length >= 2 ? segments[segments.length - 2] : fallbackRepoName
    const slug = sanitizeSkillSlug(rawSlug)
    if (!slug || seenSlugs.has(slug)) continue

    const content = tar.subarray(dataStart, dataStart + safeSize).toString("utf8")
    if (!content.trim()) continue

    seenSlugs.add(slug)
    out.push({ slug, relPath, content })
  }

  return out
}

function writeExtractedSkills(
  extracted: ExtractedPackSkill[],
  skillsDir: string,
): string[] {
  const installedSkills: string[] = []
  for (const sk of extracted) {
    const targetDir = resolve(skillsDir, sk.slug)
    if (targetDir === skillsDir || !targetDir.startsWith(skillsDir + sep)) continue
    mkdirSync(targetDir, { recursive: true })
    writeFileSync(join(targetDir, "SKILL.md"), sk.content, "utf8")
    installedSkills.push(sk.slug)
  }
  return installedSkills
}

async function installSkillPackFromTarball(opts: {
  repoSlug: string
  branch?: string
  skillsDir: string
  fetchImpl?: typeof fetch
}): Promise<{
  ok: boolean
  installedSkills: string[]
  installedCount: number
  branch?: string
  error?: string
}> {
  const doFetch = opts.fetchImpl || fetch
  const fallbackRepoName = opts.repoSlug.split("/").pop() || "skill"
  // Try HEAD FIRST so ANY default branch (main, master, dev, trunk, canary...) works with zero api.github.com call!
  const refs = Array.from(new Set([opts.branch, "HEAD", "main", "master"].filter(Boolean) as string[]))
  let lastError = ""

  for (const ref of refs) {
    const url = ref === "HEAD"
      ? `https://codeload.github.com/${opts.repoSlug}/tar.gz/HEAD`
      : `https://codeload.github.com/${opts.repoSlug}/tar.gz/refs/heads/${encodeURIComponent(ref)}`
    const dl = await readResponseBytesWithLimit(url, MAX_PACK_TARBALL_BYTES, 35_000, doFetch)
    if (!dl.ok || !dl.bytes) {
      lastError = `${dl.error || `HTTP ${dl.status}`} (${ref})`
      // Only try alternate branch names on 404; never waste 2x-3x wait on timeout (502) or oversized repo (413)
      if (dl.status !== 404) break
      continue
    }
    try {
      const extracted = extractSkillFilesFromTarGz(dl.bytes, fallbackRepoName)
      if (extracted.length === 0) {
        return {
          ok: false,
          installedSkills: [],
          installedCount: 0,
          error: `No SKILL.md files found inside ${opts.repoSlug}. This repository may not be an Agent Skills pack.`,
        }
      }
      const installedSkills = writeExtractedSkills(extracted, opts.skillsDir)
      return {
        ok: installedSkills.length > 0,
        installedSkills,
        installedCount: installedSkills.length,
        branch: ref,
      }
    } catch (err) {
      lastError = (err as Error)?.message || `Failed to extract archive for ${opts.repoSlug}`
    }
  }

  return {
    ok: false,
    installedSkills: [],
    installedCount: 0,
    error: lastError || `Could not install skill pack ${opts.repoSlug}`,
  }
}

function parseNpmSkillPackageName(opts: { repoSlug?: string; url?: string; name?: string }): string | null {
  if (opts.repoSlug && opts.repoSlug.startsWith("npm/")) {
    const pkg = opts.repoSlug.slice(4).trim()
    return /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(pkg) ? pkg : null
  }
  const urlMatch = String(opts.url || "").match(/^https?:\/\/(?:www\.)?npmjs\.com\/package\/((?:@[^/\s?#]+\/)?[^/\s?#]+)/i)
  if (urlMatch) {
    const pkg = decodeURIComponent(urlMatch[1]).trim()
    return /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(pkg) ? pkg : null
  }
  return null
}

async function installSkillPackFromNpm(opts: {
  packageName: string
  skillsDir: string
  fetchImpl?: typeof fetch
}): Promise<{
  ok: boolean
  installedSkills: string[]
  installedCount: number
  error?: string
}> {
  const doFetch = opts.fetchImpl || fetch
  try {
    const metaCtrl = new AbortController()
    const metaTimer = setTimeout(() => metaCtrl.abort(), 10_000)
    const metaRes = await doFetch(
      `https://registry.npmjs.org/${encodeURIComponent(opts.packageName)}/latest`,
      { signal: metaCtrl.signal, headers: { "User-Agent": "FREE-CODE-Android-App" } },
    )
    clearTimeout(metaTimer)
    if (!metaRes.ok) {
      return { ok: false, installedSkills: [], installedCount: 0, error: `npm registry returned HTTP ${metaRes.status} for ${opts.packageName}` }
    }
    const meta = (await metaRes.json()) as { dist?: { tarball?: string } }
    const tarballUrl = String(meta?.dist?.tarball || "").trim()
    // Strict SSRF guard: only allow official npm registry tarball URLs
    if (!tarballUrl.startsWith("https://registry.npmjs.org/")) {
      return { ok: false, installedSkills: [], installedCount: 0, error: `Refused untrusted tarball URL for ${opts.packageName}` }
    }
    const dl = await readResponseBytesWithLimit(tarballUrl, MAX_PACK_TARBALL_BYTES, 30_000, doFetch)
    if (!dl.ok || !dl.bytes) {
      return { ok: false, installedSkills: [], installedCount: 0, error: dl.error || `Failed to download ${opts.packageName}` }
    }
    const fallbackName = opts.packageName.split("/").pop() || "skill"
    const extracted = extractSkillFilesFromTarGz(dl.bytes, fallbackName)
    if (extracted.length === 0) {
      return {
        ok: false,
        installedSkills: [],
        installedCount: 0,
        error: `No SKILL.md files found inside npm package ${opts.packageName}.`,
      }
    }
    const installedSkills = writeExtractedSkills(extracted, opts.skillsDir)
    return {
      ok: installedSkills.length > 0,
      installedSkills,
      installedCount: installedSkills.length,
    }
  } catch (err) {
    return { ok: false, installedSkills: [], installedCount: 0, error: (err as Error)?.message || `Failed to install npm skill pack ${opts.packageName}` }
  }
}

export const SKILL_DIRECTORIES: SkillDirectorySource[] = [
  { id: "dir-skills-anthropic", name: "anthropics/skills", url: "https://github.com/anthropics/skills", notes: "Official SKILL.md collection", official: true },
  { id: "dir-skills-openai", name: "openai/skills", url: "https://github.com/openai/skills", notes: "Official Codex skills repository", official: true },
  { id: "dir-skills-vercel", name: "vercel-labs/agent-skills", url: "https://github.com/vercel-labs/agent-skills", notes: "React, Next.js & web design skills", official: true },
  { id: "dir-skills-superpowers", name: "obra/superpowers", url: "https://github.com/obra/superpowers", notes: "TDD, planning & debugging workflows", official: true },
  { id: "dir-skills-voltagent", name: "VoltAgent/awesome-agent-skills", url: "https://github.com/VoltAgent/awesome-agent-skills", notes: "Community awesome skills index" },
  { id: "dir-skills-composio", name: "ComposioHQ/awesome-claude-skills", url: "https://github.com/ComposioHQ/awesome-claude-skills", notes: "Curated Claude & Agent skills index" },
  { id: "dir-skills-sh", name: "skills.sh", url: "https://skills.sh", notes: "Install-ranked agent skills directory" },
  { id: "dir-skillsmp", name: "SkillsMP", url: "https://skillsmp.com", notes: "Independent skill search index" },
]

const OFFICIAL_SKILL_SEEDS: SkillCatalogEntry[] = [
  {
    id: "skill-official-anthropics-skills",
    name: "Anthropic Official Skills",
    description: "Official SKILL.md collection for documents, frontend, and workflows.",
    source: "anthropics/skills",
    sources: ["Official"],
    url: "https://github.com/anthropics/skills",
    repoSlug: "anthropics/skills",
    format: "pack",
    category: "Official",
    verified: true,
    androidReady: true,
    installCommand: "npx skills add anthropics/skills",
  },
  {
    id: "skill-official-vercel-agent-skills",
    name: "Vercel React & Web Skills",
    description: "React, Next.js, and modern web design agent skills.",
    source: "vercel-labs/agent-skills",
    sources: ["Official"],
    url: "https://github.com/vercel-labs/agent-skills",
    repoSlug: "vercel-labs/agent-skills",
    format: "pack",
    category: "Official",
    verified: true,
    androidReady: true,
    installCommand: "npx skills add vercel-labs/agent-skills",
  },
  {
    id: "skill-official-openai-skills",
    name: "OpenAI Codex Skills",
    description: "Reusable coding and repository workflow skills.",
    source: "openai/skills",
    sources: ["Official"],
    url: "https://github.com/openai/skills",
    repoSlug: "openai/skills",
    format: "pack",
    category: "Official",
    verified: true,
    androidReady: true,
    installCommand: "npx skills add openai/skills",
  },
  {
    id: "skill-official-obra-superpowers",
    name: "obra/superpowers",
    description: "Battle-tested TDD, planning, and debugging coding workflow skills.",
    source: "obra/superpowers",
    sources: ["Official"],
    url: "https://github.com/obra/superpowers",
    repoSlug: "obra/superpowers",
    format: "pack",
    category: "Workflow",
    verified: true,
    androidReady: true,
    installCommand: "npx skills add obra/superpowers",
  },
]

const OFFICIAL_REPOS: Array<{ repoSlug: string; subPath: string; category?: string }> = [
  { repoSlug: "anthropics/skills", subPath: "skills", category: "Official" },
  { repoSlug: "vercel-labs/agent-skills", subPath: "skills", category: "Web & React" },
  { repoSlug: "openai/skills", subPath: "skills", category: "Codex" },
  { repoSlug: "obra/superpowers", subPath: "skills", category: "Workflow" },
]

const KNOWN_BINS = [
  "node",
  "npm",
  "npx",
  "bun",
  "python",
  "python3",
  "pip",
  "uv",
  "uvx",
  "php",
  "composer",
  "git",
  "docker",
  "cargo",
  "go",
  "jq",
  "curl",
  "ffmpeg",
  "pandoc",
  "pdftoppm",
  "libreoffice",
]

const NON_CONTENT_SECTIONS = new Set([
  "contents",
  "table of contents",
  "legend",
  "contributing",
  "contribute",
  "license",
  "resources",
  "references",
  "faq",
  "disclaimer",
  "security",
  "sponsors",
  "star history",
  "acknowledgements",
  "acknowledgments",
  "related",
  "about",
  "installation",
  "how to install",
  "quick start",
  "getting started",
])

export function getSkillsInstallDir(): string {
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "skills")
}

export function sanitizeSkillSlug(raw: string): string {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 80)
  if (!cleaned || cleaned === "." || cleaned === "..") return ""
  return cleaned
}

function isSafeRelativeSkillPath(subPath?: string): string | undefined {
  if (!subPath) return undefined
  const trimmed = subPath.trim().replace(/^\/+|\/+$/g, "")
  if (!trimmed) return undefined
  const segments = trimmed.split("/")
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || seg.includes("\\") || !/^[a-zA-Z0-9._@+-]+$/.test(seg)) {
      return undefined
    }
  }
  return segments.join("/")
}

export function listInstalledSkillSlugs(dir = getSkillsInstallDir()): string[] {
  if (!existsSync(dir)) return []
  try {
    const out: string[] = []
    for (const entry of readdirSync(dir)) {
      if (!entry || entry.startsWith(".")) continue
      const full = join(dir, entry)
      try {
        if (!statSync(full).isDirectory()) continue
        if (existsSync(join(full, "SKILL.md")) || existsSync(join(full, "skill.md"))) {
          out.push(entry)
        }
      } catch {
        // Ignore unreadable entries
      }
    }
    return out.sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

export function parseGithubSkillUrl(
  rawUrl: string,
): { repoSlug: string; branch?: string; skillPath?: string } | null {
  const trimmed = String(rawUrl || "").trim()
  if (!trimmed) return null
  if (isSafeGithubSlug(trimmed)) {
    return { repoSlug: trimmed.replace(/\.git$/i, "") }
  }
  const m = trimmed.match(/^https?:\/\/(?:www\.)?github\.com\/([^/\s#?]+)\/([^/\s#?]+)(?:\/(tree|blob)\/([^/\s#?]+)(?:\/([^#?]+))?)?/i)
  if (!m) return null
  const owner = m[1]
  const repo = m[2].replace(/\.git$/i, "")
  const repoSlug = `${owner}/${repo}`
  if (!isSafeGithubSlug(repoSlug)) return null
  const branch = m[4] ? m[4].trim() : undefined
  const rawSub = m[5] ? decodeURIComponent(m[5].trim()) : undefined
  let skillPath = isSafeRelativeSkillPath(rawSub)
  if (skillPath && /\/SKILL\.md$/i.test(skillPath)) {
    skillPath = skillPath.replace(/\/SKILL\.md$/i, "")
  } else if (skillPath && /^SKILL\.md$/i.test(skillPath)) {
    skillPath = undefined
  }
  return { repoSlug, branch, skillPath }
}

function detectRequiredBins(text: string): string[] {
  const found: string[] = []
  // Prefer fenced code blocks so prose words like "go" don't false-positive
  const codeBlocks = Array.from(String(text || "").matchAll(/```(?:bash|sh|shell|zsh|console)?\n([\s\S]*?)```/gi))
    .map((m) => m[1])
    .join("\n")
  const inlineCode = Array.from(String(text || "").matchAll(/`([^`\n]{2,120})`/g))
    .map((m) => m[1])
    .join("\n")
  const scanTarget = `${codeBlocks}\n${inlineCode}`
  for (const bin of KNOWN_BINS) {
    const re = new RegExp(`(?:^|[\\s;&|(])${bin}(?=$|[\\s;&|)/])`, "m")
    if (re.test(scanTarget)) {
      found.push(bin)
    }
  }
  return found
}

function stripYamlQuotes(value: string): string {
  const v = value.trim()
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1).trim()
  }
  return v
}

function splitInlineYamlList(value: string): string[] {
  const v = value.trim()
  if (!v) return []
  const inner = v.startsWith("[") && v.endsWith("]") ? v.slice(1, -1) : v
  return inner
    .split(/[,\s]+/)
    .map((s) => stripYamlQuotes(s))
    .filter(Boolean)
}

export function parseSkillFrontmatter(markdown: string): ParsedSkillFrontmatter {
  const text = String(markdown || "").replace(/\r\n/g, "\n")
  let rawFrontmatter: string | undefined
  let body = text
  const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (fmMatch) {
    rawFrontmatter = fmMatch[1]
    body = fmMatch[2]
  }

  let name: string | undefined
  let description: string | undefined
  let license: string | undefined
  const triggers: string[] = []
  const allowedTools: string[] = []

  if (rawFrontmatter) {
    const lines = rawFrontmatter.split("\n")
    let currentKey = ""
    let blockMode: "fold" | "lit" | "list" | "" = ""
    const descParts: string[] = []

    for (const line of lines) {
      const topMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/)
      if (topMatch) {
        currentKey = topMatch[1].toLowerCase()
        const rawVal = topMatch[2].trim()
        blockMode = ""
        if (rawVal === ">" || rawVal === ">-" || rawVal === "|-" || rawVal === "|") {
          blockMode = rawVal.startsWith("|") ? "lit" : "fold"
          continue
        }
        if (!rawVal) {
          blockMode = "list"
          continue
        }
        if (currentKey === "name") {
          name = stripYamlQuotes(rawVal)
        } else if (currentKey === "description") {
          description = stripYamlQuotes(rawVal)
        } else if (currentKey === "license") {
          license = stripYamlQuotes(rawVal)
        } else if (currentKey === "triggers" || currentKey === "keywords") {
          triggers.push(...splitInlineYamlList(rawVal))
        } else if (currentKey === "allowed-tools" || currentKey === "allowed_tools" || currentKey === "tools") {
          allowedTools.push(...splitInlineYamlList(rawVal))
        }
        continue
      }

      if (line.match(/^\s+-\s+/)) {
        const item = stripYamlQuotes(line.replace(/^\s+-\s+/, ""))
        if (item) {
          if (currentKey === "triggers" || currentKey === "keywords") triggers.push(item)
          else if (currentKey === "allowed-tools" || currentKey === "allowed_tools" || currentKey === "tools") {
            allowedTools.push(item)
          }
        }
        continue
      }

      if (currentKey === "description" && (blockMode === "fold" || blockMode === "lit" || blockMode === "list") && /^\s+/.test(line) && !/^\s+-\s+/.test(line)) {
        descParts.push(line.trim())
      }
    }

    if (!description && descParts.length > 0) {
      description = descParts.join(" ").trim()
    }
  }

  const requiredBins = detectRequiredBins(body)
  const envHints = extractEnvHints(text)
  const bodyPreview = body.trim().slice(0, 1400)

  return {
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
    ...(license ? { license } : {}),
    ...(triggers.length > 0 ? { triggers: Array.from(new Set(triggers)) } : {}),
    ...(allowedTools.length > 0 ? { allowedTools: Array.from(new Set(allowedTools)) } : {}),
    bodyPreview,
    requiredBins,
    envHints,
    ...(rawFrontmatter ? { rawFrontmatter } : {}),
  }
}

export const AWESOME_SKILL_FEEDS = [
  {
    id: "voltagent",
    label: "VoltAgent/awesome-agent-skills",
    sourceTag: "awesome-skills",
    url: "https://raw.githubusercontent.com/VoltAgent/awesome-agent-skills/HEAD/README.md",
  },
  {
    id: "composio",
    label: "ComposioHQ/awesome-claude-skills",
    sourceTag: "awesome-claude-skills",
    url: "https://raw.githubusercontent.com/ComposioHQ/awesome-claude-skills/HEAD/README.md",
  },
] as const

export const GITHUB_SKILL_TOPICS = [
  "topic:agent-skills",
  "topic:claude-skills",
] as const

export function parseAwesomeSkillsMarkdown(
  markdown: string,
  sourceLabel = "VoltAgent/awesome-agent-skills",
  sourceTag = "awesome-skills",
): SkillCatalogEntry[] {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n")
  const items: SkillCatalogEntry[] = []
  const seen = new Set<string>()
  let currentCategory = ""
  let skipSection = false

  for (const rawLine of lines) {
    const line = rawLine.trim()
    const heading = line.match(/^#{2,4}\s+(?:<[^>]+>\s*)?(.+)$/)
    if (heading) {
      const cat = heading[1].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").trim()
      const lower = cat.toLowerCase().replace(/^[^\w]+/, "").trim()
      skipSection = NON_CONTENT_SECTIONS.has(lower) || lower.startsWith("table of contents")
      if (!skipSection && cat.length > 0 && cat.length <= 64) {
        currentCategory = cat.replace(/^[\p{Extended_Pictographic}\s]+/u, "").trim() || cat
      }
      continue
    }
    if (skipSection) continue

    // Support both plain `- [Name](url) - desc` and bold `- **[Name](url)** - desc` (VoltAgent format)
    const bullet = line.match(/^[-*]\s+(?:\*\*|__)?\[([^\]]+)\]\((https?:\/\/github\.com\/[^)\s]+)\)(?:\*\*|__)?(?:\s*[-–—:]\s*(.+))?$/)
    if (!bullet) continue

    const rawName = bullet[1].replace(/[*_`]/g, "").trim()
    const url = bullet[2].trim()
    const rawDesc = (bullet[3] || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim()
    const parsed = parseGithubSkillUrl(url)
    if (!parsed) continue

    const dedupeKey = `${parsed.repoSlug.toLowerCase()}::${(parsed.skillPath || "").toLowerCase()}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)

    const isSingle = Boolean(parsed.skillPath)
    const idBase = parsed.skillPath
      ? `${parsed.repoSlug}-${parsed.skillPath}`
      : parsed.repoSlug
    const safeId = `skill-awesome-${sanitizeSkillSlug(idBase)}`
    const desc = rawDesc || `Community agent skill from ${parsed.repoSlug}`
    const envHints = extractEnvHints(desc)

    items.push({
      id: safeId,
      name: rawName,
      description: desc.slice(0, 280),
      source: sourceLabel,
      sources: [sourceTag],
      url,
      repoSlug: parsed.repoSlug,
      ...(parsed.skillPath ? { skillPath: parsed.skillPath } : {}),
      format: isSingle ? "single" : "pack",
      ...(currentCategory ? { category: currentCategory } : {}),
      androidReady: true,
      ...(envHints.length > 0 ? { envHints } : {}),
      installCommand: isSingle ? undefined : `npx skills add ${parsed.repoSlug}`,
    })
  }

  return items
}

function getSkillMergeKey(entry: SkillCatalogEntry): string {
  const repo = normalizeGithubRepoKey(entry.url) || entry.repoSlug.toLowerCase()
  const sp = (entry.skillPath || "").trim().toLowerCase()
  return sp ? `${repo}::${sp}` : repo
}

export function dedupeAndMergeSkillEntries(entries: SkillCatalogEntry[]): SkillCatalogEntry[] {
  const map = new Map<string, SkillCatalogEntry>()

  for (const entry of entries) {
    const key = getSkillMergeKey(entry)
    const existing = map.get(key)
    if (!existing) {
      map.set(key, {
        ...entry,
        sources: Array.from(new Set(entry.sources && entry.sources.length > 0 ? entry.sources : [entry.source])),
      })
      continue
    }

    const mergedSources = Array.from(
      new Set([
        ...existing.sources,
        ...(entry.sources && entry.sources.length > 0 ? entry.sources : [entry.source]),
      ]),
    )
    const existingGeneric = !existing.description || existing.description.startsWith("Community agent skill from ") || existing.description.startsWith("Skill from ")
    const entryGeneric = !entry.description || entry.description.startsWith("Community agent skill from ") || entry.description.startsWith("Skill from ")
    const bestDescription =
      !entryGeneric && (existingGeneric || entry.description.length > existing.description.length)
        ? entry.description
        : existing.description

    const bestStars = Math.max(existing.stars || 0, entry.stars || 0) || undefined
    const mergedEnv = Array.from(new Set([...(existing.envHints || []), ...(entry.envHints || [])]))
    const mergedBins = Array.from(new Set([...(existing.requiredBins || []), ...(entry.requiredBins || [])]))

    map.set(key, {
      ...existing,
      // Prefer official / verified display name when available
      name: entry.verified && !existing.verified ? entry.name : existing.name,
      description: bestDescription,
      sources: mergedSources,
      category: existing.category || entry.category,
      stars: bestStars,
      verified: Boolean(existing.verified || entry.verified),
      format: existing.format === "single" || entry.format === "single" ? "single" : "pack",
      skillPath: existing.skillPath || entry.skillPath,
      androidReady: Boolean(existing.androidReady || entry.androidReady),
      updatedAt:
        existing.updatedAt && entry.updatedAt
          ? existing.updatedAt > entry.updatedAt
            ? existing.updatedAt
            : entry.updatedAt
          : existing.updatedAt || entry.updatedAt,
      installCommand: existing.installCommand || entry.installCommand,
      ...(mergedEnv.length > 0 ? { envHints: mergedEnv } : {}),
      ...(mergedBins.length > 0 ? { requiredBins: mergedBins } : {}),
    })
  }

  return Array.from(map.values())
}

async function fetchOfficialSkillDir(
  repoSlug: string,
  subPath: string,
  category?: string,
  forceRefresh = false,
): Promise<{ items: SkillCatalogEntry[]; live: boolean }> {
  const cacheKey = `official_${repoSlug.replace("/", "_")}_${subPath || "root"}`
  if (!forceRefresh) {
    const cached = readCatalogCache<SkillCatalogEntry[]>(CACHE_NS, cacheKey, CATALOG_CACHE_TTL_MS)
    if (cached) return { items: cached, live: true }
  }
  try {
    const apiPath = subPath
      ? `https://api.github.com/repos/${repoSlug}/contents/${subPath}`
      : `https://api.github.com/repos/${repoSlug}/contents`
    const res = await fetchWithTimeout(apiPath, { headers: buildGithubHeaders() }, 5500)
    if (!res.ok) return { items: [], live: false }
    const raw = (await res.json()) as Array<{ name?: string; type?: string; html_url?: string; path?: string }>
    if (!Array.isArray(raw)) return { items: [], live: false }
    const items: SkillCatalogEntry[] = []
    for (const entry of raw) {
      if (entry.type !== "dir" || !entry.name || entry.name.startsWith(".")) continue
      const safeName = entry.name.trim()
      const skillPath = isSafeRelativeSkillPath(entry.path || `${subPath}/${safeName}`)
      items.push({
        id: `skill-official-${sanitizeSkillSlug(`${repoSlug}-${safeName}`)}`,
        name: safeName,
        description: `Official skill from ${repoSlug}/${skillPath || safeName}`,
        source: repoSlug,
        sources: ["Official"],
        url: entry.html_url || `https://github.com/${repoSlug}/tree/main/${skillPath || safeName}`,
        repoSlug,
        ...(skillPath ? { skillPath } : {}),
        format: "single",
        ...(category ? { category } : {}),
        verified: true,
        androidReady: true,
        installCommand: `npx skills add ${repoSlug}`,
      })
    }
    writeCatalogCache(CACHE_NS, cacheKey, items)
    return { items, live: items.length > 0 }
  } catch {
    return { items: [], live: false }
  }
}

async function fetchAwesomeSkillsIndex(
  forceRefresh = false,
): Promise<{ items: SkillCatalogEntry[]; live: boolean; feedCount: number }> {
  const results = await Promise.all(
    AWESOME_SKILL_FEEDS.map(async (feed) => {
      const cacheKey = `awesome_skills_${feed.id}`
      if (!forceRefresh) {
        const cached = readCatalogCache<SkillCatalogEntry[]>(CACHE_NS, cacheKey, AWESOME_CACHE_TTL_MS)
        if (cached && cached.length > 0) return { items: cached, live: true }
      }
      const urls = [
        feed.url,
        feed.url.replace("/HEAD/", "/main/"),
        feed.url.replace("/HEAD/", "/master/"),
      ]
      for (const url of urls) {
        try {
          const res = await fetchWithTimeout(url, { headers: { "User-Agent": "FREE-CODE-Android-App" } }, 7500)
          if (!res.ok) continue
          const md = await res.text()
          const items = parseAwesomeSkillsMarkdown(md, feed.label, feed.sourceTag)
          if (items.length > 0) {
            writeCatalogCache(CACHE_NS, cacheKey, items)
            return { items, live: true }
          }
        } catch {
          // Try next branch
        }
      }
      return { items: [], live: false }
    }),
  )
  const combined: SkillCatalogEntry[] = []
  let feedCount = 0
  for (const r of results) {
    if (r.live) feedCount++
    combined.push(...r.items)
  }
  return { items: dedupeAndMergeSkillEntries(combined), live: feedCount > 0, feedCount }
}

async function fetchGithubSkillsSearch(
  query: string,
  forceRefresh = false,
  page = 1,
  sincePushed?: string,
): Promise<{ items: SkillCatalogEntry[]; live: boolean; nextGithubPage?: number }> {
  const qNorm = query.trim().toLowerCase()
  const safePage = Math.min(10, Math.max(1, Math.floor(page || 1)))
  const perPage = 100
  const pushedFilter = sincePushed && /^\d{4}-\d{2}-\d{2}$/.test(sincePushed) ? ` pushed:>${sincePushed}` : ""
  const cacheKey = `gh_search_${qNorm || "multitopic"}_p${safePage}${pushedFilter ? `_${sincePushed}` : ""}`
  if (!forceRefresh) {
    const cached = readCatalogCache<SkillCatalogEntry[]>(CACHE_NS, cacheKey, CATALOG_CACHE_TTL_MS)
    if (cached) {
      return {
        items: cached,
        live: true,
        nextGithubPage: cached.length >= perPage && safePage < 10 ? safePage + 1 : undefined,
      }
    }
  }
  const queries = qNorm
    ? [`${query.trim()} agent skill in:name,description,topics${pushedFilter}`]
    : GITHUB_SKILL_TOPICS.map((t) => `${t}${pushedFilter}`)
  let anyOk = false
  let anyFullPage = false
  const collected: SkillCatalogEntry[] = []

  await Promise.all(
    queries.map(async (searchQuery) => {
      try {
        const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(searchQuery)}&sort=stars&order=desc&per_page=${perPage}&page=${safePage}`
        const res = await fetchWithTimeout(url, { headers: buildGithubHeaders() }, 7000)
        if (!res.ok) return
        anyOk = true
        const data = (await res.json()) as {
          items?: Array<{
            full_name?: string
            name?: string
            description?: string
            html_url?: string
            stargazers_count?: number
            updated_at?: string
            topics?: string[]
          }>
        }
        const rows = data.items || []
        if (rows.length >= perPage) anyFullPage = true
        for (const repo of rows) {
          const slug = repo.full_name?.trim() || ""
          if (!slug || !isSafeGithubSlug(slug)) continue
          const desc = (repo.description || "").trim() || `Agent skill repository ${slug}`
          const isWorkflow = /\b(workflow|tdd|plan|debug|review)\b/i.test(`${repo.name} ${desc} ${(repo.topics || []).join(" ")}`)
          collected.push({
            id: `skill-gh-${sanitizeSkillSlug(slug)}`,
            name: repo.name || slug,
            description: desc.slice(0, 280),
            source: slug,
            sources: ["GitHub"],
            url: repo.html_url || `https://github.com/${slug}`,
            repoSlug: slug,
            format: "pack",
            ...(isWorkflow ? { category: "Workflow" } : {}),
            stars: typeof repo.stargazers_count === "number" ? repo.stargazers_count : undefined,
            androidReady: true,
            updatedAt: repo.updated_at,
            installCommand: `npx skills add ${slug}`,
          })
        }
      } catch {
        // Ignore single topic failure when other topics succeed
      }
    }),
  )
  if (!anyOk) return { items: [], live: false }
  const merged = dedupeAndMergeSkillEntries(collected)
  writeCatalogCache(CACHE_NS, cacheKey, merged)
  return {
    items: merged,
    live: true,
    nextGithubPage: anyFullPage && safePage < 10 ? safePage + 1 : undefined,
  }
}

async function fetchNpmSkillsSearch(
  query: string,
  forceRefresh = false,
): Promise<{ items: SkillCatalogEntry[]; live: boolean }> {
  const qNorm = query.trim().toLowerCase()
  const cacheKey = `npm_search_${qNorm || "default"}`
  if (!forceRefresh) {
    const cached = readCatalogCache<SkillCatalogEntry[]>(CACHE_NS, cacheKey, CATALOG_CACHE_TTL_MS)
    if (cached) return { items: cached, live: true }
  }
  const text = qNorm ? `${query.trim()} agent skills` : "claude skill SKILL.md"
  try {
    const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(text)}&size=25`
    const res = await fetchWithTimeout(url, { headers: { "User-Agent": "FREE-CODE-Android-App" } }, 5500)
    if (!res.ok) return { items: [], live: false }
    const data = (await res.json()) as {
      objects?: Array<{
        package?: {
          name?: string
          description?: string
          date?: string
          links?: { repository?: string; npm?: string; homepage?: string }
          keywords?: string[]
        }
      }>
    }
    const items: SkillCatalogEntry[] = []
    for (const obj of data.objects || []) {
      const pkg = obj.package
      if (!pkg?.name) continue
      const pkgName = pkg.name.trim()
      const desc = (pkg.description || "").trim()
      const kw = (pkg.keywords || []).join(" ").toLowerCase()
      const isSkillLike = /skill|claude|agent|codex|opencode/i.test(`${pkgName} ${desc} ${kw}`)
      if (!isSkillLike) continue
      const repoUrl = pkg.links?.repository?.replace(/^git\+/, "").replace(/\.git$/, "") || pkg.links?.homepage || pkg.links?.npm || `https://www.npmjs.com/package/${pkgName}`
      const ghSlug = normalizeGithubRepoKey(repoUrl) || `npm/${pkgName}`
      items.push({
        id: `skill-npm-${sanitizeSkillSlug(pkgName)}`,
        name: pkgName,
        description: desc.slice(0, 280) || `npm skill package ${pkgName}`,
        source: "npm",
        sources: ["npm"],
        url: repoUrl,
        repoSlug: ghSlug,
        format: "pack",
        androidReady: true,
        updatedAt: pkg.date,
        installCommand: isSafeGithubSlug(ghSlug) && !ghSlug.startsWith("npm/") ? `npx skills add ${ghSlug}` : undefined,
      })
    }
    writeCatalogCache(CACHE_NS, cacheKey, items)
    return { items, live: true }
  } catch {
    return { items: [], live: false }
  }
}

function skillIndexKey(item: Record<string, unknown>): string {
  const url = typeof item.url === "string" ? item.url : ""
  const repoSlug = typeof item.repoSlug === "string" ? item.repoSlug : ""
  const skillPath = typeof item.skillPath === "string" ? item.skillPath.trim().toLowerCase() : ""
  const repo = normalizeGithubRepoKey(url) || repoSlug.toLowerCase()
  return skillPath ? `${repo}::${skillPath}` : repo || String(item.id || "").toLowerCase()
}

let skillsIndexerRegistered = false
export function initSkillsLibraryIndexer(): void {
  if (skillsIndexerRegistered) return
  skillsIndexerRegistered = true
  registerLibrarySyncRunner("skills", async ({ mode, lastPushedCursor }) => {
    const [officialResults, awesomeRes, ghRes, npmRes] = await Promise.all([
      Promise.all(OFFICIAL_REPOS.map((r) => fetchOfficialSkillDir(r.repoSlug, r.subPath, r.category, mode === "full"))),
      fetchAwesomeSkillsIndex(mode === "full"),
      fetchGithubSkillsSearch("", mode === "full", 1, mode === "incremental" ? lastPushedCursor : undefined),
      fetchNpmSkillsSearch("", mode === "full"),
    ])
    const officialItems = officialResults.flatMap((r) => r.items)
    const merged = dedupeAndMergeSkillEntries([
      ...OFFICIAL_SKILL_SEEDS,
      ...officialItems,
      ...awesomeRes.items,
      ...ghRes.items,
      ...npmRes.items,
    ])
    if (merged.length === 0) {
      return { error: "All Skills upstream sources unavailable or rate-limited.", rateLimited: true }
    }
    return {
      items: merged as unknown as Array<Record<string, unknown>>,
      lastPushedCursor: new Date().toISOString().slice(0, 10),
      getKey: skillIndexKey,
    }
  })
}

export async function querySkillsCatalog(opts: {
  q?: string
  filter?: string
  limit?: number
  cursor?: string
  githubPage?: number
  forceRefresh?: boolean
} = {}): Promise<SkillCatalogResponse> {
  const q = String(opts.q || "").trim()
  const qLower = q.toLowerCase()
  const filter: SkillFilter =
    opts.filter === "official" ||
    opts.filter === "single" ||
    opts.filter === "pack" ||
    opts.filter === "workflow" ||
    opts.filter === "installed"
      ? opts.filter
      : "all"
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 100)
  const offset = Math.max(Number(opts.cursor) || 0, 0)
  const githubPage = Math.max(1, Math.min(10, Math.floor(opts.githubPage || 1)))
  const forceRefresh = Boolean(opts.forceRefresh)

  initSkillsLibraryIndexer()
  const localIndexed = searchLocalIndex<SkillCatalogEntry & Record<string, unknown>>("skills", q).items
  scheduleBackgroundSync("skills")

  const [officialResults, ghRes, awesomeRes, npmRes] = await Promise.all([
    Promise.all(OFFICIAL_REPOS.map((r) => fetchOfficialSkillDir(r.repoSlug, r.subPath, r.category, forceRefresh))),
    fetchGithubSkillsSearch(q, forceRefresh, githubPage),
    fetchAwesomeSkillsIndex(forceRefresh),
    fetchNpmSkillsSearch(q, forceRefresh),
  ])

  const officialItems = officialResults.flatMap((r) => r.items)
  const officialLive = officialResults.some((r) => r.live)

  const liveCombined = dedupeAndMergeSkillEntries([
    ...OFFICIAL_SKILL_SEEDS,
    ...officialItems,
    ...awesomeRes.items,
    ...ghRes.items,
    ...npmRes.items,
  ])
  if (liveCombined.length > 0) {
    try {
      upsertIndexItems(
        "skills",
        liveCombined as unknown as Array<Record<string, unknown>>,
        { mode: "incremental", getKey: skillIndexKey, emit: false },
      )
    } catch {
      // Never break live catalog response if disk cache fails
    }
  }

  const rawCombined: SkillCatalogEntry[] = [
    ...liveCombined,
    ...localIndexed,
  ]

  const merged = dedupeAndMergeSkillEntries(rawCombined)
  const installedSlugs = listInstalledSkillSlugs()
  const installedSet = new Set(installedSlugs.map((s) => s.toLowerCase()))

  const isEntryInstalled = (item: SkillCatalogEntry): boolean => {
    const candidates = [
      sanitizeSkillSlug(item.name),
      sanitizeSkillSlug(item.skillPath ? item.skillPath.split("/").pop() || "" : ""),
      sanitizeSkillSlug(item.repoSlug.split("/").pop() || ""),
    ].filter(Boolean)
    return candidates.some((c) => installedSet.has(c))
  }

  let filtered = merged
  if (qLower) {
    const tokens = qLower.split(/\s+/).filter(Boolean)
    filtered = filtered.filter((item) => {
      const hay = `${item.name} ${item.description} ${item.repoSlug} ${item.category || ""} ${item.skillPath || ""}`.toLowerCase()
      return tokens.every((tok) => hay.includes(tok))
    })
  }

  if (filter === "official") {
    filtered = filtered.filter((item) => Boolean(item.verified) || item.sources.includes("Official"))
  } else if (filter === "single") {
    filtered = filtered.filter((item) => item.format === "single")
  } else if (filter === "pack") {
    filtered = filtered.filter((item) => item.format === "pack")
  } else if (filter === "workflow") {
    filtered = filtered.filter((item) =>
      /workflow|tdd|plan|debug|review|superpowers|refactor/i.test(
        `${item.category || ""} ${item.name} ${item.description}`,
      ),
    )
  } else if (filter === "installed") {
    filtered = filtered.filter(isEntryInstalled)
  }

  // Sort: official/verified first, then stars desc, then single before pack, then name
  filtered.sort((a, b) => {
    if (Boolean(b.verified) !== Boolean(a.verified)) return Number(Boolean(b.verified)) - Number(Boolean(a.verified))
    const starDiff = (b.stars || 0) - (a.stars || 0)
    if (starDiff !== 0) return starDiff
    if (a.format !== b.format) return a.format === "single" ? -1 : 1
    return a.name.localeCompare(b.name)
  })

  const page = filtered.slice(offset, offset + limit)
  const nextOffset = offset + page.length
  const nextCursor = nextOffset < filtered.length ? String(nextOffset) : undefined

  return {
    items: page,
    directories: SKILL_DIRECTORIES,
    officialLive,
    githubLive: ghRes.live,
    awesomeLive: awesomeRes.live,
    npmLive: npmRes.live,
    installedSlugs,
    totalItems: filtered.length,
    sourceCounts: {
      official: officialItems.length,
      github: ghRes.items.length,
      awesome: awesomeRes.items.length,
      npm: npmRes.items.length,
      seed: OFFICIAL_SKILL_SEEDS.length,
    },
    ...(nextCursor ? { nextCursor } : {}),
  }
}

async function fetchRawSkillFile(
  repoSlug: string,
  candidates: Array<{ branch: string; path: string }>,
): Promise<{ text: string; url: string; branch: string; path: string } | null> {
  for (const cand of candidates) {
    const rawUrl = `https://raw.githubusercontent.com/${repoSlug}/${cand.branch}/${cand.path}`
    try {
      const res = await fetchWithTimeout(rawUrl, { headers: { "User-Agent": "FREE-CODE-Android-App" } }, 6000)
      if (!res.ok) continue
      const text = await res.text()
      if (!text.trim() || text.length > MAX_SKILL_BYTES) continue
      return { text, url: rawUrl, branch: cand.branch, path: cand.path }
    } catch {
      // Try next candidate
    }
  }
  return null
}

const SECURITY_WARNING =
  "Third-party skills contain SKILL.md instructions that guide AI tool calls and shell commands. Review frontmatter, required binaries, and body text carefully before installing."

export async function inspectSkillUpstream(
  rawUrl: string,
  skillPathArg?: string,
): Promise<SkillInspectResult> {
  const parsed = parseGithubSkillUrl(rawUrl)
  const cleanSub = isSafeRelativeSkillPath(skillPathArg) || parsed?.skillPath

  if (!parsed) {
    return {
      url: rawUrl,
      format: cleanSub ? "single" : "pack",
      fileType: "none",
      summary: "Could not resolve a GitHub repository from this URL.",
      preview: "",
      envHints: [],
      requiredBins: [],
      installMode: "pack",
      warning: SECURITY_WARNING,
    }
  }

  const branches = parsed.branch ? [parsed.branch, "main", "master"] : ["main", "master"]
  const uniqueBranches = Array.from(new Set(branches))
  const skillCandidates: Array<{ branch: string; path: string }> = []
  for (const br of uniqueBranches) {
    if (cleanSub) {
      if (/\.md$/i.test(cleanSub)) skillCandidates.push({ branch: br, path: cleanSub })
      else skillCandidates.push({ branch: br, path: `${cleanSub}/SKILL.md` })
    }
    skillCandidates.push({ branch: br, path: "SKILL.md" })
  }

  const skillHit = await fetchRawSkillFile(parsed.repoSlug, skillCandidates)
  if (skillHit) {
    const fm = parseSkillFrontmatter(skillHit.text)
    const dirPath = skillHit.path.replace(/\/?SKILL\.md$/i, "") || undefined
    return {
      url: rawUrl,
      repoSlug: parsed.repoSlug,
      ...(dirPath ? { skillPath: dirPath } : {}),
      branch: skillHit.branch,
      format: "single",
      fileType: "SKILL.md",
      frontmatter: fm,
      summary: fm.description || fm.name || `SKILL.md found in ${parsed.repoSlug}`,
      preview: skillHit.text.slice(0, 2600),
      envHints: fm.envHints,
      requiredBins: fm.requiredBins,
      installMode: "direct",
      rawDownloadUrl: skillHit.url,
      warning: SECURITY_WARNING,
    }
  }

  // Fallback: fetch README.md for multi-skill pack preview
  const readmeCandidates: Array<{ branch: string; path: string }> = []
  for (const br of uniqueBranches) {
    if (cleanSub) readmeCandidates.push({ branch: br, path: `${cleanSub}/README.md` })
    readmeCandidates.push({ branch: br, path: "README.md" })
  }
  const readmeHit = await fetchRawSkillFile(parsed.repoSlug, readmeCandidates)
  if (readmeHit) {
    const envHints = extractEnvHints(readmeHit.text)
    const requiredBins = detectRequiredBins(readmeHit.text)
    return {
      url: rawUrl,
      repoSlug: parsed.repoSlug,
      ...(cleanSub ? { skillPath: cleanSub } : {}),
      branch: readmeHit.branch,
      format: "pack",
      fileType: "README.md",
      summary: `Skill pack repository (${parsed.repoSlug}). No single SKILL.md found at target path.`,
      preview: readmeHit.text.slice(0, 2200),
      envHints,
      requiredBins,
      installMode: "pack",
      installCommand: `npx skills add ${parsed.repoSlug}`,
      warning: SECURITY_WARNING,
    }
  }

  return {
    url: rawUrl,
    repoSlug: parsed.repoSlug,
    ...(cleanSub ? { skillPath: cleanSub } : {}),
    format: cleanSub ? "single" : "pack",
    fileType: "none",
    summary: `No SKILL.md or README.md could be fetched from ${parsed.repoSlug}.`,
    preview: "",
    envHints: [],
    requiredBins: [],
    installMode: "pack",
    installCommand: `npx skills add ${parsed.repoSlug}`,
    warning: SECURITY_WARNING,
  }
}

export async function installSkillDirect(opts: {
  id?: string
  name?: string
  url?: string
  repoSlug?: string
  skillPath?: string
  branch?: string
  format?: SkillFormat
  cwd?: string
  skillsDirOverride?: string
  patchShebangs?: (binDir: string) => void
  fetchImpl?: typeof fetch
}): Promise<{
  ok: boolean
  mode: "direct" | "pack"
  id?: string
  path?: string
  installedCount?: number
  installedSkills?: string[]
  installCommand?: string
  stdout?: string
  stderr?: string
  note?: string
  error?: string
  status?: number
}> {
  const skillsDir = resolve(opts.skillsDirOverride || getSkillsInstallDir())

  // Global npm-only skill pack support (zero npx / /usr/bin/env!)
  const npmPkg = parseNpmSkillPackageName({ repoSlug: opts.repoSlug, url: opts.url, name: opts.name })
  if (npmPkg && (!opts.repoSlug || opts.repoSlug.startsWith("npm/"))) {
    const npmRes = await installSkillPackFromNpm({
      packageName: npmPkg,
      skillsDir,
      fetchImpl: opts.fetchImpl,
    })
    if (!npmRes.ok) {
      return { ok: false, mode: "pack", status: 502, error: npmRes.error }
    }
    return {
      ok: true,
      mode: "pack",
      id: sanitizeSkillSlug(npmPkg) || "npm-skill",
      path: skillsDir,
      installedCount: npmRes.installedCount,
      installedSkills: npmRes.installedSkills,
      note: `Installed ${npmRes.installedCount} skill(s) from npm package ${npmPkg} directly into skills directory.`,
    }
  }

  const parsedFromUrl = opts.url ? parseGithubSkillUrl(opts.url) : null
  const repoSlug = (opts.repoSlug || parsedFromUrl?.repoSlug || "").trim().replace(/\.git$/i, "")
  if (!isSafeGithubSlug(repoSlug)) {
    return {
      ok: false,
      mode: opts.format === "single" ? "direct" : "pack",
      status: 400,
      error: "Valid GitHub owner/repo slug or npm skill package required for skill install",
    }
  }

  const cleanSub = isSafeRelativeSkillPath(opts.skillPath) || parsedFromUrl?.skillPath
  const shouldTryDirect = opts.format === "single" || Boolean(cleanSub)
  const rawSlugHint =
    opts.name ||
    (cleanSub ? cleanSub.split("/").pop() : "") ||
    opts.id?.replace(/^skill-(official|awesome|gh|npm)-/, "") ||
    repoSlug.split("/").pop() ||
    ""
  const safeSlug = sanitizeSkillSlug(rawSlugHint)
  if (!safeSlug) {
    return {
      ok: false,
      mode: shouldTryDirect ? "direct" : "pack",
      status: 400,
      error: "Valid skill slug required",
    }
  }

  if (shouldTryDirect) {
    const branches = Array.from(new Set([opts.branch, parsedFromUrl?.branch, "HEAD", "main", "master"].filter(Boolean) as string[]))
    const candidates: Array<{ branch: string; path: string }> = []
    for (const br of branches) {
      if (cleanSub) {
        if (/\.md$/i.test(cleanSub)) candidates.push({ branch: br, path: cleanSub })
        else candidates.push({ branch: br, path: `${cleanSub}/SKILL.md` })
      }
      candidates.push({ branch: br, path: "SKILL.md" })
    }

    const doFetch = opts.fetchImpl || fetch
    let downloaded: { text: string; rawUrl: string } | null = null
    for (const cand of candidates) {
      const rawUrl = `https://raw.githubusercontent.com/${repoSlug}/${cand.branch}/${cand.path}`
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 8000)
        const res = await doFetch(rawUrl, {
          signal: ctrl.signal,
          headers: { "User-Agent": "FREE-CODE-Android-App" },
        })
        clearTimeout(timer)
        if (!res.ok) continue
        const text = await res.text()
        if (!text.trim() || text.length > MAX_SKILL_BYTES) continue
        downloaded = { text, rawUrl }
        break
      } catch {
        // Try next candidate
      }
    }

    if (downloaded) {
      const targetDir = resolve(skillsDir, safeSlug)
      if (!targetDir.startsWith(skillsDir + sep)) {
        return { ok: false, mode: "direct", status: 400, error: "Invalid skill target directory" }
      }
      mkdirSync(targetDir, { recursive: true })
      const targetFile = join(targetDir, "SKILL.md")
      writeFileSync(targetFile, downloaded.text, "utf8")
      return {
        ok: true,
        mode: "direct",
        id: safeSlug,
        path: targetFile,
        note: `Downloaded SKILL.md directly into ${targetFile} (fast Android-safe install).`,
      }
    }

    // If explicitly requested as single skill, don't blindly run npx pack install unless fallback makes sense
    if (opts.format === "single") {
      return {
        ok: false,
        mode: "direct",
        status: 404,
        error: `Could not download SKILL.md from ${repoSlug}${cleanSub ? `/${cleanSub}` : ""}`,
        installCommand: `npx skills add ${repoSlug}`,
      }
    }
  }

  // Global Pack Path: zero-rate-limit, zero-npx, zero-TTY tarball extraction for ANY GitHub repo (any default branch!)
  const packRes = await installSkillPackFromTarball({
    repoSlug,
    branch: opts.branch || parsedFromUrl?.branch,
    skillsDir,
    fetchImpl: opts.fetchImpl,
  })
  if (!packRes.ok) {
    return {
      ok: false,
      mode: "pack",
      status: 502,
      error: packRes.error || `Failed to install skill pack ${repoSlug}`,
    }
  }
  return {
    ok: true,
    mode: "pack",
    id: safeSlug,
    path: skillsDir,
    installedCount: packRes.installedCount,
    installedSkills: packRes.installedSkills,
    note: `Installed ${packRes.installedCount} skill(s) from ${repoSlug} directly into skills directory.`,
  }
}

export function uninstallSkill(
  rawId: string,
  skillsDirOverride?: string,
): { ok: boolean; removed?: string; path?: string; status?: number; error?: string } {
  const raw = String(rawId || "").trim()
  if (!raw || raw.includes("/") || raw.includes("\\") || raw.includes("..") || raw.includes("\0")) {
    return { ok: false, status: 400, error: "Invalid skill id (path traversal blocked)" }
  }
  const safeSlug = sanitizeSkillSlug(raw)
  if (!safeSlug) {
    return { ok: false, status: 400, error: "Valid skill slug required" }
  }

  const baseDir = resolve(skillsDirOverride || getSkillsInstallDir())
  if (!existsSync(baseDir)) {
    return { ok: false, status: 404, error: `Skill "${safeSlug}" not found` }
  }

  const targetDir = resolve(baseDir, safeSlug)
  if (targetDir === baseDir || !targetDir.startsWith(baseDir + sep)) {
    return { ok: false, status: 400, error: "Skill path escapes skills directory" }
  }
  if (!existsSync(targetDir)) {
    return { ok: false, status: 404, error: `Skill "${safeSlug}" not found` }
  }

  // Symlink / realpath containment check
  const realBase = realpathSync(baseDir)
  const realTarget = realpathSync(targetDir)
  if (realTarget === realBase || !realTarget.startsWith(realBase + sep)) {
    return { ok: false, status: 400, error: "Skill symlink escapes skills directory" }
  }

  rmSync(targetDir, { recursive: true, force: true })
  return { ok: true, removed: safeSlug, path: targetDir }
}
