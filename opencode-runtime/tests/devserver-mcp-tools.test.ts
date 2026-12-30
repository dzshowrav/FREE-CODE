import { afterEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  clearCoreMcpToolsForTest,
  handleCoreMcpJsonRpc,
  listCoreMcpTools,
} from "../src/freecode-core-mcp"
import { setDevServerEventEmitter } from "../src/freecode-devserver"
import {
  ALL_21_DEVSERVER_TOOL_NAMES,
  registerDevServerMcpTools,
  type DevServerPermissionMode,
} from "../src/freecode-devserver-mcp"

const origXdg = process.env.XDG_CONFIG_HOME
const origPrefix = process.env.PREFIX
let tmpDir = ""
let currentMode: DevServerPermissionMode = "readonly"

function setup() {
  clearCoreMcpToolsForTest()
  tmpDir = mkdtempSync(join(tmpdir(), "fc-devserver-mcp-"))
  process.env.XDG_CONFIG_HOME = join(tmpDir, "config")
  process.env.PREFIX = join(tmpDir, "usr")
  mkdirSync(process.env.XDG_CONFIG_HOME, { recursive: true })
  mkdirSync(process.env.PREFIX, { recursive: true })
  registerDevServerMcpTools({ getPermissionMode: () => currentMode })
}

async function callTool(name: string, args: Record<string, unknown>) {
  const res = await handleCoreMcpJsonRpc(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    },
    { sessionId: "test-session", directory: tmpDir },
  )
  const body = res.body as { result?: { isError?: boolean; content?: Array<{ text?: string }> }; error?: { message?: string } } | null
  const result = body?.result
  const text = result?.content?.[0]?.text || body?.error?.message || ""
  return { isError: Boolean(result?.isError || body?.error), text }
}

afterEach(() => {
  setDevServerEventEmitter(null)
  if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = origXdg
  if (origPrefix === undefined) delete process.env.PREFIX
  else process.env.PREFIX = origPrefix
  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true })
    tmpDir = ""
  }
})

describe("Direct AI Dev Server MCP Tools (next21.md Phase 5)", () => {
  it("registers all 21 devserver_* tools cleanly (including tunnel tools)", () => {
    setup()
    const registered = new Set(listCoreMcpTools().map((t) => t.name))
    expect(ALL_21_DEVSERVER_TOOL_NAMES.length).toBe(21)
    for (const name of ALL_21_DEVSERVER_TOOL_NAMES) {
      expect(registered.has(name)).toBe(true)
    }
  })

  it("enforces Read Only blocks, Ask confirm: true, and Full destructive confirm: true", async () => {
    setup()
    const events: string[] = []
    setDevServerEventEmitter((ev) => events.push(ev))

    // Read Only: reads work, writes & destructive blocked
    currentMode = "readonly"
    const statusRes = await callTool("devserver_status", {})
    expect(statusRes.isError).toBe(false)
    expect(statusRes.text).toContain("bindHost")

    const roWrite = await callTool("devserver_set_settings", { mode: "lite" })
    expect(roWrite.isError).toBe(true)
    expect(roWrite.text).toContain("Read Only")

    const roDel = await callTool("devserver_delete_host", { name: "shop", confirm: true })
    expect(roDel.isError).toBe(true)
    expect(roDel.text).toContain("Read Only")

    const roUninst = await callTool("devserver_uninstall", { confirm: true })
    expect(roUninst.isError).toBe(true)
    expect(roUninst.text).toContain("Read Only")

    // Ask: writes require confirm: true
    currentMode = "ask"
    const askBlocked = await callTool("devserver_set_settings", { mode: "lite" })
    expect(askBlocked.isError).toBe(true)
    expect(askBlocked.text).toContain("confirm: true")

    const askOk = await callTool("devserver_set_settings", { mode: "lite", confirm: true })
    expect(askOk.isError).toBe(false)
    expect(askOk.text).toContain('"mode": "lite"')
    expect(events).toContain("freecode.devserver.updated")

    // Full: writes auto-execute, destructive STILL require confirm: true!
    currentMode = "full"
    const siteRoot = join(tmpDir, "shop")
    const createRes = await callTool("devserver_create_host", { name: "shop", port: 8089, root: siteRoot })
    expect(createRes.isError).toBe(false)
    expect(createRes.text).toContain('"shop"')

    const fullDelBlocked = await callTool("devserver_delete_host", { name: "shop" })
    expect(fullDelBlocked.isError).toBe(true)
    expect(fullDelBlocked.text).toContain("confirm: true")

    const fullDropBlocked = await callTool("devserver_drop_database", { name: "shop_db" })
    expect(fullDropBlocked.isError).toBe(true)
    expect(fullDropBlocked.text).toContain("confirm: true")

    const fullUninstBlocked = await callTool("devserver_uninstall", {})
    expect(fullUninstBlocked.isError).toBe(true)
    expect(fullUninstBlocked.text).toContain("confirm: true")

    const delOk = await callTool("devserver_delete_host", { name: "shop", confirm: true })
    expect(delOk.isError).toBe(false)
    expect(delOk.text).not.toContain('"name": "shop"')

    // Tunnel tools permission matrix (next26.md Phase 3)
    currentMode = "readonly"
    expect((await callTool("devserver_tunnel_status", {})).isError).toBe(false)
    expect((await callTool("devserver_tunnel_start", {})).text).toContain("Read Only")
    currentMode = "ask"
    expect((await callTool("devserver_tunnel_start", {})).text).toContain("confirm: true")
    expect((await callTool("devserver_tunnel_stop", {})).text).toContain("confirm: true")
  })
})
