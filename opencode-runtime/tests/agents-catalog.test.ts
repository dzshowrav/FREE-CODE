import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AWESOME_AGENT_FEEDS,
  GITHUB_AGENT_QUERIES,
  OFFICIAL_AGENT_PRESETS,
  dedupeAndMergeAgentEntries,
  estimateAgentTokens,
  installAgentDirect,
  listInstalledAgentSlugs,
  parseAgentFrontmatterHints,
  parseAwesomeAgentsMarkdown,
  parseGithubAgentUrl,
  uninstallAgent,
} from "../src/freecode-agents-catalog"

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "fc-agents-test-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!
    rmSync(d, { recursive: true, force: true })
  }
})

describe("Dedicated Agents Library Backend (next23.md Phase 5)", () => {
  it("parses awesome subagent & agency markdown feeds and dedupes cleanly", () => {
    expect(AWESOME_AGENT_FEEDS.map((f) => f.id)).toEqual([
      "voltagent-subagents",
      "agency-agents",
    ])
    expect(GITHUB_AGENT_QUERIES).toContain("topic:agents-md")
    expect(OFFICIAL_AGENT_PRESETS.length).toBeGreaterThanOrEqual(6)

    const md = `
## Contents
- [Ignore](https://github.com/foo/bar) - skipped

## Engineering
- [Security Auditor](https://github.com/acme/agents/blob/main/agents/security-auditor.md) - Reviews auth and SSRF
- [Repo AGENTS.md](https://github.com/acme/template-repo) - Standard AGENTS.md template
`
    const parsed = parseAwesomeAgentsMarkdown(md, "VoltAgent/awesome-claude-code-subagents", "subagents", "subagent")
    expect(parsed).toHaveLength(2)
    expect(parsed[0].format).toBe("subagent")
    expect(parsed[0].filePath).toBe("agents/security-auditor.md")
    expect(parsed[1].format).toBe("agents-md")

    const merged = dedupeAndMergeAgentEntries([
      ...parsed,
      { ...parsed[0], sources: ["agency-agents"] },
    ])
    expect(merged).toHaveLength(2)
    expect(merged[0].sources).toEqual(["subagents", "agency-agents"])
  })

  it("blocks traversal in GitHub URLs, estimates tokens, and parses frontmatter hints", () => {
    expect(parseGithubAgentUrl("https://github.com/acme/repo/blob/main/../../etc/passwd")).toBeNull()
    expect(parseGithubAgentUrl("https://github.com/acme/repo/blob/main/agents/qa.md")?.filePath).toBe("agents/qa.md")

    const md = "---\nname: qa-lead\nmodel: sonnet\ntools: [read, grep]\n---\n# QA Lead\n"
    const hints = parseAgentFrontmatterHints(md)
    expect(hints.role).toBe("qa-lead")
    expect(hints.modelHint).toBe("sonnet")
    expect(hints.toolsHint).toEqual(["read", "grep"])
    expect(estimateAgentTokens("abcd".repeat(25))).toBe(25)
  })

  it("installs preset & remote .md agents safely and blocks symlink/traversal uninstall", async () => {
    const base = makeTempDir()
    const agentsDir = join(base, "agents")
    const outsideDir = join(base, "outside")
    mkdirSync(agentsDir, { recursive: true })
    mkdirSync(outsideDir, { recursive: true })
    writeFileSync(join(outsideDir, "secret.md"), "TOP SECRET", "utf8")

    // Preset install (zero network!)
    const presetRes = await installAgentDirect({
      id: "agent-preset-security-reviewer",
      agentsDirOverride: agentsDir,
    })
    expect(presetRes.ok).toBe(true)
    expect(existsSync(presetRes.path!)).toBe(true)

    // Remote raw .md install via mock fetch
    const remoteRes = await installAgentDirect({
      name: "React Architect",
      url: "https://github.com/acme/agents/blob/main/react.md",
      agentsDirOverride: agentsDir,
      fetchImpl: (async () => new Response("# React Architect\n", { status: 200 })) as unknown as typeof fetch,
    })
    expect(remoteRes.ok).toBe(true)
    expect(listInstalledAgentSlugs(agentsDir)).toContain("react-architect")

    // Symlink escape guard
    symlinkSync(join(outsideDir, "secret.md"), join(agentsDir, "evil-link.md"))
    expect(uninstallAgent("../outside/secret", agentsDir).ok).toBe(false)
    expect(uninstallAgent("a/b", agentsDir).ok).toBe(false)
    expect(uninstallAgent("evil-link", agentsDir).ok).toBe(false)
    expect(existsSync(join(outsideDir, "secret.md"))).toBe(true)

    expect(uninstallAgent("react-architect", agentsDir).ok).toBe(true)
    expect(listInstalledAgentSlugs(agentsDir)).not.toContain("react-architect")
  })
})
