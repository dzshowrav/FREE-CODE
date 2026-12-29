/**
 * Dedicated Plugins Library backend catalog (next22.md Phase 4).
 *
 * Completely separate from MCP (`freecode-marketplace.ts`) and Skills
 * (`freecode-skills-catalog.ts`). Reuses only generic helpers from
 * `freecode-catalog-shared.ts`.
 *
 * 4 parallel live sources:
 *  1. awesome-opencode/awesome-opencode README.md (6h cache, HTML <details> + markdown parser)
 *  2. GitHub Live Search (topic:opencode-plugin)
 *  3. npm Registry Search (opencode plugin / opencode-plugin)
 *  4. Reusable-Only Indexes (claude-plugins-official, claude-plugins-community, awesome-copilot)
 */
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

export type PluginCompatibility = "native" | "reusable-only"
export type PluginFilter = "all" | "native" | "official" | "reusable" | "installed"

export interface PluginCatalogEntry {
  id: string
  name: string
  description: string
  source: string
  sources: string[]
  url: string
  packageName?: string
  version?: string
  compatibility: PluginCompatibility
  compatNote?: string
  category?: string
  stars?: number
  verified?: boolean
  envHints?: string[]
  updatedAt?: string
  installSpec?: string
}

export interface PluginDirectorySource {
  id: string
  name: string
  url: string
  notes: string
  compatibility: PluginCompatibility
  official?: boolean
}

export interface PluginInspectResult {
  url: string
  packageName?: string
  version?: string
  compatibility: PluginCompatibility
  compatNote?: string
  packageJson?: {
    name?: string
    version?: string
    description?: string
    main?: string
    exports?: unknown
    peerDependencies?: Record<string, string>
    dependencies?: Record<string, string>
    keywords?: string[]
    license?: string
  }
  readmePreview: string
  envHints: string[]
  installSpec?: string
  warning: string
}

export interface PluginCatalogResponse {
  items: PluginCatalogEntry[]
  directories: PluginDirectorySource[]
  awesomeLive: boolean
  githubLive: boolean
  npmLive: boolean
  reusableLive: boolean
  installedSpecs: string[]
  totalItems: number
  sourceCounts: {
    awesome: number
    github: number
    npm: number
    reusable: number
  }
  nextCursor?: string
}

const CACHE_NS = "plugins-catalog"
const REUSABLE_ONLY_REPOS = new Set([
  "anthropics/claude-plugins-official",
  "anthropics/claude-plugins-community",
  "github/awesome-copilot",
])

export const PLUGIN_DIRECTORIES: PluginDirectorySource[] = [
  { id: "dir-plugins-ecosystem", name: "OpenCode Ecosystem Plugins", url: "https://opencode.ai/docs/ecosystem#plugins", notes: "Official runtime plugin docs", compatibility: "native", official: true },
  { id: "dir-plugins-awesome", name: "awesome-opencode", url: "https://github.com/awesome-opencode/awesome-opencode", notes: "Community native plugin index", compatibility: "native" },
  { id: "dir-plugins-cafe", name: "opencode.cafe", url: "https://opencode.cafe", notes: "Community search directory", compatibility: "native" },
  { id: "dir-plugins-claude-mkt", name: "Claude Marketplace", url: "https://claude.com/marketplace/plugins", notes: "Reuse skills/MCPs only; plugin wrapper differs", compatibility: "reusable-only" },
  { id: "dir-plugins-claude-off", name: "claude-plugins-official", url: "https://github.com/anthropics/claude-plugins-official", notes: "Skills & MCPs reusable; wrapper incompatible", compatibility: "reusable-only", official: true },
  { id: "dir-plugins-claude-com", name: "claude-plugins-community", url: "https://github.com/anthropics/claude-plugins-community", notes: "Skills & MCPs reusable; wrapper incompatible", compatibility: "reusable-only" },
  { id: "dir-plugins-copilot", name: "awesome-copilot", url: "https://github.com/github/awesome-copilot", notes: "Reuse prompts & MCPs only", compatibility: "reusable-only" },
]

