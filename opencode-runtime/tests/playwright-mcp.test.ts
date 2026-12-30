import { afterEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  buildPlaywrightEnv,
  CHROMIUM_LAUNCH_ARGS,
  findChromiumBinary,
  isLoopbackUrl,
  probeTermuxPlaywright,
} from "../src/freecode-playwright-installer"
import {
  checkPlaywrightToolPermission,
  PLAYWRIGHT_MAX_OPEN_TABS,
  PLAYWRIGHT_TOOL_NAMES,
  reapIdlePlaywright,
  setPlaywrightActivityForTest,
} from "../src/freecode-playwright-mcp"

let tmpDir = ""
function setupTmp() {
  tmpDir = mkdtempSync(join(tmpdir(), "fc-pw-"))
  return tmpDir
}

afterEach(() => {
  setPlaywrightActivityForTest(null, "stopped")
  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true })
    tmpDir = ""
  }
})

describe("Termux-Native Playwright MCP (next24.md Phase 6)", () => {
  it("detects Chromium & Playwright dynamically with zero glibc download or com.termux hardcode", () => {
    const prefix = setupTmp()
    expect(findChromiumBinary(prefix)).toBeNull()
    expect(probeTermuxPlaywright(prefix).ready).toBe(false)

    mkdirSync(join(prefix, "bin"), { recursive: true })
    mkdirSync(join(prefix, "lib", "node_modules", "playwright"), { recursive: true })
    const chrome = join(prefix, "bin", "chromium-browser")
    writeFileSync(chrome, "#!/bin/sh\n")
    writeFileSync(join(prefix, "lib", "node_modules", "playwright", "index.js"), "")

    const probe = probeTermuxPlaywright(prefix)
    expect(probe.ready).toBe(true)
    expect(probe.chromiumBin).toBe(chrome)

    const env = buildPlaywrightEnv(prefix, {})
    expect(env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD).toBe("1")
    expect(env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH).toBe(chrome)
    expect(CHROMIUM_LAUNCH_ARGS).toContain("--headless=new")
    expect(CHROMIUM_LAUNCH_ARGS).toContain("--no-sandbox")
    expect(CHROMIUM_LAUNCH_ARGS).toContain("--disable-dev-shm-usage")
  })

  it("enforces max tabs, idle OOM watchdog shutdown & strict Read Only / Ask / Full gating", async () => {
    expect(PLAYWRIGHT_TOOL_NAMES.length).toBe(12)
    expect(PLAYWRIGHT_MAX_OPEN_TABS).toBe(3)
    expect(isLoopbackUrl("http://127.0.0.1:8080/login")).toBe(true)
    expect(isLoopbackUrl("http://localhost:3000/")).toBe(true)
    expect(isLoopbackUrl("https://example.com")).toBe(false)

    // Permission matrix
    expect(checkPlaywrightToolPermission("playwright_status", "readonly").allowed).toBe(true)
    expect(checkPlaywrightToolPermission("playwright_navigate", "readonly", { url: "http://127.0.0.1:8080" }).allowed).toBe(false)
    expect(checkPlaywrightToolPermission("playwright_install", "ask", {}).allowed).toBe(false)
    expect(checkPlaywrightToolPermission("playwright_install", "ask", { confirm: true }).allowed).toBe(true)
    expect(checkPlaywrightToolPermission("playwright_navigate", "ask", { url: "https://example.com" }).allowed).toBe(false)
    expect(checkPlaywrightToolPermission("playwright_navigate", "ask", { url: "http://127.0.0.1:8080" }).allowed).toBe(true)
    expect(checkPlaywrightToolPermission("playwright_evaluate", "full", {}).allowed).toBe(true)

    // Idle OOM watchdog
    const now = 500_000
    setPlaywrightActivityForTest(now - 200_000, "ready")
    let closed = false
    const reaped = await reapIdlePlaywright(180_000, now, async () => {
      closed = true
    })
    expect(reaped).toBe(true)
    expect(closed).toBe(true)
  })
})
