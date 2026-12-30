import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  backupDatabaseEngine,
  DATABASE_SPECS,
  generatePostgresConf,
  generateRedisConf,
  getDatabasePaths,
  listDatabasesStatus,
  validateDbEngine,
} from "../src/freecode-databases"

let tmpDir = ""
function setupTmp() {
  tmpDir = mkdtempSync(join(tmpdir(), "fc-dbs-"))
  return tmpDir
}

afterEach(() => {
  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true })
    tmpDir = ""
  }
})

describe("Universal Multi-Database Engine (next24.md Phase 4)", () => {
  it("defines all 8 engines with zero port collisions and clean aliases", () => {
    expect(validateDbEngine("mysql")).toBe("mariadb")
    expect(validateDbEngine("postgres")).toBe("postgresql")
    expect(validateDbEngine("pg")).toBe("postgresql")
    expect(validateDbEngine("mongo")).toBe("mongodb")
    expect(() => validateDbEngine("oracle;drop")).toThrow()

    expect(DATABASE_SPECS.redis.defaultPort).toBe(6379)
    expect(DATABASE_SPECS.valkey.defaultPort).toBe(6380)
    expect(DATABASE_SPECS.postgresql.defaultPort).toBe(5432)
    expect(DATABASE_SPECS.memcached.defaultPort).toBe(11211)
    expect(DATABASE_SPECS.mongodb.defaultPort).toBe(27017)
    expect(DATABASE_SPECS.surreal.defaultPort).toBe(8000)
    expect(DATABASE_SPECS.surreal.fallbackPort).toBe(8008)
    expect(DATABASE_SPECS.sqlite.hasDaemon).toBe(false)
  })

  it("generates zero hardcoded com.termux configs for PostgreSQL, Redis & Valkey", () => {
    const syntheticPrefix = "/data/data/dev.freecode.app/files/usr"
    const pg = generatePostgresConf(syntheticPrefix)
    const redis = generateRedisConf(syntheticPrefix, "redis")
    const valkey = generateRedisConf(syntheticPrefix, "valkey")
    for (const s of [pg, redis, valkey]) {
      expect(s).not.toContain("com.termux")
    }
    expect(pg).toContain("listen_addresses = '127.0.0.1'")
    expect(pg).toContain("shared_buffers = 32MB")
    expect(redis).toContain("port 6379")
    expect(redis).toContain("protected-mode yes")
    expect(valkey).toContain("port 6380")
    expect(valkey).not.toContain("port 6379")
    expect(getDatabasePaths(syntheticPrefix, "mariadb").socketPath).toContain("mysqld.sock")
  })

  it("lists all 8 DB statuses and performs safe SQLite & Redis file backups", async () => {
    const root = setupTmp()
    const list = await listDatabasesStatus(root)
    expect(list.length).toBe(8)
    expect(list.map((d) => d.id)).toContain("surreal")
    expect(list.map((d) => d.id)).toContain("mongodb")

    const sqFile = join(root, "app.sqlite")
    writeFileSync(sqFile, "SQLite format 3\x00dummy")
    const bk = await backupDatabaseEngine(root, "sqlite", { sqlitePath: sqFile })
    expect(bk.ok).toBe(true)
    expect(bk.backupPath && existsSync(bk.backupPath)).toBe(true)
    expect(readFileSync(bk.backupPath!, "utf8")).toContain("SQLite format 3")

    const redisDir = getDatabasePaths(root, "redis").dataDir
    mkdirSync(redisDir, { recursive: true })
    writeFileSync(join(redisDir, "dump.rdb"), "REDIS0009")
    const rbk = await backupDatabaseEngine(root, "redis")
    expect(rbk.ok).toBe(true)
    expect(rbk.backupPath && existsSync(rbk.backupPath)).toBe(true)
  })
})
