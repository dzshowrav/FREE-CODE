/**
 * next19.md Phase 3: Safe Local Git Backend unit & integration tests.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  buildDeterministicCommitMessage,
  commitChanges,
  createBranch,
  generateCommitMessage,
  getGitDiff,
  getGitLog,
  getGitStatus,
  initRepo,
  isValidBranchName,
  listStashes,
  parseGithubOwnerRepo,
  parsePorcelainV2Branch,
  popStash,
  pushRepo,
  sanitizeRepoRelPath,
  saveStash,
  stagePaths,
  unstagePaths,
} from "../src/freecode-git"

let repoDir = ""

describe("next19.md Phase 3 — Safe Local Git Backend", () => {
  beforeAll(() => {
    repoDir = mkdtempSync(join(tmpdir(), "fc-git-test-"))
  })

  afterAll(() => {
    if (repoDir) rmSync(repoDir, { recursive: true, force: true })
  })

  test("validates branch names, relative paths & GitHub remote URLs strictly", () => {
    expect(isValidBranchName("main")).toBe(true)
    expect(isValidBranchName("feat/github-sync_2")).toBe(true)
    expect(isValidBranchName("../evil")).toBe(false)
    expect(isValidBranchName("-rf")).toBe(false)
    expect(isValidBranchName("bad..name")).toBe(false)
    expect(isValidBranchName("foo.lock")).toBe(false)
    expect(isValidBranchName("a;rm -rf /")).toBe(false)

    expect(sanitizeRepoRelPath("src/index.ts", repoDir)).toBe("src/index.ts")
    expect(sanitizeRepoRelPath("../outside.txt", repoDir)).toBeNull()
    expect(sanitizeRepoRelPath("/etc/passwd", repoDir)).toBeNull()
    expect(sanitizeRepoRelPath("--upload-pack=evil", repoDir)).toBeNull()

    expect(parseGithubOwnerRepo("https://github.com/dzshowrav/FREE-CODE.git")).toBe("dzshowrav/FREE-CODE")
    expect(parseGithubOwnerRepo("git@github.com:dzshowrav/FREE-CODE.git")).toBe("dzshowrav/FREE-CODE")
    expect(parseGithubOwnerRepo("ssh://git@github.com/dzshowrav/FREE-CODE")).toBe("dzshowrav/FREE-CODE")
    expect(parseGithubOwnerRepo("https://gitlab.com/user/repo.git")).toBe("")

    expect(
      parsePorcelainV2Branch([
        "# branch.head feat/test",
        "# branch.upstream origin/feat/test",
        "# branch.ab +3 -1",
      ]),
    ).toEqual({ branch: "feat/test", upstream: "origin/feat/test", ahead: 3, behind: 1 })
  })

  test("generates conventional commit messages deterministically", () => {
    expect(
      buildDeterministicCommitMessage([{ path: "docs/README.md", code: "M", group: "staged" }]),
    ).toBe("docs(docs): update README.md")
    expect(
      buildDeterministicCommitMessage(
        [{ path: "src/app.ts", code: "M", group: "staged" }],
        "fix stale cache bug",
      ),
    ).toBe("fix(src): update app.ts")
    expect(
      buildDeterministicCommitMessage([{ path: "src/new.ts", code: "A", group: "staged" }]),
    ).toBe("feat(src): add new.ts")
  })

  test("executes full local git lifecycle safely and blocks unconfirmed force push", async () => {
    const emptyStatus = await getGitStatus(repoDir)
    expect(emptyStatus.isRepo).toBe(false)

    const inited = await initRepo(repoDir)
    expect(inited.isRepo).toBe(true)

    execFileSync("git", ["config", "user.name", "Test User"], { cwd: repoDir })
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir })

    writeFileSync(join(repoDir, "hello.txt"), "hello world\n")
    const st1 = await getGitStatus(repoDir)
    expect(st1.untracked.map((f) => f.path)).toEqual(["hello.txt"])
    expect(st1.totalChanges).toBe(1)

    const untrackedDiff = await getGitDiff(repoDir, "hello.txt", false)
    expect(untrackedDiff.diff).toContain("hello world")

    const st2 = await stagePaths(repoDir, ["hello.txt"])
    expect(st2.staged.map((f) => f.path)).toEqual(["hello.txt"])

    const aiMsg = await generateCommitMessage(repoDir)
    expect(aiMsg.message).toContain("hello.txt")

    const stUn = await unstagePaths(repoDir, ["hello.txt"])
    expect(stUn.staged.length).toBe(0)

    await stagePaths(repoDir, "all")
    const committed = await commitChanges(repoDir, "feat: add hello")
    expect(committed.hash.length).toBeGreaterThanOrEqual(4)
    expect(committed.status.dirty).toBe(false)

    const log = await getGitLog(repoDir, 10)
    expect(log.length).toBe(1)
    expect(log[0].subject).toBe("feat: add hello")

    const br = await createBranch(repoDir, "feat/sidebar-git", true)
    expect(br.branch).toBe("feat/sidebar-git")

    writeFileSync(join(repoDir, "hello.txt"), "changed line\n")
    const stDirty = await getGitStatus(repoDir)
    expect(stDirty.unstaged.map((f) => f.path)).toEqual(["hello.txt"])
    const trackedDiff = await getGitDiff(repoDir, "hello.txt", false)
    expect(trackedDiff.diff).toContain("+changed line")

    await saveStash(repoDir, "wip test", true)
    const stashes = await listStashes(repoDir)
    expect(stashes.length).toBe(1)
    expect(stashes[0].message).toContain("wip test")

    const afterPop = await popStash(repoDir, 0)
    expect(afterPop.dirty).toBe(true)

    await expect(pushRepo(repoDir, { force: true, confirmForce: false })).rejects.toThrow(/confirmForce/i)
  })
})
