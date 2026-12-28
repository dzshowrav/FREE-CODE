/**
 * next19.md Phase 6: Permission-Gated AI GitHub & Git Tools (27 tools)
 *
 * Registered directly inside `freecode-core` MCP server and backed by the exact same
 * `freecode-github-auth.ts`, `freecode-git.ts`, and `freecode-github.ts` services used
 * by the Sidebar UI — zero raw token exposure, 100% bidirectional live SSE sync.
 *
 * Permission Matrix:
 * - `readonly`: 11 read tools allowed; all 16 write/destructive tools strictly blocked.
 * - `ask` (default) / `full`: reads & writes allowed (upstream MCP permission layer gates `ask`).
 * - Destructive tools (5): blocked in `readonly` AND strictly require `confirm: true`.
 */
import { registerCoreMcpTool, type CoreMcpCallContext } from "./freecode-core-mcp"
import { getPublicGithubAuthStatus, redactGithubToken } from "./freecode-github-auth"
import {
  commitChanges,
  createBranch,
  deleteBranch,
  discardPaths,
  getGitDiff,
  getGitLog,
  getGitStatus,
  pullRepo,
  pushRepo,
  stagePaths,
} from "./freecode-git"
import {
  closePullRequest,
  commentOnIssueOrPr,
  createIssue,
  createPullRequest,
  createRelease,
  getCiJobLogs,
  getPullRequest,
  listCiRuns,
  listIssues,
  listMyRepos,
  listPullRequests,
  listReleases,
  mergePullRequest,
  rerunCiRun,
  resolveOwnerRepo,
} from "./freecode-github"

export type GithubPermissionMode = "readonly" | "ask" | "full"

export interface GithubMcpToolOptions {
  getPermissionMode: () => GithubPermissionMode
  resolveDefaultCwd?: () => string
}

export const GITHUB_READ_TOOLS = [
  "github_auth_status",
  "git_status",
  "git_diff",
  "git_log",
  "github_repos",
  "github_pr_list",
  "github_pr_get",
  "github_issue_list",
  "github_ci_runs",
  "github_ci_logs",
  "github_releases",
] as const

export const GITHUB_WRITE_TOOLS = [
  "git_stage",
  "git_commit",
  "git_push",
  "git_pull",
  "git_branch",
  "github_pr_create",
  "github_pr_comment",
  "github_issue_create",
  "github_issue_comment",
  "github_ci_rerun",
  "github_release_create",
] as const

export const GITHUB_DESTRUCTIVE_TOOLS = [
  "git_discard",
  "git_force_push",
  "git_branch_delete",
  "github_pr_merge",
  "github_pr_close",
] as const

function safeCwd(ctx: CoreMcpCallContext, opts: GithubMcpToolOptions): string {
  return ctx.cwd?.trim() || opts.resolveDefaultCwd?.() || process.env.FREECODE_ACTIVE_ROOT?.trim() || process.cwd()
}

function assertWriteAllowed(toolName: string, opts: GithubMcpToolOptions): void {
  const mode = opts.getPermissionMode()
  if (mode === "readonly") {
    throw new Error(`Permission denied: "${toolName}" is blocked in Read Only mode. Switch to Ask or Full mode.`)
  }
}

function assertDestructiveAllowed(
  toolName: string,
  args: Record<string, unknown>,
  opts: GithubMcpToolOptions,
): void {
  assertWriteAllowed(toolName, opts)
  if (args.confirm !== true) {
    throw new Error(`Safety guard: "${toolName}" is destructive and requires explicit confirm: true.`)
  }
}

function sanitizeOutput<T>(val: T): T {
  const raw = JSON.stringify(val)
  const cleaned = redactGithubToken(raw)
  return JSON.parse(cleaned) as T
}

