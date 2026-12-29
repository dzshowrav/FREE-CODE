import {
  AWESOME_CACHE_TTL_MS,
  CATALOG_CACHE_TTL_MS,
  buildGithubHeaders,
  extractEnvHints,
  fetchWithTimeout,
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

export { normalizeGithubRepoKey }

export type MarketplaceKind = "mcp" | "skill" | "plugin"
export type MarketplaceCompat = "native" | "reusable-only" | "directory-only"
export type McpTransportKind = "remote" | "local" | "docker" | "unknown"
export type McpRuntimeKind = "http" | "sse" | "node" | "python" | "docker" | "go" | "rust" | "binary" | "unknown"
export type MarketplaceFilter = "all" | "remote" | "local" | "android" | "official"

export interface MarketplaceEntry {
  id: string
  name: string
  description: string
  kind: MarketplaceKind
  source: string
  url: string
  compatibility: MarketplaceCompat
  compatNote?: string
  installCommand?: string
  mcpConfig?: Record<string, unknown>
  verified?: boolean
  envHints?: string[]
  isDirectory?: boolean
  transport?: McpTransportKind
  runtime?: McpRuntimeKind
  runtimes?: McpRuntimeKind[]
  supportsDocker?: boolean
  androidReady?: boolean
  category?: string
  stars?: number
  language?: string
  updatedAt?: string
  packageName?: string
  sources?: string[]
  requiresAuth?: boolean
}

export interface DirectorySource {
  id: string
  name: string
  kind: MarketplaceKind
  url: string
  notes: string
  compatibility: MarketplaceCompat
}

export const CURATED_DIRECTORIES: DirectorySource[] = [
  // MCP directories
  { id: "dir-mcp-official", name: "Official MCP Registry", kind: "mcp", url: "https://registry.modelcontextprotocol.io", notes: "Primary live API source", compatibility: "native" },
  { id: "dir-mcp-glama", name: "Glama MCP Servers", kind: "mcp", url: "https://glama.ai/mcp/servers", notes: "Large directory with quality grades", compatibility: "native" },
  { id: "dir-mcp-pulsemcp", name: "PulseMCP", kind: "mcp", url: "https://www.pulsemcp.com/servers", notes: "Curated server directory", compatibility: "native" },
  { id: "dir-mcp-so", name: "mcp.so", kind: "mcp", url: "https://mcp.so", notes: "Community MCP listings", compatibility: "native" },
  { id: "dir-mcpservers-org", name: "mcpservers.org", kind: "mcp", url: "https://mcpservers.org", notes: "Tighter curated list", compatibility: "native" },
  { id: "dir-awesome-mcp", name: "awesome-mcp-servers", kind: "mcp", url: "https://github.com/punkpeye/awesome-mcp-servers", notes: "GitHub community index", compatibility: "native" },
  { id: "dir-mcp-ref", name: "MCP Reference Servers", kind: "mcp", url: "https://github.com/modelcontextprotocol/servers", notes: "Official reference examples", compatibility: "native" },
  { id: "dir-smithery", name: "Smithery", kind: "mcp", url: "https://smithery.ai", notes: "Directory only — hosted proxy and API ended Oct 31, 2026", compatibility: "directory-only" },
  // Skills directories
  { id: "dir-skills-anthropic", name: "anthropics/skills", kind: "skill", url: "https://github.com/anthropics/skills", notes: "Official SKILL.md repository", compatibility: "native" },
  { id: "dir-skills-openai", name: "openai/skills", kind: "skill", url: "https://github.com/openai/skills", notes: "Codex skills repository", compatibility: "native" },
  { id: "dir-skills-vercel", name: "vercel-labs/agent-skills", kind: "skill", url: "https://github.com/vercel-labs/agent-skills", notes: "React, Next.js & web design skills", compatibility: "native" },
  { id: "dir-skills-sh", name: "skills.sh", kind: "skill", url: "https://skills.sh", notes: "Directory ranked by installs", compatibility: "native" },
  { id: "dir-skillsmp", name: "SkillsMP", kind: "skill", url: "https://skillsmp.com", notes: "Independent skill search index", compatibility: "native" },
  { id: "dir-skills-voltagent", name: "VoltAgent/awesome-agent-skills", kind: "skill", url: "https://github.com/VoltAgent/awesome-agent-skills", notes: "Developer team skills index", compatibility: "native" },
  { id: "dir-skills-superpowers", name: "obra/superpowers", kind: "skill", url: "https://github.com/obra/superpowers", notes: "Coding workflow skills", compatibility: "native" },
  // Plugins directories
  { id: "dir-plugins-ecosystem", name: "OpenCode Ecosystem Plugins", kind: "plugin", url: "https://opencode.ai/docs/ecosystem#plugins", notes: "Native ecosystem plugin docs", compatibility: "native" },
  { id: "dir-plugins-awesome", name: "awesome-opencode", kind: "plugin", url: "https://github.com/awesome-opencode/awesome-opencode", notes: "Community plugin index", compatibility: "native" },
  { id: "dir-plugins-cafe", name: "opencode.cafe", kind: "plugin", url: "https://opencode.cafe", notes: "Community search directory", compatibility: "native" },
  { id: "dir-plugins-claude-mkt", name: "Claude Marketplace", kind: "plugin", url: "https://claude.com/marketplace/plugins", notes: "Skills & MCPs reusable; full plugin format differs", compatibility: "reusable-only" },
  { id: "dir-plugins-claude-off", name: "claude-plugins-official", kind: "plugin", url: "https://github.com/anthropics/claude-plugins-official", notes: "Skills & MCPs reusable; plugin wrapper incompatible", compatibility: "reusable-only" },
  { id: "dir-plugins-claude-com", name: "claude-plugins-community", kind: "plugin", url: "https://github.com/anthropics/claude-plugins-community", notes: "Skills & MCPs reusable; plugin wrapper incompatible", compatibility: "reusable-only" },
  { id: "dir-plugins-copilot", name: "awesome-copilot", kind: "plugin", url: "https://github.com/github/awesome-copilot", notes: "Reuse prompts/MCPs only", compatibility: "reusable-only" },
]

const SEED_ENTRIES: MarketplaceEntry[] = [
  {
    id: "mcp-sequential-thinking",
    name: "Sequential Thinking",
    description: "Structured step-by-step reasoning MCP reference server (stdio).",
    kind: "mcp",
    source: "modelcontextprotocol/servers",
    url: "https://github.com/modelcontextprotocol/servers",
    compatibility: "native",
    verified: true,
    installCommand: "npx -y @modelcontextprotocol/server-sequential-thinking",
    mcpConfig: {
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-sequential-thinking"],
      enabled: true,
    },
  },
  {
    id: "mcp-memory",
    name: "Memory Knowledge Graph",
    description: "Persistent local knowledge-graph memory MCP server.",
    kind: "mcp",
    source: "modelcontextprotocol/servers",
    url: "https://github.com/modelcontextprotocol/servers",
    compatibility: "native",
    verified: true,
    installCommand: "npx -y @modelcontextprotocol/server-memory",
    mcpConfig: {
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-memory"],
      enabled: true,
    },
  },
  {
    id: "mcp-filesystem",
    name: "Filesystem (Workspace)",
    description: "Sandboxed local filesystem access MCP server.",
    kind: "mcp",
    source: "modelcontextprotocol/servers",
    url: "https://github.com/modelcontextprotocol/servers",
    compatibility: "native",
    verified: true,
    installCommand: "npx -y @modelcontextprotocol/server-filesystem .",
    mcpConfig: {
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "."],
      enabled: true,
    },
  },
  {
    id: "mcp-nararouter",
    name: "NaraRouter MCP",
    description: "Remote NaraRouter MCP connector (uses {env:NARAROUTER_API_KEY}).",
    kind: "mcp",
    source: "router.bynara.id",
    url: "https://router.bynara.id/mcp",
    compatibility: "native",
    verified: true,
    envHints: ["NARAROUTER_API_KEY"],
    mcpConfig: {
      type: "remote",
      url: "https://router.bynara.id/mcp",
      headers: { Authorization: "Bearer {env:NARAROUTER_API_KEY}" },
      enabled: true,
    },
  },
  {
    id: "skill-anthropic-official",
    name: "Anthropic Official Skills",
    description: "Official SKILL.md collection for documents, frontend, and workflows.",
    kind: "skill",
    source: "anthropics/skills",
    url: "https://github.com/anthropics/skills",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add anthropics/skills",
  },
  {
    id: "skill-vercel-agent",
    name: "Vercel React & Web Skills",
    description: "React, Next.js, and modern web design agent skills.",
    kind: "skill",
    source: "vercel-labs/agent-skills",
    url: "https://github.com/vercel-labs/agent-skills",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add vercel-labs/agent-skills",
  },
  {
    id: "skill-openai-codex",
    name: "OpenAI Codex Skills",
    description: "Reusable coding & repository workflow skills.",
    kind: "skill",
    source: "openai/skills",
    url: "https://github.com/openai/skills",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add openai/skills",
  },
  {
    id: "skill-superpowers",
    name: "obra/superpowers",
    description: "Battle-tested TDD, planning, and debugging coding workflow skills.",
    kind: "skill",
    source: "obra/superpowers",
    url: "https://github.com/obra/superpowers",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add obra/superpowers",
  },
  {
    id: "plugin-awesome-opencode",
    name: "awesome-opencode Index",
    description: "Community plugins built natively for the runtime ecosystem.",
    kind: "plugin",
    source: "awesome-opencode/awesome-opencode",
    url: "https://github.com/awesome-opencode/awesome-opencode",
    compatibility: "native",
    verified: true,
  },
  {
    id: "plugin-claude-official",
    name: "Claude Plugins (Official)",
    description: "Inspect and reuse individual SKILL.md or MCP servers.",
    kind: "plugin",
    source: "anthropics/claude-plugins-official",
    url: "https://github.com/anthropics/claude-plugins-official",
    compatibility: "reusable-only",
    compatNote: "Claude plugin wrappers do not install directly; reuse their skills/MCPs separately.",
  },
  {
    id: "plugin-awesome-copilot",
    name: "awesome-copilot",
    description: "Prompt recipes and reusable MCP/skill references from GitHub.",
    kind: "plugin",
    source: "github/awesome-copilot",
    url: "https://github.com/github/awesome-copilot",
    compatibility: "reusable-only",
    compatNote: "Copilot plugin wrappers do not load directly; reuse individual skills/MCPs.",
  },
]