const REUSABLE_ONLY_SEEDS: PluginCatalogEntry[] = [
  {
    id: "plugin-reusable-claude-official",
    name: "Claude Plugins (Official)",
    description: "Inspect and reuse individual SKILL.md or MCP servers from Anthropic's official plugin repo.",
    source: "anthropics/claude-plugins-official",
    sources: ["Reusable Indexes"],
    url: "https://github.com/anthropics/claude-plugins-official",
    compatibility: "reusable-only",
    compatNote: "Claude plugin wrappers do not load directly in OpenCode; reuse their individual skills or MCP servers instead.",
    category: "Index",
    verified: true,
  },
  {
    id: "plugin-reusable-claude-community",
    name: "Claude Plugins (Community)",
    description: "Community Claude Code plugin collection with reusable skills and MCP references.",
    source: "anthropics/claude-plugins-community",
    sources: ["Reusable Indexes"],
    url: "https://github.com/anthropics/claude-plugins-community",
    compatibility: "reusable-only",
    compatNote: "Claude plugin wrappers do not load directly in OpenCode; reuse their individual skills or MCP servers instead.",
    category: "Index",
  },
  {
    id: "plugin-reusable-awesome-copilot",
    name: "awesome-copilot",
    description: "Prompt recipes, instructions, and reusable MCP/skill references from GitHub.",
    source: "github/awesome-copilot",
    sources: ["Reusable Indexes"],
    url: "https://github.com/github/awesome-copilot",
    compatibility: "reusable-only",
    compatNote: "Copilot plugin wrappers do not load directly; reuse individual prompts, skills, or MCPs.",
    category: "Index",
    verified: true,
  },
]

const OFFICIAL_PLUGIN_SEEDS: PluginCatalogEntry[] = [
  {
    id: "plugin-awesome-opencode-index",
    name: "awesome-opencode Index",
    description: "Curated community list of native OpenCode plugins, hooks, auth providers, and tools.",
    source: "awesome-opencode/awesome-opencode",
    sources: ["awesome-opencode"],
    url: "https://github.com/awesome-opencode/awesome-opencode",
    compatibility: "native",
    category: "Index",
    verified: true,
  },
]

function sanitizePluginId(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 80)
}

function stripHtmlTags(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
}

// Strict npm package spec (optional @version/tag) or github:owner/repo / https://github.com/owner/repo
const NPM_SPEC_RE = /^(?:@[a-z0-9][a-z0-9._-]{0,60}\/)?[a-z0-9][a-z0-9._-]{0,120}(?:@[a-zA-Z0-9][a-zA-Z0-9._+-]{0,40})?$/

