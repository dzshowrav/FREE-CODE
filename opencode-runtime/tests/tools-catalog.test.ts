import { afterEach, describe, expect, it } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  ALLOWLISTED_TERMUX_PACKAGES,
  AWESOME_TOOL_FEEDS,
  installAllowlistedTermuxTool,
  isBinaryInstalled,
  parseModernCliMarkdown,
  resolveAllowlistedTool,
} from "../src/freecode-tools-catalog"

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "fc-tools-test-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("Dedicated Tools Library Backend (next23.md Phase 6)", () => {
  it("parses modern-unix / awesome-modern-cli feeds and resolves allowlisted packages", () => {
    expect(AWESOME_TOOL_FEEDS.map((f) => f.id)).toEqual(["modern-unix", "awesome-modern-cli"])
    expect(Object.keys(ALLOWLISTED_TERMUX_PACKAGES).length).toBeGreaterThanOrEqual(25)

    const md = `
## Files
- [bat](https://github.com/sharkdp/bat) - A cat clone with wings
- [customtool](https://github.com/acme/customtool) - Replacement for legacytool
`
    const parsed = parseModernCliMarkdown(md, "ibraheemdev/modern-unix", "modern-unix")
    expect(parsed).toHaveLength(2)
    const bat = parsed.find((x) => x.name === "bat")!
    expect(bat.installable).toBe(true)
    expect(bat.pkgName).toBe("bat")
    expect(bat.replaces).toBe("cat")

    const custom = parsed.find((x) => x.name === "customtool")!
    expect(custom.installable).toBe(false)
    expect(custom.replaces).toBe("legacytool")
  })

  it("blocks un-allowlisted and injection package names in installAllowlistedTermuxTool", async () => {
    expect(resolveAllowlistedTool("ripgrep")?.bin).toBe("rg")
    expect(resolveAllowlistedTool("rg")?.pkg).toBe("ripgrep")
    expect(resolveAllowlistedTool("evil;rm -rf /")).toBeNull()
    expect(resolveAllowlistedTool("arbitrary-pkg")).toBeNull()

    const bad = await installAllowlistedTermuxTool("ripgrep;id")
    expect(bad.ok).toBe(false)
    expect(bad.status).toBe(400)

    const unknown = await installAllowlistedTermuxTool("not-in-allowlist")
    expect(unknown.ok).toBe(false)
    expect(unknown.status).toBe(400)
  })

  it("detects installed binaries and runs execFile with safe argv array", async () => {
    const binDir = makeTempDir()
    writeFileSync(join(binDir, "rg"), "#!/bin/sh\n", "utf8")
    expect(isBinaryInstalled("rg", [binDir])).toBe(true)
    expect(isBinaryInstalled("nonexistent_bin_xyz_999", [binDir])).toBe(false)

    let capturedArgs: string[] = []
    const res = await installAllowlistedTermuxTool("dust", {
      extraBinDirs: [binDir],
      execFileFn: ((_file: string, args: string[], _opts: unknown, cb: (e: null, out: string, err: string) => void) => {
        capturedArgs = args
        writeFileSync(join(binDir, "dust"), "#!/bin/sh\n", "utf8")
        cb(null, "Installed dust", "")
      }) as unknown as typeof import("node:child_process").execFile,
    })
    expect(res.ok).toBe(true)
    expect(res.installed).toBe(true)
    expect(capturedArgs).toEqual(["install", "-y", "dust"])
  })
})
