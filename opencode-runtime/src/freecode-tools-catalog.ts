/**
 * Dedicated Tools Library backend catalog (next23.md Phase 6).
 *
 * Completely separate from MCP, Skills, Plugins, and Agents. Reuses only generic
 * helpers from `freecode-catalog-shared.ts` and `freecode-library-index.ts`.
 *
 * Live sources:
 *  1. ibraheemdev/modern-unix (`HEAD/README.md`, 6h cache)
 *  2. thegdsks/awesome-modern-cli (`HEAD/README.md`, 6h cache)
 *  3. Built-in `freecode-core` tools registry (live from `listCoreMcpTools()`)
 *  4. Deferred MCP `tool_search` index (live from `readToolIndex()`)
 *  5. Local Termux `$PREFIX/bin` + `PATH` binary check (`existsSync`, zero shell!)
 *
 * Safe installs use a strict Termux package allowlist (`execFile("pkg", ["install", "-y", pkgName])`)
 * — zero shell strings, zero arbitrary packages.
 */
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import {
  AWESOME_CACHE_TTL_MS,
  fetchWithTimeout,
  readCatalogCache,
  writeCatalogCache,
} from "./freecode-catalog-shared"
import { listCoreMcpTools } from "./freecode-core-mcp"
import {
  registerLibrarySyncRunner,
  scheduleBackgroundSync,
  searchLocalIndex,
  upsertIndexItems,
} from "./freecode-library-index"
import { readToolIndex } from "./freecode-tool-search"

export type ToolKind = "cli" | "builtin" | "deferred"
export type ToolFilter = "all" | "cli" | "builtin" | "deferred" | "installed" | "missing"

export interface ToolCatalogEntry {
  id: string
  name: string
  description: string
  kind: ToolKind
  source: string
  sources: string[]
  url?: string
  binary?: string
  pkgName?: string
  replaces?: string
  category?: string
  installed: boolean
  installable: boolean
  estTokens?: number
}

export interface ToolCatalogResponse {
  items: ToolCatalogEntry[]
  awesomeLive: boolean
  totalItems: number
  sourceCounts: { cli: number; builtin: number; deferred: number; installed: number }
}

export interface AllowlistedTermuxTool {
  pkg: string
  bin: string
  replaces?: string
  description: string
  url: string
  category: string
}

const CACHE_NS = "tools-catalog"

export const AWESOME_TOOL_FEEDS = [
  {
    id: "modern-unix",
    label: "ibraheemdev/modern-unix",
    sourceTag: "modern-unix",
    url: "https://raw.githubusercontent.com/ibraheemdev/modern-unix/HEAD/README.md",
  },
  {
    id: "awesome-modern-cli",
    label: "thegdsks/awesome-modern-cli",
    sourceTag: "awesome-modern-cli",
    url: "https://raw.githubusercontent.com/thegdsks/awesome-modern-cli/HEAD/README.md",
  },
] as const