export function isValidPluginSpec(rawSpec: string): boolean {
  const spec = String(rawSpec || "").trim()
  if (!spec || spec.length > 200) return false
  if (/[\s;&|$`()<>"'\\\r\n\0]/.test(spec)) return false
  if (spec.startsWith("-") || spec.includes("..")) return false
  if (spec.startsWith("github:")) {
    return isSafeGithubSlug(spec.slice("github:".length).replace(/\.git$/i, ""))
  }
  if (/^https?:\/\//i.test(spec)) {
    const key = normalizeGithubRepoKey(spec)
    return Boolean(key && spec.startsWith("https://github.com/"))
  }
  return NPM_SPEC_RE.test(spec)
}

export function extractPluginPackageBase(spec: string): string {
  const s = String(spec || "").trim()
  if (s.startsWith("@")) {
    const slashIdx = s.indexOf("/")
    if (slashIdx < 0) return s.toLowerCase()
    const versionAt = s.indexOf("@", slashIdx + 1)
    return (versionAt > 0 ? s.slice(0, versionAt) : s).toLowerCase()
  }
  const versionAt = s.indexOf("@")
  return (versionAt > 0 ? s.slice(0, versionAt) : s).toLowerCase()
}

export function isReusableOnlyUrl(rawUrl?: string): boolean {
  const key = normalizeGithubRepoKey(rawUrl)
  return Boolean(key && REUSABLE_ONLY_REPOS.has(key))
}

export function parseAwesomeOpencodeMarkdown(markdown: string): PluginCatalogEntry[] {
  const text = String(markdown || "").replace(/\r\n/g, "\n")
  const items: PluginCatalogEntry[] = []
  const seen = new Set<string>()

  // Focus on the PLUGINS section when present so Themes/Agents/Resources aren't mixed in
  let pluginsSection = text
  const pluginsStart = text.search(/<div\s+id=["']plugins["']\s*><\/div>|<summary>\s*<strong>[^<]*PLUGINS[^<]*<\/strong>\s*<\/summary>/i)
  if (pluginsStart >= 0) {
    const afterStart = text.slice(pluginsStart)
    const nextSection = afterStart.slice(100).search(/<div\s+id=["'](?:themes|agents|projects|resources)["']\s*><\/div>|<summary>\s*<strong>[^<]*(?:THEMES|AGENTS|PROJECTS|RESOURCES)[^<]*<\/strong>\s*<\/summary>/i)
    pluginsSection = nextSection >= 0 ? afterStart.slice(0, 100 + nextSection) : afterStart
  }

  // 1. Parse HTML <details> entries used by awesome-opencode/awesome-opencode
  // Strip outer container `<details open><summary><strong>...PLUGINS...</strong></summary>` so first inner item isn't swallowed!
  const cleanedSection = pluginsSection.replace(
    /<details(?:\s[^>]*)?>\s*<summary>\s*<strong>[^<]*PLUGINS[^<]*<\/strong>\s*<\/summary>/gi,
    "",
  )
  const detailsRe = /<details(?:\s[^>]*)?>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi
  let match: RegExpExecArray | null
  while ((match = detailsRe.exec(cleanedSection)) !== null) {
    const summaryHtml = match[1]
    const bodyHtml = match[2]

    const nameMatch = summaryHtml.match(/<b>([^<]+)<\/b>/i)
    const descMatch = summaryHtml.match(/<i>([\s\S]*?)<\/i>/i)
    const repoMatch = bodyHtml.match(/href=["'](https?:\/\/github\.com\/[^"'\s#?]+)["']/i)
    if (!repoMatch) continue

    const url = repoMatch[1].trim()
    const repoKey = normalizeGithubRepoKey(url)
    if (!repoKey || seen.has(repoKey)) continue
    seen.add(repoKey)

    const rawName = nameMatch ? stripHtmlTags(nameMatch[1]) : repoKey.split("/")[1] || repoKey
    const shortDesc = descMatch ? stripHtmlTags(descMatch[1]) : ""
    const bodyText = stripHtmlTags(bodyHtml.replace(/<a[\s\S]*?<\/a>/gi, ""))
    const description = (shortDesc || bodyText || `Community OpenCode plugin (${repoKey})`).slice(0, 280)

    // Detect explicit npm package name only when clearly stated (never guess!)
    let packageName: string | undefined
    if (isValidPluginSpec(rawName) && (rawName.startsWith("@") || /^[a-z0-9][a-z0-9-]*opencode[a-z0-9-]*$/i.test(rawName))) {
      packageName = rawName
    } else {
      const npmTextMatch = bodyText.match(/(?:published to npm as|npm install(?:\s+-g)?|bun add|npm i)\s+(@?[a-z0-9][a-z0-9._/-]*)/i)
        || bodyHtml.match(/npmjs\.com\/package\/(@?[a-z0-9._/-]+)/i)
      const cleanedPkg = npmTextMatch ? npmTextMatch[1].replace(/[.,;:]+$/, "") : ""
      if (cleanedPkg && isValidPluginSpec(cleanedPkg)) {
        packageName = cleanedPkg
      }
    }

    const reusable = REUSABLE_ONLY_REPOS.has(repoKey)
    const envHints = extractEnvHints(`${description} ${bodyText}`)

    items.push({
      id: `plugin-awesome-${sanitizePluginId(repoKey)}`,
      name: rawName,
      description,
      source: "awesome-opencode",
      sources: ["awesome-opencode"],
      url,
      ...(packageName ? { packageName, installSpec: packageName } : {}),
      compatibility: reusable ? "reusable-only" : "native",
      ...(reusable
        ? { compatNote: "Wrapper format differs; inspect individual skills/MCPs to reuse." }
        : {}),
      category: "Plugin",
      ...(envHints.length > 0 ? { envHints } : {}),
    })
  }

  // 2. Also support classic markdown bullets `- [Name](https://github.com/...) - desc`
  for (const rawLine of pluginsSection.split("\n")) {
    const line = rawLine.trim()
    const bullet = line.match(/^[-*]\s+(?:\*\*|__)?\[([^\]]+)\]\((https?:\/\/github\.com\/[^)\s]+)\)(?:\*\*|__)?(?:\s*[-–—:]\s*(.+))?$/)
    if (!bullet) continue
    const rawName = bullet[1].replace(/[*_`]/g, "").trim()
    const url = bullet[2].trim()
    const repoKey = normalizeGithubRepoKey(url)
    if (!repoKey || seen.has(repoKey)) continue
    seen.add(repoKey)
    const desc = (bullet[3] || `Community OpenCode plugin (${repoKey})`).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim()
    const reusable = REUSABLE_ONLY_REPOS.has(repoKey)
    const envHints = extractEnvHints(desc)
    items.push({
      id: `plugin-awesome-${sanitizePluginId(repoKey)}`,
      name: rawName,
      description: desc.slice(0, 280),
      source: "awesome-opencode",
      sources: ["awesome-opencode"],
      url,
      ...(isValidPluginSpec(rawName) && rawName.includes("opencode") ? { packageName: rawName, installSpec: rawName } : {}),
      compatibility: reusable ? "reusable-only" : "native",
      category: "Plugin",
      ...(envHints.length > 0 ? { envHints } : {}),
    })
  }

  return items
}

function getPluginMergeKey(entry: PluginCatalogEntry): string {
  const repoKey = normalizeGithubRepoKey(entry.url)
  if (repoKey) return `gh:${repoKey}`
  if (entry.packageName) return `npm:${extractPluginPackageBase(entry.packageName)}`
  return `id:${entry.id.toLowerCase()}`
}

export function dedupeAndMergePluginEntries(entries: PluginCatalogEntry[]): PluginCatalogEntry[] {
  const map = new Map<string, PluginCatalogEntry>()

  for (const entry of entries) {
    const key = getPluginMergeKey(entry)
    const existing = map.get(key)
    if (!existing) {
      const forcedReusable = isReusableOnlyUrl(entry.url)
      map.set(key, {
        ...entry,
        compatibility: forcedReusable ? "reusable-only" : entry.compatibility,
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

    const existingGeneric = !existing.description || existing.description.startsWith("Community OpenCode plugin") || existing.description.startsWith("npm plugin package")
    const entryGeneric = !entry.description || entry.description.startsWith("Community OpenCode plugin") || entry.description.startsWith("npm plugin package")
    const bestDescription =
      !entryGeneric && (existingGeneric || entry.description.length > existing.description.length)
        ? entry.description
        : existing.description

    const bestStars = Math.max(existing.stars || 0, entry.stars || 0) || undefined
    const mergedEnv = Array.from(new Set([...(existing.envHints || []), ...(entry.envHints || [])]))
    const isReusable =
      isReusableOnlyUrl(existing.url) ||
      isReusableOnlyUrl(entry.url) ||
      ((existing.compatibility === "reusable-only" || entry.compatibility === "reusable-only") &&
        !(existing.verified || entry.verified))

    map.set(key, {
      ...existing,
      name: existing.name.length >= entry.name.length || existing.verified ? existing.name : entry.name,
      description: bestDescription,
      sources: mergedSources,
      packageName: existing.packageName || entry.packageName,
      version: existing.version || entry.version,
      installSpec: existing.installSpec || entry.installSpec || existing.packageName || entry.packageName,
      compatibility: isReusable ? "reusable-only" : "native",
      compatNote: isReusable ? existing.compatNote || entry.compatNote : undefined,
      category: existing.category || entry.category,
      stars: bestStars,
      verified: Boolean(existing.verified || entry.verified),
      updatedAt:
        existing.updatedAt && entry.updatedAt
          ? existing.updatedAt > entry.updatedAt
            ? existing.updatedAt
            : entry.updatedAt
          : existing.updatedAt || entry.updatedAt,
      ...(mergedEnv.length > 0 ? { envHints: mergedEnv } : {}),
    })
  }

  return Array.from(map.values())
}

async function fetchAwesomeOpencodeIndex(
  forceRefresh = false,
): Promise<{ items: PluginCatalogEntry[]; live: boolean }> {
  const cacheKey = "awesome_opencode_plugins"
  if (!forceRefresh) {
    const cached = readCatalogCache<PluginCatalogEntry[]>(CACHE_NS, cacheKey, AWESOME_CACHE_TTL_MS)
    if (cached) return { items: cached, live: true }
  }
  for (const branch of ["main", "master"]) {
    try {
      const url = `https://raw.githubusercontent.com/awesome-opencode/awesome-opencode/${branch}/README.md`
      const res = await fetchWithTimeout(url, { headers: { "User-Agent": "FREE-CODE-Android-App" } }, 7000)
      if (!res.ok) continue
      const md = await res.text()
      const items = parseAwesomeOpencodeMarkdown(md)
      if (items.length > 0) {
        writeCatalogCache(CACHE_NS, cacheKey, items)
        return { items, live: true }
      }
    } catch {
      // Try next branch
    }
  }
  return { items: [], live: false }
}

export const GITHUB_PLUGIN_TOPICS = [
  "topic:opencode-plugin",
  "topic:opencode-plugins",
] as const

export const NPM_PLUGIN_QUERIES = [
  "opencode-plugin",
  "@opencode-ai/",
  "opencode-",
] as const

async function fetchGithubPluginsSearch(
  query: string,
  forceRefresh = false,
  page = 1,
  sincePushed?: string,
): Promise<{ items: PluginCatalogEntry[]; live: boolean; nextGithubPage?: number }> {
  const qNorm = query.trim().toLowerCase()
  const safePage = Math.min(10, Math.max(1, Math.floor(page || 1)))
  const perPage = 100
  const pushedFilter = sincePushed && /^\d{4}-\d{2}-\d{2}$/.test(sincePushed) ? ` pushed:>${sincePushed}` : ""
  const cacheKey = `gh_plugins_${qNorm || "multitopic"}_p${safePage}${pushedFilter ? `_${sincePushed}` : ""}`
  if (!forceRefresh) {
    const cached = readCatalogCache<PluginCatalogEntry[]>(CACHE_NS, cacheKey, CATALOG_CACHE_TTL_MS)
    if (cached) {
      return {
        items: cached,
        live: true,
        nextGithubPage: cached.length >= perPage && safePage < 10 ? safePage + 1 : undefined,
      }
    }
  }
  const queries = qNorm
    ? [`${query.trim()} opencode plugin in:name,description,topics${pushedFilter}`]
    : GITHUB_PLUGIN_TOPICS.map((t) => `${t}${pushedFilter}`)
  let anyOk = false
  let anyFullPage = false
  const collected: PluginCatalogEntry[] = []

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
          }>
        }
        const rows = data.items || []
        if (rows.length >= perPage) anyFullPage = true
        for (const repo of rows) {
          const slug = repo.full_name?.trim() || ""
          if (!slug || !isSafeGithubSlug(slug)) continue
          const repoKey = slug.toLowerCase()
          const reusable = REUSABLE_ONLY_REPOS.has(repoKey)
          collected.push({
            id: `plugin-gh-${sanitizePluginId(slug)}`,
            name: repo.name || slug,
            description: (repo.description || `OpenCode plugin repository ${slug}`).trim().slice(0, 280),
            source: slug,
            sources: ["GitHub"],
            url: repo.html_url || `https://github.com/${slug}`,
            compatibility: reusable ? "reusable-only" : "native",
            ...(reusable ? { compatNote: "Wrapper format differs; reuse skills/MCPs only." } : {}),
            category: "Plugin",
            stars: typeof repo.stargazers_count === "number" ? repo.stargazers_count : undefined,
            updatedAt: repo.updated_at,
          })
        }
      } catch {
        // Ignore single topic failure when other topics succeed
      }
    }),
  )
  if (!anyOk) return { items: [], live: false }
  const merged = dedupeAndMergePluginEntries(collected)
  writeCatalogCache(CACHE_NS, cacheKey, merged)
  return {
    items: merged,
    live: true,
    nextGithubPage: anyFullPage && safePage < 10 ? safePage + 1 : undefined,
  }
}