export function registerGithubMcpTools(opts: GithubMcpToolOptions): void {
  const emitAuthChanged = (ctx: CoreMcpCallContext) => (snap: unknown) => {
    ctx.emitEvent("freecode.github.updated", { scope: "auth", auth: snap })
  }

  // ── Read tools (11) ────────────────────────────────────────────────────────
  registerCoreMcpTool(
    {
      name: "github_auth_status",
      description: "Check unified GitHub login status (never exposes raw tokens).",
      inputSchema: { type: "object", properties: {} },
    },
    () => sanitizeOutput(getPublicGithubAuthStatus()),
  )

  registerCoreMcpTool(
    {
      name: "git_status",
      description: "Get local Git repository status, branch, ahead/behind, staged/unstaged/untracked files.",
      inputSchema: { type: "object", properties: {} },
    },
    async (_args, ctx) => sanitizeOutput(await getGitStatus(safeCwd(ctx, opts))),
  )

  registerCoreMcpTool(
    {
      name: "git_diff",
      description: "Read unified Git diff for a repository-relative file path.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
          staged: { type: "boolean" },
        },
        required: ["path"],
      },
    },
    async (args, ctx) =>
      sanitizeOutput(await getGitDiff(safeCwd(ctx, opts), String(args.path || ""), args.staged === true)),
  )

  registerCoreMcpTool(
    {
      name: "git_log",
      description: "List recent Git commits in the active workspace.",
      inputSchema: {
        type: "object",
        properties: { limit: { type: "number" } },
      },
    },
    async (args, ctx) => sanitizeOutput(await getGitLog(safeCwd(ctx, opts), Number(args.limit || 20))),
  )

  registerCoreMcpTool(
    {
      name: "github_repos",
      description: "List repositories accessible to the connected GitHub account.",
      inputSchema: {
        type: "object",
        properties: { query: { type: "string" }, perPage: { type: "number" } },
      },
    },
    async (args, ctx) => {
      const res = await listMyRepos({
        query: typeof args.query === "string" ? args.query : "",
        perPage: Number(args.perPage || 30),
        onAuthChanged: emitAuthChanged(ctx),
      })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_pr_list",
      description: "List Pull Requests for the workspace origin or specified owner/repo.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, state: { type: "string", enum: ["open", "closed", "all"] } },
      },
    },
    async (args, ctx) => {
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const st = args.state === "closed" || args.state === "all" ? args.state : "open"
      return sanitizeOutput(await listPullRequests(repo, st, emitAuthChanged(ctx)))
    },
  )

  registerCoreMcpTool(
    {
      name: "github_pr_get",
      description: "Get details for a single Pull Request by number.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, number: { type: "number" } },
        required: ["number"],
      },
    },
    async (args, ctx) => {
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      return sanitizeOutput(await getPullRequest(repo, Number(args.number), emitAuthChanged(ctx)))
    },
  )

  registerCoreMcpTool(
    {
      name: "github_issue_list",
      description: "List Issues (PRs excluded) for the workspace origin or specified owner/repo.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, state: { type: "string", enum: ["open", "closed", "all"] } },
      },
    },
    async (args, ctx) => {
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const st = args.state === "closed" || args.state === "all" ? args.state : "open"
      return sanitizeOutput(await listIssues(repo, st, emitAuthChanged(ctx)))
    },
  )

  registerCoreMcpTool(
    {
      name: "github_ci_runs",
      description: "List recent GitHub Actions workflow runs for the repository.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, perPage: { type: "number" } },
      },
    },
    async (args, ctx) => {
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      return sanitizeOutput(await listCiRuns(repo, Number(args.perPage || 15), emitAuthChanged(ctx)))
    },
  )

  registerCoreMcpTool(
    {
      name: "github_ci_logs",
      description: "Fetch sanitized trailing log output for a GitHub Actions job ID.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, jobId: { type: "number" } },
        required: ["jobId"],
      },
    },
    async (args, ctx) => {
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      return sanitizeOutput(await getCiJobLogs(repo, Number(args.jobId), emitAuthChanged(ctx)))
    },
  )

  registerCoreMcpTool(
    {
      name: "github_releases",
      description: "List recent GitHub Releases for the repository.",
      inputSchema: { type: "object", properties: { repo: { type: "string" } } },
    },
    async (args, ctx) => {
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      return sanitizeOutput(await listReleases(repo, emitAuthChanged(ctx)))
    },
  )

  // ── Write tools (11) ───────────────────────────────────────────────────────
  registerCoreMcpTool(
    {
      name: "git_stage",
      description: "Stage specific relative paths or all changes in the active Git repository.",
      inputSchema: {
        type: "object",
        properties: { paths: { type: "array", items: { type: "string" } }, all: { type: "boolean" } },
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("git_stage", opts)
      const target = args.all === true ? "all" : Array.isArray(args.paths) ? args.paths.map(String) : []
      const status = await stagePaths(safeCwd(ctx, opts), target)
      ctx.emitEvent("freecode.github.updated", { scope: "git", status })
      return sanitizeOutput(status)
    },
  )

  registerCoreMcpTool(
    {
      name: "git_commit",
      description: "Commit staged changes with a concise commit message.",
      inputSchema: {
        type: "object",
        properties: { message: { type: "string" } },
        required: ["message"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("git_commit", opts)
      const res = await commitChanges(safeCwd(ctx, opts), String(args.message || ""))
      ctx.emitEvent("freecode.github.updated", { scope: "git", status: res.status })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "git_push",
      description: "Push current branch to remote (non-force; sets upstream automatically if unset).",
      inputSchema: { type: "object", properties: {} },
    },
    async (_args, ctx) => {
      assertWriteAllowed("git_push", opts)
      const res = await pushRepo(safeCwd(ctx, opts), { force: false })
      ctx.emitEvent("freecode.github.updated", { scope: "git", status: res.status })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "git_pull",
      description: "Pull latest commits with --ff-only safety.",
      inputSchema: { type: "object", properties: {} },
    },
    async (_args, ctx) => {
      assertWriteAllowed("git_pull", opts)
      const res = await pullRepo(safeCwd(ctx, opts))
      ctx.emitEvent("freecode.github.updated", { scope: "git", status: res.status })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "git_branch",
      description: "Create (and optionally checkout) a new Git branch.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string" }, checkout: { type: "boolean" } },
        required: ["name"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("git_branch", opts)
      const status = await createBranch(safeCwd(ctx, opts), String(args.name || ""), args.checkout !== false)
      ctx.emitEvent("freecode.github.updated", { scope: "git", status })
      return sanitizeOutput(status)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_pr_create",
      description: "Create a new GitHub Pull Request.",
      inputSchema: {
        type: "object",
        properties: {
          repo: { type: "string" },
          title: { type: "string" },
          body: { type: "string" },
          head: { type: "string" },
          base: { type: "string" },
          draft: { type: "boolean" },
        },
        required: ["title", "head", "base"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("github_pr_create", opts)
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const pr = await createPullRequest(
        repo,
        {
          title: String(args.title || ""),
          body: typeof args.body === "string" ? args.body : "",
          head: String(args.head || ""),
          base: String(args.base || ""),
          draft: args.draft === true,
        },
        emitAuthChanged(ctx),
      )
      ctx.emitEvent("freecode.github.updated", { scope: "prs", repo, prNumber: pr.number })
      return sanitizeOutput(pr)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_pr_comment",
      description: "Post a comment on a GitHub Pull Request.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, number: { type: "number" }, body: { type: "string" } },
        required: ["number", "body"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("github_pr_comment", opts)
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const res = await commentOnIssueOrPr(repo, Number(args.number), String(args.body || ""), emitAuthChanged(ctx))
      ctx.emitEvent("freecode.github.updated", { scope: "prs", repo, prNumber: Number(args.number) })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_issue_create",
      description: "Create a new GitHub Issue.",
      inputSchema: {
        type: "object",
        properties: {
          repo: { type: "string" },
          title: { type: "string" },
          body: { type: "string" },
          labels: { type: "array", items: { type: "string" } },
        },
        required: ["title"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("github_issue_create", opts)
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const issue = await createIssue(
        repo,
        {
          title: String(args.title || ""),
          body: typeof args.body === "string" ? args.body : "",
          labels: Array.isArray(args.labels) ? args.labels.map(String) : undefined,
        },
        emitAuthChanged(ctx),
      )
      ctx.emitEvent("freecode.github.updated", { scope: "issues", repo, issueNumber: issue.number })
      return sanitizeOutput(issue)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_issue_comment",
      description: "Post a comment on a GitHub Issue.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, number: { type: "number" }, body: { type: "string" } },
        required: ["number", "body"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("github_issue_comment", opts)
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const res = await commentOnIssueOrPr(repo, Number(args.number), String(args.body || ""), emitAuthChanged(ctx))
      ctx.emitEvent("freecode.github.updated", { scope: "issues", repo, issueNumber: Number(args.number) })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_ci_rerun",
      description: "Trigger a re-run for a GitHub Actions workflow run ID.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, runId: { type: "number" } },
        required: ["runId"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("github_ci_rerun", opts)
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const res = await rerunCiRun(repo, Number(args.runId), emitAuthChanged(ctx))
      ctx.emitEvent("freecode.github.updated", { scope: "ci", repo, runId: Number(args.runId) })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_release_create",
      description: "Create a GitHub Release with auto-generated What's Changed changelog if body is omitted.",
      inputSchema: {
        type: "object",
        properties: {
          repo: { type: "string" },
          tagName: { type: "string" },
          name: { type: "string" },
          body: { type: "string" },
          prevTag: { type: "string" },
          draft: { type: "boolean" },
          prerelease: { type: "boolean" },
        },
        required: ["tagName"],
      },
    },
    async (args, ctx) => {
      assertWriteAllowed("github_release_create", opts)
      const cwd = safeCwd(ctx, opts)
      const repo = await resolveOwnerRepo(cwd, typeof args.repo === "string" ? args.repo : undefined)
      const created = await createRelease(
        repo,
        cwd,
        {
          tagName: String(args.tagName || ""),
          name: typeof args.name === "string" ? args.name : undefined,
          body: typeof args.body === "string" ? args.body : undefined,
          prevTag: typeof args.prevTag === "string" ? args.prevTag : undefined,
          draft: args.draft === true,
          prerelease: args.prerelease === true,
        },
        emitAuthChanged(ctx),
      )
      ctx.emitEvent("freecode.github.updated", { scope: "releases", repo, tagName: created.tagName })
      return sanitizeOutput(created)
    },
  )

  // ── Destructive tools (5 — require confirm: true AND non-readonly mode) ───
  registerCoreMcpTool(
    {
      name: "git_discard",
      description: "DESTRUCTIVE: Discard local changes for specified relative paths. Requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: { paths: { type: "array", items: { type: "string" } }, confirm: { type: "boolean" } },
        required: ["paths", "confirm"],
      },
    },
    async (args, ctx) => {
      assertDestructiveAllowed("git_discard", args, opts)
      const paths = Array.isArray(args.paths) ? args.paths.map(String) : []
      const status = await discardPaths(safeCwd(ctx, opts), paths)
      ctx.emitEvent("freecode.github.updated", { scope: "git", status })
      return sanitizeOutput(status)
    },
  )

  registerCoreMcpTool(
    {
      name: "git_force_push",
      description: "DESTRUCTIVE: Push with --force-with-lease. Requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: { confirm: { type: "boolean" } },
        required: ["confirm"],
      },
    },
    async (args, ctx) => {
      assertDestructiveAllowed("git_force_push", args, opts)
      const res = await pushRepo(safeCwd(ctx, opts), { force: true, confirmForce: true })
      ctx.emitEvent("freecode.github.updated", { scope: "git", status: res.status })
      return sanitizeOutput(res)
    },
  )

  registerCoreMcpTool(
    {
      name: "git_branch_delete",
      description: "DESTRUCTIVE: Delete a local Git branch. Requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string" }, force: { type: "boolean" }, confirm: { type: "boolean" } },
        required: ["name", "confirm"],
      },
    },
    async (args, ctx) => {
      assertDestructiveAllowed("git_branch_delete", args, opts)
      const status = await deleteBranch(safeCwd(ctx, opts), String(args.name || ""), args.force === true)
      ctx.emitEvent("freecode.github.updated", { scope: "git", status })
      return sanitizeOutput(status)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_pr_merge",
      description: "DESTRUCTIVE: Merge a GitHub Pull Request. Requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: {
          repo: { type: "string" },
          number: { type: "number" },
          method: { type: "string", enum: ["merge", "squash", "rebase"] },
          confirm: { type: "boolean" },
        },
        required: ["number", "confirm"],
      },
    },
    async (args, ctx) => {
      assertDestructiveAllowed("github_pr_merge", args, opts)
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const methodName = args.method === "merge" || args.method === "rebase" ? args.method : "squash"
      const merged = await mergePullRequest(repo, Number(args.number), methodName, undefined, emitAuthChanged(ctx))
      ctx.emitEvent("freecode.github.updated", { scope: "prs", repo, prNumber: Number(args.number), merged: merged.merged })
      return sanitizeOutput(merged)
    },
  )

  registerCoreMcpTool(
    {
      name: "github_pr_close",
      description: "DESTRUCTIVE: Close a GitHub Pull Request without merging. Requires confirm: true.",
      inputSchema: {
        type: "object",
        properties: { repo: { type: "string" }, number: { type: "number" }, confirm: { type: "boolean" } },
        required: ["number", "confirm"],
      },
    },
    async (args, ctx) => {
      assertDestructiveAllowed("github_pr_close", args, opts)
      const repo = await resolveOwnerRepo(safeCwd(ctx, opts), typeof args.repo === "string" ? args.repo : undefined)
      const closed = await closePullRequest(repo, Number(args.number), emitAuthChanged(ctx))
      ctx.emitEvent("freecode.github.updated", { scope: "prs", repo, prNumber: closed.number })
      return sanitizeOutput(closed)
    },
  )
}
