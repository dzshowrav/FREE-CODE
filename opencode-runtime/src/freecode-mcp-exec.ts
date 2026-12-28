/**
 * next13.md Phase 1: Direct-Node MCP Launcher, Package Resolver & Error Diagnostics
 *
 * Fixes Android `exit code 127` (`sh: 1: mcp-server-*: not found`) caused by npm stdio
 * MCP binaries carrying `#!/usr/bin/env node` while Android has no `/usr/bin/env` and
 * FREE-CODE intentionally strips `LD_PRELOAD=libtermux-exec.so`.
 *
 * Resolves `npx -y <pkg> ...args` into direct `["<PREFIX>/bin/node", "<abs-entry.js>", ...args]`:
 * - Zero `/usr/bin/env` dependency
 * - Zero `npm notice run <workspace>@<ver> npx` spam
 * - Zero execution from `noexec` `/storage/emulated/0`
 * - Instant startup (skips npx resolution on every MCP launch)
 */
import { execFile } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join, resolve, sep } from "node:path"

export interface ParsedNpxCommand {
  pkgSpec: string
  pkgName: string
  binName?: string
  passArgs: string[]
}

export interface ResolvedNpmBin {
  nodeBin: string
  entryPath: string
  pkgDir: string
  resolvedFrom: "prefix" | "npx-cache" | "extra"
  isNodeScript: boolean
}

export interface NormalizedMcpResult {
  config: Record<string, unknown>
  changed: boolean
  resolvedDirectNode: boolean
  pkgSpec?: string
  entryPath?: string
  resolvedFrom?: "prefix" | "npx-cache" | "extra"
  error?: string
}

export interface DiagnosedMcpError {
  isEnvShebangError: boolean
  summary: string
  hint?: string
  cleanedError: string
}

const SHARED_STORAGE_PREFIXES = [
  "/storage/emulated/",
  "/sdcard/",
  "/mnt/media_rw/",
  "/mnt/installer/",
]

export function isSharedStoragePath(p: string): boolean {
  const norm = p.replace(/\\/g, "/")
  return SHARED_STORAGE_PREFIXES.some((prefix) => norm.startsWith(prefix))
}

export function stripVersionFromPkgSpec(spec: string): string {
  const trimmed = spec.trim()
  if (!trimmed) return ""
  if (trimmed.startsWith("@")) {
    const slash = trimmed.indexOf("/")
    if (slash === -1) return trimmed
    const atAfterScope = trimmed.indexOf("@", slash + 1)
    return atAfterScope === -1 ? trimmed : trimmed.slice(0, atAfterScope)
  }
  const at = trimmed.indexOf("@")
  return at === -1 ? trimmed : trimmed.slice(0, at)
}

export function parseNpxCommand(cmd: unknown): ParsedNpxCommand | null {
  if (!Array.isArray(cmd) || cmd.length < 2) return null
  const parts = cmd.filter((x): x is string => typeof x === "string")
  if (parts.length < 2) return null

  const firstBase = basename(parts[0].trim()).toLowerCase()
  if (firstBase !== "npx" && firstBase !== "npx.cmd") return null

  let i = 1
  let explicitPkg: string | undefined
  while (i < parts.length) {
    const tok = parts[i]
    if (tok === "-y" || tok === "--yes" || tok === "--no-install" || tok === "-q" || tok === "--quiet") {
      i += 1
      continue
    }
    if (tok === "-p" || tok === "--package") {
      explicitPkg = parts[i + 1]
      i += 2
      continue
    }
    if (tok.startsWith("--package=")) {
      explicitPkg = tok.slice("--package=".length)
      i += 1
      continue
    }
    if (tok === "--") {
      i += 1
      break
    }
    if (tok.startsWith("-")) {
      i += 1
      continue
    }
    break
  }

  if (explicitPkg) {
    const pkgSpec = explicitPkg.trim()
    const pkgName = stripVersionFromPkgSpec(pkgSpec)
    if (!pkgName) return null
    const binName = parts[i]?.trim() || undefined
    const passArgs = binName ? parts.slice(i + 1) : parts.slice(i)
    return { pkgSpec, pkgName, binName, passArgs }
  }

  const pkgSpec = parts[i]?.trim()
  if (!pkgSpec) return null
  const pkgName = stripVersionFromPkgSpec(pkgSpec)
  if (!pkgName) return null
  return { pkgSpec, pkgName, passArgs: parts.slice(i + 1) }
}

function isNodeEntryFile(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return true
  try {
    const head = readFileSync(filePath, "utf8").slice(0, 128)
    const firstLine = head.split(/\r?\n/, 1)[0] || ""
    return firstLine.startsWith("#!") && /\bnode\b/.test(firstLine)
  } catch {
    return false
  }
}

