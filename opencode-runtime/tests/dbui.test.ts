import { afterEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  generatePhpRedisAdminConfig,
  listDbUiStatus,
  reapIdleDbUiControllers,
  touchDbUiActivity,
} from "../src/freecode-dbui"
import {
  discoverSqliteFiles,
  isDestructiveRedisCmd,
  isDestructiveSql,
  runMemcachedCommand,
  runRedisCommand,
  validateSqlitePath,
} from "../src/freecode-db-explorer"

let tmpDir = ""
function setupTmp() {
  tmpDir = mkdtempSync(join(tmpdir(), "fc-dbui-"))
  return tmpDir
}

afterEach(() => {
  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true })
    tmpDir = ""
  }
})

describe("Dedicated 2-Tier DB Controllers & Explorer (next24.md Phase 5)", () => {
  it("lists all 5 web DB UI controllers and generates loopback Redis+Valkey config", () => {
    const root = setupTmp()
    const list = listDbUiStatus(root, 8080, "127.0.0.1")
    expect(list.map((x) => x.id)).toEqual(["phpmyadmin", "adminer", "pgweb", "phpredisadmin", "mongo-express"])
    expect(list.find((x) => x.id === "pgweb")?.url).toBe("http://127.0.0.1:8080/db/pgweb/")

    const pra = generatePhpRedisAdminConfig()
    expect(pra).toContain("127.0.0.1")
    expect(pra).toContain("6379")
    expect(pra).toContain("6380")
    expect(pra).not.toContain("com.termux")
  })

  it("reaps idle on-demand daemons (pgweb, mongo-express) to protect Android RAM", async () => {
    const root = setupTmp()
    const now = 1_000_000
    touchDbUiActivity("pgweb", now - 700_000)
    touchDbUiActivity("mongo-express", now - 10_000)
    const stopped: string[] = []
    const reaped = await reapIdleDbUiControllers(root, 600_000, now, async (_p, id) => {
      stopped.push(id)
    })
    expect(reaped).toEqual(["pgweb"])
    expect(stopped).toEqual(["pgweb"])
  })

  it("discovers workspace SQLite files safely and enforces containment + confirm guards", () => {
    const root = setupTmp()
    const ws = join(root, "ws")
    const outside = join(root, "outside.sqlite")
    mkdirSync(join(ws, "database"), { recursive: true })
    mkdirSync(join(ws, "node_modules", "pkg"), { recursive: true })
    const dbFile = join(ws, "database", "database.sqlite")
    writeFileSync(dbFile, "SQLite format 3\x00")
    writeFileSync(join(ws, "node_modules", "pkg", "skip.db"), "skip")
    writeFileSync(outside, "nope")

    const found = discoverSqliteFiles(ws)
    expect(found).toEqual([dbFile])
    expect(validateSqlitePath(dbFile, ws)).toBe(dbFile)
    expect(() => validateSqlitePath(outside, ws)).toThrow(/outside/i)

    expect(isDestructiveSql("DROP TABLE users;")).toBe(true)
    expect(isDestructiveSql("SELECT * FROM users")).toBe(false)
    expect(isDestructiveRedisCmd(["FLUSHALL"])).toBe(true)
    expect(isDestructiveRedisCmd(["GET", "foo"])).toBe(false)
  })

  it("executes pure-Node loopback Redis RESP & Memcached TCP commands and blocks unconfirmed flush", async () => {
    expect((await runRedisCommand({ args: ["FLUSHDB"] })).ok).toBe(false)
    expect((await runMemcachedCommand({ command: "flush_all" })).ok).toBe(false)

    // Mock loopback Redis server
    const redisSrv = createServer((sock) => {
      sock.on("data", () => sock.write("+PONG\r\n"))
    })
    await new Promise<void>((r) => redisSrv.listen(0, "127.0.0.1", r))
    const rPort = (redisSrv.address() as { port: number }).port
    try {
      const pong = await runRedisCommand({ port: rPort, args: ["PING"] })
      expect(pong.ok).toBe(true)
      expect(pong.reply).toBe("+PONG")
    } finally {
      await new Promise<void>((r) => redisSrv.close(() => r()))
    }

    // Mock loopback Memcached server
    const mcSrv = createServer((sock) => {
      sock.on("data", () => sock.write("STAT curr_items 42\r\nEND\r\n"))
    })
    await new Promise<void>((r) => mcSrv.listen(0, "127.0.0.1", r))
    const mPort = (mcSrv.address() as { port: number }).port
    try {
      const st = await runMemcachedCommand({ port: mPort, command: "stats" })
      expect(st.ok).toBe(true)
      expect(st.reply).toContain("curr_items 42")
    } finally {
      await new Promise<void>((r) => mcSrv.close(() => r()))
    }
  })
})