const CACHE_TTL_MS = CATALOG_CACHE_TTL_MS

function readCache(
  key: string,
  ttlMs = CACHE_TTL_MS,
): { items: MarketplaceEntry[]; total?: number; nextCursor?: string } | null {
  return readCatalogCache<{ items: MarketplaceEntry[]; total?: number; nextCursor?: string }>(
    "marketplace",
    key,
    ttlMs,
  )
}

function writeCache(key: string, items: MarketplaceEntry[], total?: number, nextCursor?: string) {
  writeCatalogCache("marketplace", key, { items, total, nextCursor })
}

function classifyRegistryEntry(
  remoteUrl?: string,
  remoteType?: string,
  pkg?: { identifier?: string; registryType?: string; environmentVariables?: Array<{ name?: string }> },
): {
  transport: McpTransportKind
  runtime: McpRuntimeKind
  androidReady: boolean
  installCommand?: string
  mcpConfig?: Record<string, unknown>
  packageName?: string
} {
  if (remoteUrl) {
    const rt: McpRuntimeKind = remoteType?.toLowerCase().includes("sse") ? "sse" : "http"
    return {
      transport: "remote",
      runtime: rt,
      androidReady: true,
      mcpConfig: { type: "remote", url: remoteUrl, enabled: true },
    }
  }
  const id = pkg?.identifier?.trim()
  const regType = (pkg?.registryType || "").toLowerCase()
  if (id && (regType === "npm" || (!regType && !id.includes("docker")))) {
    return {
      transport: "local",
      runtime: "node",
      androidReady: true,
      packageName: id,
      installCommand: `npx -y ${id}`,
      mcpConfig: { type: "local", command: ["npx", "-y", id], enabled: true },
    }
  }
  if (id && (regType === "pypi" || regType === "uv" || regType === "python")) {
    return {
      transport: "local",
      runtime: "python",
      androidReady: true,
      packageName: id,
      installCommand: `uvx ${id}`,
      mcpConfig: { type: "local", command: ["uvx", id], enabled: true },
    }
  }
  if (id && (regType === "oci" || regType === "docker")) {
    return {
      transport: "docker",
      runtime: "docker",
      androidReady: false,
      packageName: id,
      installCommand: `docker run -i --rm ${id}`,
      mcpConfig: { type: "local", command: ["docker", "run", "-i", "--rm", id], enabled: true },
    }
  }
  return {
    transport: "unknown",
    runtime: "unknown",
    androidReady: false,
    packageName: id || undefined,
  }
}

