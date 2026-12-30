/**
 * FREE-CODE Termux-Native Playwright & Chromium Installer (`next24.md` Phase 6)
 *
 * Uses official Termux `x11-repo` packages (`chromium` 159.x, `playwright` 1.66.x,
 * `xorg-server-xvfb`) — NEVER downloads desktop glibc Linux Chromium!
 * Chromium is download-only (excluded from APK packs) and cached permanently.
 */
import { execFile, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"

export const CHROMIUM_LAUNCH_ARGS = [
  "--headless=new",
  "--no-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-software-rasterizer",
  "--mute-audio",
] as const

export interface ChromiumProbeResult {
  chromiumInstalled: boolean
  chromiumBin: string | null
  playwrightInstalled: boolean
  xvfbInstalled: boolean
  ready: boolean
}

export function findChromiumBinary(prefix: string): string | null {
  const p = resolve(prefix)
  const candidates = [
    join(p, "bin", "chromium-browser"),
    join(p, "bin", "chromium"),
    join(p, "lib", "chromium", "chrome"),
  ]
  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  return null
}

export function isPlaywrightPackageInstalled(prefix: string): boolean {
  const p = resolve(prefix)
  return (
    existsSync(join(p, "lib", "node_modules", "playwright", "index.js")) ||
    existsSync(join(p, "lib", "node_modules", "playwright-core", "index.js"))
  )
}

export function probeTermuxPlaywright(prefix: string): ChromiumProbeResult {
  const p = resolve(prefix)
  const chromiumBin = findChromiumBinary(p)
  const playwrightInstalled = isPlaywrightPackageInstalled(p)
  const xvfbInstalled = existsSync(join(p, "bin", "Xvfb"))
  return {
    chromiumInstalled: Boolean(chromiumBin),
    chromiumBin,
    playwrightInstalled,
    xvfbInstalled,
    ready: Boolean(chromiumBin && playwrightInstalled),
  }
}

export function buildPlaywrightEnv(prefix: string, baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const chromiumBin = findChromiumBinary(prefix)
  return {
    ...baseEnv,
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
    ...(chromiumBin ? { CHROME_PATH: chromiumBin, PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: chromiumBin } : {}),
  }
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== "http:" && u.protocol !== "https:") return false
    const h = u.hostname.toLowerCase()
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]"
  } catch {
    return false
  }
}

function runSpawnStream(
  bin: string,
  args: string[],
  timeoutMs: number,
  onLine?: (line: string) => void,
): Promise<{ ok: boolean; output: string; error?: string }> {
  return new Promise((resolvePromise) => {
    const lines: string[] = []
    let rem = ""
    let done = false
    const finish = (ok: boolean, error?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (rem.trim()) {
        lines.push(rem.trim())
        onLine?.(rem.trim())
      }
      resolvePromise({ ok, output: lines.join("\n").slice(-8000), error })
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], env: process.env })
    } catch (err) {
      finish(false, (err as Error).message)
      return
    }
    const timer = setTimeout(() => {
      try {
        child.kill("SIGTERM")
      } catch {}
      finish(false, `Timed out after ${Math.round(timeoutMs / 1000)}s`)
    }, timeoutMs)
    const onData = (buf: Buffer) => {
      const text = rem + buf.toString("utf8")
      const parts = text.split(/\r?\n|\r/)
      rem = parts.pop() ?? ""
      for (const raw of parts) {
        const clean = raw.trim()
        if (!clean) continue
        lines.push(clean)
        onLine?.(clean)
      }
    }
    child.stdout?.on("data", onData)
    child.stderr?.on("data", onData)
    child.on("error", (err) => finish(false, err.message))
    child.on("close", (code) => {
      if (code === 0) finish(true)
      else finish(false, lines.slice(-3).join(" | ") || `Exited with code ${String(code)}`)
    })
  })
}

export async function smokeTestChromium(chromiumBin: string): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolvePromise) => {
    execFile(
      chromiumBin,
      [...CHROMIUM_LAUNCH_ARGS, "--dump-dom", "about:blank"],
      { timeout: 15_000, env: process.env },
      (err, stdout, stderr) => {
        const combined = [String(stdout || ""), String(stderr || "")].join("\n").trim()
        resolvePromise({ ok: !err && /<html/i.test(combined), output: combined.slice(0, 600) })
      },
    )
  })
}

export async function installTermuxChromium(
  prefix: string,
  onProgress?: (msg: string, pct: number, line?: string) => void,
): Promise<{ ok: boolean; probe: ChromiumProbeResult; output: string; error?: string }> {
  const p = resolve(prefix)
  const pkgBin = existsSync(join(p, "bin", "pkg")) ? join(p, "bin", "pkg") : "pkg"
  const logs: string[] = []

  onProgress?.("Enabling x11-repo...", 10)
  const repoRes = await runSpawnStream(pkgBin, ["install", "-y", "x11-repo"], 120_000, (line) => {
    logs.push(line)
    onProgress?.("Enabling x11-repo...", 20, line)
  })
  if (!repoRes.ok) {
    return { ok: false, probe: probeTermuxPlaywright(p), output: logs.join("\n").slice(-8000), error: repoRes.error }
  }

  onProgress?.("Installing Termux Chromium & Playwright (~230 MB)...", 30)
  const instRes = await runSpawnStream(
    pkgBin,
    ["install", "-y", "chromium", "playwright", "xorg-server-xvfb"],
    600_000,
    (line) => {
      logs.push(line)
      onProgress?.("Installing Chromium & Playwright...", 65, line)
    },
  )
  const probe = probeTermuxPlaywright(p)
  if (!instRes.ok || !probe.chromiumBin) {
    return {
      ok: false,
      probe,
      output: logs.join("\n").slice(-8000),
      error: instRes.error || "Chromium binary missing after install.",
    }
  }

  onProgress?.("Running headless Chromium smoke test...", 90)
  const smoke = await smokeTestChromium(probe.chromiumBin)
  if (!smoke.ok) {
    return {
      ok: false,
      probe,
      output: logs.join("\n").slice(-8000),
      error: `Chromium smoke test failed: ${smoke.output}`,
    }
  }

  onProgress?.("Termux Playwright MCP ready", 100)
  return { ok: true, probe, output: logs.join("\n").slice(-8000) }
}
