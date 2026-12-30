/**
 * FREE-CODE Built-in Termux-Native Playwright MCP Wrapper (`next24.md` Phase 6)
 *
 * Exposes 12 permission-gated browser automation tools backed by Termux native
 * Chromium + Playwright (lazy launch, max 3 tabs, 180s idle OOM auto-kill,
 * strict Read Only / Ask / Full gating).
 */
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import {
  buildPlaywrightEnv,
  CHROMIUM_LAUNCH_ARGS,
  installTermuxChromium,
  isLoopbackUrl,
  probeTermuxPlaywright,
  type ChromiumProbeResult,
} from "./freecode-playwright-installer"

export const PLAYWRIGHT_MAX_OPEN_TABS = 3
export const PLAYWRIGHT_DEFAULT_IDLE_MS = 180_000

export type PlaywrightRuntimeState = "stopped" | "installing" | "starting" | "ready" | "error"

export interface PlaywrightStatusSnapshot {
  state: PlaywrightRuntimeState
  probe: ChromiumProbeResult
  openTabs: number
  maxTabs: number
  lastActiveAt: number | null
  lastError: string | null
}

let runtimeState: PlaywrightRuntimeState = "stopped"
let lastActiveAt: number | null = null
let lastError: string | null = null
let activeBrowser: { close: () => Promise<void>; contexts?: () => Array<{ pages: () => unknown[] }> } | null = null
let activePage: any = null
let consoleBuffer: Array<{ type: string; text: string; ts: number }> = []
let networkBuffer: Array<{ method: string; url: string; status?: number; ts: number }> = []
let openTabCount = 0

export const PLAYWRIGHT_TOOL_NAMES = [
  "playwright_status",
  "playwright_install",
  "playwright_navigate",
  "playwright_snapshot",
  "playwright_screenshot",
  "playwright_click",
  "playwright_fill",
  "playwright_press",
  "playwright_console_logs",
  "playwright_network_requests",
  "playwright_evaluate",
  "playwright_close",
] as const

export type PlaywrightToolName = (typeof PLAYWRIGHT_TOOL_NAMES)[number]

export function getPlaywrightStatus(prefix: string): PlaywrightStatusSnapshot {
  return {
    state: runtimeState,
    probe: probeTermuxPlaywright(prefix),
    openTabs: openTabCount,
    maxTabs: PLAYWRIGHT_MAX_OPEN_TABS,
    lastActiveAt,
    lastError,
  }
}

export async function closePlaywrightSession(): Promise<void> {
  if (activeBrowser) {
    try {
      await activeBrowser.close()
    } catch {}
  }
  activeBrowser = null
  activePage = null
  openTabCount = 0
  consoleBuffer = []
  networkBuffer = []
  runtimeState = "stopped"
}

export function setPlaywrightActivityForTest(ts: number | null, state: PlaywrightRuntimeState = "ready"): void {
  lastActiveAt = ts
  runtimeState = state
}

/**
 * Auto-closes idle headless Chromium so Android low-RAM devices never OOM-kill FREE-CODE.
 */
export async function reapIdlePlaywright(
  maxIdleMs = PLAYWRIGHT_DEFAULT_IDLE_MS,
  now = Date.now(),
  closeFn: () => Promise<void> = closePlaywrightSession,
): Promise<boolean> {
  if (runtimeState !== "ready" || lastActiveAt === null) return false
  if (now - lastActiveAt >= maxIdleMs) {
    await closeFn()
    return true
  }
  return false
}

export function checkPlaywrightToolPermission(
  tool: PlaywrightToolName,
  mode: "readonly" | "ask" | "full",
  args: Record<string, unknown> = {},
): { allowed: boolean; reason?: string } {
  if (tool === "playwright_status" || tool === "playwright_snapshot" || tool === "playwright_console_logs" || tool === "playwright_network_requests" || tool === "playwright_close") {
    return { allowed: true }
  }
  if (mode === "readonly") {
    return { allowed: false, reason: `Tool "${tool}" is blocked in Read Only mode.` }
  }
  if (mode === "ask") {
    if (tool === "playwright_install" && !args.confirm) {
      return { allowed: false, reason: "Installing Chromium (~230 MB) requires confirm: true in Ask mode." }
    }
    if (tool === "playwright_evaluate" && !args.confirm) {
      return { allowed: false, reason: "Evaluating arbitrary JS requires confirm: true in Ask mode." }
    }
    if (tool === "playwright_navigate" && !isLoopbackUrl(String(args.url || "")) && !args.confirm) {
      return { allowed: false, reason: "Navigating outside loopback requires confirm: true in Ask mode." }
    }
  }
  return { allowed: true }
}

