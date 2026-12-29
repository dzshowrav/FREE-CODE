import { describe, expect, it } from "bun:test"
import {
  clearCoreMcpToolsForTest,
  handleCoreMcpJsonRpc,
  listCoreMcpTools,
} from "../src/freecode-core-mcp"
import { registerExtrasMcpTools } from "../src/freecode-extras"
import {
  ALL_26_LIBRARY_TOOL_NAMES,
  checkLibraryWritePermission,
  registerLibraryMcpTools,
  type LibraryPermissionMode,
} from "../src/freecode-library-mcp"

function setupHarness(initialMode: LibraryPermissionMode) {
  clearCoreMcpToolsForTest()
  let mode: LibraryPermissionMode = initialMode
  let config: Record<string, unknown> = { mcp: { servers: {} }, plugins: [] }
  const events: Array<{ type: string; data: Record<string, unknown> }> = []
  const installedSkills: string[] = []
  const installedAgents: string[] = []

  registerExtrasMcpTools({
    openDb: async () => ({
      prepare: () => ({ run: () => ({ changes: 1 }), get: () => undefined }),
      close: () => {},
    }),
  })
  registerLibraryMcpTools({
    getPermissionMode: () => mode,
    readConfig: () => ({ path: "/tmp/opencode.json", data: config }),
    writeConfig: (_p, next) => {
      config = next
    },
    installSkillFn: async (opts) => {
      const id = opts.name || "demo-skill"
      installedSkills.push(id)
      return { ok: true, id, mode: "direct", path: `/tmp/skills/${id}/SKILL.md` }
    },
    uninstallSkillFn: (id) => ({ ok: true, removed: id }),
    listSkillsFn: () => [...installedSkills],
    installAgentFn: async (opts) => {
      const id = opts.name || "demo-agent"
      installedAgents.push(id)
      return { ok: true, id, path: `/tmp/agents/${id}.md`, estTokens: 120 }
    },
    uninstallAgentFn: (id) => ({ ok: true, removed: id }),
    listAgentsFn: () => [...installedAgents],
    queryToolsFn: async () => ({
      items: [
        {
          id: "tool-cli-rg",
          name: "ripgrep",
          description: "Fast search",
          kind: "cli",
          source: "Termux",
          sources: ["Termux"],
          binary: "rg",
          pkgName: "ripgrep",
          installed: true,
          installable: true,
        },
      ],
      awesomeLive: true,
      totalItems: 1,
      sourceCounts: { cli: 1, builtin: 0, deferred: 0, installed: 1 },
    }),
  })

  const callTool = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await handleCoreMcpJsonRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
      {
        dbPath: "/tmp/nonexistent-freecode-test.db",
        sessionID: "ses-test",
        emitEvent: (type, data) => events.push({ type, data }),
      },
    )
    const body = res.body as { result?: { isError?: boolean; content?: Array<{ text: string }> } }
    return {
      isError: Boolean(body?.result?.isError),
      text: body?.result?.content?.[0]?.text || "",
    }
  }

  return {
    setMode: (m: LibraryPermissionMode) => {
      mode = m
    },
    getConfig: () => config,
    events,
    callTool,
  }
}

describe("Direct AI Library MCP Tools (next23.md Phase 8)", () => {
  it("registers all 26 tools + marketplace_search alias cleanly", () => {
    setupHarness("ask")
    const registered = new Set(listCoreMcpTools().map((t) => t.name))
    expect(ALL_26_LIBRARY_TOOL_NAMES).toHaveLength(26)
    for (const name of ALL_26_LIBRARY_TOOL_NAMES) {
      expect(registered.has(name)).toBe(true)
    }
    expect(registered.has("marketplace_search")).toBe(true)
  })

  it("enforces Read Only blocks, Ask confirm: true, and allows reads in all modes", async () => {
    expect(() => checkLibraryWritePermission("readonly", true, "install demo", "skills_suggest_install")).toThrow(/Read Only/)
    expect(() => checkLibraryWritePermission("ask", false, "install demo")).toThrow(/confirm: true/)
    expect(() => checkLibraryWritePermission("full", false, "install demo")).not.toThrow()

    const h = setupHarness("readonly")
    expect((await h.callTool("mcp_list_installed")).isError).toBe(false)
    expect((await h.callTool("skills_list_installed")).isError).toBe(false)
    expect((await h.callTool("plugins_list_installed")).isError).toBe(false)
    expect((await h.callTool("agents_list_installed")).isError).toBe(false)
    expect((await h.callTool("tools_list_installed")).isError).toBe(false)

    // Writes blocked in Read Only
    expect((await h.callTool("mcp_install", { name: "pg", mcpConfig: { type: "remote", url: "https://x.dev" }, confirm: true })).isError).toBe(true)
    expect((await h.callTool("skills_install", { name: "s1", confirm: true })).isError).toBe(true)
    expect((await h.callTool("plugins_install", { installSpec: "opencode-test", confirm: true })).isError).toBe(true)
    expect((await h.callTool("agents_install", { name: "a1", confirm: true })).isError).toBe(true)
    expect((await h.callTool("tools_install", { pkg: "ripgrep", confirm: true })).isError).toBe(true)

    // Ask mode requires confirm: true
    h.setMode("ask")
    expect((await h.callTool("mcp_install", { name: "pg", mcpConfig: { type: "remote", url: "https://x.dev" } })).isError).toBe(true)
    expect((await h.callTool("skills_install", { name: "s1" })).isError).toBe(true)
    expect((await h.callTool("agents_install", { name: "a1" })).isError).toBe(true)
    expect((await h.callTool("tools_install", { pkg: "ripgrep" })).isError).toBe(true)
  })

  it("emits exact live SSE events on writes and blocks reusable-only/un-allowlisted even in Full mode", async () => {
    const h = setupHarness("full")

    expect((await h.callTool("mcp_install", { name: "pg", mcpConfig: { type: "remote", url: "https://pg.dev/mcp" } })).isError).toBe(false)
    expect((await h.callTool("skills_install", { name: "react-perf" })).isError).toBe(false)
    expect((await h.callTool("plugins_install", { installSpec: "opencode-gemini-auth" })).isError).toBe(false)
    expect((await h.callTool("agents_install", { name: "security-reviewer" })).isError).toBe(false)
    expect((await h.callTool("agents_suggest_install", { id: "ag-1", name: "QA Agent", url: "https://github.com/acme/qa", reason: "Great QA" })).isError).toBe(false)

    const emittedTypes = new Set(h.events.map((e) => e.type))
    expect(emittedTypes.has("freecode.mcp.updated")).toBe(true)
    expect(emittedTypes.has("freecode.skills.updated")).toBe(true)
    expect(emittedTypes.has("freecode.plugins.updated")).toBe(true)
    expect(emittedTypes.has("freecode.agents.updated")).toBe(true)
    expect(emittedTypes.has("freecode.marketplace.suggested")).toBe(true)

    // Hard guards still block even in Full mode
    const badPlugin = await h.callTool("plugins_install", { installSpec: "https://github.com/anthropics/claude-plugins-official" })
    expect(JSON.parse(badPlugin.text).ok).toBe(false)
    const badTool = await h.callTool("tools_install", { pkg: "evil;rm -rf /" })
    expect(JSON.parse(badTool.text).ok).toBe(false)
  })
})