export const ALLOWLISTED_TERMUX_PACKAGES: Record<string, AllowlistedTermuxTool> = {
  ripgrep: { pkg: "ripgrep", bin: "rg", replaces: "grep", description: "Ultra-fast recursive regex code search tool.", url: "https://github.com/BurntSushi/ripgrep", category: "Search" },
  fd: { pkg: "fd", bin: "fd", replaces: "find", description: "Fast, user-friendly alternative to find.", url: "https://github.com/sharkdp/fd", category: "Search" },
  bat: { pkg: "bat", bin: "bat", replaces: "cat", description: "cat clone with syntax highlighting and Git integration.", url: "https://github.com/sharkdp/bat", category: "Files" },
  eza: { pkg: "eza", bin: "eza", replaces: "ls", description: "Modern, maintained replacement for ls with icons and git status.", url: "https://github.com/eza-community/eza", category: "Files" },
  fzf: { pkg: "fzf", bin: "fzf", replaces: "locate", description: "General-purpose interactive command-line fuzzy finder.", url: "https://github.com/junegunn/fzf", category: "Search" },
  jq: { pkg: "jq", bin: "jq", description: "Lightweight and flexible command-line JSON processor.", url: "https://github.com/jqlang/jq", category: "Data" },
  gh: { pkg: "gh", bin: "gh", description: "Official GitHub CLI for PRs, issues, actions, and releases.", url: "https://github.com/cli/cli", category: "Git" },
  git: { pkg: "git", bin: "git", description: "Distributed version control system.", url: "https://git-scm.com", category: "Git" },
  "git-delta": { pkg: "git-delta", bin: "delta", replaces: "diff", description: "Syntax-highlighting pager for git, diff, and grep output.", url: "https://github.com/dandavison/delta", category: "Git" },
  zoxide: { pkg: "zoxide", bin: "zoxide", replaces: "cd", description: "Smarter cd command that learns your most-used directories.", url: "https://github.com/ajeetdsouza/zoxide", category: "Navigation" },
  dust: { pkg: "dust", bin: "dust", replaces: "du", description: "More intuitive visual disk usage analyzer.", url: "https://github.com/bootandy/dust", category: "System" },
  xh: { pkg: "xh", bin: "xh", replaces: "curl", description: "Friendly and fast HTTP request tool for API testing.", url: "https://github.com/ducaale/xh", category: "Network" },
  php: { pkg: "php", bin: "php", description: "Modern PHP runtime for CLI and Laravel development.", url: "https://www.php.net", category: "Runtime" },
  composer: { pkg: "composer", bin: "composer", description: "Dependency manager for PHP projects.", url: "https://getcomposer.org", category: "Runtime" },
  python: { pkg: "python", bin: "python3", description: "Python 3 interpreter and standard tooling.", url: "https://www.python.org", category: "Runtime" },
  "node-lts": { pkg: "node-lts", bin: "node", description: "Node.js LTS JavaScript runtime.", url: "https://nodejs.org", category: "Runtime" },
  bun: { pkg: "bun", bin: "bun", description: "Fast all-in-one JavaScript runtime, test runner, and bundler.", url: "https://bun.sh", category: "Runtime" },
  ffmpeg: { pkg: "ffmpeg", bin: "ffmpeg", description: "Complete audio and video processing CLI toolkit.", url: "https://ffmpeg.org", category: "Media" },
  sqlite: { pkg: "sqlite", bin: "sqlite3", description: "Lightweight embedded SQL database CLI.", url: "https://www.sqlite.org", category: "Data" },
  curl: { pkg: "curl", bin: "curl", description: "Command-line tool for transferring data with URLs.", url: "https://curl.se", category: "Network" },
  wget: { pkg: "wget", bin: "wget", description: "Non-interactive network file downloader.", url: "https://www.gnu.org/software/wget/", category: "Network" },
  tree: { pkg: "tree", bin: "tree", description: "Recursive indented directory listing command.", url: "https://gitlab.com/OldManProgrammer/unix-tree", category: "Files" },
  htop: { pkg: "htop", bin: "htop", replaces: "top", description: "Interactive process viewer.", url: "https://htop.dev", category: "System" },
  btop: { pkg: "btop", bin: "btop", replaces: "top", description: "Resource monitor with CPU, memory, disks, and network graphs.", url: "https://github.com/aristocratos/btop", category: "System" },
  tmux: { pkg: "tmux", bin: "tmux", description: "Terminal multiplexer for persistent sessions and panes.", url: "https://github.com/tmux/tmux", category: "Terminal" },
  neovim: { pkg: "neovim", bin: "nvim", replaces: "vim", description: "Hyperextensible terminal-based code editor.", url: "https://github.com/neovim/neovim", category: "Editor" },
  yq: { pkg: "yq", bin: "yq", description: "Portable command-line YAML, JSON, and XML processor.", url: "https://github.com/mikefarah/yq", category: "Data" },
  just: { pkg: "just", bin: "just", replaces: "make", description: "Handy command runner for project recipes.", url: "https://github.com/casey/just", category: "Dev" },
  hyperfine: { pkg: "hyperfine", bin: "hyperfine", replaces: "time", description: "Command-line benchmarking tool with statistical summaries.", url: "https://github.com/sharkdp/hyperfine", category: "Dev" },
}

const BIN_TO_PKG: Record<string, AllowlistedTermuxTool> = {}
for (const entry of Object.values(ALLOWLISTED_TERMUX_PACKAGES)) {
  BIN_TO_PKG[entry.pkg.toLowerCase()] = entry
  BIN_TO_PKG[entry.bin.toLowerCase()] = entry
}

