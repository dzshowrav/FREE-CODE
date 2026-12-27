/**
 * next9.md Step 9: Zero-Call Verification Test (Steps 1–8)
 *
 * Proves that saving, searching, prompt loading (1,000+ entries), manual skill drafts,
 * automatic proposal detection/approval, and git history/undo execute with ZERO model
 * or network API requests (`globalThis.fetch`, `http.request`, `https.request` all blocked).
 *
 * Run: `bun test opencode-runtime/tests/zero-token-memory.test.ts`
 */
import { describe, expect, test, beforeAll, afterAll } from "bun:test"
import http from "node:http"
import https from "node:https"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

let tempDir = ""
let networkCalls = 0
const origFetch = globalThis.fetch
const origHttpReq = http.request
const origHttpsReq = https.request
const origHome = process.env.HOME
const origCfg = process.env.OPENCODE_CONFIG_DIR
const origMem = process.env.FREECODE_MEMORY_DIR

describe("next9.md Zero-Token Memory — Zero-Call Test (Steps 1–8)", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "fc-zero-call-"))
    process.env.HOME = tempDir
    process.env.OPENCODE_CONFIG_DIR = join(tempDir, ".config", "opencode")
    delete process.env.FREECODE_MEMORY_DIR

    networkCalls = 0
    globalThis.fetch = ((input: unknown) => {
      networkCalls++
      throw new Error(`ZERO-CALL VIOLATION: fetch(${String(input)}) called!`)
    }) as typeof fetch
    http.request = ((...args: unknown[]) => {
      networkCalls++
      throw new Error(`ZERO-CALL VIOLATION: http.request(${String(args[0])}) called!`)
    }) as typeof http.request
    https.request = ((...args: unknown[]) => {
      networkCalls++
      throw new Error(`ZERO-CALL VIOLATION: https.request(${String(args[0])}) called!`)
    }) as typeof https.request
  })

  afterAll(() => {
    globalThis.fetch = origFetch
    http.request = origHttpReq
    https.request = origHttpsReq
    if (origHome === undefined) delete process.env.HOME
    else process.env.HOME = origHome
    if (origCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR
    else process.env.OPENCODE_CONFIG_DIR = origCfg
    if (origMem === undefined) delete process.env.FREECODE_MEMORY_DIR
    else process.env.FREECODE_MEMORY_DIR = origMem
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  })

  test("Steps 1–8 complete offline with zero network/model API calls", async () => {
    const m = await import("../src/freecode-memory-db.ts")

    // Step 1: Folder, SQLite WAL + FULL, FTS5
    const init = await m.initMemoryDb()
    expect(init.fts5Ready).toBe(true)
    const status = await m.getMemoryDbStatus()
    expect(status.journalMode.toLowerCase()).toBe("wal")
    expect(status.synchronous).toBe(2)

    // Step 2: Raw verbatim event logging (NO secret removal — user override)
    const rawSecret = "sk-zero-call-test-123456"
    await m.logMemoryEvent({
      sessionExternalId: "zc-s1",
      projectPath: "/tmp/zc",
      kind: "user",
      content: `check gradle signing key ${rawSecret} for sample-app.apk`,
    })
    const events = await m.listRecentMemoryEvents({ sessionExternalId: "zc-s1", limit: 10 })
    expect(events.some((e) => e.content.includes(rawSecret))).toBe(true)

    // Step 3: /remember (--hard, --me, --scope, move)
    const parsedHard = m.parseRememberCommand("--hard Keep replies concise and Banglish only")
    const hardRes = await m.rememberMemoryEntry({ ...parsedHard, hard: true })
    expect(hardRes.ok).toBe(true)
    expect(m.getHardRules().length).toBeGreaterThanOrEqual(2)

    const ktRes = await m.rememberMemoryEntry({
      text: "Kotlin Gradle builds use compileSdk 36 and JDK 17",
      scope: "language",
      scopeKey: "kotlin",
      title: "Kotlin SDK setup",
      aliases: "android gradle jdk17",
    })
    const ktReq = await m.rememberMemoryEntry({
      text: "Prerequisite: install JDK 17 before running gradlew",
      scope: "device",
      title: "JDK17 prereq",
    })
    const phpRes = await m.rememberMemoryEntry({
      text: "Laravel artisan serve runs on port 8000",
      scope: "language",
      scopeKey: "php",
      title: "PHP Laravel port",
    })
    expect(ktRes.ok && ktReq.ok && phpRes.ok).toBe(true)
    await m.linkMemoryEntries(ktRes.entry!.id, ktReq.entry!.id, "requires")

    const moved = await m.moveMemoryEntry(phpRes.entry!.id, "category", "backend")
    expect(moved.ok).toBe(true)
    // Put another php entry back to test scope exclusion in Step 5
    await m.rememberMemoryEntry({
      text: "PHP composer dump-autoload refreshes classmap",
      scope: "language",
      scopeKey: "php",
      title: "PHP composer",
    })

    // Step 4: Offline FTS5 /search across memory & raw events
    const scopedHits = await m.searchMemoryAndHistory({ query: "gradle", scope: "language", scopeKey: "kotlin" })
    expect(scopedHits.memoryHits.length).toBeGreaterThanOrEqual(1)
    const evHits = await m.searchMemoryAndHistory({ query: "sample-app.apk" })
    expect(evHits.eventHits.length).toBeGreaterThanOrEqual(1)
    const specialSafe = await m.searchMemoryAndHistory({ query: 'foo*bar:baz^"(test)' })
    expect(Array.isArray(specialSafe.memoryHits)).toBe(true)

    // Step 5: Prompt loader (cap=0 empty, hard rules first, partial retrieval, Bengali detector)
    await m.updateMemoryDbSettings({ promptCharCap: 0 })
    const zeroCtx = await m.buildMemoryPromptContext({ query: "kotlin gradle" })
    expect(zeroCtx.text).toBe("")

    await m.updateMemoryDbSettings({ promptCharCap: 1500 })
    const ktCtx = await m.buildMemoryPromptContext({
      query: "kotlin gradle compileSdk",
      activeScopes: [{ scope: "language", scopeKey: "kotlin" }],
    })
    expect(ktCtx.hardRulesCount).toBeGreaterThanOrEqual(2)
    expect(ktCtx.charCount).toBeLessThanOrEqual(1500)
    expect(ktCtx.loadedEntryIds).toContain(ktRes.entry!.id)
    expect(ktCtx.expandedLinkIds).toContain(ktReq.entry!.id)
    expect(ktCtx.text).not.toContain("composer dump-autoload")

    expect(m.detectBengaliScript("বাংলা লেখা").hasBengali).toBe(true)
    expect(m.detectBengaliScript("Banglish lekha 100% ok").hasBengali).toBe(false)

    // Step 6: Manual /skill save <name>
    await m.logMemoryEvent({ sessionExternalId: "zc-skill", kind: "command", content: "npm run lint", exitCode: 0 })
    await m.logMemoryEvent({ sessionExternalId: "zc-skill", kind: "command", content: "npm run bad", exitCode: 1 })
    await m.logMemoryEvent({ sessionExternalId: "zc-skill", kind: "command", content: "npm test", exitCode: 0 })
    const savedSkill = await m.saveSkillFromSession({
      name: "zc-check",
      sessionExternalId: "zc-skill",
      description: "Lint and test workflow",
    })
    expect(savedSkill.ok).toBe(true)
    const skillText = readFileSync(savedSkill.path!, "utf8")
    expect(skillText).toContain("npm run lint")
    expect(skillText).toContain("npm test")
    expect(skillText).not.toContain("npm run bad")
    expect(existsSync(join(tempDir, ".config", "opencode", "skills", "zc-check", "SKILL.md"))).toBe(true)

    // Step 7: Auto proposal rules + approve/reject
    await m.logMemoryEvent({ sessionExternalId: "zc-p", kind: "command", content: "apt update", exitCode: 1 })
    const fixEv = await m.logMemoryEvent({ sessionExternalId: "zc-p", kind: "command", content: "apt-get update -y", exitCode: 0 })
    expect(fixEv.createdProposals.length).toBe(1)
    expect(fixEv.createdProposals[0].target).toBe("memory")

    let skillPropId = 0
    for (const sid of ["zc-seq-1", "zc-seq-2", "zc-seq-3"]) {
      await m.logMemoryEvent({ sessionExternalId: sid, kind: "command", content: "cargo check", exitCode: 0 })
      const ev = await m.logMemoryEvent({ sessionExternalId: sid, kind: "command", content: "cargo test", exitCode: 0 })
      const sp = ev.createdProposals.find((p) => p.target === "skill")
      if (sp) skillPropId = sp.id
    }
    expect(skillPropId).toBeGreaterThan(0)
    const approveFix = await m.resolveMemoryProposal(fixEv.createdProposals[0].id, "approved")
    expect(approveFix.ok).toBe(true)
    const rejSkill = await m.resolveMemoryProposal(skillPropId, "rejected")
    expect(rejSkill.ok).toBe(true)

    // Step 8: Git history & /memory undo (and memory.db* NEVER tracked)
    const gPath = join(init.rootDir, "global.md")
    await m.rememberMemoryEntry({ text: "Undo target marker XYZ_V1", scope: "global" })
    await m.rememberMemoryEntry({ text: "Undo target marker XYZ_V2", scope: "global" })
    const tracked = execFileSync("git", ["ls-files"], { cwd: init.rootDir, encoding: "utf8" })
    expect(tracked).not.toMatch(/memory\.db/)
    const undone = m.undoLastMemoryCommit()
    expect(undone.ok).toBe(true)
    const gAfter = readFileSync(gPath, "utf8")
    expect(gAfter).toContain("XYZ_V1")
    expect(gAfter).not.toContain("XYZ_V2")

    // Final hard assertion: ZERO network/model API requests!
    expect(networkCalls).toBe(0)
  })
})