async function fetchNpmPluginsSearch(
  query: string,
  forceRefresh = false,
): Promise<{ items: PluginCatalogEntry[]; live: boolean }> {
  const qNorm = query.trim().toLowerCase()
  const cacheKey = `npm_plugins_${qNorm || "expanded"}`
  if (!forceRefresh) {
    const cached = readCatalogCache<PluginCatalogEntry[]>(CACHE_NS, cacheKey, CATALOG_CACHE_TTL_MS)
    if (cached) return { items: cached, live: true }
  }
  const texts = qNorm ? [`${query.trim()} opencode plugin`] : [...NPM_PLUGIN_QUERIES]
  let anyOk = false
  const collected: PluginCatalogEntry[] = []

  await Promise.all(
    texts.map(async (text) => {
      try {
        const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(text)}&size=50`
        const res = await fetchWithTimeout(url, { headers: { "User-Agent": "FREE-CODE-Android-App" } }, 6000)
        if (!res.ok) return
        anyOk = true
        const data = (await res.json()) as {
          objects?: Array<{
            package?: {
              name?: string
              version?: string
              description?: string
              date?: string
              links?: { repository?: string; npm?: string; homepage?: string }
              keywords?: string[]
            }
          }>
        }
        for (const obj of data.objects || []) {
          const pkg = obj.package
          if (!pkg?.name || !isValidPluginSpec(pkg.name)) continue
          const pkgName = pkg.name.trim()
          const desc = (pkg.description || "").trim()
          const kw = (pkg.keywords || []).join(" ").toLowerCase()
          if (!/opencode/i.test(`${pkgName} ${desc} ${kw}`)) continue
          const repoUrl =
            pkg.links?.repository?.replace(/^git\+/, "").replace(/\.git$/, "") ||
            pkg.links?.homepage ||
            pkg.links?.npm ||
            `https://www.npmjs.com/package/${pkgName}`
          const isOfficial = /^@opencode-ai\//i.test(pkgName) || pkgName.startsWith("@anomalyco/")
          collected.push({
            id: `plugin-npm-${sanitizePluginId(pkgName)}`,
            name: pkgName,
            description: desc.slice(0, 280) || `npm plugin package ${pkgName}`,
            source: "npm",
            sources: ["npm"],
            url: repoUrl,
            packageName: pkgName,
            version: pkg.version,
            installSpec: pkgName,
            compatibility: "native",
            category: "npm",
            verified: isOfficial || undefined,
            updatedAt: pkg.date,
          })
        }
      } catch {
        // Ignore single query failure when others succeed
      }
    }),
  )
  if (!anyOk) return { items: [], live: false }
  const merged = dedupeAndMergePluginEntries(collected)
  writeCatalogCache(CACHE_NS, cacheKey, merged)
  return { items: merged, live: true }
}

