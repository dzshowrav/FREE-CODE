import { describe, expect, it } from "bun:test"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { STACK_V2_TOOL_NAMES } from "../src/freecode-stack-mcp"
import { ALL_18_DEVSERVER_TOOL_NAMES } from "../src/freecode-devserver-mcp"
import {
  extractOfflineComponentViaBridge,
  listOfflineComponentsViaBridge,
  SAFE_COMPONENT_ID_RE,
} from "../src/freecode-offline-components"

describe("Unified Stack v2 REST, SSE & AI Tools (next24.md Phase 7 + next25.md Phase 3)", () => {
  it("registers 26 new stack/php/db/dbui/components/playwright tools alongside 18 existing devserver tools (44 total)", () => {
    expect(STACK_V2_TOOL_NAMES.length).toBe(26)
    expect(ALL_18_DEVSERVER_TOOL_NAMES.length).toBe(18)
    expect(STACK_V2_TOOL_NAMES).toContain("stack_overview")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_set_webserver")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_php_install")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_db_control")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_dbui_control")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_explorer_query")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_component_list")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_component_extract")
    expect(STACK_V2_TOOL_NAMES).toContain("stack_component_remove")
    expect(STACK_V2_TOOL_NAMES).toContain("playwright_navigate")
    expect(STACK_V2_TOOL_NAMES).toContain("playwright_screenshot")
  })

  it("wires Stack v2 REST router, modular components, MCP tools & Android OOM idle watchdog", () => {
    const ext = readFileSync(join(import.meta.dir, "../src/freecode-extensions.ts"), "utf8")
    expect(ext).toContain("registerStackMcpTools")
    expect(ext).toContain("handleStackV2Route")
    expect(ext).toContain("reapIdleDbUiControllers")
    expect(ext).toContain("reapIdlePlaywright")

    const router = readFileSync(join(import.meta.dir, "../src/freecode-stack-routes.ts"), "utf8")
    expect(router).toContain("isAuthorized()")
    expect(router).toContain("401")
    expect(router).toContain("V2_OVERVIEW_RE")
    expect(router).toContain("V2_WEBSERVER_RE")
    expect(router).toContain("V2_PHP_INSTALL_RE")
    expect(router).toContain("V2_PHP_START_RE")
    expect(router).toContain("V2_SITES_RE")
    expect(router).toContain("V2_PW_STATUS_RE")
    expect(router).toContain("V2_COMPONENTS_RE")
    expect(router).toContain("V2_COMPONENTS_EXTRACT_RE")
    expect(router).toContain("V2_COMPONENTS_REMOVE_RE")
    expect(router).toContain("startWebServerEngine")
    expect(router).toContain("startPhpFpmVersion")
    expect(router).toContain("installDatabaseEngine")
    expect(router).toContain("runPostgresQuery")
    expect(router).toContain("runMongoQuery")

    const bridgeClient = readFileSync(join(import.meta.dir, "../src/freecode-offline-components.ts"), "utf8")
    expect(bridgeClient).toContain("X-FreeCode-Token")
    expect(bridgeClient).toContain("/devserver/components")
    expect(bridgeClient).toContain("/devserver/components/extract")
    expect(bridgeClient).toContain("/devserver/components/remove")

    const devSrc = readFileSync(join(import.meta.dir, "../src/freecode-devserver.ts"), "utf8")
    expect(devSrc).toContain('cmd === "server"')
    expect(devSrc).toContain('cmd === "php"')
    expect(devSrc).toContain('cmd === "site"')
    expect(devSrc).toContain('cmd === "db"')
    expect(devSrc).toContain('cmd === "playwright"')
  })

  it("supports modular offline component disk fallback and blocks unsafe IDs", async () => {
    expect(SAFE_COMPONENT_ID_RE.test("nginx")).toBe(true)
    expect(SAFE_COMPONENT_ID_RE.test("shared-libs")).toBe(true)
    expect(SAFE_COMPONENT_ID_RE.test("../evil")).toBe(false)
    expect(SAFE_COMPONENT_ID_RE.test("PHP_CORE")).toBe(false)

    const bad = await extractOfflineComponentViaBridge("../evil")
    expect(bad.ok).toBe(false)

    const prevUrl = process.env.FREECODE_ANDROID_BRIDGE
    const prevTok = process.env.FREECODE_ANDROID_TOKEN
    delete process.env.FREECODE_ANDROID_BRIDGE
    delete process.env.FREECODE_ANDROID_TOKEN

    const tmpPrefix = mkdtempSync(join(tmpdir(), "fc-comp-fb-"))
    try {
      mkdirSync(join(tmpPrefix, "share", "freecode-devserver"), { recursive: true })
      mkdirSync(join(tmpPrefix, "var", "lib", "freecode", "components"), { recursive: true })
      mkdirSync(join(tmpPrefix, "bin"), { recursive: true })
      writeFileSync(join(tmpPrefix, "bin", "nginx"), "ok")
      writeFileSync(
        join(tmpPrefix, "share", "freecode-devserver", "devserver-pack.json"),
        JSON.stringify({
          schemaVersion: 3,
          edition: "full",
          format: "tar.zst",
          components: [
            { id: "shared-libs", label: "Shared", category: "core", archive: "components/shared-libs.tar.zst", dependsOn: [], requiredBinaries: [], hidden: true },
            { id: "nginx", label: "Nginx", category: "webserver", archive: "components/nginx.tar.zst", dependsOn: ["shared-libs"], requiredBinaries: ["bin/nginx"], hidden: false },
          ],
        }),
      )
      writeFileSync(
        join(tmpPrefix, "var", "lib", "freecode", "components", "shared-libs.json"),
        JSON.stringify({ id: "shared-libs", uncompressedBytes: 1000, files: ["lib/a.so"] }),
      )
      writeFileSync(
        join(tmpPrefix, "var", "lib", "freecode", "components", "nginx.json"),
        JSON.stringify({ id: "nginx", uncompressedBytes: 2500, files: ["bin/nginx"] }),
      )
      const snap = await listOfflineComponentsViaBridge(tmpPrefix)
      expect(snap.ok).toBe(true)
      expect(snap.source).toBe("disk-fallback")
      expect(snap.totalInstalledBytes).toBe(3500)
      const shared = snap.components.find((c) => c.id === "shared-libs")!
      const nginx = snap.components.find((c) => c.id === "nginx")!
      expect(shared.installed).toBe(true)
      expect(shared.blockedBy).toEqual(["nginx"])
      expect(nginx.installed).toBe(true)
      expect(nginx.managed).toBe(true)
      expect(nginx.installedFiles).toBe(1)
    } finally {
      rmSync(tmpPrefix, { recursive: true, force: true })
      if (prevUrl !== undefined) process.env.FREECODE_ANDROID_BRIDGE = prevUrl
      if (prevTok !== undefined) process.env.FREECODE_ANDROID_TOKEN = prevTok
    }
  })
})