function resolveBinFromPackageDir(
  pkgDir: string,
  pkgName: string,
  binName: string | undefined,
  nodeBin: string,
  resolvedFrom: "prefix" | "npx-cache" | "extra",
): ResolvedNpmBin | null {
  if (!pkgDir || isSharedStoragePath(pkgDir)) return null
  const pkgJsonPath = join(pkgDir, "package.json")
  if (!existsSync(pkgJsonPath)) return null

  try {
    const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
      name?: string
      bin?: string | Record<string, string>
      main?: string
    }
    let relEntry: string | undefined
    if (typeof pkg.bin === "string") {
      relEntry = pkg.bin
    } else if (pkg.bin && typeof pkg.bin === "object") {
      const entries = Object.entries(pkg.bin).filter(([, v]) => typeof v === "string" && v.trim())
      const shortName = pkgName.includes("/") ? pkgName.split("/").pop() || pkgName : pkgName
      const matched =
        (binName && entries.find(([k]) => k === binName)) ||
        entries.find(([k]) => k === shortName) ||
        entries[0]
      if (matched) relEntry = matched[1]
    }
    if (!relEntry) return null

    const safePkgRoot = resolve(pkgDir)
    const entryPath = resolve(safePkgRoot, relEntry)
    if (entryPath !== safePkgRoot && !entryPath.startsWith(safePkgRoot + sep)) return null
    if (!existsSync(entryPath) || isSharedStoragePath(entryPath)) return null

    return {
      nodeBin,
      entryPath,
      pkgDir: safePkgRoot,
      resolvedFrom,
      isNodeScript: isNodeEntryFile(entryPath),
    }
  } catch {
    return null
  }
}

export function resolveInstalledNpmBin(
  pkgName: string,
  binName?: string,
  prefix = process.env.PREFIX || "",
  home = process.env.HOME || homedir(),
  extraSearchDirs: string[] = [],
): ResolvedNpmBin | null {
  const cleanName = pkgName.trim()
  if (!cleanName || cleanName.includes("..") || cleanName.includes("\\")) return null

  const candidateNode = prefix ? join(prefix, "bin", "node") : ""
  const nodeBin = candidateNode && existsSync(candidateNode) ? candidateNode : "node"

  const roots: Array<{ dir: string; from: "prefix" | "npx-cache" | "extra" }> = []
  if (prefix) {
    roots.push({ dir: join(prefix, "lib", "node_modules", cleanName), from: "prefix" })
  }
  const npxRoot = home ? join(home, ".npm", "_npx") : ""
  if (npxRoot && existsSync(npxRoot)) {
    try {
      for (const entry of readdirSync(npxRoot)) {
        roots.push({ dir: join(npxRoot, entry, "node_modules", cleanName), from: "npx-cache" })
      }
    } catch {
      // ignore unreadable cache dirs
    }
  }
  for (const extra of extraSearchDirs) {
    roots.push({ dir: join(extra, "node_modules", cleanName), from: "extra" })
  }

  for (const r of roots) {
    const resolved = resolveBinFromPackageDir(r.dir, cleanName, binName, nodeBin, r.from)
    if (resolved) return resolved
  }
  return null
}

export async function ensureNpmMcpPackage(
  pkgSpec: string,
  prefix = process.env.PREFIX || "",
  home = process.env.HOME || homedir(),
  options?: { binName?: string; timeoutMs?: number; extraSearchDirs?: string[] },
): Promise<ResolvedNpmBin> {
  const pkgName = stripVersionFromPkgSpec(pkgSpec)
  const existing = resolveInstalledNpmBin(pkgName, options?.binName, prefix, home, options?.extraSearchDirs)
  if (existing) return existing

  const npmBin = prefix && existsSync(join(prefix, "bin", "npm")) ? join(prefix, "bin", "npm") : "npm"
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.LD_PRELOAD
  if (prefix) {
    env.npm_config_prefix = prefix
    env.PATH = `${join(prefix, "bin")}:/system/bin:/system/xbin`
  }
  if (home) {
    env.npm_config_cache = join(home, ".npm")
  }
  env.npm_config_loglevel = "error"

  const args = ["install", "--global", "--no-fund", "--no-audit", "--loglevel=error"]
  if (prefix) args.push("--prefix", prefix)
  args.push(pkgSpec)

  await new Promise<void>((resolveOk, rejectErr) => {
    execFile(
      npmBin,
      args,
      {
        cwd: home && existsSync(home) ? home : undefined,
        env,
        timeout: options?.timeoutMs ?? 90_000,
        maxBuffer: 1024 * 1024,
      },
      (err, _stdout, stderr) => {
        if (err) {
          rejectErr(new Error(stripNpmNoticeLines(stderr || err.message) || `npm install failed for ${pkgSpec}`))
          return
        }
        resolveOk()
      },
    )
  })

  const after = resolveInstalledNpmBin(pkgName, options?.binName, prefix, home, options?.extraSearchDirs)
  if (!after) {
    throw new Error(`Installed ${pkgSpec} but could not resolve its executable bin entry.`)
  }
  return after
}