export function listInstalledPluginSpecs(data: Record<string, unknown>): string[] {
  const rawList = Array.isArray(data.plugins) ? data.plugins : []
  const out: string[] = []
  for (const item of rawList) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim())
    } else if (typeof item === "object" && item !== null) {
      const pkg = (item as { package?: unknown }).package
      if (typeof pkg === "string" && pkg.trim()) out.push(pkg.trim())
    }
  }
  return Array.from(new Set(out))
}

function pluginIndexKey(item: Record<string, unknown>): string {
  const url = typeof item.url === "string" ? item.url : ""
  const repoKey = normalizeGithubRepoKey(url)
  if (repoKey) return `gh:${repoKey}`
  if (typeof item.packageName === "string" && item.packageName) {
    return `npm:${extractPluginPackageBase(item.packageName)}`
  }
  return `id:${String(item.id || "").toLowerCase()}`
}

let pluginsIndexerRegistered = false
export function initPluginsLibraryIndexer(): void {
  if (pluginsIndexerRegistered) return
  pluginsIndexerRegistered = true
  registerLibrarySyncRunner("plugins", async ({ mode, lastPushedCursor }) => {
    const [awesomeRes, ghRes, npmRes] = await Promise.all([
      fetchAwesomeOpencodeIndex(mode === "full"),
      fetchGithubPluginsSearch("", mode === "full", 1, mode === "incremental" ? lastPushedCursor : undefined),
      fetchNpmPluginsSearch("", mode === "full"),
    ])
    const merged = dedupeAndMergePluginEntries([
      ...OFFICIAL_PLUGIN_SEEDS,
      ...awesomeRes.items,
      ...ghRes.items,
      ...npmRes.items,
      ...REUSABLE_ONLY_SEEDS,
    ])
    if (merged.length === 0) {
      return { error: "All Plugins upstream sources unavailable or rate-limited.", rateLimited: true }
    }
    return {
      items: merged as unknown as Array<Record<string, unknown>>,
      lastPushedCursor: new Date().toISOString().slice(0, 10),
      getKey: pluginIndexKey,
    }
  })
}

