/**
 * next19.md Phase 6: Permission-Gated AI GitHub & Git Tools tests.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  clearCoreMcpToolsForTest,
  handleCoreMcpJsonRpc,
  listCoreMcpTools,
} from "../src/freecode-core-mcp"
import { loginWithPat } from "../src/freecode-github-auth"
import {
  GITHUB_DESTRUCTIVE_TOOLS,
  GITHUB_READ_TOOLS,
  GITHUB_WRITE_TOOLS,
  registerGithubMcpTools,
  type GithubPermissionMode,
} from "../src/freecode-github-mcp"

let tempDir = ""
let repoDir = ""
let permMode: GithubPermissionMode = "ask"
const origHome = process.env.HOME
const origXdg = process.env.XDG_CONFIG_HOME
const origCfg = process.env.OPENCODE_CONFIG_DIR
const origFetch = globalThis.fetch

async function callTool(name: string, args: Record<string, unknown>, events: Array<{ type: string; data: unknown }>) {
  const res = await handleCoreMcpJsonRpc(
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    {
      dbPath: ":memory:",
      cwd: repoDir,
      emitEvent: (type, data) => events.push({ type, data }),
    },
  )
  return res.body as { result?: { isError?: boolean; content?: Array<{ text?: string }> }; error?: { message?: string } }
}

describe("next19.md Phase 6 — Permission-Gated AI GitHub & Git Tools", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "fc-gh-mcp-"))
    repoDir = join(tempDir, "repo")
    process.env.HOME = tempDir
    process.env.XDG_CONFIG_HOME = join(tempDir, ".config")
    process.env.OPENCODE_CONFIG_DIR = join(tempDir, ".config", "opencode")

    execFileSync("mkdir", ["-p", repoDir])
    execFileSync("git", ["init", "-b", "main"], { cwd: repoDir })
    execFileSync("git", ["config", "user.name", "Test AI"], { cwd: repoDir })
    execFileSync("git", ["config", "user.email", "ai@example.com"], { cwd: repoDir })
    writeFileSync(join(repoDir, "index.ts"), "export const ok = true\n")

    clearCoreMcpToolsForTest()
    registerGithubMcpTools({ getPermissionMode: () => permMode })
  })

  afterAll(() => {
    globalThis.fetch = origFetch
    if (origHome === undefined) delete process.env.HOME
    else process.env.HOME = origHome
    if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = origXdg
    if (origCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR
    else process.env.OPENCODE_CONFIG_DIR = origCfg
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  })

  test("registers all 27 read, write & destructive Git/GitHub tools", () => {
    const names = new Set(listCoreMcpTools().map((t) => t.name))
    expect(GITHUB_READ_TOOLS.length).toBe(11)
    expect(GITHUB_WRITE_TOOLS.length).toBe(11)
    expect(GITHUB_DESTRUCTIVE_TOOLS.length).toBe(5)
    for (const n of [...GITHUB_READ_TOOLS, ...GITHUB_WRITE_TOOLS, ...GITHUB_DESTRUCTIVE_TOOLS]) {
      expect(names.has(n)).toBe(true)
    }
  })

  test("Read Only mode blocks writes/destructive while allowing reads with zero token leak", async () => {
    const secretTok = "ghp_dddddddddddddddddddddddddddddddddddd"
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith("/user")) {
        return new Response(JSON.stringify({ id: 9, login: "dzshowrav", name: "Showrav" }), {
          status: 200,
          headers: { "content-type": "application/json", "x-oauth-scopes": "repo" },
        })
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } })
    }) as typeof fetch
    await loginWithPat(secretTok)

    permMode = "readonly"
    const events: Array<{ type: string; data: unknown }> = []

    const authRes = await callTool("github_auth_status", {}, events)
    const authText = authRes.result?.content?.[0]?.text || ""
    expect(authRes.result?.isError).not.toBe(true)
    expect(authText).toContain("dzshowrav")
    expect(authText).not.toContain(secretTok)

    const statusRes = await callTool("git_status", {}, events)
    expect(statusRes.result?.content?.[0]?.text || "").toContain("index.ts")

    const blockedWrite = await callTool("git_stage", { all: true }, events)
    expect(blockedWrite.result?.isError).toBe(true)
    expect(blockedWrite.result?.content?.[0]?.text || "").toMatch(/Read Only/i)

    const blockedDestructive = await callTool("git_discard", { paths: ["index.ts"], confirm: true }, events)
    expect(blockedDestructive.result?.isError).toBe(true)
    expect(events.length).toBe(0)
  })

  test("destructive tools require confirm: true even in Full mode; writes emit live SSE", async () => {
    permMode = "full"
    const events: Array<{ type: string; data: unknown }> = []

    const unconfirmed = await callTool("git_force_push", {}, events)
    expect(unconfirmed.result?.isError).toBe(true)
    expect(unconfirmed.result?.content?.[0]?.text || "").toMatch(/confirm: true/i)

    const unconfirmedDiscard = await callTool("git_discard", { paths: ["index.ts"] }, events)
    expect(unconfirmedDiscard.result?.isError).toBe(true)

    const stageRes = await callTool("git_stage", { all: true }, events)
    expect(stageRes.result?.isError).not.toBe(true)
    expect(events.some((e) => e.type === "freecode.github.updated")).toBe(true)

    const commitRes = await callTool("git_commit", { message: "feat: initial commit via AI tool" }, events)
    expect(commitRes.result?.isError).not.toBe(true)
    expect(events.filter((e) => e.type === "freecode.github.updated").length).toBe(2)

    const logRes = await callTool("git_log", { limit: 5 }, events)
    expect(logRes.result?.content?.[0]?.text || "").toContain("feat: initial commit via AI tool")
  })
})
