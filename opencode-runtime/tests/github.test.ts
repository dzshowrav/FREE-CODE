/**
 * next19.md Phase 4: Remote GitHub REST Client unit tests.
 * Verifies ETag `304` caching, `401 -> needs_reauth` transition, rate-limit handling,
 * owner/repo validation, CI log ANSI-strip + redaction + tail truncation, and Release changelog builder.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { getPublicGithubAuthStatus, loginWithPat } from "../src/freecode-github-auth"
import {
  buildReleaseChangelog,
  clearGithubEtagCache,
  isValidOwnerRepo,
  listCiRuns,
  listIssues,
  listMyRepos,
  sanitizeCiLogTail,
} from "../src/freecode-github"

let tempDir = ""
const origHome = process.env.HOME
const origXdg = process.env.XDG_CONFIG_HOME
const origCfg = process.env.OPENCODE_CONFIG_DIR
const origFetch = globalThis.fetch

describe("next19.md Phase 4 — Remote GitHub REST Client", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "fc-gh-rest-"))
    process.env.HOME = tempDir
    process.env.XDG_CONFIG_HOME = join(tempDir, ".config")
    process.env.OPENCODE_CONFIG_DIR = join(tempDir, ".config", "opencode")
    clearGithubEtagCache()
  })

  afterAll(() => {
    globalThis.fetch = origFetch
    clearGithubEtagCache()
    if (origHome === undefined) delete process.env.HOME
    else process.env.HOME = origHome
    if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = origXdg
    if (origCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR
    else process.env.OPENCODE_CONFIG_DIR = origCfg
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  })

  test("validates owner/repo, sanitizes CI logs & builds release changelog", () => {
    expect(isValidOwnerRepo("dzshowrav/FREE-CODE")).toBe(true)
    expect(isValidOwnerRepo("a/b/c")).toBe(false)
    expect(isValidOwnerRepo("../evil")).toBe(false)
    expect(isValidOwnerRepo("bad repo/name")).toBe(false)

    const tok = "ghp_1234567890abcdefghijklmnopqrstuvwx"
    const dirtyLog = `\x1B[31mERR\x1B[0m token=${tok}\n` + "x".repeat(200)
    const clean = sanitizeCiLogTail(dirtyLog, 80, [tok])
    expect(clean).not.toContain(tok)
    expect(clean).not.toContain("\x1B[31m")
    expect(clean).toContain("truncated earlier logs")

    const md = buildReleaseChangelog({
      ownerRepo: "dzshowrav/FREE-CODE",
      prevTag: "v1.0.51",
      nextTag: "v1.0.52",
      commits: [
        { sha: "abcdef123456", message: "feat: in-app updater\n\nbody", author: "dzshowrav" },
        { sha: "1234567890ab", message: "fix: stale guard", author: "dzshowrav" },
      ],
    })
    expect(md).toContain("## What's Changed")
    expect(md).toContain("* feat: in-app updater by @dzshowrav ([abcdef1](https://github.com/dzshowrav/FREE-CODE/commit/abcdef1))")
    expect(md).toContain("**Full Changelog**: https://github.com/dzshowrav/FREE-CODE/compare/v1.0.51...v1.0.52")
  })

  test("uses ETag If-None-Match 304 cache, filters PRs from issues & handles 401 -> needs_reauth", async () => {
    const tok = "ghp_cccccccccccccccccccccccccccccccccccc"
    let seenIfNoneMatch = ""
    let repoHits = 0
    let mode: "ok" | "429" | "401" = "ok"

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const hdrs = (init?.headers || {}) as Record<string, string>
      if (url.endsWith("/user")) {
        return new Response(JSON.stringify({ id: 77, login: "dzshowrav", name: "Showrav" }), {
          status: 200,
          headers: { "content-type": "application/json", "x-oauth-scopes": "repo, workflow" },
        })
      }
      if (url.endsWith("/user/emails")) {
        return new Response(JSON.stringify([{ email: "dev@example.com", primary: true, verified: true }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }
      if (mode === "401") {
        return new Response("Bad credentials", { status: 401 })
      }
      if (mode === "429") {
        return new Response("rate limit exceeded", {
          status: 429,
          headers: {
            "x-ratelimit-limit": "5000",
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 120),
          },
        })
      }
      if (url.includes("/user/repos")) {
        repoHits++
        if (hdrs["If-None-Match"] === '"etag-v1"') {
          seenIfNoneMatch = hdrs["If-None-Match"]
          return new Response(null, {
            status: 304,
            headers: { "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4999" },
          })
        }
        return new Response(
          JSON.stringify([
            {
              id: 1,
              name: "FREE-CODE",
              full_name: "dzshowrav/FREE-CODE",
              private: false,
              default_branch: "main",
              html_url: "https://github.com/dzshowrav/FREE-CODE",
              clone_url: "https://github.com/dzshowrav/FREE-CODE.git",
              stargazers_count: 10,
              open_issues_count: 2,
              language: "TypeScript",
              updated_at: "2026-12-28T00:00:00Z",
            },
          ]),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              etag: '"etag-v1"',
              "x-ratelimit-limit": "5000",
              "x-ratelimit-remaining": "4999",
            },
          },
        )
      }
      if (url.includes("/issues?")) {
        return new Response(
          JSON.stringify([
            { id: 10, number: 5, title: "Real issue", state: "open", user: { login: "alice" }, labels: [{ name: "bug" }] },
            { id: 11, number: 6, title: "Actually a PR", state: "open", pull_request: { url: "x" }, user: { login: "bob" } },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }
      if (url.includes("/actions/runs")) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              { id: 9001, name: "Android CI", workflow_id: 12, head_branch: "main", head_sha: "deadbeef123", status: "completed", conclusion: "failure", run_number: 55 },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }
      return new Response("not found", { status: 404 })
    }) as typeof fetch

    await loginWithPat(tok)
    const first = await listMyRepos()
    expect(first.fromCache).toBe(false)
    expect(first.data[0].fullName).toBe("dzshowrav/FREE-CODE")

    const second = await listMyRepos()
    expect(second.fromCache).toBe(true)
    expect(seenIfNoneMatch).toBe('"etag-v1"')
    expect(repoHits).toBe(2)
    expect(second.data[0].fullName).toBe("dzshowrav/FREE-CODE")

    const issues = await listIssues("dzshowrav/FREE-CODE", "open")
    expect(issues.data.length).toBe(1)
    expect(issues.data[0].title).toBe("Real issue")
    expect(issues.data[0].labels).toEqual(["bug"])

    const runs = await listCiRuns("dzshowrav/FREE-CODE")
    expect(runs.data[0].conclusion).toBe("failure")
    expect(runs.data[0].headSha).toBe("deadbee")

    mode = "429"
    await expect(listCiRuns("dzshowrav/FREE-CODE")).rejects.toThrow(/rate limit/i)

    let authChanged = false
    mode = "401"
    await expect(
      listCiRuns("dzshowrav/FREE-CODE", 10, (snap) => {
        if (snap.status === "needs_reauth") authChanged = true
      }),
    ).rejects.toThrow(/expired|reconnect/i)
    expect(authChanged).toBe(true)
    expect(getPublicGithubAuthStatus().status).toBe("needs_reauth")
  })
})