export async function queryPluginsCatalog(opts: {
  q?: string
  filter?: string
  limit?: number
  cursor?: string
  githubPage?: number
  forceRefresh?: boolean
  installedSpecs?: string[]
} = {}): Promise<PluginCatalogResponse> {
  const q = String(opts.q || "").trim()
  const qLower = q.toLowerCase()
  const filter: PluginFilter =
    opts.filter === "native" ||
    opts.filter === "official" ||
    opts.filter === "reusable" ||
    opts.filter === "installed"
      ? opts.filter
      : "all"
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 100)
  const offset = Math.max(Number(opts.cursor) || 0, 0)
  const githubPage = Math.max(1, Math.min(10, Math.floor(opts.githubPage || 1)))
  const forceRefresh = Boolean(opts.forceRefresh)
  const installedSpecs = opts.installedSpecs || []

  initPluginsLibraryIndexer()
  const localIndexed = searchLocalIndex<PluginCatalogEntry & Record<string, unknown>>("plugins", q).items
  scheduleBackgroundSync("plugins")

  const [awesomeRes, ghRes, npmRes] = await Promise.all([
    fetchAwesomeOpencodeIndex(forceRefresh),
    fetchGithubPluginsSearch(q, forceRefresh, githubPage),
    fetchNpmPluginsSearch(q, forceRefresh),
  ])

  const liveCombined = dedupeAndMergePluginEntries([
    ...OFFICIAL_PLUGIN_SEEDS,
    ...awesomeRes.items,
    ...ghRes.items,
    ...npmRes.items,
    ...REUSABLE_ONLY_SEEDS,
  ])
  if (liveCombined.length > 0) {
    try {
      upsertIndexItems(
        "plugins",
        liveCombined as unknown as Array<Record<string, unknown>>,
        { mode: "incremental", getKey: pluginIndexKey, emit: false },
      )
    } catch {
      // Never break live catalog response if disk cache fails
    }
  }

  const combined = dedupeAndMergePluginEntries([
    ...liveCombined,
    ...localIndexed,
  ])

  const installedBases = new Set(installedSpecs.map((s) => extractPluginPackageBase(s)))
  const isEntryInstalled = (item: PluginCatalogEntry): boolean => {
    if (item.packageName && installedBases.has(extractPluginPackageBase(item.packageName))) return true
    if (item.installSpec && installedBases.has(extractPluginPackageBase(item.installSpec))) return true
    const repoKey = normalizeGithubRepoKey(item.url)
    if (repoKey && installedSpecs.some((s) => s.toLowerCase().includes(repoKey))) return true
    return false
  }

  let filtered = combined
  if (qLower) {
    const tokens = qLower.split(/\s+/).filter(Boolean)
    filtered = filtered.filter((item) => {
      const hay = `${item.name} ${item.description} ${item.packageName || ""} ${item.source} ${item.category || ""}`.toLowerCase()
      return tokens.every((tok) => hay.includes(tok))
    })
  }

  if (filter === "native") {
    filtered = filtered.filter((item) => item.compatibility === "native")
  } else if (filter === "official") {
    filtered = filtered.filter((item) => Boolean(item.verified))
  } else if (filter === "reusable") {
    filtered = filtered.filter((item) => item.compatibility === "reusable-only")
  } else if (filter === "installed") {
    filtered = filtered.filter(isEntryInstalled)
  }

  filtered.sort((a, b) => {
    if (a.compatibility !== b.compatibility) return a.compatibility === "native" ? -1 : 1
    if (Boolean(b.verified) !== Boolean(a.verified)) return Number(Boolean(b.verified)) - Number(Boolean(a.verified))
    const starDiff = (b.stars || 0) - (a.stars || 0)
    if (starDiff !== 0) return starDiff
    if (Boolean(b.packageName) !== Boolean(a.packageName)) return Number(Boolean(b.packageName)) - Number(Boolean(a.packageName))
    return a.name.localeCompare(b.name)
  })

  const page = filtered.slice(offset, offset + limit)
  const nextOffset = offset + page.length
  const nextCursor = nextOffset < filtered.length ? String(nextOffset) : undefined

  return {
    items: page,
    directories: PLUGIN_DIRECTORIES,
    awesomeLive: awesomeRes.live,
    githubLive: ghRes.live,
    npmLive: npmRes.live,
    reusableLive: true,
    installedSpecs,
    totalItems: filtered.length,
    sourceCounts: {
      awesome: awesomeRes.items.length,
      github: ghRes.items.length,
      npm: npmRes.items.length,
      reusable: REUSABLE_ONLY_SEEDS.length,
    },
    ...(nextCursor ? { nextCursor } : {}),
  }
}

