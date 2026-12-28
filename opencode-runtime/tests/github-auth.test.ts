/**
 * next19.md Phase 2: Unified GitHub Auth Vault unit tests.
 * Verifies:
 * - `0600` vault file permissions & zero token leakage in public status responses
 * - `redactGithubToken` for classic (`ghp_`, `gho_`, etc.) & fine-grained (`github_pat_`) tokens
 * - `parseGhHostsYaml` parsing for `github.com` (and ignoring other hosts)
 * - Multi-account switch, `needs_reauth` state, OAuth Client ID hint, and logout
 * - Device flow cancel cleanup
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

let tempDir = ""
const origHome = process.env.HOME
const origXdg = process.env.XDG_CONFIG_HOME
const origCfg = process.env.OPENCODE_CONFIG_DIR
const origFetch = globalThis.fetch

import {
  cancelDeviceFlow,
  getActiveCredentialForGit,
  getGithubAuthFilePath,
  getPublicGithubAuthStatus,
  loginWithPat,
  logoutGithubAccount,
  markActiveAccountNeedsReauth,
  parseGhHostsYaml,
  redactGithubToken,
  setOauthClientId,
  switchGithubAccount,
} from "../src/freecode-github-auth"

describe("next19.md Phase 2 — Unified GitHub Auth Vault", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "fc-gh-auth-"))
    process.env.HOME = tempDir
    process.env.XDG_CONFIG_HOME = join(tempDir, ".config")
    process.env.OPENCODE_CONFIG_DIR = join(tempDir, ".config", "opencode")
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

  test("redacts classic and fine-grained GitHub tokens cleanly", () => {
    const classic = "ghp_1234567890abcdefghijklmnopqrstuvwx"
    const fine = "github_pat_11ABCDEFG0123456789_abcdefghijklmnop"
    const custom = "my_secret_custom_tok_98765"
    expect(redactGithubToken(`err ${classic} and ${fine}`)).toBe("err [REDACTED] and [REDACTED]")
    expect(redactGithubToken(`leak=${custom}`, [custom])).toBe("leak=[REDACTED]")
  })

  test("parseGhHostsYaml extracts github.com user and oauth_token only", () => {
    const yaml = [
      "gitlab.com:",
      "    oauth_token: wrong_host_token",
      "github.com:",
      "    git_protocol: https",
      "    user: dzshowrav",
      '    oauth_token: "gho_abcdefghijklmnopqrstuvwxyz12345"',
      "enterprise.example.com:",
      "    oauth_token: other_token",
    ].join("\n")
    expect(parseGhHostsYaml(yaml)).toEqual({
      user: "dzshowrav",
      token: "gho_abcdefghijklmnopqrstuvwxyz12345",
    })
    expect(parseGhHostsYaml("gitlab.com:\n    oauth_token: abc\n")).toBeNull()
    expect(parseGhHostsYaml("")).toBeNull()
  })

  test("saves vault with 0600 mode, strips tokens from public API, supports switch/reauth/logout", async () => {
    const tok1 = "ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    const tok2 = "ghp_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    let callCount = 0
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith("/user")) {
        callCount++
        const isFirst = callCount === 1
        return new Response(
          JSON.stringify({
            id: isFirst ? 101 : 202,
            login: isFirst ? "alice" : "bob",
            name: isFirst ? "Alice Dev" : "Bob Dev",
            email: "",
            avatar_url: `https://avatars.githubusercontent.com/u/${isFirst ? 101 : 202}`,
          }),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              "x-oauth-scopes": "repo, workflow, read:user",
            },
          },
        )
      }
      if (url.endsWith("/user/emails")) {
        return new Response(
          JSON.stringify([{ email: "dev@example.com", primary: true, verified: true }]),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }
      return new Response("not found", { status: 404 })
    }) as typeof fetch

    const sClient = setOauthClientId("Ov23liTestClientId9999")
    expect(sClient.oauthConfigured).toBe(true)
    expect(sClient.oauthClientIdHint).toBe("Ov23li…9999")

    let emitted = 0
    const s1 = await loginWithPat(tok1, () => {
      emitted++
    })
    expect(emitted).toBe(1)
    expect(s1.connected).toBe(true)
    expect(s1.activeAccount?.login).toBe("alice")
    expect(s1.activeAccount?.email).toBe("dev@example.com")
    expect(s1.activeAccount?.scopes).toEqual(["repo", "workflow", "read:user"])
    // ZERO token leak in public status snapshot
    expect(JSON.stringify(s1)).not.toContain(tok1)

    const fp = getGithubAuthFilePath()
    expect(existsSync(fp)).toBe(true)
    const mode = statSync(fp).mode & 0o777
    expect(mode).toBe(0o600)
    expect(readFileSync(fp, "utf8")).toContain(tok1)

    // Loopback git credential helper returns token only for github.com
    expect(getActiveCredentialForGit("github.com")).toEqual({
      username: "x-access-token",
      token: tok1,
    })
    expect(getActiveCredentialForGit("gitlab.com")).toBeNull()

    // Second account + switch
    const s2 = await loginWithPat(tok2)
    expect(s2.activeAccount?.login).toBe("bob")
    expect(s2.accounts.length).toBe(2)
    expect(JSON.stringify(s2)).not.toContain(tok2)

    const switched = switchGithubAccount("101")
    expect(switched.activeAccount?.login).toBe("alice")

    // Mark active needs_reauth -> git helper withholds expired token
    const reauth = markActiveAccountNeedsReauth()
    expect(reauth.status).toBe("needs_reauth")
    expect(reauth.connected).toBe(false)
    expect(getActiveCredentialForGit("github.com")).toBeNull()

    // Logout removes active and promotes remaining account
    const afterLogout = await logoutGithubAccount(false)
    expect(afterLogout.activeAccount?.login).toBe("bob")
    expect(afterLogout.connected).toBe(true)
    expect(afterLogout.accounts.length).toBe(1)

    const status = getPublicGithubAuthStatus()
    expect(JSON.stringify(status)).not.toContain(tok1)
    expect(JSON.stringify(status)).not.toContain(tok2)

    // Unknown device flow cancel returns false safely
    expect(cancelDeviceFlow("ghdf_nonexistent")).toBe(false)

    // Touch unused import guard (avoid dead code warning)
    const dummyHosts = join(tempDir, "dummy-hosts.yml")
    writeFileSync(dummyHosts, "github.com:\n  oauth_token: ghp_x\n")
    expect(parseGhHostsYaml(readFileSync(dummyHosts, "utf8"))?.token).toBe("ghp_x")
  })
})