export function resolveAllowlistedTool(binOrPkg: string): AllowlistedTermuxTool | null {
  const key = String(binOrPkg || "").trim().toLowerCase()
  if (!key || !/^[a-z0-9._-]+$/.test(key)) return null
  return BIN_TO_PKG[key] || null
}

export function isBinaryInstalled(binName: string, extraDirs: string[] = []): boolean {
  const clean = String(binName || "").trim()
  if (!clean || !/^[a-zA-Z0-9._+-]+$/.test(clean)) return false
  const dirs = new Set<string>(extraDirs.filter(Boolean))
  const prefix = process.env.PREFIX?.trim()
  if (prefix) dirs.add(join(prefix, "bin"))
  const pathEnv = process.env.PATH || ""
  for (const d of pathEnv.split(":")) {
    if (d.trim()) dirs.add(d.trim())
  }
  for (const dir of dirs) {
    if (existsSync(join(dir, clean))) return true
  }
  return false
}

export function parseModernCliMarkdown(
  markdown: string,
  sourceLabel: string,
  sourceTag: string,
): ToolCatalogEntry[] {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n")
  const items: ToolCatalogEntry[] = []
  const seen = new Set<string>()
  let currentCategory = "Modern CLI"

  for (const rawLine of lines) {
    const line = rawLine.trim()
    const heading = line.match(/^#{2,4}\s+(.+)$/)
    if (heading) {
      const cat = heading[1].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").trim()
      if (cat && cat.length <= 48 && !/contents|license|contributing|install/i.test(cat)) {
        currentCategory = cat
      }
      continue
    }
    const bullet = line.match(/^[-*]\s+(?:\*\*|__)?\[`?([^\]`]+)`?\]\((https?:\/\/[^)\s]+)\)(?:\*\*|__)?(?:\s*[-–—:]\s*(.+))?$/)
    if (!bullet) continue
    const rawName = bullet[1].replace(/[*_`]/g, "").trim()
    const url = bullet[2].trim()
    const rawDesc = (bullet[3] || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim()
    const key = rawName.toLowerCase()
    if (!rawName || rawName.length > 40 || seen.has(key)) continue
    seen.add(key)

    const allowed = resolveAllowlistedTool(rawName)
    const replacesMatch = rawDesc.match(/\b(?:replacement for|alternative to|replaces)\s+`?([a-z0-9_-]+)`?/i)
    const binary = allowed?.bin || key.replace(/[^a-z0-9_-]/g, "")
    items.push({
      id: `tool-cli-${key.replace(/[^a-z0-9_-]/g, "-")}`,
      name: allowed ? allowed.pkg : rawName,
      description: (rawDesc || allowed?.description || `Modern CLI utility (${rawName})`).slice(0, 260),
      kind: "cli",
      source: sourceLabel,
      sources: [sourceTag],
      url,
      binary,
      ...(allowed ? { pkgName: allowed.pkg } : {}),
      replaces: allowed?.replaces || (replacesMatch ? replacesMatch[1] : undefined),
      category: allowed?.category || currentCategory,
      installed: false,
      installable: Boolean(allowed),
    })
  }
  return items
}

function getAllowlistedSeedEntries(): ToolCatalogEntry[] {
  return Object.values(ALLOWLISTED_TERMUX_PACKAGES).map((t) => ({
    id: `tool-cli-${t.pkg}`,
    name: t.pkg,
    description: t.description,
    kind: "cli" as const,
    source: "Termux Allowlist",
    sources: ["Termux"],
    url: t.url,
    binary: t.bin,
    pkgName: t.pkg,
    ...(t.replaces ? { replaces: t.replaces } : {}),
    category: t.category,
    installed: false,
    installable: true,
  }))
}

function getBuiltinCoreEntries(): ToolCatalogEntry[] {
  return listCoreMcpTools().map((t) => ({
    id: `tool-builtin-${t.name}`,
    name: t.name,
    description: t.description || "Built-in FREE-CODE core AI tool.",
    kind: "builtin" as const,
    source: "freecode-core",
    sources: ["Built-in AI"],
    category: "Built-in AI",
    installed: true,
    installable: false,
  }))
}