export async function fetchOfficialMcpRegistry(
  query: string,
  limit = 100,
  cursor?: string,
  forceRefresh = false,
): Promise<{ items: MarketplaceEntry[]; total?: number; nextCursor?: string; live: boolean }> {
  const cleanQ = query.trim()
  const safeLimit = Math.min(100, Math.max(10, limit))
  const cacheKey = `mcp_reg_${cleanQ.toLowerCase()}_${safeLimit}_${cursor || "p0"}`
  if (!forceRefresh) {
    const cached = readCache(cacheKey)
    if (cached) return { ...cached, live: true }
  }

  try {
    const params = new URLSearchParams({
      limit: String(safeLimit),
      version: "latest",
    })
    if (cleanQ) params.set("search", cleanQ)
    if (cursor) params.set("cursor", cursor)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 6000)
    const res = await fetch(`https://registry.modelcontextprotocol.io/v0/servers?${params.toString()}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    })
    clearTimeout(timer)
    if (!res.ok) return { items: [], live: false }
    const json = (await res.json()) as {
      servers?: Array<{
        server?: {
          name?: string
          description?: string
          repository?: { url?: string }
          remotes?: Array<{ url?: string; type?: string; transportType?: string }>
          packages?: Array<{ identifier?: string; registryType?: string; environmentVariables?: Array<{ name?: string }> }>
        }
        name?: string
        description?: string
        repository?: { url?: string }
      }>
      metadata?: { totalCount?: number; nextCursor?: string }
    }
    const rawList = Array.isArray(json.servers) ? json.servers : []
    const items: MarketplaceEntry[] = []
    for (const row of rawList) {
      const s = row.server ?? row
      const name = typeof s.name === "string" ? s.name.trim() : ""
      if (!name) continue
      const desc = typeof s.description === "string" ? s.description.trim() : "MCP server from Official Registry"
      const repoUrl = s.repository?.url || `https://registry.modelcontextprotocol.io`
      const remoteObj = "remotes" in s && Array.isArray(s.remotes) ? s.remotes[0] : undefined
      const remoteUrl = remoteObj?.url
      const remoteType = remoteObj?.type || remoteObj?.transportType
      const pkgs = "packages" in s && Array.isArray(s.packages) ? s.packages : []
      const pkg = pkgs[0]
      const envSet = new Set<string>()
      const runtimeSet = new Set<McpRuntimeKind>()
      let supportsDocker = false
      for (const p of pkgs) {
        if (Array.isArray(p?.environmentVariables)) {
          for (const e of p.environmentVariables) {
            if (e?.name) envSet.add(e.name)
          }
        }
        const rt = (p?.registryType || "").toLowerCase()
        if (rt === "npm") runtimeSet.add("node")
        else if (rt === "pypi" || rt === "uv" || rt === "python") runtimeSet.add("python")
        else if (rt === "oci" || rt === "docker") {
          runtimeSet.add("docker")
          supportsDocker = true
        }
      }
      const envHints = Array.from(envSet)
      const meta = classifyRegistryEntry(remoteUrl, remoteType, pkg)
      if (meta.runtime !== "unknown") runtimeSet.add(meta.runtime)
      if (meta.transport === "docker") supportsDocker = true
      const runtimes = Array.from(runtimeSet)
      items.push({
        id: `reg-${name.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
        name,
        description: desc,
        kind: "mcp",
        source: "Official MCP Registry",
        sources: ["Official Registry"],
        url: remoteUrl || repoUrl,
        compatibility: meta.androidReady ? "native" : "reusable-only",
        compatNote: meta.transport === "docker" ? "Uses Docker container (not supported directly on Android without remote host)." : undefined,
        verified: true,
        installCommand: meta.installCommand,
        mcpConfig: meta.mcpConfig,
        envHints,
        requiresAuth: envHints.length > 0,
        transport: meta.transport,
        runtime: meta.runtime,
        runtimes: runtimes.length > 0 ? runtimes : undefined,
        supportsDocker: supportsDocker || undefined,
        androidReady: meta.androidReady,
        packageName: meta.packageName,
      })
    }
    const total = json.metadata?.totalCount
    const nextCursor = typeof json.metadata?.nextCursor === "string" && json.metadata.nextCursor.trim()
      ? json.metadata.nextCursor.trim()
      : undefined
    writeCache(cacheKey, items, total, nextCursor)
    return { items, total, nextCursor, live: true }
  } catch {
    return { items: [], live: false }
  }
}

export const AWESOME_MCP_FEEDS = [
  {
    id: "punkpeye",
    label: "awesome-mcp-servers",
    url: "https://raw.githubusercontent.com/punkpeye/awesome-mcp-servers/main/README.md",
  },
  {
    id: "tensorblock",
    label: "TensorBlock/awesome-mcp-servers",
    url: "https://raw.githubusercontent.com/TensorBlock/awesome-mcp-servers/main/README.md",
  },
  {
    id: "wong2",
    label: "wong2/awesome-mcp-servers",
    url: "https://raw.githubusercontent.com/wong2/awesome-mcp-servers/main/README.md",
  },
  {
    id: "appcypher",
    label: "appcypher/awesome-mcp-servers",
    url: "https://raw.githubusercontent.com/appcypher/awesome-mcp-servers/main/README.md",
  },
] as const

export const GITHUB_MCP_TOPICS = [
  "topic:mcp-server",
  "topic:model-context-protocol",
  "topic:mcp",
] as const

const AWESOME_SELF_REPO_RE =
  /(?:punkpeye|tensorblock|wong2|appcypher)\/awesome-mcp-servers|modelcontextprotocol\/servers$/i

/**
 * Pure parser for awesome-mcp-servers README.md feeds (zero API rate-limit).
 * Extracts category headings, GitHub URLs, descriptions, and runtime/transport hints.
 */
export function parseAwesomeMcpMarkdown(
  markdown: string,
  sourceLabel = "awesome-mcp-servers",
): MarketplaceEntry[] {
  const lines = String(markdown || "").split(/\r?\n/)
  let currentCategory = ""
  const items: MarketplaceEntry[] = []
  const seenUrls = new Set<string>()
  const skipHeadings = new Set([
    "table of contents",
    "contents",
    "legend",
    "tutorials",
    "community",
    "clients",
    "frameworks",
    "tips and tricks",
    "contributing",
    "license",
    "star history",
    "sponsors",
    "related resources",
  ])

  for (const rawLine of lines) {
    const line = rawLine.trim()
    const headingMatch = line.match(/^#{2,4}\s+(.+)$/)
    if (headingMatch) {
      const cleaned = headingMatch[1]
        .replace(/<[^>]+>/g, "")
        .replace(/[^\w\s&/+.-]/g, "")
        .trim()
      if (cleaned) currentCategory = cleaned
      continue
    }
    if (!line.startsWith("-") && !line.startsWith("*")) continue
    if (currentCategory && skipHeadings.has(currentCategory.toLowerCase())) continue

    // Support plain bullets (`- [Name](url)`), bold (`- **[Name](url)**` — wong2),
    // and leading icon tags (`- <img .../> [Name](url)` — appcypher)
    const strippedBullet = line.replace(/^[-*]\s+(?:<[^>]+>\s*)*/, "")
    const linkMatch = strippedBullet.match(
      /^(?:\*\*|__)?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)(?:\*\*|__)?(.*)$/,
    )
    if (!linkMatch) continue
    const rawName = linkMatch[1].replace(/<[^>]+>/g, "").trim()
    const url = linkMatch[2].trim()
    const rest = linkMatch[3] || ""
    if (!rawName || !url || !/github\.com\/[^/]+\/[^/]+/i.test(url)) continue
    if (AWESOME_SELF_REPO_RE.test(url)) continue
    const normKey = normalizeGithubRepoKey(url) || url.toLowerCase()
    const subMatch = url.match(/\/(?:tree|blob)\/[^/]+\/(src\/[^/#?]+)/i)
    const dedupeKey = subMatch ? `${normKey}:${subMatch[1].toLowerCase()}` : normKey
    if (seenUrls.has(dedupeKey)) continue
    seenUrls.add(dedupeKey)

    const isNode = /📇|typescript|javascript|node\.?js|\bnpx\b|\bnpm\b/i.test(rest)
    const isPython = /🐍|python|\buvx\b|\bpip\b/i.test(rest)
    const isGo = /🏎|\bgo\b|golang/i.test(rest)
    const isRust = /🦀|\brust\b|\bcargo\b/i.test(rest)
    const isDocker = /🐋|🐳|\bdocker\b/i.test(rest)
    const isRemote = /☁|remote|hosted|http\/sse|streamable http|\bsse\b/i.test(rest)
    const isLocal = /🏠|local|stdio/i.test(rest)

    const runtimes: McpRuntimeKind[] = []
    if (isRemote) runtimes.push(/sse/i.test(rest) ? "sse" : "http")
    if (isNode) runtimes.push("node")
    if (isPython) runtimes.push("python")
    if (isGo) runtimes.push("go")
    if (isRust) runtimes.push("rust")
    if (isDocker) runtimes.push("docker")

    let runtime: McpRuntimeKind = "unknown"
    let transport: McpTransportKind = "unknown"
    if (isRemote && !isLocal) {
      transport = "remote"
      runtime = /sse/i.test(rest) ? "sse" : "http"
    } else if (isNode) {
      transport = "local"
      runtime = "node"
    } else if (isPython) {
      transport = "local"
      runtime = "python"
    } else if (isGo) {
      transport = "local"
      runtime = "go"
    } else if (isRust) {
      transport = "local"
      runtime = "rust"
    } else if (isDocker) {
      transport = "docker"
      runtime = "docker"
    } else if (isLocal) {
      transport = "local"
    }

    const androidReady = transport === "remote" || runtime === "node" || runtime === "python"
    const desc = rest
      .replace(/<[^>]+>/g, " ")
      .replace(/^[—–:\-\s]+/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 260) || "Community MCP server from awesome-mcp-servers"

    const requiresAuth = /\b(api[\s_-]?key|token|oauth|auth|secret|pat)\b/i.test(desc)
    items.push({
      id: `awesome-${normKey.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
      name: rawName,
      description: desc,
      kind: "mcp",
      source: sourceLabel,
      sources: [sourceLabel],
      url,
      compatibility: transport === "docker" ? "reusable-only" : "native",
      compatNote: transport === "docker" ? "Docker-based MCP server (needs remote host or Termux workaround)." : undefined,
      category: currentCategory || undefined,
      transport,
      runtime,
      runtimes: runtimes.length > 0 ? runtimes : undefined,
      supportsDocker: isDocker || undefined,
      androidReady,
      requiresAuth,
    })
  }
  return items
}

export async function fetchAwesomeMcpServers(
  forceRefresh = false,
): Promise<{ items: MarketplaceEntry[]; live: boolean; feedCount: number }> {
  const results = await Promise.all(
    AWESOME_MCP_FEEDS.map(async (feed) => {
      const cacheKey = `awesome_mcp_${feed.id}_readme`
      if (!forceRefresh) {
        const cached = readCache(cacheKey, AWESOME_CACHE_TTL_MS)
        if (cached && cached.items.length > 0) {
          return { items: cached.items, live: true }
        }
      }
      try {
        const res = await fetchWithTimeout(
          feed.url,
          { headers: { Accept: "text/plain", "User-Agent": "FREE-CODE-Android-App" } },
          8000,
        )
        if (!res.ok) return { items: [], live: false }
        const md = await res.text()
        const items = parseAwesomeMcpMarkdown(md, feed.label)
        if (items.length > 0) {
          writeCache(cacheKey, items, items.length)
          return { items, live: true }
        }
        return { items: [], live: false }
      } catch {
        return { items: [], live: false }
      }
    }),
  )
  const combined: MarketplaceEntry[] = []
  let feedCount = 0
  for (const r of results) {
    if (r.live) feedCount++
    combined.push(...r.items)
  }
  const merged = dedupeAndMergeEntries(combined)
  return { items: merged, live: feedCount > 0, feedCount }
}

function mapGithubRepoRow(r: {
  full_name?: string
  name?: string
  description?: string
  html_url?: string
  stargazers_count?: number
  language?: string
  updated_at?: string
  topics?: string[]
}): MarketplaceEntry | null {
  const fullName = typeof r.full_name === "string" ? r.full_name.trim() : ""
  if (!fullName || !r.html_url) return null
  const lang = (r.language || "").trim()
  const desc = (r.description || "").trim() || `GitHub MCP repository (${fullName})`
  const textBlob = `${fullName} ${desc} ${lang} ${(r.topics || []).join(" ")}`.toLowerCase()
  let runtime: McpRuntimeKind = "unknown"
  let transport: McpTransportKind = "local"
  if (/\bremote\b|\bhosted\b|\bsse\b|streamable[\s-]?http/.test(textBlob)) {
    transport = "remote"
    runtime = /\bsse\b/.test(textBlob) ? "sse" : "http"
  } else if (/typescript|javascript/.test(lang.toLowerCase())) {
    runtime = "node"
  } else if (/python/.test(lang.toLowerCase())) {
    runtime = "python"
  } else if (/\bgo\b/.test(lang.toLowerCase())) {
    runtime = "go"
  } else if (/rust/.test(lang.toLowerCase())) {
    runtime = "rust"
  } else if (/dockerfile|\bdocker\b/.test(textBlob)) {
    transport = "docker"
    runtime = "docker"
  }
  const hasDocker = /dockerfile|\bdocker\b/.test(textBlob)
  const ghRuntimes: McpRuntimeKind[] = []
  if (transport === "remote") ghRuntimes.push(runtime)
  else if (runtime !== "unknown") ghRuntimes.push(runtime)
  if (hasDocker && !ghRuntimes.includes("docker")) ghRuntimes.push("docker")
  const androidReady = transport === "remote" || runtime === "node" || runtime === "python"
  return {
    id: `gh-repo-${fullName.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
    name: r.name || fullName,
    description: desc,
    kind: "mcp",
    source: fullName,
    sources: ["GitHub"],
    url: r.html_url,
    compatibility: transport === "docker" ? "reusable-only" : "native",
    stars: typeof r.stargazers_count === "number" ? r.stargazers_count : undefined,
    language: lang || undefined,
    updatedAt: typeof r.updated_at === "string" ? r.updated_at : undefined,
    transport,
    runtime,
    runtimes: ghRuntimes.length > 0 ? ghRuntimes : undefined,
    supportsDocker: hasDocker || undefined,
    androidReady,
    requiresAuth: /\b(api[\s_-]?key|token|oauth|auth|secret)\b/i.test(desc),
  }
}

export async function fetchGithubMcpSearch(
  query: string,
  limit = 100,
  forceRefresh = false,
  page = 1,
  sincePushed?: string,
): Promise<{ items: MarketplaceEntry[]; total?: number; live: boolean; nextGithubPage?: number }> {
  const cleanQ = query.trim()
  const safePage = Math.min(10, Math.max(1, Math.floor(page || 1)))
  const perPage = Math.min(100, Math.max(10, limit))
  const pushedFilter = sincePushed && /^\d{4}-\d{2}-\d{2}$/.test(sincePushed) ? ` pushed:>${sincePushed}` : ""
  const cacheKey = `gh_mcp_search_${cleanQ.toLowerCase() || "multitopic"}_${perPage}_p${safePage}${pushedFilter ? `_${sincePushed}` : ""}`
  if (!forceRefresh) {
    const cached = readCache(cacheKey)
    if (cached) {
      const hasMore = cached.items.length >= perPage && safePage < 10
      return {
        ...cached,
        live: true,
        nextGithubPage: hasMore ? safePage + 1 : undefined,
      }
    }
  }

  const queries = cleanQ
    ? [`${cleanQ} mcp server${pushedFilter}`]
    : GITHUB_MCP_TOPICS.map((t) => `${t}${pushedFilter}`)
  let anyOk = false
  let maxTotal: number | undefined
  let anyFullPage = false
  const collected: MarketplaceEntry[] = []

  await Promise.all(
    queries.map(async (searchExpr) => {
      try {
        const params = new URLSearchParams({
          q: searchExpr,
          sort: "stars",
          order: "desc",
          per_page: String(perPage),
          page: String(safePage),
        })
        const res = await fetchWithTimeout(
          `https://api.github.com/search/repositories?${params.toString()}`,
          { headers: buildGithubHeaders() },
          7000,
        )
        if (!res.ok) return
        anyOk = true
        const json = (await res.json()) as {
          total_count?: number
          items?: Array<{
            full_name?: string
            name?: string
            description?: string
            html_url?: string
            stargazers_count?: number
            language?: string
            updated_at?: string
            topics?: string[]
          }>
        }
        if (typeof json.total_count === "number") {
          maxTotal = Math.max(maxTotal ?? 0, json.total_count)
        }
        const rows = Array.isArray(json.items) ? json.items : []
        if (rows.length >= perPage) anyFullPage = true
        for (const r of rows) {
          const mapped = mapGithubRepoRow(r)
          if (mapped) collected.push(mapped)
        }
      } catch {
        // Ignore single topic failure when other topics succeed
      }
    }),
  )

  if (!anyOk) return { items: [], live: false }
  const merged = dedupeAndMergeEntries(collected)
  writeCache(cacheKey, merged, maxTotal ?? merged.length)
  return {
    items: merged,
    total: maxTotal ?? merged.length,
    live: true,
    nextGithubPage: anyFullPage && safePage < 10 ? safePage + 1 : undefined,
  }
}