const PLUGIN_SECURITY_WARNING =
  "Third-party plugins execute JavaScript/TypeScript hooks inside the FREE-CODE runtime process with full access to your session and workspace. Review package.json, peerDependencies, and README carefully before installing."

export async function inspectPluginUpstream(
  rawUrl: string,
  packageNameArg?: string,
): Promise<PluginInspectResult> {
  const url = String(rawUrl || "").trim()
  const reusable = isReusableOnlyUrl(url)
  const repoKey = normalizeGithubRepoKey(url)
  let pkgName = packageNameArg && isValidPluginSpec(packageNameArg) ? packageNameArg.trim() : undefined
  let version: string | undefined
  let packageJson: PluginInspectResult["packageJson"]
  let readmePreview = ""

  // 1. Inspect real package.json from npm registry if packageName is known
  if (pkgName && !pkgName.startsWith("http") && !pkgName.startsWith("github:")) {
    const basePkg = extractPluginPackageBase(pkgName)
    try {
      const res = await fetchWithTimeout(
        `https://registry.npmjs.org/${encodeURIComponent(basePkg)}/latest`,
        { headers: { "User-Agent": "FREE-CODE-Android-App" } },
        5500,
      )
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>
        version = typeof data.version === "string" ? data.version : undefined
        packageJson = {
          name: typeof data.name === "string" ? data.name : undefined,
          version,
          description: typeof data.description === "string" ? data.description : undefined,
          main: typeof data.main === "string" ? data.main : undefined,
          exports: data.exports,
          peerDependencies:
            data.peerDependencies && typeof data.peerDependencies === "object"
              ? (data.peerDependencies as Record<string, string>)
              : undefined,
          dependencies:
            data.dependencies && typeof data.dependencies === "object"
              ? (data.dependencies as Record<string, string>)
              : undefined,
          keywords: Array.isArray(data.keywords) ? (data.keywords as string[]) : undefined,
          license: typeof data.license === "string" ? data.license : undefined,
        }
      }
    } catch {
      // Fallback to GitHub raw below
    }
  }

  // 2. Fallback / supplement from raw GitHub package.json & README.md
  if (repoKey) {
    for (const branch of ["main", "master"]) {
      if (!packageJson) {
        try {
          const pjRes = await fetchWithTimeout(
            `https://raw.githubusercontent.com/${repoKey}/${branch}/package.json`,
            { headers: { "User-Agent": "FREE-CODE-Android-App" } },
            5000,
          )
          if (pjRes.ok) {
            const data = (await pjRes.json()) as Record<string, unknown>
            if (!pkgName && typeof data.name === "string" && isValidPluginSpec(data.name)) {
              pkgName = data.name
            }
            version = typeof data.version === "string" ? data.version : version
            packageJson = {
              name: typeof data.name === "string" ? data.name : undefined,
              version,
              description: typeof data.description === "string" ? data.description : undefined,
              main: typeof data.main === "string" ? data.main : undefined,
              exports: data.exports,
              peerDependencies:
                data.peerDependencies && typeof data.peerDependencies === "object"
                  ? (data.peerDependencies as Record<string, string>)
                  : undefined,
              dependencies:
                data.dependencies && typeof data.dependencies === "object"
                  ? (data.dependencies as Record<string, string>)
                  : undefined,
              keywords: Array.isArray(data.keywords) ? (data.keywords as string[]) : undefined,
              license: typeof data.license === "string" ? data.license : undefined,
            }
          }
        } catch {
          // Try next branch
        }
      }
      if (!readmePreview) {
        try {
          const rmRes = await fetchWithTimeout(
            `https://raw.githubusercontent.com/${repoKey}/${branch}/README.md`,
            { headers: { "User-Agent": "FREE-CODE-Android-App" } },
            5500,
          )
          if (rmRes.ok) {
            const text = await rmRes.text()
            if (text.trim()) readmePreview = text.slice(0, 2400)
          }
        } catch {
          // Try next branch
        }
      }
      if (packageJson && readmePreview) break
    }
  }

  const envHints = extractEnvHints(`${readmePreview}\n${JSON.stringify(packageJson || {})}`)

  return {
    url,
    ...(pkgName ? { packageName: pkgName } : {}),
    ...(version ? { version } : {}),
    compatibility: reusable ? "reusable-only" : "native",
    ...(reusable
      ? {
          compatNote:
            "This repository uses Claude/Copilot plugin wrappers that do not load directly in OpenCode. Reuse individual skills or MCP servers instead.",
        }
      : {}),
    ...(packageJson ? { packageJson } : {}),
    readmePreview,
    envHints,
    ...(pkgName && !reusable ? { installSpec: pkgName } : {}),
    warning: reusable
      ? "Reusable-Only Index: Do not install as a native OpenCode plugin wrapper. Open the repository to reuse compatible SKILL.md or MCP entries."
      : PLUGIN_SECURITY_WARNING,
  }
}