function getDeferredMcpEntries(): ToolCatalogEntry[] {
  const out: ToolCatalogEntry[] = []
  try {
    const idx = readToolIndex()
    for (const [server, info] of Object.entries(idx.servers || {})) {
      for (const tool of info.tools || []) {
        out.push({
          id: `tool-deferred-${server}-${tool.name}`.replace(/[^a-zA-Z0-9_-]/g, "-"),
          name: `${server}:${tool.name}`,
          description: tool.summary || `Deferred MCP tool from ${server}.`,
          kind: "deferred",
          source: server,
          sources: ["Deferred MCP"],
          category: "Deferred MCP",
          installed: true,
          installable: false,
          estTokens: tool.estTokens,
        })
      }
    }
  } catch {
    // ignore missing tool index
  }
  return out
}

function mergeToolEntries(entries: ToolCatalogEntry[]): ToolCatalogEntry[] {
  const map = new Map<string, ToolCatalogEntry>()
  for (const e of entries) {
    const key = e.kind === "cli" ? `cli:${(e.pkgName || e.name).toLowerCase()}` : `id:${e.id}`
    const prev = map.get(key)
    if (!prev) {
      map.set(key, { ...e, sources: Array.from(new Set(e.sources)) })
      continue
    }
    map.set(key, {
      ...prev,
      description:
        e.description.length > prev.description.length && prev.description.startsWith("Modern CLI utility")
          ? e.description
          : prev.description,
      sources: Array.from(new Set([...prev.sources, ...e.sources])),
      pkgName: prev.pkgName || e.pkgName,
      binary: prev.binary || e.binary,
      replaces: prev.replaces || e.replaces,
      url: prev.url || e.url,
      installable: Boolean(prev.installable || e.installable),
      category: prev.category || e.category,
    })
  }
  return Array.from(map.values())
}