async function ensureBrowserPage(prefix: string): Promise<any> {
  const probe = probeTermuxPlaywright(prefix)
  if (!probe.chromiumBin) {
    throw new Error("Termux Chromium is not installed. Run playwright_install (or click Install Chromium).")
  }
  if (activePage) {
    lastActiveAt = Date.now()
    return activePage
  }
  runtimeState = "starting"
  const env = buildPlaywrightEnv(prefix)
  process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD

  // Load native Termux playwright dynamically so missing package never crashes server boot
  let pw: any
  try {
    const pwPath = join(resolve(prefix), "lib", "node_modules", "playwright")
    pw = await import(/* @vite-ignore */ pwPath)
  } catch {
    try {
      const pwPkg = "playwright"
      pw = await import(/* @vite-ignore */ pwPkg)
    } catch {
      runtimeState = "error"
      lastError = "Termux playwright npm package not installed."
      throw new Error(lastError)
    }
  }

  const browser = await pw.chromium.launch({
    executablePath: probe.chromiumBin,
    headless: true,
    args: [...CHROMIUM_LAUNCH_ARGS],
  })
  activeBrowser = browser
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  openTabCount = 1
  activePage = page
  consoleBuffer = []
  networkBuffer = []
  page.on("console", (msg: any) => {
    consoleBuffer.push({ type: msg.type?.() || "log", text: String(msg.text?.() || ""), ts: Date.now() })
    if (consoleBuffer.length > 200) consoleBuffer = consoleBuffer.slice(-200)
  })
  page.on("response", (res: any) => {
    networkBuffer.push({
      method: res.request?.()?.method?.() || "GET",
      url: String(res.url?.() || ""),
      status: res.status?.(),
      ts: Date.now(),
    })
    if (networkBuffer.length > 200) networkBuffer = networkBuffer.slice(-200)
  })
  runtimeState = "ready"
  lastActiveAt = Date.now()
  lastError = null
  return page
}

export async function invokePlaywrightTool(
  prefix: string,
  tool: PlaywrightToolName,
  args: Record<string, unknown>,
  mode: "readonly" | "ask" | "full",
): Promise<Record<string, unknown>> {
  const gate = checkPlaywrightToolPermission(tool, mode, args)
  if (!gate.allowed) {
    return { ok: false, blocked: true, error: gate.reason }
  }
  try {
    if (tool === "playwright_status") {
      return { ok: true, ...getPlaywrightStatus(prefix) }
    }
    if (tool === "playwright_close") {
      await closePlaywrightSession()
      return { ok: true, state: "stopped" }
    }
    if (tool === "playwright_install") {
      runtimeState = "installing"
      const res = await installTermuxChromium(prefix)
      runtimeState = res.ok ? "stopped" : "error"
      lastError = res.error || null
      return res
    }
    if (tool === "playwright_console_logs") {
      return { ok: true, logs: consoleBuffer.slice(-100) }
    }
    if (tool === "playwright_network_requests") {
      return { ok: true, requests: networkBuffer.slice(-100) }
    }

    const page = await ensureBrowserPage(prefix)
    lastActiveAt = Date.now()

    if (tool === "playwright_navigate") {
      const url = String(args.url || "").trim()
      if (!/^https?:\/\//i.test(url)) throw new Error("Only http:// and https:// URLs are allowed.")
      await page.goto(url, { waitUntil: String(args.waitUntil || "domcontentloaded"), timeout: 30_000 })
      return { ok: true, url: page.url(), title: await page.title() }
    }
    if (tool === "playwright_snapshot") {
      const text = await page.evaluate(() => (document.body?.innerText || "").slice(0, 8000))
      return { ok: true, url: page.url(), title: await page.title(), text }
    }
    if (tool === "playwright_screenshot") {
      const shotDir = join(resolve(prefix), "tmp", "fc-pw")
      mkdirSync(shotDir, { recursive: true })
      const shotPath = join(shotDir, `shot-${Date.now()}.png`)
      await page.screenshot({ path: shotPath, fullPage: Boolean(args.fullPage) })
      return { ok: true, path: shotPath, url: page.url() }
    }
    if (tool === "playwright_click") {
      await page.click(String(args.selector || ""), { timeout: 10_000 })
      return { ok: true }
    }
    if (tool === "playwright_fill") {
      await page.fill(String(args.selector || ""), String(args.value ?? ""), { timeout: 10_000 })
      return { ok: true }
    }
    if (tool === "playwright_press") {
      await page.keyboard.press(String(args.key || "Enter"))
      return { ok: true }
    }
    if (tool === "playwright_evaluate") {
      const result = await page.evaluate(String(args.js || ""))
      return { ok: true, result }
    }
    return { ok: false, error: `Unknown Playwright tool: ${String(tool)}` }
  } catch (err) {
    lastError = (err as Error).message
    return { ok: false, error: lastError }
  }
}
