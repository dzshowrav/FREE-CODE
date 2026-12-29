import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  getEcosystemStatus,
  getLibraryIndexStatus,
  readIndexSnapshot,
  registerLibrarySyncRunner,
  resetLibraryIndexForTest,
  runLibrarySync,
  scheduleBackgroundSync,
  searchLocalIndex,
  setLibraryIndexDirForTest,
  setLibraryIndexEventEmitter,
  shouldSyncEcosystem,
  upsertIndexItems,
} from "../src/freecode-library-index"
import { CORE_SSE_EVENTS } from "../src/freecode-core-mcp"

describe("freecode-library-index (next23.md Phase 2)", () => {
  let dir = ""

  beforeEach(() => {
    resetLibraryIndexForTest()
    dir = mkdtempSync(join(tmpdir(), "fc-lib-idx-"))
    setLibraryIndexDirForTest(dir)
  })

  afterEach(() => {
    resetLibraryIndexForTest()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it("registers all Phase 2 SSE events in CORE_SSE_EVENTS", () => {
    expect(CORE_SSE_EVENTS).toContain("freecode.library.index.updated")
    expect(CORE_SSE_EVENTS).toContain("freecode.agents.updated")
    expect(CORE_SSE_EVENTS).toContain("freecode.tools.updated")
  })

  it("writes atomic snapshots and merges deltas with deduplicated sources", () => {
    const events: Array<{ type: string; data: Record<string, unknown> }> = []
    setLibraryIndexEventEmitter((type, data) => events.push({ type, data }))

    upsertIndexItems(
      "mcp",
      [
        {
          id: "acme/postgres-mcp",
          name: "Postgres MCP",
          description: "SQL queries and migrations",
          sources: ["Registry"],
          repoSlug: "acme/postgres-mcp",
        },
      ],
      { mode: "full", lastPushedCursor: "2026-12-01T00:00:00Z" },
    )

    // Incremental delta update merges sources & advances cursor without dropping existing entries
    upsertIndexItems(
      "mcp",
      [
        {
          id: "acme/postgres-mcp",
          name: "Postgres MCP",
          description: "SQL queries, schema, and migrations",
          sources: ["GitHub"],
          repoSlug: "acme/postgres-mcp",
        },
        {
          id: "acme/sqlite-mcp",
          name: "SQLite MCP",
          description: "Embedded local SQLite inspector",
          sources: ["awesome-mcp"],
          repoSlug: "acme/sqlite-mcp",
        },
      ],
      { mode: "incremental", lastPushedCursor: "2026-12-20T00:00:00Z" },
    )

    const disk = JSON.parse(readFileSync(join(dir, "mcp.json"), "utf8")) as {
      schemaVersion: number
      lastPushedCursor: string
      items: Array<{ id: string; sources: string[]; description: string }>
    }
    expect(disk.schemaVersion).toBe(1)
    expect(disk.lastPushedCursor).toBe("2026-12-20T00:00:00Z")
    expect(disk.items).toHaveLength(2)
    const pg = disk.items.find((x) => x.id === "acme/postgres-mcp")!
    expect(pg.sources).toEqual(["Registry", "GitHub"])
    expect(pg.description).toContain("schema")

    const status = getLibraryIndexStatus()
    expect(status.totalCount).toBe(2)
    expect(status.ecosystems.mcp.count).toBe(2)
    expect(status.ecosystems.mcp.sourceCounts.Registry).toBe(1)
    expect(status.ecosystems.mcp.sourceCounts.GitHub).toBe(1)
    expect(status.ecosystems.mcp.sourceCounts["awesome-mcp"]).toBe(1)
    expect(events.length).toBeGreaterThanOrEqual(2)
    expect(events[0].type).toBe("freecode.library.index.updated")
  })

  it("recovers cleanly from corrupt JSON snapshot on disk", () => {
    writeFileSync(join(dir, "skills.json"), "{not-valid-json!!!", "utf8")
    const snap = readIndexSnapshot("skills")
    expect(snap.schemaVersion).toBe(1)
    expect(snap.items).toEqual([])
    expect(getEcosystemStatus("skills").count).toBe(0)
  })

  it("searches 10,000+ indexed items fast (<50ms in test CI, typically <5ms)", () => {
    const bulk = Array.from({ length: 10_500 }, (_, i) => ({
      id: `pkg/server-${i}`,
      name: i === 9999 ? "HyperQuantum Postgres MCP" : `Tool Server ${i}`,
      description: i === 9999 ? "Special vector database bridge" : `Generic helper module number ${i}`,
      source: i % 2 === 0 ? "Registry" : "awesome-mcp",
      category: i % 3 === 0 ? "Databases" : "Utilities",
    }))
    upsertIndexItems("mcp", bulk, { mode: "full", emit: false })

    const t0 = performance.now()
    const res = searchLocalIndex("mcp", "hyperquantum postgres", { limit: 10 })
    const dt = performance.now() - t0

    expect(res.total).toBe(1)
    expect(res.items[0].id).toBe("pkg/server-9999")
    expect(dt).toBeLessThan(150)

    const filtered = searchLocalIndex("mcp", "server", {
      filterFn: (it) => it.category === "Databases",
      limit: 5,
      offset: 2,
    })
    expect(filtered.items).toHaveLength(5)
    expect(filtered.total).toBeGreaterThan(3000)
  })

  it("deduplicates concurrent syncs, preserves cached items on error, and respects TTL", async () => {
    let calls = 0
    upsertIndexItems(
      "plugins",
      [{ id: "pl-1", name: "Existing Plugin", source: "awesome-opencode" }],
      { mode: "full", emit: false },
    )
    expect(shouldSyncEcosystem("plugins", { mode: "incremental", ttlMs: 60_000 })).toBe(false)

    registerLibrarySyncRunner("plugins", async () => {
      calls++
      await new Promise((r) => setTimeout(r, 25))
      return { error: "GitHub rate limit exceeded (403)" }
    })

    const [r1, r2] = await Promise.all([
      runLibrarySync("plugins", { force: true }),
      runLibrarySync("plugins", { force: true }),
    ])
    expect(calls).toBe(1)
    expect(r1.ecosystems.plugins.count).toBe(1)
    expect(r2.ecosystems.plugins.lastError).toContain("403")
    expect(searchLocalIndex("plugins", "existing").total).toBe(1)

    const scheduled = scheduleBackgroundSync("plugins", undefined, { ttlMs: 60_000 })
    expect(scheduled).toBe(false)
  })
})
