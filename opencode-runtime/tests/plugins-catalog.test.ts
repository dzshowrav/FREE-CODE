import { describe, expect, it } from "bun:test"
import {
  dedupeAndMergePluginEntries,
  extractPluginPackageBase,
  installPluginEntry,
  GITHUB_PLUGIN_TOPICS,
  NPM_PLUGIN_QUERIES,
  isReusableOnlyUrl,
  isValidPluginSpec,
  parseAwesomeOpencodeMarkdown,
  uninstallPluginEntry,
  type PluginCatalogEntry,
} from "../src/freecode-plugins-catalog"

describe("Dedicated Plugins Library Backend — next22.md Phase 4", () => {
  it("validates strict npm & GitHub plugin specs and blocks shell injection", () => {
    expect(isValidPluginSpec("opencode-gemini-auth")).toBe(true)
    expect(isValidPluginSpec("@aerovato/operator-memory")).toBe(true)
    expect(isValidPluginSpec("@scope/opencode-plugin@1.2.3")).toBe(true)
    expect(isValidPluginSpec("github:acme/opencode-plugin")).toBe(true)
    expect(isValidPluginSpec("https://github.com/acme/opencode-plugin")).toBe(true)

    expect(isValidPluginSpec("pkg; rm -rf /")).toBe(false)
    expect(isValidPluginSpec("pkg && echo pwned")).toBe(false)
    expect(isValidPluginSpec("$(whoami)")).toBe(false)
    expect(isValidPluginSpec("../evil-plugin")).toBe(false)
    expect(isValidPluginSpec("-flag")).toBe(false)
    expect(isValidPluginSpec("https://evil.example/plugin.js")).toBe(false)
    expect(isValidPluginSpec("")).toBe(false)

    expect(extractPluginPackageBase("@aerovato/operator-memory@2.1.0")).toBe("@aerovato/operator-memory")
    expect(extractPluginPackageBase("opencode-gemini-auth@latest")).toBe("opencode-gemini-auth")
  })

  it("parses awesome-opencode HTML <details> PLUGINS block and ignores themes/agents sections", () => {
    const md = `
<div id="plugins"></div>
<details open>
<summary><strong>🧩 PLUGINS</strong></summary>

<details>
  <summary><b>@aerovato/operator-memory</b> <img src="https://badgen.net/github/stars/aerovato/operator-memory" height="14"/> - <i>Durable context for agent-driven development</i></summary>
  <blockquote>
    Markdown memory plugin using MEMORY_API_KEY.
    <a href="https://github.com/aerovato/operator-memory">🔗 <b>View Repository</b></a>
  </blockquote>
</details>

<details>
  <summary><b>Agent Notifications</b> - <i>Desktop and webhook alerts</i></summary>
  <blockquote>
    Alerts when turns finish. Published to npm as opencode-agent-alerts.
    <a href="https://github.com/777genius/agent-notifications">🔗 <b>View Repository</b></a>
  </blockquote>
</details>

<details>
  <summary><b>Duplicate Entry</b> - <i>Should be skipped</i></summary>
  <blockquote>
    <a href="https://github.com/AEROVATO/operator-memory">View</a>
  </blockquote>
</details>
</details>

<div id="themes"></div>
<summary><strong>🎨 THEMES</strong></summary>
<details>
  <summary><b>Some Theme</b> - <i>Not a plugin</i></summary>
  <blockquote>
    <a href="https://github.com/acme/some-theme">View</a>
  </blockquote>
</details>
`
    const parsed = parseAwesomeOpencodeMarkdown(md)
    expect(parsed.length).toBe(2)

    const mem = parsed.find((x) => x.name === "@aerovato/operator-memory")!
    expect(mem.packageName).toBe("@aerovato/operator-memory")
    expect(mem.compatibility).toBe("native")
    expect(mem.envHints).toEqual(["MEMORY_API_KEY"])

    const alerts = parsed.find((x) => x.name === "Agent Notifications")!
    expect(alerts.packageName).toBe("opencode-agent-alerts")
    expect(alerts.installSpec).toBe("opencode-agent-alerts")
  })

  it("protects reusable-only tagging and merges cross-source duplicates cleanly", () => {
    expect(isReusableOnlyUrl("https://github.com/anthropics/claude-plugins-official")).toBe(true)
    expect(isReusableOnlyUrl("https://github.com/github/awesome-copilot")).toBe(true)
    expect(isReusableOnlyUrl("https://github.com/NoeFabris/opencode-antigravity-auth")).toBe(false)

    const entries: PluginCatalogEntry[] = [
      {
        id: "plugin-awesome-1",
        name: "Gemini Auth",
        description: "Community OpenCode plugin (jenslys/opencode-gemini-auth)",
        source: "awesome-opencode",
        sources: ["awesome-opencode"],
        url: "https://github.com/jenslys/opencode-gemini-auth",
        compatibility: "native",
      },
      {
        id: "plugin-npm-1",
        name: "opencode-gemini-auth",
        description: "Google account OAuth authentication plugin for OpenCode.",
        source: "npm",
        sources: ["npm"],
        url: "https://github.com/jenslys/opencode-gemini-auth.git",
        packageName: "opencode-gemini-auth",
        version: "1.4.2",
        stars: 420,
        compatibility: "native",
      },
      {
        id: "plugin-gh-reusable",
        name: "claude-plugins-official",
        description: "Anthropic Claude plugins repo",
        source: "GitHub",
        sources: ["GitHub"],
        url: "https://github.com/anthropics/claude-plugins-official",
        compatibility: "native",
      },
    ]

    const merged = dedupeAndMergePluginEntries(entries)
    expect(merged.length).toBe(2)

    const gemini = merged.find((x) => x.packageName === "opencode-gemini-auth")!
    expect(gemini.sources).toEqual(["awesome-opencode", "npm"])
    expect(gemini.version).toBe("1.4.2")
    expect(gemini.stars).toBe(420)
    expect(gemini.description).toBe("Google account OAuth authentication plugin for OpenCode.")

    // Reusable-only repository guard MUST force reusable-only even if another source said native
    const claude = merged.find((x) => x.url.includes("claude-plugins-official"))!
    expect(claude.compatibility).toBe("reusable-only")
  })

  it("installs without duplicates, blocks invalid/reusable specs, and uninstalls cleanly", () => {
    let config: Record<string, unknown> = { plugins: ["@existing/plugin@1.0.0"] }
    const readCfg = () => ({ path: "/tmp/opencode.json", data: config })
    const writeCfg = (_path: string, next: Record<string, unknown>) => {
      config = next
    }

    expect(installPluginEntry("bad;cmd", readCfg, writeCfg).ok).toBe(false)
    expect(installPluginEntry("https://github.com/anthropics/claude-plugins-official", readCfg, writeCfg).ok).toBe(false)

    const dup = installPluginEntry("@existing/plugin@2.0.0", readCfg, writeCfg)
    expect(dup.ok).toBe(true)
    expect(dup.alreadyInstalled).toBe(true)
    expect((config.plugins as string[]).length).toBe(1)

    const added = installPluginEntry("opencode-gemini-auth", readCfg, writeCfg)
    expect(added.ok).toBe(true)
    expect(added.alreadyInstalled).toBe(false)
    expect(added.restartRequired).toBe(true)
    expect(config.plugins).toEqual(["@existing/plugin@1.0.0", "opencode-gemini-auth"])

    expect(uninstallPluginEntry("non-existent", readCfg, writeCfg).status).toBe(404)

    const removed = uninstallPluginEntry("opencode-gemini-auth@1.0.0", readCfg, writeCfg)
    expect(removed.ok).toBe(true)
    expect(removed.restartRequired).toBe(true)
    expect(config.plugins).toEqual(["@existing/plugin@1.0.0"])
  })

  it("expands multi-topic GitHub & npm plugin queries cleanly (next23.md Phase 4)", () => {
    expect(GITHUB_PLUGIN_TOPICS).toEqual(["topic:opencode-plugin", "topic:opencode-plugins"])
    expect(NPM_PLUGIN_QUERIES).toEqual(["opencode-plugin", "@opencode-ai/", "opencode-"])
  })
})