export async function normalizeMcpServerConfig(
  cfg: Record<string, unknown>,
  options?: {
    prefix?: string
    home?: string
    activeRoot?: string
    allowInstall?: boolean
    extraSearchDirs?: string[]
  },
): Promise<NormalizedMcpResult> {
  if (cfg.type === "remote" || !Array.isArray(cfg.command)) {
    return { config: cfg, changed: false, resolvedDirectNode: false }
  }
  const parsed = parseNpxCommand(cfg.command)
  if (!parsed) {
    return { config: cfg, changed: false, resolvedDirectNode: false }
  }

  const prefix = options?.prefix ?? (process.env.PREFIX || "")
  const home = options?.home ?? (process.env.HOME || homedir())
  const allowInstall = options?.allowInstall !== false

  const passArgs = [...parsed.passArgs]
  if (
    parsed.pkgName === "@modelcontextprotocol/server-filesystem" &&
    options?.activeRoot &&
    passArgs.length === 1 &&
    passArgs[0] === "."
  ) {
    passArgs[0] = options.activeRoot
  }

  try {
    const resolved = allowInstall
      ? await ensureNpmMcpPackage(parsed.pkgSpec, prefix, home, {
          binName: parsed.binName,
          extraSearchDirs: options?.extraSearchDirs,
        })
      : resolveInstalledNpmBin(parsed.pkgName, parsed.binName, prefix, home, options?.extraSearchDirs)

    if (!resolved) {
      return {
        config: cfg,
        changed: false,
        resolvedDirectNode: false,
        pkgSpec: parsed.pkgSpec,
      }
    }

    const nextCmd = resolved.isNodeScript
      ? [resolved.nodeBin, resolved.entryPath, ...passArgs]
      : [resolved.entryPath, ...passArgs]

    const prevCmd = cfg.command as string[]
    const changed = prevCmd.length !== nextCmd.length || prevCmd.some((v, idx) => v !== nextCmd[idx])

    const nextEnv =
      typeof cfg.env === "object" && cfg.env !== null
        ? { ...(cfg.env as Record<string, string>) }
        : undefined
    if (nextEnv && "LD_PRELOAD" in nextEnv) {
      delete nextEnv.LD_PRELOAD
    }

    const nextCfg: Record<string, unknown> = {
      ...cfg,
      command: nextCmd,
      ...(nextEnv ? { env: nextEnv } : {}),
    }

    return {
      config: nextCfg,
      changed,
      resolvedDirectNode: resolved.isNodeScript,
      pkgSpec: parsed.pkgSpec,
      entryPath: resolved.entryPath,
      resolvedFrom: resolved.resolvedFrom,
    }
  } catch (err) {
    return {
      config: cfg,
      changed: false,
      resolvedDirectNode: false,
      pkgSpec: parsed.pkgSpec,
      error: (err as Error).message || `Failed to resolve ${parsed.pkgSpec}`,
    }
  }
}

export function stripNpmNoticeLines(text: string): string {
  return String(text || "")
    .split(/\r?\n/)
    .filter((line) => !/^\s*npm notice\b/i.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
}

export function diagnoseMcpError(errText: string): DiagnosedMcpError {
  const raw = String(errText || "").trim()
  const cleanedError = stripNpmNoticeLines(raw) || raw
  const isEnvShebangError =
    /exit(?:ed)?\s+with\s+code\s+127\b/i.test(raw) ||
    /bad interpreter/i.test(raw) ||
    /\/usr\/bin\/env/i.test(raw) ||
    /sh:\s*\d+:.*:\s*not found/i.test(raw)

  if (isEnvShebangError) {
    return {
      isEnvShebangError: true,
      summary: cleanedError || "MCP server exited with code 127",
      hint: "Android is missing /usr/bin/env for npx binaries — tap Repair to switch to direct Node launch.",
      cleanedError,
    }
  }

  return {
    isEnvShebangError: false,
    summary: cleanedError,
    cleanedError,
  }
}