export async function fetchNpmMcpSearch(
  query: string,
  limit = 35,
  forceRefresh = false,
): Promise<{ items: MarketplaceEntry[]; total?: number; live: boolean }> {
  const cleanQ = query.trim()
  const size = Math.min(50, Math.max(10, limit))
  const cacheKey = `npm_mcp_${cleanQ.toLowerCase() || "top"}_${size}`
  if (!forceRefresh) {
    const cached = readCache(cacheKey)
    if (cached) return { ...cached, live: true }
  }

  try {
    const text = cleanQ ? `${cleanQ} mcp server` : "mcp server"
    const params = new URLSearchParams({ text, size: String(size) })
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 5500)
    const res = await fetch(`https://registry.npmjs.org/-/v1/search?${params.toString()}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    })
    clearTimeout(timer)
    if (!res.ok) return { items: [], live: false }
    const json = (await res.json()) as {
      total?: number
      objects?: Array<{
        package?: {
          name?: string
          description?: string
          date?: string
          keywords?: string[]
          links?: { repository?: string; homepage?: string; npm?: string }
        }
      }>
    }
    const items: MarketplaceEntry[] = []
    for (const obj of Array.isArray(json.objects) ? json.objects : []) {
      const p = obj.package
      const pkgName = p?.name?.trim()
      if (!pkgName) continue
      const desc = (p?.description || "").trim() || `npm MCP package (${pkgName})`
      const repoUrl = p?.links?.repository?.replace(/^git\+/, "").replace(/\.git$/i, "")
      const url = (repoUrl && /^https?:\/\//i.test(repoUrl) ? repoUrl : p?.links?.npm) || `https://www.npmjs.com/package/${pkgName}`
      items.push({
        id: `npm-${pkgName.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
        name: pkgName,
        description: desc,
        kind: "mcp",
        source: "npm",
        sources: ["npm"],
        url,
        compatibility: "native",
        installCommand: `npx -y ${pkgName}`,
        mcpConfig: { type: "local", command: ["npx", "-y", pkgName], enabled: true },
        packageName: pkgName,
        updatedAt: typeof p?.date === "string" ? p.date : undefined,
        transport: "local",
        runtime: "node",
        androidReady: true,
        requiresAuth: /\b(api[\s_-]?key|token|oauth|auth|secret)\b/i.test(desc),
      })
    }
    writeCache(cacheKey, items, json.total)
    return { items, total: json.total, live: true }
  } catch {
    return { items: [], live: false }
  }
}

export function dedupeAndMergeEntries(entries: MarketplaceEntry[]): MarketplaceEntry[] {
  const byKey = new Map<string, MarketplaceEntry>()
  const out: MarketplaceEntry[] = []

  const keyFor = (it: MarketplaceEntry): string => {
    const gh = normalizeGithubRepoKey(it.url)
    if (it.kind === "mcp" && gh) return `gh:${gh}`
    if (it.kind === "mcp" && it.packageName) return `pkg:${it.packageName.toLowerCase()}`
    return `id:${it.id}`
  }

  for (const item of entries) {
    const key = keyFor(item)
    const prev = byKey.get(key)
    if (!prev) {
      const cloned: MarketplaceEntry = {
        ...item,
        sources: item.sources ? [...item.sources] : [item.source],
        runtimes: item.runtimes ? [...item.runtimes] : undefined,
        envHints: item.envHints ? [...item.envHints] : undefined,
      }
      byKey.set(key, cloned)
      out.push(cloned)
      continue
    }
    // Merge richest metadata into existing record without dropping anything useful
    const mergedSources = new Set<string>([...(prev.sources || [prev.source]), ...(item.sources || [item.source])])
    prev.sources = Array.from(mergedSources)
    if (!prev.mcpConfig && item.mcpConfig) prev.mcpConfig = item.mcpConfig
    if (!prev.installCommand && item.installCommand) prev.installCommand = item.installCommand
    if (!prev.packageName && item.packageName) prev.packageName = item.packageName
    if (!prev.category && item.category) prev.category = item.category
    if (!prev.language && item.language) prev.language = item.language
    if (!prev.updatedAt && item.updatedAt) prev.updatedAt = item.updatedAt
    if ((item.stars ?? -1) > (prev.stars ?? -1)) prev.stars = item.stars
    if (item.verified) prev.verified = true
    if (item.requiresAuth) prev.requiresAuth = true
    if ((!prev.transport || prev.transport === "unknown") && item.transport && item.transport !== "unknown") {
      prev.transport = item.transport
    }
    if ((!prev.runtime || prev.runtime === "unknown") && item.runtime && item.runtime !== "unknown") {
      prev.runtime = item.runtime
    }
    if (item.supportsDocker) prev.supportsDocker = true
    if (item.runtimes && item.runtimes.length > 0) {
      const mergedRuntimes = new Set<McpRuntimeKind>([...(prev.runtimes || []), ...item.runtimes])
      prev.runtimes = Array.from(mergedRuntimes)
    }
    if (item.androidReady && !prev.androidReady) prev.androidReady = true
    if (item.description.length > prev.description.length && prev.description.startsWith("Community MCP server")) {
      prev.description = item.description
    }
    if (item.envHints && item.envHints.length > 0) {
      const mergedEnv = new Set<string>([...(prev.envHints || []), ...item.envHints])
      prev.envHints = Array.from(mergedEnv)
    }
  }
  return out
}

async function fetchGithubDirEntries(
  ownerRepo: string,
  subPath: string,
  kind: "mcp" | "skill" | "plugin",
): Promise<{ items: MarketplaceEntry[]; live: boolean }> {
  const cacheKey = `gh_dir_${ownerRepo.replace("/", "_")}_${subPath || "root"}_${kind}`
  const cached = readCache(cacheKey)
  if (cached) return { items: cached.items, live: true }
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 4500)
    const apiPath = subPath
      ? `https://api.github.com/repos/${ownerRepo}/contents/${subPath}`
      : `https://api.github.com/repos/${ownerRepo}/contents`
    const res = await fetch(apiPath, {
      signal: ctrl.signal,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "FREE-CODE-Android-App",
      },
    })
    clearTimeout(timer)
    if (!res.ok) return { items: [], live: false }
    const raw = (await res.json()) as Array<{ name?: string; type?: string; html_url?: string }>
    if (!Array.isArray(raw)) return { items: [], live: false }
    const items: MarketplaceEntry[] = []
    for (const entry of raw) {
      if (entry.type !== "dir" || !entry.name || entry.name.startsWith(".")) continue
      const safeName = entry.name.trim()
      items.push({
        id: `gh-${kind}-${ownerRepo.replace("/", "-")}-${safeName.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
        name: safeName,
        description:
          kind === "skill"
            ? `Skill from ${ownerRepo}/${subPath}/${safeName}`
            : `Reference ${kind.toUpperCase()} package from ${ownerRepo}`,
        kind,
        source: ownerRepo,
        url: entry.html_url || `https://github.com/${ownerRepo}/tree/main/${subPath}/${safeName}`,
        compatibility: "native",
        installCommand:
          kind === "skill"
            ? `npx skills add ${ownerRepo}`
            : kind === "mcp"
              ? `npx -y @modelcontextprotocol/server-${safeName}`
              : undefined,
        mcpConfig:
          kind === "mcp"
            ? { type: "local", command: ["npx", "-y", `@modelcontextprotocol/server-${safeName}`], enabled: true }
            : undefined,
      })
    }
    writeCache(cacheKey, items, items.length)
    return { items, live: items.length > 0 }
  } catch {
    return { items: [], live: false }
  }
}

async function fetchGithubIndex(kind: "all" | "mcp" | "skill" | "plugin"): Promise<{ items: MarketplaceEntry[]; live: boolean }> {
  const jobs: Array<Promise<{ items: MarketplaceEntry[]; live: boolean }>> = []
  if (kind === "all" || kind === "mcp") {
    jobs.push(fetchGithubDirEntries("modelcontextprotocol/servers", "src", "mcp"))
  }
  if (kind === "all" || kind === "skill") {
    jobs.push(fetchGithubDirEntries("anthropics/skills", "skills", "skill"))
    jobs.push(fetchGithubDirEntries("vercel-labs/agent-skills", "skills", "skill"))
    jobs.push(fetchGithubDirEntries("openai/skills", "skills", "skill"))
  }
  const results = await Promise.all(jobs)
  const items: MarketplaceEntry[] = []
  let live = false
  for (const r of results) {
    if (r.live) live = true
    items.push(...r.items)
  }
  return { items, live }
}

function mcpIndexKey(item: Record<string, unknown>): string {
  const url = typeof item.url === "string" ? item.url : ""
  const gh = normalizeGithubRepoKey(url)
  if (gh) return `gh:${gh}`
  if (typeof item.packageName === "string" && item.packageName) return `pkg:${item.packageName.toLowerCase()}`
  return `id:${String(item.id || "").toLowerCase()}`
}

/**
 * Polite full cursor walk over Official MCP Registry (up to 50 pages / 5,000 servers).
 */
export async function crawlOfficialMcpRegistryFull(opts: {
  maxPages?: number
  delayMs?: number
} = {}): Promise<{ items: MarketplaceEntry[]; live: boolean; pagesWalked: number }> {
  const maxPages = Math.min(50, Math.max(1, opts.maxPages ?? 50))
  const delayMs = Math.max(0, opts.delayMs ?? 120)
  const collected: MarketplaceEntry[] = []
  let cursor: string | undefined
  let pagesWalked = 0
  let live = false

  for (let p = 0; p < maxPages; p++) {
    let page = await fetchOfficialMcpRegistry("", 100, cursor, true)
    if (!page.live && p === 0) {
      await new Promise((r) => setTimeout(r, 800))
      page = await fetchOfficialMcpRegistry("", 100, cursor, true)
    }
    if (!page.live) break
    live = true
    pagesWalked++
    collected.push(...page.items)
    if (!page.nextCursor || page.items.length === 0) break
    cursor = page.nextCursor
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
  }

  return { items: dedupeAndMergeEntries(collected), live, pagesWalked }
}

let mcpIndexerRegistered = false
export function initMcpLibraryIndexer(): void {
  if (mcpIndexerRegistered) return
  mcpIndexerRegistered = true
  registerLibrarySyncRunner("mcp", async ({ mode, lastPushedCursor }) => {
    const [aw, gh, npm, reg] = await Promise.all([
      fetchAwesomeMcpServers(mode === "full"),
      fetchGithubMcpSearch("", 100, mode === "full", 1, mode === "incremental" ? lastPushedCursor : undefined),
      fetchNpmMcpSearch("", 50, mode === "full"),
      mode === "full"
        ? crawlOfficialMcpRegistryFull({ maxPages: 50, delayMs: 120 })
        : fetchOfficialMcpRegistry("", 100, undefined, true).then((r) => ({ ...r, pagesWalked: r.live ? 1 : 0 })),
    ])
    const merged = dedupeAndMergeEntries([
      ...reg.items,
      ...gh.items,
      ...npm.items,
      ...aw.items,
    ])
    if (merged.length === 0) {
      return { error: "All MCP upstream sources unavailable or rate-limited.", rateLimited: true }
    }
    return {
      items: merged as unknown as Array<Record<string, unknown>>,
      lastPushedCursor: new Date().toISOString().slice(0, 10),
      getKey: mcpIndexKey,
    }
  })
}

export async function queryMarketplaceCatalog(opts: {
  kind?: string
  q?: string
  limit?: number
  cursor?: string
  filter?: string
  registryCursor?: string
  githubPage?: number
  forceRefresh?: boolean
}): Promise<{
  items: MarketplaceEntry[]
  directories: DirectorySource[]
  liveRegistryConnected: boolean
  githubLiveConnected: boolean
  awesomeLiveConnected: boolean
  npmLiveConnected: boolean
  awesomeFeedCount: number
  totalMcpRegistry?: number
  totalItems: number
  sourceCounts: { registry: number; github: number; awesome: number; npm: number; seed: number }
  nextCursor?: string
  nextRegistryCursor?: string
  nextGithubPage?: number
}> {
  const kind = opts.kind === "mcp" || opts.kind === "skill" || opts.kind === "plugin" ? opts.kind : "all"
  const filter: MarketplaceFilter =
    opts.filter === "remote" || opts.filter === "local" || opts.filter === "android" || opts.filter === "official"
      ? opts.filter
      : "all"
  const q = (opts.q || "").trim().toLowerCase()
  const limit = Math.min(80, Math.max(10, opts.limit || 30))
  const offset = Math.max(0, Number.parseInt(opts.cursor || "0", 10) || 0)
  const githubPage = Math.max(1, Math.min(10, Math.floor(opts.githubPage || 1)))
  const forceRefresh = Boolean(opts.forceRefresh)

  initMcpLibraryIndexer()

  let regItems: MarketplaceEntry[] = []
  let ghSearchItems: MarketplaceEntry[] = []
  let awesomeItems: MarketplaceEntry[] = []
  let npmItems: MarketplaceEntry[] = []
  let githubDirItems: MarketplaceEntry[] = []
  let localIndexedItems: MarketplaceEntry[] = []
  let liveRegistryConnected = false
  let githubLiveConnected = false
  let awesomeLiveConnected = false
  let npmLiveConnected = false
  let awesomeFeedCount = 0
  let totalMcpRegistry: number | undefined
  let nextRegistryCursor: string | undefined
  let nextGithubPage: number | undefined

  if (kind === "all" || kind === "mcp") {
    localIndexedItems = searchLocalIndex<MarketplaceEntry & Record<string, unknown>>("mcp", q).items
    scheduleBackgroundSync("mcp")
  }

  const tasks: Array<Promise<void>> = []
  if (kind === "all" || kind === "mcp") {
    tasks.push(
      fetchOfficialMcpRegistry(q, 100, opts.registryCursor, forceRefresh).then((reg) => {
        regItems = reg.items
        liveRegistryConnected = reg.live
        totalMcpRegistry = reg.total
        nextRegistryCursor = reg.nextCursor
      }),
    )
    tasks.push(
      fetchGithubMcpSearch(q, 100, forceRefresh, githubPage).then((gh) => {
        ghSearchItems = gh.items
        if (gh.live) githubLiveConnected = true
        nextGithubPage = gh.nextGithubPage
      }),
    )
    tasks.push(
      fetchAwesomeMcpServers(forceRefresh).then((aw) => {
        awesomeItems = aw.items
        awesomeLiveConnected = aw.live
        awesomeFeedCount = aw.feedCount
      }),
    )
    tasks.push(
      fetchNpmMcpSearch(q, 50, forceRefresh).then((nm) => {
        npmItems = nm.items
        npmLiveConnected = nm.live
      }),
    )
  }
  tasks.push(
    fetchGithubIndex(kind).then((gh) => {
      githubDirItems = gh.items
      if (gh.live) githubLiveConnected = true
    }),
  )
  await Promise.all(tasks)

  const taggedSeeds: MarketplaceEntry[] = SEED_ENTRIES.map((s) => {
    if (s.kind !== "mcp") return s
    const isRemote = s.mcpConfig?.type === "remote"
    return {
      ...s,
      transport: isRemote ? "remote" : "local",
      runtime: isRemote ? "http" : "node",
      androidReady: true,
      requiresAuth: Boolean(s.envHints?.length),
      sources: [s.source],
    }
  })

  const liveMcpMerged = dedupeAndMergeEntries([
    ...regItems,
    ...ghSearchItems,
    ...npmItems,
    ...awesomeItems,
    ...githubDirItems.filter((it) => it.kind === "mcp"),
  ])
  if ((kind === "all" || kind === "mcp") && liveMcpMerged.length > 0) {
    try {
      upsertIndexItems(
        "mcp",
        liveMcpMerged as unknown as Array<Record<string, unknown>>,
        { mode: "incremental", getKey: mcpIndexKey, emit: false },
      )
    } catch {
      // Never break live catalog response if disk cache write fails
    }
  }

  const merged = dedupeAndMergeEntries([
    ...taggedSeeds,
    ...regItems,
    ...ghSearchItems,
    ...npmItems,
    ...awesomeItems,
    ...githubDirItems,
    ...localIndexedItems,
  ])

  const filtered = merged.filter((item) => {
    if (kind !== "all" && item.kind !== kind) return false
    if (q) {
      const hay = `${item.name} ${item.description} ${item.source} ${item.kind} ${item.category || ""} ${item.packageName || ""} ${item.url}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    if (filter === "remote" && item.transport !== "remote") return false
    if (filter === "local" && item.transport !== "local") return false
    if (filter === "android" && !item.androidReady) return false
    if (filter === "official" && !item.verified) return false
    return true
  })

  filtered.sort((a, b) => {
    if (q) {
      const aExact = a.name.toLowerCase() === q ? 2 : a.name.toLowerCase().includes(q) ? 1 : 0
      const bExact = b.name.toLowerCase() === q ? 2 : b.name.toLowerCase().includes(q) ? 1 : 0
      if (aExact !== bExact) return bExact - aExact
    }
    const aVer = a.verified ? 1 : 0
    const bVer = b.verified ? 1 : 0
    if (aVer !== bVer) return bVer - aVer
    const aStars = a.stars ?? -1
    const bStars = b.stars ?? -1
    if (aStars !== bStars) return bStars - aStars
    const aReady = a.androidReady ? 1 : 0
    const bReady = b.androidReady ? 1 : 0
    if (aReady !== bReady) return bReady - aReady
    return a.name.localeCompare(b.name)
  })

  const dirs = CURATED_DIRECTORIES.filter((d) => {
    if (kind !== "all" && d.kind !== kind) return false
    if (!q) return true
    return `${d.name} ${d.notes} ${d.url}`.toLowerCase().includes(q)
  })

  const pageItems = filtered.slice(offset, offset + limit)
  const nextOffset = offset + pageItems.length
  return {
    items: pageItems,
    directories: dirs,
    liveRegistryConnected,
    githubLiveConnected,
    awesomeLiveConnected,
    npmLiveConnected,
    awesomeFeedCount,
    totalMcpRegistry,
    totalItems: filtered.length,
    sourceCounts: {
      registry: regItems.length,
      github: ghSearchItems.length + githubDirItems.length,
      awesome: awesomeItems.length,
      npm: npmItems.length,
      seed: taggedSeeds.length,
    },
    nextCursor: nextOffset < filtered.length ? String(nextOffset) : undefined,
    nextRegistryCursor,
    nextGithubPage,
  }
}

export type ConfigSuggestionSource = "readme-json" | "readme-cli" | "package-json"

export interface ExtractedMcpInstall {
  installCommand?: string
  mcpConfig?: Record<string, unknown>
  transport?: McpTransportKind
  runtime?: McpRuntimeKind
  configSource?: ConfigSuggestionSource
  envHints: string[]
}

function isPlaceholderArg(token: string): boolean {
  const t = token.trim()
  if (!t) return true
  if (/^<[^>]+>$/.test(t)) return true
  if (/your[_-]/i.test(t) || /example\.com/i.test(t) || /my-server/i.test(t) || /path\/to/i.test(t)) return true
  if (t === "@modelcontextprotocol/inspector" || t === "skills") return true
  return false
}

function extractEntryFromJsonConfig(raw: unknown): ExtractedMcpInstall | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>

  const candidateServer = (() => {
    const mcpServers = obj.mcpServers
    if (mcpServers && typeof mcpServers === "object" && !Array.isArray(mcpServers)) {
      const first = Object.values(mcpServers as Record<string, unknown>).find((v) => v && typeof v === "object")
      if (first) return first as Record<string, unknown>
    }
    const mcpBlock = obj.mcp
    if (mcpBlock && typeof mcpBlock === "object" && !Array.isArray(mcpBlock)) {
      const servers = (mcpBlock as Record<string, unknown>).servers
      if (servers && typeof servers === "object" && !Array.isArray(servers)) {
        const first = Object.values(servers as Record<string, unknown>).find((v) => v && typeof v === "object")
        if (first) return first as Record<string, unknown>
      }
    }
    if (typeof obj.command === "string" || Array.isArray(obj.command) || typeof obj.url === "string") {
      return obj
    }
    return null
  })()

  if (!candidateServer) return null
  const envHints: string[] = []
  if (candidateServer.env && typeof candidateServer.env === "object" && !Array.isArray(candidateServer.env)) {
    for (const k of Object.keys(candidateServer.env as Record<string, unknown>)) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && !envHints.includes(k)) envHints.push(k)
    }
  }

  if (typeof candidateServer.url === "string" && /^https?:\/\//i.test(candidateServer.url.trim())) {
    const cleanUrl = candidateServer.url.trim()
    if (/example\.com|localhost:?\d*\/your/i.test(cleanUrl)) return null
    const isSse = String(candidateServer.type || "").toLowerCase().includes("sse") || /\/sse\b/i.test(cleanUrl)
    const cfg: Record<string, unknown> = { type: "remote", url: cleanUrl, enabled: true }
    if (candidateServer.headers && typeof candidateServer.headers === "object" && !Array.isArray(candidateServer.headers)) {
      const safeHeaders: Record<string, string> = {}
      for (const [hk, hv] of Object.entries(candidateServer.headers as Record<string, unknown>)) {
        if (typeof hv === "string") {
          const envPlaceholder = hv.match(/\$\{([A-Z][A-Z0-9_]+)\}|\{env:([A-Z][A-Z0-9_]+)\}/)
          if (envPlaceholder) {
            const name = envPlaceholder[1] || envPlaceholder[2]
            if (name && !envHints.includes(name)) envHints.push(name)
          }
          safeHeaders[hk] = hv
        }
      }
      if (Object.keys(safeHeaders).length > 0) cfg.headers = safeHeaders
    }
    return {
      installCommand: cleanUrl,
      mcpConfig: cfg,
      transport: "remote",
      runtime: isSse ? "sse" : "http",
      configSource: "readme-json",
      envHints,
    }
  }

  const cmdArr = Array.isArray(candidateServer.command)
    ? candidateServer.command.map((x) => String(x).trim()).filter(Boolean)
    : typeof candidateServer.command === "string" && candidateServer.command.trim()
      ? [
          candidateServer.command.trim(),
          ...(Array.isArray(candidateServer.args) ? candidateServer.args.map((x) => String(x).trim()).filter(Boolean) : []),
        ]
      : []

  if (cmdArr.length === 0) return null
  const bin = cmdArr[0].toLowerCase()
  const pkgArg = cmdArr.find((a, i) => i > 0 && !a.startsWith("-"))
  if (pkgArg && isPlaceholderArg(pkgArg)) return null
  if (bin === "npx" && cmdArr.some((a) => /inspector|skills/i.test(a))) return null

  const isDocker = bin === "docker"
  const isPython = bin === "uvx" || bin === "uv" || bin === "pipx" || bin === "python" || bin === "python3"
  const isNode = bin === "npx" || bin === "node" || bin === "bunx"
  return {
    installCommand: cmdArr.join(" "),
    mcpConfig: { type: "local", command: cmdArr, enabled: true },
    transport: isDocker ? "docker" : "local",
    runtime: isDocker ? "docker" : isPython ? "python" : isNode ? "node" : "binary",
    configSource: "readme-json",
    envHints,
  }
}

/**
 * Pure extractor that inspects an upstream README for real, explicit MCP install config
 * (JSON `mcpServers`/`mcp.servers` snippet first, then fenced CLI commands). Never guesses from repo name alone.
 */
export function extractMcpInstallSuggestion(readme: string): ExtractedMcpInstall {
  const text = String(readme || "")
  const envHints = extractEnvHints(text)

  // 1. Prefer explicit JSON MCP config snippets inside fenced code blocks
  const jsonBlocks = Array.from(text.matchAll(/```(?:jsonc?|json5)?\s*([\s\S]*?)```/gi))
  for (const match of jsonBlocks) {
    const rawBlock = match[1].trim()
    if (!rawBlock.startsWith("{")) continue
    const stripped = rawBlock
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,\s*([}\]])/g, "$1")
    try {
      const parsed = JSON.parse(stripped)
      const hit = extractEntryFromJsonConfig(parsed)
      if (hit) {
        const mergedEnv = Array.from(new Set([...hit.envHints, ...envHints])).slice(0, 12)
        return { ...hit, envHints: mergedEnv }
      }
    } catch {
      // Skip non-JSON or incomplete template blocks
    }
  }

  // 2. Fallback to explicit CLI install commands in fenced shell/bash blocks
  const shellBlocks = Array.from(text.matchAll(/```(?:bash|sh|shell|zsh|console|text)?\s*([\s\S]*?)```/gi))
  for (const match of shellBlocks) {
    const lines = match[1].split(/\r?\n/)
    for (const rawLine of lines) {
      const line = rawLine.trim().replace(/^\$\s*/, "")
      if (!line || line.startsWith("#")) continue
      const npxM = line.match(/^npx\s+(?:(?:-y|--yes)\s+)?(@?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)?(?:@[a-z0-9._-]+)?)(?:\s|$)/i)
      if (
        npxM &&
        !npxM[1].startsWith("-") &&
        !isPlaceholderArg(npxM[1]) &&
        !/^(install|init|create|add|run|build|test)$/i.test(npxM[1])
      ) {
        const pkg = npxM[1]
        return {
          installCommand: `npx -y ${pkg}`,
          mcpConfig: { type: "local", command: ["npx", "-y", pkg], enabled: true },
          transport: "local",
          runtime: "node",
          configSource: "readme-cli",
          envHints: envHints.slice(0, 12),
        }
      }
      const uvxM = line.match(/^uvx\s+([a-z0-9][a-z0-9._-]*(?:\[[a-z0-9_,.-]+\])?)(?:\s|$)/i)
      if (uvxM && !uvxM[1].startsWith("-") && !isPlaceholderArg(uvxM[1])) {
        const pkg = uvxM[1]
        return {
          installCommand: `uvx ${pkg}`,
          mcpConfig: { type: "local", command: ["uvx", pkg], enabled: true },
          transport: "local",
          runtime: "python",
          configSource: "readme-cli",
          envHints: envHints.slice(0, 12),
        }
      }
      const dockerM = line.match(/^docker\s+run\s+(?:-[a-z-]+\s+)*([a-z0-9][a-z0-9._/-]*(?::[a-z0-9._-]+)?)(?:\s|$)/i)
      if (dockerM && !dockerM[1].startsWith("-") && !isPlaceholderArg(dockerM[1])) {
        const img = dockerM[1]
        return {
          installCommand: `docker run -i --rm ${img}`,
          mcpConfig: { type: "local", command: ["docker", "run", "-i", "--rm", img], enabled: true },
          transport: "docker",
          runtime: "docker",
          configSource: "readme-cli",
          envHints: envHints.slice(0, 12),
        }
      }
    }
  }

  return { envHints: envHints.slice(0, 12) }
}

export async function inspectMarketplaceItem(url: string): Promise<{
  ok: boolean
  url: string
  warning: string
  envHints: string[]
  readmePreview?: string
  suggestedInstallCommand?: string
  suggestedMcpConfig?: Record<string, unknown>
  suggestedTransport?: McpTransportKind
  suggestedRuntime?: McpRuntimeKind
  suggestedConfigSource?: ConfigSuggestionSource
}> {
  let envHints: string[] = []
  let readmePreview: string | undefined
  let suggested: ExtractedMcpInstall = { envHints: [] }
  const ghMatch = url.match(/github\.com\/([^/]+)\/([^/#?]+)/i)
  if (ghMatch) {
    const owner = ghMatch[1]
    const repo = ghMatch[2].replace(/\.git$/, "")
    for (const branch of ["main", "master"]) {
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 3500)
        const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/README.md`, {
          signal: ctrl.signal,
        })
        clearTimeout(timer)
        if (r.ok) {
          const text = await r.text()
          readmePreview = text.slice(0, 1600)
          suggested = extractMcpInstallSuggestion(text)
          envHints = suggested.envHints
          if (!suggested.mcpConfig) {
            try {
              const pCtrl = new AbortController()
              const pTimer = setTimeout(() => pCtrl.abort(), 2500)
              const pr = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/package.json`, {
                signal: pCtrl.signal,
              })
              clearTimeout(pTimer)
              if (pr.ok) {
                const pkg = (await pr.json()) as { name?: string; private?: boolean; bin?: unknown }
                if (pkg.name && !pkg.private && pkg.bin && !isPlaceholderArg(pkg.name)) {
                  suggested = {
                    installCommand: `npx -y ${pkg.name}`,
                    mcpConfig: { type: "local", command: ["npx", "-y", pkg.name], enabled: true },
                    transport: "local",
                    runtime: "node",
                    configSource: "package-json",
                    envHints,
                  }
                }
              }
            } catch {
              // Ignore optional package.json fetch error
            }
          }
          break
        }
      } catch {
        // Ignore network errors during preview
      }
    }
  }
  return {
    ok: true,
    url,
    warning:
      "Third-party tools can execute commands or access network resources. Always review scripts, source repo, and required API keys before installing.",
    envHints: envHints.slice(0, 12),
    readmePreview,
    suggestedInstallCommand: suggested.installCommand,
    suggestedMcpConfig: suggested.mcpConfig,
    suggestedTransport: suggested.transport,
    suggestedRuntime: suggested.runtime,
    suggestedConfigSource: suggested.configSource,
  }
}
