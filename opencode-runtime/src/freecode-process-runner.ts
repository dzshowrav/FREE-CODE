/**
 * FREE-CODE Managed Multi-Language App Process Runner (`next24.md` Phase 2)
 *
 * Launches proxy-backed apps (Node, Bun, Deno, Python, Go, Rust, Ruby, Java, .NET, PHP)
 * with ZERO shell interpolation: strict allowlisted runtime executable + safe argv
 * tokenization + log FD capture + graceful SIGTERM -> SIGKILL cleanup.
 */
import { spawn } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { normalizeAbsoluteDir, validateSiteSlug } from "./freecode-stack-config"

export const ALLOWED_APP_RUNTIMES = new Set([
  "node",
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "deno",
  "python",
  "python3",
  "uvicorn",
  "gunicorn",
  "go",
  "cargo",
  "ruby",
  "bundle",
  "java",
  "dotnet",
  "php",
])

/**
 * Splits a command string into `[bin, args]` without invoking a shell.
 * Rejects shell metacharacters (`;`, `|`, `&&`, `||`, backticks, `$()`, redirects).
 */
export function parseSafeAppCommand(raw: string): { bin: string; args: string[] } {
  const clean = String(raw || "").trim()
  if (!clean) throw new Error("App command cannot be empty.")
  if (/[;&|`$<>()\n\r]/.test(clean)) {
    throw new Error("Shell chaining or redirection characters are not allowed in managed app commands.")
  }
  const tokens: string[] = []
  let cur = ""
  let quote: "'" | '"' | null = null
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === "'" || ch === '"') {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur)
        cur = ""
      }
    } else {
      cur += ch
    }
  }
  if (quote) throw new Error("Unterminated quote in app command.")
  if (cur) tokens.push(cur)
  if (tokens.length === 0) throw new Error("App command cannot be empty.")

  const bin = tokens[0]
  const baseName = bin.split("/").pop()?.toLowerCase() || ""
  if (!ALLOWED_APP_RUNTIMES.has(baseName)) {
    throw new Error(
      `Runtime "${baseName}" is not in the managed allowlist (${Array.from(ALLOWED_APP_RUNTIMES).join(", ")}).`,
    )
  }
  return { bin, args: tokens.slice(1) }
}

function getSitePidPath(prefix: string, slug: string): string {
  return join(resolve(prefix), "var", "run", `site-${validateSiteSlug(slug)}.pid`)
}

export function getSiteLogPath(prefix: string, slug: string): string {
  return join(resolve(prefix), "var", "log", "sites", `${validateSiteSlug(slug)}.log`)
}

export function readSiteProcessPid(prefix: string, slug: string): number | null {
  const pidFile = getSitePidPath(prefix, slug)
  if (!existsSync(pidFile)) return null
  try {
    const pid = Number.parseInt(readFileSync(pidFile, "utf8").trim(), 10)
    if (!Number.isInteger(pid) || pid <= 1) {
      unlinkSync(pidFile)
      return null
    }
    process.kill(pid, 0)
    return pid
  } catch {
    try {
      unlinkSync(pidFile)
    } catch {}
    return null
  }
}

export async function startSiteProcess(opts: {
  slug: string
  command: string
  cwd: string
  prefix: string
  extraEnv?: Record<string, string>
}): Promise<{ ok: boolean; pid?: number; logPath: string; error?: string }> {
  const slug = validateSiteSlug(opts.slug)
  const cwd = normalizeAbsoluteDir(opts.cwd)
  const p = resolve(opts.prefix)
  const pidFile = getSitePidPath(p, slug)
  const logPath = getSiteLogPath(p, slug)

  const existing = readSiteProcessPid(p, slug)
  if (existing) return { ok: true, pid: existing, logPath }

  const { bin, args } = parseSafeAppCommand(opts.command)
  mkdirSync(join(p, "var", "run"), { recursive: true })
  mkdirSync(join(p, "var", "log", "sites"), { recursive: true })
  const logFd = openSync(logPath, "a")

  return new Promise((resolvePromise) => {
    let settled = false
    const finish = (res: { ok: boolean; pid?: number; logPath: string; error?: string }) => {
      if (settled) return
      settled = true
      resolvePromise(res)
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, args, {
        cwd,
        detached: true,
        stdio: ["ignore", logFd, logFd],
        env: { ...process.env, ...(opts.extraEnv || {}) },
      })
    } catch (err) {
      try {
        closeSync(logFd)
      } catch {}
      finish({ ok: false, logPath, error: (err as Error).message })
      return
    }
    try {
      closeSync(logFd)
    } catch {}
    if (child.pid) {
      writeFileSync(pidFile, `${child.pid}\n`, { mode: 0o644 })
    }
    child.once("error", (err) => {
      try {
        unlinkSync(pidFile)
      } catch {}
      finish({ ok: false, logPath, error: err.message })
    })
    child.unref()
    setTimeout(() => {
      const live = readSiteProcessPid(p, slug)
      if (!live) finish({ ok: false, logPath, error: `${slug} exited immediately — check ${logPath}` })
      else finish({ ok: true, pid: live, logPath })
    }, 250)
  })
}

export async function stopSiteProcess(prefix: string, slug: string, waitMs = 2500): Promise<void> {
  const pidFile = getSitePidPath(prefix, slug)
  const pid = readSiteProcessPid(prefix, slug)
  if (!pid) return
  try {
    process.kill(pid, "SIGTERM")
  } catch {
    return
  }
  const deadline = Date.now() + waitMs
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0)
    } catch {
      try {
        unlinkSync(pidFile)
      } catch {}
      return
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  try {
    process.kill(pid, "SIGKILL")
  } catch {}
  try {
    unlinkSync(pidFile)
  } catch {}
}
