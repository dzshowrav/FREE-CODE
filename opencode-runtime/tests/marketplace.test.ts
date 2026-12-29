import { describe, expect, it } from "bun:test"
import {
  AWESOME_MCP_FEEDS,
  GITHUB_MCP_TOPICS,
  dedupeAndMergeEntries,
  extractMcpInstallSuggestion,
  normalizeGithubRepoKey,
  parseAwesomeMcpMarkdown,
  type MarketplaceEntry,
} from "../src/freecode-marketplace"

describe("Live Multi-Source MCP Marketplace — Phase 1", () => {
  it("normalizes GitHub repository URLs into canonical owner/repo keys", () => {
    expect(normalizeGithubRepoKey("https://github.com/Owner/My-MCP.git")).toBe("owner/my-mcp")
    expect(normalizeGithubRepoKey("https://github.com/Owner/My-MCP/tree/main/src")).toBe("owner/my-mcp")
    expect(normalizeGithubRepoKey("https://github.com/Owner/My-MCP#readme")).toBe("owner/my-mcp")
    expect(normalizeGithubRepoKey("https://www.npmjs.com/package/@scope/pkg")).toBeNull()
  })

  it("parses awesome-mcp-servers README categories, runtimes, transports & auth hints", () => {
    const md = `
## Legend
- [Ignored](https://github.com/foo/ignored) - should be skipped

### Databases
- [Postgres MCP](https://github.com/acme/postgres-mcp) 📇 🏠 - Local PostgreSQL server using API_KEY
- [Dual Node Docker MCP](https://github.com/acme/dual-mcp) 📇 🐋 🏠 - Works via Node or Docker
- [Cloud DB MCP](https://github.com/acme/cloud-db-mcp) ☁️ - Hosted HTTP/SSE database connector
- [PySQLite MCP](https://github.com/acme/pysqlite-mcp) 🐍 🏠 - Python SQLite inspector
- [Docker DB MCP](https://github.com/acme/docker-db-mcp) 🐋 - Runs inside Docker container
- [Rust DB MCP](https://github.com/acme/rust-db-mcp) 🦀 🏠 - Fast Rust server
- [Postgres MCP Duplicate](https://github.com/ACME/postgres-mcp.git) 📇 - duplicate should be skipped

## Contributing
- [SkipMe](https://github.com/foo/skipme) - not a server
`
    const parsed = parseAwesomeMcpMarkdown(md)
    expect(parsed.length).toBe(6)

    const dual = parsed.find((x) => x.name === "Dual Node Docker MCP")!
    expect(dual.transport).toBe("local")
    expect(dual.runtime).toBe("node")
    expect(dual.supportsDocker).toBe(true)
    expect(dual.runtimes).toEqual(["node", "docker"])
    expect(dual.androidReady).toBe(true)

    const pg = parsed.find((x) => x.name === "Postgres MCP")!
    expect(pg.category).toBe("Databases")
    expect(pg.transport).toBe("local")
    expect(pg.runtime).toBe("node")
    expect(pg.androidReady).toBe(true)
    expect(pg.requiresAuth).toBe(true)

    const cloud = parsed.find((x) => x.name === "Cloud DB MCP")!
    expect(cloud.transport).toBe("remote")
    expect(cloud.runtime).toBe("sse")
    expect(cloud.androidReady).toBe(true)

    const py = parsed.find((x) => x.name === "PySQLite MCP")!
    expect(py.transport).toBe("local")
    expect(py.runtime).toBe("python")
    expect(py.androidReady).toBe(true)

    const docker = parsed.find((x) => x.name === "Docker DB MCP")!
    expect(docker.transport).toBe("docker")
    expect(docker.runtime).toBe("docker")
    expect(docker.androidReady).toBe(false)
    expect(docker.compatibility).toBe("reusable-only")

    const rust = parsed.find((x) => x.name === "Rust DB MCP")!
    expect(rust.transport).toBe("local")
    expect(rust.runtime).toBe("rust")
    expect(rust.androidReady).toBe(false)
  })

  it("merges cross-source duplicates keeping richest config, stars, sources & envHints", () => {
    const entries: MarketplaceEntry[] = [
      {
        id: "awesome-acme-pg",
        name: "Postgres",
        description: "Community MCP server from awesome-mcp-servers",
        kind: "mcp",
        source: "awesome-mcp-servers",
        sources: ["awesome-mcp-servers"],
        url: "https://github.com/acme/pg-mcp",
        compatibility: "native",
        category: "Databases",
        transport: "unknown",
        runtime: "unknown",
        androidReady: false,
      },
      {
        id: "gh-acme-pg",
        name: "pg-mcp",
        description: "Official PostgreSQL MCP server with full SQL support",
        kind: "mcp",
        source: "acme/pg-mcp",
        sources: ["GitHub"],
        url: "https://github.com/acme/pg-mcp.git",
        compatibility: "native",
        stars: 1420,
        language: "TypeScript",
        transport: "local",
        runtime: "node",
        androidReady: true,
        requiresAuth: true,
      },
      {
        id: "reg-acme-pg",
        name: "io.acme/pg-mcp",
        description: "Official PostgreSQL MCP",
        kind: "mcp",
        source: "Official MCP Registry",
        sources: ["Official Registry"],
        url: "https://github.com/acme/pg-mcp",
        compatibility: "native",
        verified: true,
        packageName: "@acme/pg-mcp",
        installCommand: "npx -y @acme/pg-mcp",
        mcpConfig: { type: "local", command: ["npx", "-y", "@acme/pg-mcp"], enabled: true },
        envHints: ["DATABASE_URL"],
        transport: "local",
        runtime: "node",
        androidReady: true,
      },
    ]

    const merged = dedupeAndMergeEntries(entries)
    expect(merged.length).toBe(1)
    const item = merged[0]
    expect(item.sources).toEqual(["awesome-mcp-servers", "GitHub", "Official Registry"])
    expect(item.category).toBe("Databases")
    expect(item.stars).toBe(1420)
    expect(item.verified).toBe(true)
    expect(item.androidReady).toBe(true)
    expect(item.transport).toBe("local")
    expect(item.runtime).toBe("node")
    expect(item.requiresAuth).toBe(true)
    expect(item.installCommand).toBe("npx -y @acme/pg-mcp")
    expect(item.mcpConfig).toEqual({ type: "local", command: ["npx", "-y", "@acme/pg-mcp"], enabled: true })
    expect(item.envHints).toEqual(["DATABASE_URL"])
    expect(item.description).toBe("Official PostgreSQL MCP server with full SQL support")
  })

  it("extracts real MCP install configs from README JSON/CLI without guessing placeholders", () => {
    const jsonReadme = `
# Example MCP
\`\`\`json
{
  "mcpServers": {
    "acme": {
      "command": "npx",
      "args": ["-y", "@acme/mcp-server"],
      "env": { "ACME_API_KEY": "your-key" }
    }
  }
}
\`\`\`
`
    const jsonHit = extractMcpInstallSuggestion(jsonReadme)
    expect(jsonHit.configSource).toBe("readme-json")
    expect(jsonHit.transport).toBe("local")
    expect(jsonHit.runtime).toBe("node")
    expect(jsonHit.installCommand).toBe("npx -y @acme/mcp-server")
    expect(jsonHit.mcpConfig).toEqual({
      type: "local",
      command: ["npx", "-y", "@acme/mcp-server"],
      enabled: true,
    })
    expect(jsonHit.envHints).toContain("ACME_API_KEY")

    const remoteReadme = `
\`\`\`json
{
  "mcp": {
    "servers": {
      "cloud": {
        "type": "sse",
        "url": "https://api.acme.dev/sse",
        "headers": { "Authorization": "Bearer {env:CLOUD_TOKEN}" }
      }
    }
  }
}
\`\`\`
`
    const remoteHit = extractMcpInstallSuggestion(remoteReadme)
    expect(remoteHit.configSource).toBe("readme-json")
    expect(remoteHit.transport).toBe("remote")
    expect(remoteHit.runtime).toBe("sse")
    expect(remoteHit.envHints).toContain("CLOUD_TOKEN")

    const cliReadme = `
## Quickstart
\`\`\`bash
uvx mcp-server-sqlite --db-path test.db
\`\`\`
`
    const cliHit = extractMcpInstallSuggestion(cliReadme)
    expect(cliHit.configSource).toBe("readme-cli")
    expect(cliHit.transport).toBe("local")
    expect(cliHit.runtime).toBe("python")
    expect(cliHit.installCommand).toBe("uvx mcp-server-sqlite")

    const placeholderReadme = `
\`\`\`bash
npx -y @modelcontextprotocol/inspector
npx -y <package-name>
\`\`\`
`
    const noneHit = extractMcpInstallSuggestion(placeholderReadme)
    expect(noneHit.mcpConfig).toBeUndefined()
    expect(noneHit.configSource).toBeUndefined()
  })

  it("wires 4x live-verified awesome feeds & multi-topic GitHub search with cross-feed dedupe (next23.md Phase 3)", () => {
    expect(AWESOME_MCP_FEEDS.map((f) => f.id)).toEqual([
      "punkpeye",
      "tensorblock",
      "wong2",
      "appcypher",
    ])
    expect(GITHUB_MCP_TOPICS).toEqual([
      "topic:mcp-server",
      "topic:model-context-protocol",
      "topic:mcp",
    ])

    const md = `
## Databases
- [Self TensorBlock](https://github.com/TensorBlock/awesome-mcp-servers) - awesome list self-link should skip
- [Self wong2](https://github.com/wong2/awesome-mcp-servers) - awesome list self-link should skip
- [Self appcypher](https://github.com/appcypher/awesome-mcp-servers) - awesome list self-link should skip
- [Shared Redis MCP](https://github.com/acme/redis-mcp) 📇 🏠 - Fast Redis MCP server
`
    const f1 = parseAwesomeMcpMarkdown(md, "TensorBlock/awesome-mcp-servers")
    const f2 = parseAwesomeMcpMarkdown(md, "wong2/awesome-mcp-servers")
    expect(f1).toHaveLength(1)
    expect(f1[0].source).toBe("TensorBlock/awesome-mcp-servers")
    expect(f2[0].source).toBe("wong2/awesome-mcp-servers")

    const merged = dedupeAndMergeEntries([...f1, ...f2])
    expect(merged).toHaveLength(1)
    expect(merged[0].sources).toEqual([
      "TensorBlock/awesome-mcp-servers",
      "wong2/awesome-mcp-servers",
    ])
  })
})