export function installPluginEntry(
  rawSpec: string,
  readConfig: () => { path: string; data: Record<string, unknown> },
  writeConfig: (path: string, data: Record<string, unknown>) => void,
): {
  ok: boolean
  package?: string
  alreadyInstalled?: boolean
  restartRequired?: boolean
  status?: number
  error?: string
} {
  const cleanSpec = String(rawSpec || "").trim()
  if (!isValidPluginSpec(cleanSpec)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid plugin package spec (only valid npm package names or GitHub specs allowed)",
    }
  }
  if (isReusableOnlyUrl(cleanSpec)) {
    return {
      ok: false,
      status: 400,
      error: "Reusable-only plugin index cannot be installed directly into opencode.json",
    }
  }
  const { path: cfgPath, data } = readConfig()
  const existingList = Array.isArray(data.plugins) ? [...(data.plugins as unknown[])] : []
  const targetBase = extractPluginPackageBase(cleanSpec)
  const already = existingList.some((entry) => {
    const val =
      typeof entry === "string"
        ? entry
        : typeof entry === "object" && entry !== null && typeof (entry as { package?: unknown }).package === "string"
          ? String((entry as { package: string }).package)
          : ""
    return val.trim() === cleanSpec || (val && extractPluginPackageBase(val) === targetBase)
  })
  if (!already) {
    existingList.push(cleanSpec)
    writeConfig(cfgPath, { ...data, plugins: existingList })
  }
  return {
    ok: true,
    package: cleanSpec,
    alreadyInstalled: already,
    restartRequired: true,
  }
}

export function uninstallPluginEntry(
  rawSpec: string,
  readConfig: () => { path: string; data: Record<string, unknown> },
  writeConfig: (path: string, data: Record<string, unknown>) => void,
): {
  ok: boolean
  removed?: string
  restartRequired?: boolean
  status?: number
  error?: string
} {
  const cleanSpec = String(rawSpec || "").trim()
  if (!cleanSpec) {
    return { ok: false, status: 400, error: "Plugin package spec required" }
  }
  const { path: cfgPath, data } = readConfig()
  const existingList = Array.isArray(data.plugins) ? [...(data.plugins as unknown[])] : []
  const targetBase = extractPluginPackageBase(cleanSpec)
  const nextList = existingList.filter((entry) => {
    const val =
      typeof entry === "string"
        ? entry.trim()
        : typeof entry === "object" && entry !== null && typeof (entry as { package?: unknown }).package === "string"
          ? String((entry as { package: string }).package).trim()
          : ""
    if (!val) return true
    return val !== cleanSpec && extractPluginPackageBase(val) !== targetBase
  })
  if (nextList.length === existingList.length) {
    return { ok: false, status: 404, error: `Plugin "${cleanSpec}" is not installed` }
  }
  writeConfig(cfgPath, { ...data, plugins: nextList })
  return {
    ok: true,
    removed: cleanSpec,
    restartRequired: true,
  }
}