async function fetchAwesomeCliTools(
  forceRefresh = false,
): Promise<{ items: ToolCatalogEntry[]; live: boolean }> {
  const results = await Promise.all(
    AWESOME_TOOL_FEEDS.map(async (feed) => {
      const cacheKey = `awesome_${feed.id}`
      if (!forceRefresh) {
        const cached = readCatalogCache<ToolCatalogEntry[]>(CACHE_NS, cacheKey, AWESOME_CACHE_TTL_MS)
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
          const items = parseModernCliMarkdown(md, feed.label, feed.sourceTag)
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
  const combined: ToolCatalogEntry[] = []
  let live = false
  for (const r of results) {
    if (r.live) live = true
    combined.push(...r.items)
  }
  return { items: mergeToolEntries(combined), live }
}

let toolsIndexerRegistered = false
export function initToolsLibraryIndexer(): void {
  if (toolsIndexerRegistered) return
  toolsIndexerRegistered = true
  registerLibrarySyncRunner("tools", async ({ mode }) => {
    const cliAwesome = await fetchAwesomeCliTools(mode === "full")
    const merged = mergeToolEntries([
      ...getAllowlistedSeedEntries(),
      ...cliAwesome.items,
      ...getBuiltinCoreEntries(),
      ...getDeferredMcpEntries(),
    ])
    return {
      items: merged as unknown as Array<Record<string, unknown>>,
      lastPushedCursor: new Date().toISOString().slice(0, 10),
      getKey: (it) => String(it.id || "").toLowerCase(),
    }
  })
}

export async function queryToolsLibraryCatalog(opts: {
  q?: string
  filter?: string
  forceRefresh?: boolean
  extraBinDirs?: string[]
} = {}): Promise<ToolCatalogResponse> {
  const q = String(opts.q || "").trim()
  const qLower = q.toLowerCase()
  const filter: ToolFilter =
    opts.filter === "cli" ||
    opts.filter === "builtin" ||
    opts.filter === "deferred" ||
    opts.filter === "installed" ||
    opts.filter === "missing"
      ? opts.filter
      : "all"
  const forceRefresh = Boolean(opts.forceRefresh)

  initToolsLibraryIndexer()
  const localIndexed = searchLocalIndex<ToolCatalogEntry & Record<string, unknown>>("tools", q).items
  scheduleBackgroundSync("tools")

  const awesomeRes = await fetchAwesomeCliTools(forceRefresh)
  const builtins = getBuiltinCoreEntries()
  const deferred = getDeferredMcpEntries()
  const seeds = getAllowlistedSeedEntries()

  const merged = mergeToolEntries([
    ...seeds,
    ...awesomeRes.items,
    ...builtins,
    ...deferred,
    ...localIndexed,
  ]).map((item) => {
    if (item.kind !== "cli") return item
    const installed = Boolean(item.binary && isBinaryInstalled(item.binary, opts.extraBinDirs))
    return { ...item, installed }
  })

  try {
    upsertIndexItems(
      "tools",
      merged as unknown as Array<Record<string, unknown>>,
      { mode: "incremental", getKey: (it) => String(it.id || "").toLowerCase(), emit: false },
    )
  } catch {
    // ignore disk errors
  }

  let filtered = merged
  if (qLower) {
    const tokens = qLower.split(/\s+/).filter(Boolean)
    filtered = filtered.filter((it) => {
      const hay = `${it.name} ${it.description} ${it.replaces || ""} ${it.binary || ""} ${it.category || ""} ${it.source}`.toLowerCase()
      return tokens.every((tok) => hay.includes(tok))
    })
  }
  if (filter === "cli") filtered = filtered.filter((it) => it.kind === "cli")
  else if (filter === "builtin") filtered = filtered.filter((it) => it.kind === "builtin")
  else if (filter === "deferred") filtered = filtered.filter((it) => it.kind === "deferred")
  else if (filter === "installed") filtered = filtered.filter((it) => it.installed)
  else if (filter === "missing") filtered = filtered.filter((it) => !it.installed)

  filtered.sort((a, b) => {
    if (Boolean(b.installable) !== Boolean(a.installable)) return Number(Boolean(b.installable)) - Number(Boolean(a.installable))
    if (Boolean(a.installed) !== Boolean(b.installed)) return Number(a.installed) - Number(b.installed)
    return a.name.localeCompare(b.name)
  })

  return {
    items: filtered,
    awesomeLive: awesomeRes.live,
    totalItems: filtered.length,
    sourceCounts: {
      cli: merged.filter((m) => m.kind === "cli").length,
      builtin: builtins.length,
      deferred: deferred.length,
      installed: merged.filter((m) => m.installed).length,
    },
  }
}

export async function installAllowlistedTermuxTool(
  binOrPkg: string,
  opts: {
    execFileFn?: typeof execFile
    extraBinDirs?: string[]
  } = {},
): Promise<{
  ok: boolean
  status?: number
  pkg?: string
  binary?: string
  installed?: boolean
  output?: string
  error?: string
}> {
  const allowed = resolveAllowlistedTool(binOrPkg)
  if (!allowed) {
    return {
      ok: false,
      status: 400,
      error: `Package "${String(binOrPkg || "").trim()}" is not in the safe Termux allowlist.`,
    }
  }
  if (isBinaryInstalled(allowed.bin, opts.extraBinDirs)) {
    return {
      ok: true,
      pkg: allowed.pkg,
      binary: allowed.bin,
      installed: true,
      output: `${allowed.pkg} (${allowed.bin}) is already installed.`,
    }
  }

  const runExec = opts.execFileFn || execFile
  const prefix = process.env.PREFIX?.trim()
  const pkgBin = prefix && existsSync(join(prefix, "bin", "pkg")) ? join(prefix, "bin", "pkg") : "pkg"

  const execRes = await new Promise<{ ok: boolean; stdout: string; stderr: string }>((resolve) => {
    runExec(
      pkgBin,
      ["install", "-y", allowed.pkg],
      { timeout: 120_000, env: process.env },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout || "").trim().slice(-600),
          stderr: String(stderr || err?.message || "").trim().slice(-600),
        })
      },
    )
  })

  if (!execRes.ok) {
    return {
      ok: false,
      status: 502,
      pkg: allowed.pkg,
      binary: allowed.bin,
      installed: false,
      error: execRes.stderr || `Failed to install ${allowed.pkg} via pkg.`,
    }
  }

  const nowInstalled = isBinaryInstalled(allowed.bin, opts.extraBinDirs)
  return {
    ok: true,
    pkg: allowed.pkg,
    binary: allowed.bin,
    installed: nowInstalled,
    output: execRes.stdout || `Installed ${allowed.pkg}.`,
  }
}
