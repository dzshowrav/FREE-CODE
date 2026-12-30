import { execFile, type ChildProcess } from "node:child_process"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import {
  initMcpLibraryIndexer,
  inspectMarketplaceItem,
  queryMarketplaceCatalog,
} from "./freecode-marketplace"
import {
  initToolsLibraryIndexer,
  installAllowlistedTermuxTool,
  queryToolsLibraryCatalog,
} from "./freecode-tools-catalog"
import {
  initAgentsLibraryIndexer,
  inspectAgentUpstream,
  installAgentDirect,
  queryAgentsCatalog,
  uninstallAgent,
} from "./freecode-agents-catalog"
import {
  initSkillsLibraryIndexer,
  inspectSkillUpstream,
  installSkillDirect,
  querySkillsCatalog,
  uninstallSkill,
} from "./freecode-skills-catalog"
import {
  initPluginsLibraryIndexer,
  inspectPluginUpstream,
  installPluginEntry,
  listInstalledPluginSpecs,
  queryPluginsCatalog,
  uninstallPluginEntry,
} from "./freecode-plugins-catalog"
import {
  CORE_MCP_PATH,
  CORE_MCP_PROTOCOL_VERSION,
  CORE_MCP_SERVER_NAME,
  buildCoreMcpServerEntry,
  dispatchCoreMcpHttp,
  listCoreMcpTools,
} from "./freecode-core-mcp"
import {
  type DeferredStatusPayload,
  clearLoadedDeferredTools,
  getDeferredStatus,
  invokeMcpServerRpc,
  readToolIndex,
  refreshServerToolIndex,
  registerToolSearchMcpTools,
  resolveMcpServerConfig,
  searchDeferredTools,
  writeToolIndex,
} from "./freecode-tool-search"
import {
  getLibraryIndexStatus,
  isLibraryEcosystem,
  runLibrarySync,
  setLibraryIndexEventEmitter,
} from "./freecode-library-index"
import {
  clearDevServerLogs,
  controlDevServerService,
  createDevServerDatabase,
  createDevServerHost,
  deleteDevServerHost,
  dropDevServerDatabase,
  ensureDdsCliWrapper,
  generateSelfSignedSsl,
  getDevServerStatus,
  installDevServerPackages,
  isWebEngine,
  listDevServerDatabases,
  listDevServerTunnels,
  readDevServerLogs,
  runDevServerSql,
  setDevServerEventEmitter,
  setMariaDbRootPassword,
  startDevServerTunnel,
  stopDevServerTunnel,
  updateDevServerHost,
  updateDevServerSettings,
  type DevServerEnginePorts,
  type DevServerLogService,
  type DevServerServiceAction,
  type DevServerServiceTarget,
  type DevServerWebEngine,
} from "./freecode-devserver"
import { registerDevServerMcpTools } from "./freecode-devserver-mcp"
import {
  appendMemoryFile,
  deleteMemoryFile,
  listMemoryFiles,
  readMemoryFile,
  registerMemoryMcpTools,
  strReplaceMemoryFile,
  writeMemoryFile,
} from "./freecode-memory"
import {
  assertSafePresentableFile,
  mapPresentedRow,
  registerPresentFilesMcpTools,
} from "./freecode-present-files"
import {
  answerPromptById,
  dismissPromptById,
  listPromptsForSession,
  registerPromptsMcpTools,
} from "./freecode-prompts"
import {
  deleteSuggestionById,
  getUiGuideContent,
  listSuggestionsForSession,
  registerExtrasMcpTools,
} from "./freecode-extras"
import {
  buildMemoryMcpSaveArgs,
  buildMemoryPromptContext,
  detectBengaliScript,
  detectMemoryMcpAdapter,
  exportMemoryBackup,
  flushMcpOutbox,
  getHardRules,
  getLocalReviewSettings,
  getMemoryBackupStatus,
  getMemoryDbStatus,
  getMemoryMcpConfig,
  initMemoryDb,
  linkMemoryEntries,
  listMcpOutbox,
  listMemoryEntries,
  listMemoryHistory,
  listMemoryProposals,
  listRecentMemoryEvents,
  logMemoryEvent,
  maybeRunDailyMemoryBackup,
  moveMemoryEntry,
  parseRememberCommand,
  parseSearchCommand,
  probeMemoryMcpServer,
  registerZeroTokenMemoryMcpTools,
  rememberMemoryEntry,
  resolveMemoryProposal,
  restoreMemoryBackup,
  reviewSessionWithLocalModel,
  saveSkillFromSession,
  searchMemoryAndHistory,
  undoLastMemoryCommit,
  updateLocalReviewSettings,
  updateMemoryDbSettings,
  updateMemoryMcpConfig,
} from "./freecode-memory-db"
import {
  browseDirectories,
  getActiveRootDir,
  getStorageStatusSnapshot,
  getWorkspaceState,
  markWelcomeDismissed,
  openOrCreateWorkspace,
  removeWorkspaceEntry,
  resolveRequestRootDir,
  selectActiveWorkspace,
  startGitCloneJob,
  updateStorageStatusSnapshot,
  updateWorkspaceEntry,
} from "./freecode-workspaces"
import {
  readRuntimeModeState,
  resolveActiveShellLauncher,
  syncRuntimeModeWithAndroidBridge,
  writeRuntimeModeState,
} from "./freecode-runtime-mode"
import {
  readTerminalStyleState,
  writeTerminalStyleState,
} from "./freecode-terminal-style"
import {
  readHapticsState,
  writeHapticsState,
} from "./freecode-haptics"
import {
  normalizeMcpServerConfig,
  parseNpxCommand,
} from "./freecode-mcp-exec"
import {
  applyMcpSecretsToConfig,
  deleteMcpServerSecrets,
  listMaskedMcpSecrets,
  listMcpSecretsSummary,
  setMcpServerSecrets,
} from "./freecode-mcp-secrets"
import {
  cancelDeviceFlow,
  getActiveCredentialForGit,
  getPublicGithubAuthStatus,
  importFromGhCli,
  loginWithPat,
  logoutGithubAccount,
  pollDeviceFlow,
  setOauthClientId,
  startDeviceFlow,
  startGithubAuthWatcher,
  switchGithubAccount,
} from "./freecode-github-auth"
import {
  commitChanges,
  createBranch,
  deleteBranch,
  discardPaths,
  dropStash,
  generateCommitMessage,
  getGitDiff,
  getGitLog,
  getGitStatus,
  initRepo,
  listStashes,
  mergeBranch,
  popStash,
  pullRepo,
  pushRepo,
  saveStash,
  stagePaths,
  unstagePaths,
} from "./freecode-git"
import {
  cancelCiRun,
  closePullRequest,
  commentOnIssueOrPr,
  createGithubRepo,
  createIssue,
  createPullRequest,
  createRelease,
  dispatchCiWorkflow,
  getCiJobLogs,
  getGithubRateLimit,
  getIssue,
  getPullRequest,
  getPullRequestFiles,
  listCiRunJobs,
  listCiRuns,
  listIssues,
  listMyRepos,
  listPullRequests,
  listReleases,
  mergePullRequest,
  rerunCiRun,
  resolveOwnerRepo,
  updateIssue,
} from "./freecode-github"
import { registerGithubMcpTools } from "./freecode-github-mcp"
import { registerLibraryMcpTools } from "./freecode-library-mcp"

export interface ExtensionServerOptions {
  hostname: string
  publicPort: number
  internalPort: number
  password: string
  dbPath: string
  allowedOrigins: string[]
}

const DELETE_MSG_RE = /^\/api\/experimental\/session\/([^/]+)\/message\/([^/]+)\/?$/
const AGENT_ITEM_RE = /^\/api\/experimental\/agent\/([^/]+)\/?$/
const AGENT_CREATE_RE = /^\/api\/experimental\/agent\/?$/
const SAVED_PERM_CREATE_RE = /^\/api\/permission\/saved\/?$/
const TOOLS_FALLBACK_RE = /^\/api\/experimental\/tools\/?$/
const CUSTOM_PROVIDER_LIST_RE = /^\/api\/experimental\/provider\/custom\/?$/
const CUSTOM_PROVIDER_DISCOVER_RE = /^\/api\/experimental\/provider\/custom\/discover\/?$/
const CUSTOM_PROVIDER_TEST_RE = /^\/api\/experimental\/provider\/custom\/test\/?$/
const CUSTOM_PROVIDER_KEY_RE = /^\/api\/experimental\/provider\/custom\/key\/?$/
const CUSTOM_PROVIDER_KEY_ITEM_RE = /^\/api\/experimental\/provider\/custom\/key\/([^/]+)\/?$/
const CUSTOM_PROVIDER_ITEM_RE = /^\/api\/experimental\/provider\/custom\/([^/]+)\/?$/
const NARAROUTER_SETUP_RE = /^\/api\/experimental\/nararouter\/setup\/?$/
const MARKETPLACE_CATALOG_RE = /^\/api\/experimental\/marketplace\/catalog\/?$/
const MARKETPLACE_INSPECT_RE = /^\/api\/experimental\/marketplace\/inspect\/?$/
const MARKETPLACE_INSTALL_RE = /^\/api\/experimental\/marketplace\/install\/?$/
const MARKETPLACE_UNINSTALL_RE = /^\/api\/experimental\/marketplace\/uninstall\/?$/
const SKILLS_LIB_CATALOG_RE = /^\/api\/experimental\/skills-library\/catalog\/?$/
const SKILLS_LIB_INSPECT_RE = /^\/api\/experimental\/skills-library\/inspect\/?$/
const SKILLS_LIB_INSTALL_RE = /^\/api\/experimental\/skills-library\/install\/?$/
const SKILLS_LIB_UNINSTALL_RE = /^\/api\/experimental\/skills-library\/uninstall\/?$/
const PLUGINS_LIB_CATALOG_RE = /^\/api\/experimental\/plugins-library\/catalog\/?$/
const PLUGINS_LIB_INSPECT_RE = /^\/api\/experimental\/plugins-library\/inspect\/?$/
const PLUGINS_LIB_INSTALL_RE = /^\/api\/experimental\/plugins-library\/install\/?$/
const PLUGINS_LIB_UNINSTALL_RE = /^\/api\/experimental\/plugins-library\/uninstall\/?$/
const PLUGINS_LIB_UPDATE_RE = /^\/api\/experimental\/plugins-library\/update\/?$/
const LIBRARY_INDEX_STATUS_RE = /^\/api\/experimental\/library\/index-status\/?$/
const LIBRARY_INDEX_SYNC_RE = /^\/api\/experimental\/library\/sync\/?$/
const AGENTS_LIB_CATALOG_RE = /^\/api\/experimental\/agents-library\/catalog\/?$/
const AGENTS_LIB_INSPECT_RE = /^\/api\/experimental\/agents-library\/inspect\/?$/
const AGENTS_LIB_INSTALL_RE = /^\/api\/experimental\/agents-library\/install\/?$/
const AGENTS_LIB_UNINSTALL_RE = /^\/api\/experimental\/agents-library\/uninstall\/?$/
const TOOLS_LIB_CATALOG_RE = /^\/api\/experimental\/tools-library\/catalog\/?$/
const TOOLS_LIB_INSTALL_RE = /^\/api\/experimental\/tools-library\/install\/?$/
const DEVSERVER_STATUS_RE = /^\/api\/experimental\/devserver\/status\/?$/
const DEVSERVER_INSTALL_RE = /^\/api\/experimental\/devserver\/install\/?$/
const DEVSERVER_SERVICE_RE = /^\/api\/experimental\/devserver\/service\/?$/
const DEVSERVER_HOSTS_RE = /^\/api\/experimental\/devserver\/hosts\/?$/
const DEVSERVER_HOST_ITEM_RE = /^\/api\/experimental\/devserver\/hosts\/([^/]+)\/?$/
const DEVSERVER_SETTINGS_RE = /^\/api\/experimental\/devserver\/settings\/?$/
const DEVSERVER_LOGS_RE = /^\/api\/experimental\/devserver\/logs\/?$/
const DEVSERVER_DB_RE = /^\/api\/experimental\/devserver\/db\/?$/
const DEVSERVER_TUNNEL_RE = /^\/api\/experimental\/devserver\/tunnel\/?$/
const DEVSERVER_TUNNEL_START_RE = /^\/api\/experimental\/devserver\/tunnel\/start\/?$/
const DEVSERVER_TUNNEL_STOP_RE = /^\/api\/experimental\/devserver\/tunnel\/stop\/?$/
const EFFICIENCY_RE = /^\/api\/experimental\/efficiency\/?$/
const PERMISSION_MODE_RE = /^\/api\/experimental\/permission-mode\/?$/
const SHELL_RUN_RE = /^\/api\/experimental\/shell\/run\/?$/
const SHELL_KILL_RE = /^\/api\/experimental\/shell\/kill\/?$/
const GIT_BRANCHES_RE = /^\/api\/experimental\/git\/branches\/?$/
const GIT_CHECKOUT_RE = /^\/api\/experimental\/git\/checkout\/?$/
const GIT_STATUS_RE = /^\/api\/experimental\/git\/status\/?$/
const GIT_DIFF_RE = /^\/api\/experimental\/git\/diff\/?$/
const GIT_STAGE_RE = /^\/api\/experimental\/git\/stage\/?$/
const GIT_UNSTAGE_RE = /^\/api\/experimental\/git\/unstage\/?$/
const GIT_DISCARD_RE = /^\/api\/experimental\/git\/discard\/?$/
const GIT_COMMIT_RE = /^\/api\/experimental\/git\/commit\/?$/
const GIT_COMMIT_MSG_RE = /^\/api\/experimental\/git\/commit-message\/?$/
const GIT_PULL_RE = /^\/api\/experimental\/git\/pull\/?$/
const GIT_PUSH_RE = /^\/api\/experimental\/git\/push\/?$/
const GIT_LOG_RE = /^\/api\/experimental\/git\/log\/?$/
const GIT_BRANCH_CREATE_RE = /^\/api\/experimental\/git\/branch\/create\/?$/
const GIT_BRANCH_DELETE_RE = /^\/api\/experimental\/git\/branch\/delete\/?$/
const GIT_BRANCH_MERGE_RE = /^\/api\/experimental\/git\/branch\/merge\/?$/
const GIT_STASH_RE = /^\/api\/experimental\/git\/stash\/?$/
const GIT_STASH_SAVE_RE = /^\/api\/experimental\/git\/stash\/save\/?$/
const GIT_STASH_POP_RE = /^\/api\/experimental\/git\/stash\/pop\/?$/
const GIT_STASH_DROP_RE = /^\/api\/experimental\/git\/stash\/drop\/?$/
const GIT_INIT_RE = /^\/api\/experimental\/git\/init\/?$/
const CORE_MCP_RE = /^\/api\/experimental\/mcp\/core\/?$/
const CORE_STATUS_RE = /^\/api\/experimental\/core\/status\/?$/
const TOOL_SEARCH_STATUS_RE = /^\/api\/experimental\/tool-search\/status\/?$/
const TOOL_SEARCH_DEFER_RE = /^\/api\/experimental\/tool-search\/defer\/?$/
const TOOL_SEARCH_REFRESH_RE = /^\/api\/experimental\/tool-search\/refresh\/?$/
const TOOL_SEARCH_QUERY_RE = /^\/api\/experimental\/tool-search\/query\/?$/
const TOOL_SEARCH_LOADED_RE = /^\/api\/experimental\/tool-search\/loaded\/?$/

async function persistDeferredStats(dbPath: string, status: DeferredStatusPayload): Promise<void> {
  if (!existsSync(dbPath)) return
  const db = await openSqlite(dbPath)
  try {
    db.prepare(
      `INSERT INTO freecode_deferred_stats (id, deferred_count, loaded_count, saved_tokens_est, updated_at)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         deferred_count = excluded.deferred_count,
         loaded_count = excluded.loaded_count,
         saved_tokens_est = excluded.saved_tokens_est,
         updated_at = excluded.updated_at`,
    ).run(status.indexedToolCount, status.loadedTools.length, status.savedTokensEst, Date.now())
  } finally {
    db.close()
  }
}

registerToolSearchMcpTools({
  readConfig: readGlobalConfig,
  persistStats: persistDeferredStats,
})
registerMemoryMcpTools()
registerZeroTokenMemoryMcpTools()
registerPresentFilesMcpTools({ openDb: openSqlite })
registerPromptsMcpTools({ openDb: openSqlite })
registerExtrasMcpTools({ openDb: openSqlite })
const getGlobalPermissionMode = (): "full" | "ask" | "readonly" => {
  try {
    const { data } = readGlobalConfig()
    const fc =
      typeof data.freecode === "object" && data.freecode !== null
        ? (data.freecode as Record<string, unknown>)
        : {}
    return fc.permissionMode === "full" || fc.permissionMode === "readonly" ? fc.permissionMode : "ask"
  } catch {
    return "ask"
  }
}
let activeGatewayOpts: ExtensionServerOptions | null = null
registerGithubMcpTools({ getPermissionMode: getGlobalPermissionMode })
registerLibraryMcpTools({
  getPermissionMode: getGlobalPermissionMode,
  readConfig: readGlobalConfig,
  writeConfig: writeGlobalConfig,
  openDb: openSqlite,
  triggerReload: async () => {
    if (activeGatewayOpts) await triggerUpstreamReload(activeGatewayOpts)
  },
})
registerDevServerMcpTools({ getPermissionMode: getGlobalPermissionMode })

const MEMORY_LIST_RE = /^\/api\/experimental\/memory\/?$/
const MEMORY_DB_STATUS_RE = /^\/api\/experimental\/memory\/db\/status\/?$/
const MEMORY_DB_SETTINGS_RE = /^\/api\/experimental\/memory\/db\/settings\/?$/
const MEMORY_EVENTS_RE = /^\/api\/experimental\/memory\/events\/?$/
const MEMORY_REMEMBER_RE = /^\/api\/experimental\/memory\/remember\/?$/
const MEMORY_ENTRIES_RE = /^\/api\/experimental\/memory\/entries\/?$/
const MEMORY_ENTRY_MOVE_RE = /^\/api\/experimental\/memory\/entries\/(\d+)\/move\/?$/
const MEMORY_HARD_RULES_RE = /^\/api\/experimental\/memory\/hard-rules\/?$/
const MEMORY_SEARCH_RE = /^\/api\/experimental\/memory\/search\/?$/
const MEMORY_PROMPT_CTX_RE = /^\/api\/experimental\/memory\/prompt-context\/?$/
const MEMORY_LINKS_RE = /^\/api\/experimental\/memory\/links\/?$/
const MEMORY_CHECK_REPLY_RE = /^\/api\/experimental\/memory\/check-reply\/?$/
const MEMORY_SKILL_SAVE_RE = /^\/api\/experimental\/memory\/skills\/save\/?$/
const MEMORY_PROPOSALS_RE = /^\/api\/experimental\/memory\/proposals\/?$/
const MEMORY_PROPOSAL_ACTION_RE = /^\/api\/experimental\/memory\/proposals\/(\d+)\/(approve|reject)\/?$/
const MEMORY_HISTORY_RE = /^\/api\/experimental\/memory\/history\/?$/
const MEMORY_UNDO_RE = /^\/api\/experimental\/memory\/undo\/?$/
const MEMORY_BACKUP_STATUS_RE = /^\/api\/experimental\/memory\/backup\/status\/?$/
const MEMORY_BACKUP_RE = /^\/api\/experimental\/memory\/backup\/?$/
const MEMORY_RESTORE_RE = /^\/api\/experimental\/memory\/restore\/?$/
const MEMORY_LOCAL_REVIEW_SETTINGS_RE = /^\/api\/experimental\/memory\/local-review\/settings\/?$/
const MEMORY_LOCAL_REVIEW_RUN_RE = /^\/api\/experimental\/memory\/local-review\/run\/?$/
const MEMORY_MCP_CONFIG_RE = /^\/api\/experimental\/memory\/mcp\/config\/?$/
const MEMORY_MCP_STATUS_RE = /^\/api\/experimental\/memory\/mcp\/status\/?$/
const MEMORY_MCP_OUTBOX_RE = /^\/api\/experimental\/memory\/mcp\/outbox\/?$/
const MEMORY_MCP_FLUSH_RE = /^\/api\/experimental\/memory\/mcp\/flush\/?$/
const RUNTIME_MODE_RE = /^\/api\/experimental\/runtime\/mode\/?$/
const TERMINAL_STYLE_RE = /^\/api\/experimental\/terminal\/style\/?$/
const HAPTICS_RE = /^\/api\/experimental\/haptics\/?$/
const GITHUB_AUTH_STATUS_RE = /^\/api\/experimental\/github\/auth\/status\/?$/
const GITHUB_AUTH_CLIENT_ID_RE = /^\/api\/experimental\/github\/auth\/client-id\/?$/
const GITHUB_AUTH_DEVICE_START_RE = /^\/api\/experimental\/github\/auth\/device\/start\/?$/
const GITHUB_AUTH_DEVICE_STATUS_RE = /^\/api\/experimental\/github\/auth\/device\/status\/?$/
const GITHUB_AUTH_DEVICE_CANCEL_RE = /^\/api\/experimental\/github\/auth\/device\/cancel\/?$/
const GITHUB_AUTH_PAT_RE = /^\/api\/experimental\/github\/auth\/pat\/?$/
const GITHUB_AUTH_IMPORT_GH_RE = /^\/api\/experimental\/github\/auth\/import-gh\/?$/
const GITHUB_AUTH_SWITCH_RE = /^\/api\/experimental\/github\/auth\/switch\/?$/
const GITHUB_AUTH_LOGOUT_RE = /^\/api\/experimental\/github\/auth\/logout\/?$/
const GITHUB_AUTH_CRED_RE = /^\/api\/experimental\/github\/auth\/cred\/?$/
const GITHUB_REPOS_RE = /^\/api\/experimental\/github\/repos\/?$/
const GITHUB_REPOS_CLONE_RE = /^\/api\/experimental\/github\/repos\/clone\/?$/
const GITHUB_PRS_RE = /^\/api\/experimental\/github\/prs\/?$/
const GITHUB_PR_ID_RE = /^\/api\/experimental\/github\/prs\/(\d+)\/?$/
const GITHUB_PR_FILES_RE = /^\/api\/experimental\/github\/prs\/(\d+)\/files\/?$/
const GITHUB_PR_COMMENT_RE = /^\/api\/experimental\/github\/prs\/(\d+)\/comment\/?$/
const GITHUB_PR_MERGE_RE = /^\/api\/experimental\/github\/prs\/(\d+)\/merge\/?$/
const GITHUB_PR_CLOSE_RE = /^\/api\/experimental\/github\/prs\/(\d+)\/close\/?$/
const GITHUB_ISSUES_RE = /^\/api\/experimental\/github\/issues\/?$/
const GITHUB_ISSUE_ID_RE = /^\/api\/experimental\/github\/issues\/(\d+)\/?$/
const GITHUB_ISSUE_COMMENT_RE = /^\/api\/experimental\/github\/issues\/(\d+)\/comment\/?$/
const GITHUB_CI_RUNS_RE = /^\/api\/experimental\/github\/ci\/runs\/?$/
const GITHUB_CI_RUN_JOBS_RE = /^\/api\/experimental\/github\/ci\/runs\/(\d+)\/jobs\/?$/
const GITHUB_CI_JOB_LOGS_RE = /^\/api\/experimental\/github\/ci\/jobs\/(\d+)\/logs\/?$/
const GITHUB_CI_RUN_RERUN_RE = /^\/api\/experimental\/github\/ci\/runs\/(\d+)\/rerun\/?$/
const GITHUB_CI_RUN_CANCEL_RE = /^\/api\/experimental\/github\/ci\/runs\/(\d+)\/cancel\/?$/
const GITHUB_CI_DISPATCH_RE = /^\/api\/experimental\/github\/ci\/workflows\/([^/]+)\/dispatch\/?$/
const GITHUB_RELEASES_RE = /^\/api\/experimental\/github\/releases\/?$/
const MCP_REPAIR_RE = /^\/api\/experimental\/mcp\/repair\/?$/
const MCP_SECRETS_RE = /^\/api\/experimental\/mcp\/([^/]+)\/secrets\/?$/
const MCP_AUTH_START_RE = /^\/api\/experimental\/mcp\/([^/]+)\/auth\/start\/?$/
const MCP_UPSERT_RE = /^\/api\/experimental\/mcp\/([^/]+)\/?$/
const MEMORY_APPEND_RE = /^\/api\/experimental\/memory\/([^/]+)\/append\/?$/
const MEMORY_ITEM_RE = /^\/api\/experimental\/memory\/([^/]+)\/?$/
const PRESENTED_LIST_RE = /^\/api\/experimental\/session\/([^/]+)\/presented-files\/?$/
const PRESENTED_ITEM_RE = /^\/api\/experimental\/session\/([^/]+)\/presented-files\/([^/]+)\/?$/
const FILE_DOWNLOAD_RE = /^\/api\/experimental\/file\/download\/?$/
const SESSION_PROMPTS_RE = /^\/api\/experimental\/session\/([^/]+)\/prompts\/?$/
const PROMPT_ANSWER_RE = /^\/api\/experimental\/prompt\/([^/]+)\/answer\/?$/
const PROMPT_DISMISS_RE = /^\/api\/experimental\/prompt\/([^/]+)\/dismiss\/?$/
const UI_GUIDE_RE = /^\/api\/experimental\/ui-guide\/?$/
const SESSION_SUGGESTIONS_RE = /^\/api\/experimental\/session\/([^/]+)\/suggestions\/?$/
const SUGGESTION_ITEM_RE = /^\/api\/experimental\/suggestions\/([^/]+)\/?$/
const WORKSPACE_ROOT_RE = /^\/api\/experimental\/workspace\/?$/
const WORKSPACE_OPEN_RE = /^\/api\/experimental\/workspace\/open\/?$/
const WORKSPACE_SELECT_RE = /^\/api\/experimental\/workspace\/select\/?$/
const WORKSPACE_BROWSE_RE = /^\/api\/experimental\/workspace\/browse\/?$/
const WORKSPACE_CLONE_RE = /^\/api\/experimental\/workspace\/clone\/?$/
const WORKSPACE_WELCOME_RE = /^\/api\/experimental\/workspace\/welcome-dismiss\/?$/
const WORKSPACE_ITEM_RE = /^\/api\/experimental\/workspace\/([^/]+)\/?$/
const STORAGE_STATUS_RE = /^\/api\/experimental\/storage\/status\/?$/

const activeSseClients = new Set<http.ServerResponse>()
const SESSION_TRACK_RE = /^\/api\/(?:experimental\/)?session\/([^/]+)(?:\/|$)/
const NON_SESSION_SEGMENTS = new Set(["active", "stats", "import", "search", "list"])
let lastActiveSessionId = ""

export function emitCustomSseEvent(type: string, data: Record<string, unknown>): number {
  const frame = `data: ${JSON.stringify({ type, data })}\n\n`
  let sent = 0
  for (const client of activeSseClients) {
    if (client.writableEnded || client.destroyed) {
      activeSseClients.delete(client)
      continue
    }
    try {
      client.write(frame)
      ;(client as unknown as { flush?: () => void }).flush?.()
      sent++
    } catch {
      activeSseClients.delete(client)
    }
  }
  return sent
}

export async function ensureCoreTables(dbPath: string): Promise<void> {
  if (!existsSync(dbPath)) return
  const db = await openSqlite(dbPath)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS freecode_presented_files (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        path TEXT NOT NULL,
        title TEXT,
        description TEXT,
        mime TEXT,
        size_bytes INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_fc_presented_session ON freecode_presented_files(session_id, created_at);
      CREATE TABLE IF NOT EXISTS freecode_prompts (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        questions_json TEXT NOT NULL,
        answers_json TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_fc_prompts_session ON freecode_prompts(session_id, created_at);
      CREATE TABLE IF NOT EXISTS freecode_deferred_stats (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        deferred_count INTEGER DEFAULT 0,
        loaded_count INTEGER DEFAULT 0,
        saved_tokens_est INTEGER DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS freecode_suggestions (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        reason TEXT,
        install_command TEXT,
        mcp_config_json TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_fc_suggestions_session ON freecode_suggestions(session_id, created_at);
    `)
  } finally {
    db.close()
  }
}

export function ensureDefaultPermissionsRegistered(): boolean {
  try {
    const { path: cfgPath, data } = readGlobalConfig()
    const fc =
      typeof data.freecode === "object" && data.freecode !== null
        ? (data.freecode as Record<string, unknown>)
        : {}
    const mode: "full" | "ask" | "readonly" =
      fc.permissionMode === "full" || fc.permissionMode === "readonly" ? fc.permissionMode : "ask"
    if (Array.isArray(data.permissions) && data.permissions.length > 0) return false
    const rules = buildPermissionRulesForMode(mode)
    writeGlobalConfig(cfgPath, {
      ...data,
      freecode: { ...fc, permissionMode: mode },
      permissions: rules,
    })
    return true
  } catch {
    // Non-fatal: permission-mode endpoint can still seed on first read
    return false
  }
}

export function ensureCoreMcpRegistered(
  opts: Pick<ExtensionServerOptions, "hostname" | "publicPort" | "password">,
): boolean {
  try {
    const { path: cfgPath, data } = readGlobalConfig()
    const mcpBlock =
      data.mcp && typeof data.mcp === "object" ? (data.mcp as Record<string, unknown>) : {}
    const servers =
      mcpBlock.servers && typeof mcpBlock.servers === "object"
        ? (mcpBlock.servers as Record<string, unknown>)
        : {}
    const desired = buildCoreMcpServerEntry(opts.hostname, opts.publicPort, opts.password)
    const prev = servers[CORE_MCP_SERVER_NAME] as { url?: string; headers?: { Authorization?: string } } | undefined
    if (prev?.url === desired.url && prev?.headers?.Authorization === desired.headers.Authorization) {
      return false
    }
    servers[CORE_MCP_SERVER_NAME] = desired
    mcpBlock.servers = servers
    data.mcp = mcpBlock
    writeGlobalConfig(cfgPath, data)
    return true
  } catch {
    // Non-fatal: server remains callable directly over HTTP
    return false
  }
}

const activeShellJobs = new Map<string, ChildProcess>()

const READ_ONLY_PERMISSION_ACTIONS = [
  "read",
  "glob",
  "grep",
  "list",
  "ls",
  "ui_guide",
  "memory_list",
  "memory_search",
  "memory_get",
] as const

const MUTATING_OR_EXEC_ACTIONS = [
  "shell",
  "bash",
  "edit",
  "write",
  "patch",
  "delete",
  "remove",
  "external_directory",
  "artifact_publish",
  "subagent",
] as const

const NETWORK_ACTIONS = ["webfetch", "websearch"] as const

export function buildPermissionRulesForMode(mode: "full" | "ask" | "readonly") {
  if (mode === "full") {
    return [
      { action: "*", resource: "*", effect: "allow" },
      ...READ_ONLY_PERMISSION_ACTIONS.map((action) => ({ action, resource: "*", effect: "allow" })),
      ...NETWORK_ACTIONS.map((action) => ({ action, resource: "*", effect: "allow" })),
      ...MUTATING_OR_EXEC_ACTIONS.map((action) => ({ action, resource: "*", effect: "allow" })),
    ]
  }
  if (mode === "readonly") {
    return [
      { action: "*", resource: "*", effect: "deny" },
      ...READ_ONLY_PERMISSION_ACTIONS.map((action) => ({ action, resource: "*", effect: "allow" })),
      ...NETWORK_ACTIONS.map((action) => ({ action, resource: "*", effect: "ask" })),
      ...MUTATING_OR_EXEC_ACTIONS.map((action) => ({ action, resource: "*", effect: "deny" })),
    ]
  }
  // Strict Ask mode: inspect-only allowed; every shell/edit/write/network/external/MCP action asks!
  return [
    { action: "*", resource: "*", effect: "ask" },
    ...READ_ONLY_PERMISSION_ACTIONS.map((action) => ({ action, resource: "*", effect: "allow" })),
    ...NETWORK_ACTIONS.map((action) => ({ action, resource: "*", effect: "ask" })),
    ...MUTATING_OR_EXEC_ACTIONS.map((action) => ({ action, resource: "*", effect: "ask" })),
  ]
}

function patchNodeShebangsIfNeeded(dir: string) {
  const prefix = process.env.PREFIX || ""
  if (!prefix) return
  const nodeBin = join(prefix, "bin", "node")
  if (!existsSync(nodeBin) || !existsSync(dir)) return
  try {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      try {
        const content = readFileSync(full, "utf8")
        if (content.startsWith("#!/usr/bin/env node\n") || content.startsWith("#!/usr/bin/env node\r\n")) {
          writeFileSync(full, content.replace(/^#!\/usr\/bin\/env node/, `#!${nodeBin}`), "utf8")
        }
      } catch {
        // Skip directories / unreadable binaries
      }
    }
  } catch {
    // Best-effort shebang fix
  }
}

function execGit(args: string[], cwd: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, timeout: 6000 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout || "").trim(),
        stderr: String(stderr || err?.message || "").trim(),
      })
    })
  })
}

const DEFAULT_LEAN_AGENTS_MD = [
  "# FREE-CODE Token-Efficiency Rules",
  "",
  "- Apply the pre-installed `token-optimizer` skill on every coding task (correctness & security always win).",
  "- Grep or glob before reading files; inspect targeted line ranges, not whole files.",
  "- Delegate broad multi-file exploration to subagents so only summaries enter main context.",
  "- Keep responses crisp and outcome-focused; never repeat prior findings or dump large logs.",
  "- Prefer minimal, targeted edits to existing files; keep Code Mode (`execute`) enabled.",
  "- Keep MCP surface lean; suggest starting a fresh session when switching to an unrelated task.",
  "- Set configuration before starting long sessions so prompt caching stays intact.",
  "",
].join("\n")

// In-memory live key cache synced from Android Keystore bridge (never persisted to disk or returned to clients)
const runtimeKeys = new Map<string, string>()

async function readCredentialKeyFromSqlite(dbPath: string, providerId: string): Promise<string | undefined> {
  try {
    const db = await openSqlite(dbPath)
    try {
      const row = db
        .prepare(
          "SELECT value FROM credential WHERE LOWER(integration_id) = ? ORDER BY COALESCE(active, 0) DESC, time_updated DESC LIMIT 1",
        )
        .get(providerId.toLowerCase())
      if (!row || typeof row.value !== "string") return undefined
      const parsed = JSON.parse(row.value) as Record<string, unknown>
      const key =
        typeof parsed.key === "string" && parsed.key.trim()
          ? parsed.key.trim()
          : typeof parsed.token === "string" && parsed.token.trim()
            ? parsed.token.trim()
            : typeof parsed.access === "string" && parsed.access.trim()
              ? parsed.access.trim()
              : undefined
      return key
    } finally {
      db.close()
    }
  } catch {
    return undefined
  }
}

async function resolveGatewayApiKey(
  dbPath: string,
  providerId: string | undefined,
  explicitKey: unknown,
): Promise<string | undefined> {
  if (typeof explicitKey === "string" && explicitKey.trim()) {
    return explicitKey.trim()
  }
  const id = providerId ? normalizeProviderId(providerId) : ""
  if (!id) return undefined
  const mem = runtimeKeys.get(id)
  if (mem && mem.trim()) return mem.trim()
  const fromDb = await readCredentialKeyFromSqlite(dbPath, id)
  if (fromDb) return fromDb
  const envVal = process.env[providerEnvName(id)]
  return envVal && envVal.trim() ? envVal.trim() : undefined
}

type CustomProtocol = "openai-chat" | "openai-responses" | "anthropic-messages"

const PROTOCOL_PACKAGE_MAP: Record<CustomProtocol, string> = {
  "openai-chat": "@opencode/ai/providers/openai-compatible",
  "openai-responses": "@opencode/ai/providers/openai-compatible-responses",
  "anthropic-messages": "@opencode/ai/providers/anthropic",
}

const PACKAGE_PROTOCOL_MAP: Record<string, CustomProtocol> = {
  "@opencode/ai/providers/openai-compatible": "openai-chat",
  "@opencode/ai/providers/openai-compatible-responses": "openai-responses",
  "@opencode/ai/providers/anthropic": "anthropic-messages",
}

const NARAROUTER_ID = "nararouter"
const NARAROUTER_BASE_URL = "https://router.bynara.id/v1"
const NARAROUTER_MCP_URL = "https://router.bynara.id/mcp"

/** Rewrites user-facing upstream error copy to FREE-CODE without touching technical paths or IDs. */
function sanitizeBrandCopy(text: string): string {
  if (!text || !/OpenCode/i.test(text)) return text
  return text
    .replace(/\bOpenCode Go\b/g, "FREE-CODE Plan")
    .replace(/\bOpenCode Console\b/g, "FREE-CODE Settings")
    .replace(/\bOpenCode background service\b/g, "FREE-CODE background service")
}

function normalizeProviderId(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-")
}

function providerEnvName(id: string): string {
  return `${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`
}

function sanitizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "")
}

function isSecretHeaderKey(key: string): boolean {
  const lower = key.toLowerCase()
  return lower.includes("auth") || lower.includes("key") || lower.includes("token") || lower.includes("secret")
}

function buildModelsUrl(baseURL: string): string {
  const clean = sanitizeBaseUrl(baseURL)
  if (/\/models$/i.test(clean)) return clean
  if (/\/v1$/i.test(clean)) return `${clean}/models`
  return `${clean}/v1/models`
}

function sanitizeApiKey(raw: string | undefined): string {
  if (!raw) return ""
  return raw.trim().replace(/^Bearer\s+/i, "").trim()
}

async function fetchGatewayModels(input: {
  baseURL: string
  protocol: CustomProtocol
  apiKey?: string
  headers?: Record<string, string>
}): Promise<{ ok: boolean; status: number; url: string; latencyMs: number; models: Array<{ id: string; name?: string }>; error?: string; warning?: string }> {
  const url = buildModelsUrl(input.baseURL)
  const started = Date.now()
  try {
    const baseHeaders: Record<string, string> = {
      Accept: "application/json",
      ...(input.headers ?? {}),
    }
    const hdrs: Record<string, string> = { ...baseHeaders }
    const key = sanitizeApiKey(input.apiKey)
    if (key) {
      if (input.protocol === "anthropic-messages") {
        if (!hdrs["x-api-key"] && !hdrs["X-API-Key"]) hdrs["x-api-key"] = key
        if (!hdrs["anthropic-version"]) hdrs["anthropic-version"] = "2023-06-01"
      } else if (!hdrs.Authorization && !hdrs.authorization) {
        hdrs.Authorization = `Bearer ${key}`
      }
    }
    let resp = await fetch(url, {
      method: "GET",
      headers: hdrs,
      signal: AbortSignal.timeout(12000),
    })
    let warning: string | undefined
    if (resp.status === 401 && key && input.protocol !== "anthropic-messages") {
      // Retry without Authorization so gateways with public /v1/models (e.g. NaraRouter) still populate catalog metadata
      const pubResp = await fetch(url, {
        method: "GET",
        headers: baseHeaders,
        signal: AbortSignal.timeout(8000),
      }).catch(() => null)
      if (pubResp && pubResp.ok) {
        resp = pubResp
        warning = "API key rejected (401) — verify/rotate your key. Loaded public model list only; a valid key is required for chat & MCP."
      }
    }
    const latencyMs = Date.now() - started
    const text = await resp.text()
    if (!resp.ok) {
      const cleanErr =
        resp.status === 401
          ? "API key rejected (401) — verify or rotate your API key from the provider dashboard."
          : `HTTP ${resp.status}: ${text.slice(0, 180)}`
      return {
        ok: false,
        status: resp.status,
        url,
        latencyMs,
        models: [],
        error: cleanErr,
      }
    }
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text)
    } catch {
      return { ok: false, status: resp.status, url, latencyMs, models: [], error: "Response is not valid JSON" }
    }
    const rawList = Array.isArray((parsed as { data?: unknown })?.data)
      ? ((parsed as { data: unknown[] }).data)
      : Array.isArray((parsed as { models?: unknown })?.models)
        ? ((parsed as { models: unknown[] }).models)
        : Array.isArray(parsed)
          ? parsed
          : []
    const seen = new Set<string>()
    const models: Array<{ id: string; name?: string }> = []
    for (const item of rawList) {
      if (typeof item === "string" && item.trim()) {
        if (!seen.has(item.trim())) {
          seen.add(item.trim())
          models.push({ id: item.trim() })
        }
      } else if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>
        const id = typeof obj.id === "string" ? obj.id.trim() : typeof obj.name === "string" ? obj.name.trim() : ""
        if (!id || seen.has(id)) continue
        seen.add(id)
        const name = typeof obj.display_name === "string"
          ? obj.display_name.trim()
          : typeof obj.name === "string" && obj.name.trim() !== id
            ? obj.name.trim()
            : undefined
        models.push(name ? { id, name } : { id })
      }
    }
    return { ok: true, status: warning ? 401 : resp.status, url, latencyMs, models, ...(warning ? { warning } : {}) }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      latencyMs: Date.now() - started,
      models: [],
      error: (err as Error).message || "Network request failed",
    }
  }
}

function serializeCustomProvider(id: string, raw: Record<string, unknown>, mcpServers: Record<string, unknown>) {
  const pkg = typeof raw.package === "string" ? raw.package : "@opencode/ai/providers/openai-compatible"
  const protocol: CustomProtocol = PACKAGE_PROTOCOL_MAP[pkg] ?? "openai-chat"
  const settings = (typeof raw.settings === "object" && raw.settings !== null ? raw.settings : {}) as Record<string, unknown>
  const baseURL = typeof settings.baseURL === "string" ? settings.baseURL : ""
  const rawHeaders = (typeof raw.headers === "object" && raw.headers !== null ? raw.headers : {}) as Record<string, string>
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(rawHeaders)) {
    headers[k] = isSecretHeaderKey(k) ? "••••••••" : String(v)
  }
  const modelsMap = (typeof raw.models === "object" && raw.models !== null ? raw.models : {}) as Record<string, unknown>
  const envArr = Array.isArray(raw.env) ? raw.env.filter((x): x is string => typeof x === "string") : [providerEnvName(id)]
  const mcpEntry = id === NARAROUTER_ID ? (mcpServers[NARAROUTER_ID] as { url?: string; enabled?: boolean } | undefined) : undefined
  return {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : id,
    protocol,
    baseURL,
    env: envArr,
    headers,
    headerKeys: Object.keys(rawHeaders),
    modelIds: Object.keys(modelsMap),
    isPreset: id === NARAROUTER_ID,
    mcpEnabled: Boolean(mcpEntry && mcpEntry.enabled !== false),
    mcpUrl: id === NARAROUTER_ID ? NARAROUTER_MCP_URL : undefined,
  }
}

const BUILTIN_TOOLS_CATALOG = [
  { name: "read", description: "Read a file or directory from the workspace or device storage." },
  { name: "write", description: "Create or overwrite a file in the workspace or device storage." },
  { name: "edit", description: "Apply exact find-and-replace edits to an existing file." },
  { name: "shell", description: "Execute a bash command inside the local FREE-CODE shell." },
  { name: "grep", description: "Search file contents using regular expressions or literal text." },
  { name: "glob", description: "Find files matching glob patterns across directories." },
  { name: "subagent", description: "Launch a child agent session for focused parallel tasks." },
  { name: "skill", description: "Activate and load a specialized skill's instructions." },
  { name: "todowrite", description: "Create and update structured task checklists." },
  { name: "websearch", description: "Search the web when a search provider is configured." },
  { name: "artifact", description: "Create or update previewable code/document artifacts." },
]

function isAuthorized(req: http.IncomingMessage, expectedPassword: string): boolean {
  const header = req.headers.authorization
  if (!header || !header.startsWith("Basic ")) return false
  const decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8")
  const colonIdx = decoded.indexOf(":")
  if (colonIdx === -1) return false
  const pass = decoded.slice(colonIdx + 1)
  const a = Buffer.from(pass)
  const b = Buffer.from(expectedPassword)
  return a.length === b.length && timingSafeEqual(a, b)
}

function setCorsHeaders(req: http.IncomingMessage, res: http.ServerResponse, allowedOrigins: string[]) {
  const origin = req.headers.origin
  if (origin && (allowedOrigins.includes(origin) || origin.startsWith("http://127.0.0.1") || origin.startsWith("http://localhost"))) {
    res.setHeader("Access-Control-Allow-Origin", origin)
    res.setHeader("Vary", "Origin")
    res.setHeader("Access-Control-Allow-Credentials", "true")
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, x-opencode-directory, x-opencode-ticket")
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
  }
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim()
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>)
      } catch (e) {
        reject(e)
      }
    })
    req.on("error", reject)
  })
}

function getConfigPath(): string {
  const configRoot = process.env.OPENCODE_CONFIG_DIR || process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  return process.env.OPENCODE_CONFIG_DIR
    ? join(configRoot, "opencode.json")
    : join(configRoot, "opencode", "opencode.json")
}

function readGlobalConfig(): { path: string; data: Record<string, unknown> } {
  const cfgPath = getConfigPath()
  if (!existsSync(cfgPath)) return { path: cfgPath, data: {} }
  try {
    return { path: cfgPath, data: JSON.parse(readFileSync(cfgPath, "utf8")) as Record<string, unknown> }
  } catch {
    return { path: cfgPath, data: {} }
  }
}

function writeGlobalConfig(cfgPath: string, data: Record<string, unknown>) {
  mkdirSync(dirname(cfgPath), { recursive: true })
  writeFileSync(cfgPath, JSON.stringify(data, null, 2) + "\n", "utf8")
}

function triggerUpstreamReload(opts: ExtensionServerOptions): Promise<void> {
  return new Promise((resolve) => {
    const auth = Buffer.from(`opencode:${opts.password}`).toString("base64")
    const req = http.request(
      {
        hostname: opts.hostname,
        port: opts.internalPort,
        path: "/api/location/reload",
        method: "POST",
        headers: { Authorization: `Basic ${auth}` },
        timeout: 5_000,
      },
      (res) => {
        res.resume()
        res.on("end", () => resolve())
      },
    )
    req.on("timeout", () => {
      req.destroy()
      resolve()
    })
    req.on("error", () => resolve())
    req.end()
  })
}

function forwardAsyncPromptReply(
  opts: ExtensionServerOptions,
  sessionID: string,
  text: string,
): Promise<void> {
  return new Promise((resolve) => {
    const payload = Buffer.from(JSON.stringify({ text }), "utf8")
    const auth = Buffer.from(`opencode:${opts.password}`).toString("base64")
    const req = http.request(
      {
        hostname: opts.hostname,
        port: opts.internalPort,
        path: `/api/session/${encodeURIComponent(sessionID)}/prompt`,
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          "Content-Length": String(payload.byteLength),
        },
      },
      (res) => {
        res.resume()
        res.on("end", () => resolve())
      },
    )
    req.on("error", () => resolve())
    req.end(payload)
  })
}

async function openSqlite(dbPath: string) {
  if (!existsSync(dbPath)) {
    throw new Error("Session database not initialized")
  }
  const sqlite = (await import("node:sqlite")) as {
    DatabaseSync: new (path: string) => {
      prepare: (sql: string) => {
        run: (...args: Array<string | number>) => { changes?: number | bigint }
        all?: (...args: Array<string | number>) => Array<Record<string, unknown>>
        get: (...args: Array<string | number>) => Record<string, unknown> | undefined
      }
      exec: (sql: string) => void
      close: () => void
    }
  }
  const db = new sqlite.DatabaseSync(dbPath)
  db.exec("PRAGMA busy_timeout = 3000;")
  return db
}

async function deleteMessageFromSqlite(dbPath: string, sessionId: string, messageId: string): Promise<{ deleted: boolean; changes: number }> {
  const db = await openSqlite(dbPath)
  try {
    const result = db.prepare("DELETE FROM session_message WHERE session_id = ? AND id = ?").run(sessionId, messageId)
    const changes = Number(result?.changes ?? 0)
    return { deleted: changes > 0, changes }
  } finally {
    db.close()
  }
}

async function createSavedPermissionInSqlite(
  dbPath: string,
  input: { action: string; resource: string; projectID?: string },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const db = await openSqlite(dbPath)
  try {
    let projectId = input.projectID?.trim() || ""
    if (!projectId) {
      const globalRow = db.prepare("SELECT id FROM project WHERE id = ? LIMIT 1").get("global")
      if (globalRow?.id) {
        projectId = String(globalRow.id)
      } else {
        const latest = db.prepare("SELECT id FROM project ORDER BY time_updated DESC LIMIT 1").get()
        if (latest?.id) projectId = String(latest.id)
      }
    }
    if (!projectId) {
      return { status: 400, body: { error: "No project found for saved permission rule" } }
    }
    const existing = db
      .prepare("SELECT id FROM permission WHERE project_id = ? AND action = ? AND resource = ? LIMIT 1")
      .get(projectId, input.action, input.resource)
    if (existing?.id) {
      return { status: 409, body: { error: "Rule already exists", id: String(existing.id) } }
    }
    const now = Date.now()
    const id = `perm_${randomBytes(8).toString("hex")}`
    db.prepare(
      "INSERT INTO permission (id, project_id, action, resource, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, projectId, input.action, input.resource, now, now)
    return {
      status: 201,
      body: {
        data: {
          id,
          projectID: projectId,
          action: input.action,
          resource: input.resource,
          time: { created: now, updated: now },
        },
      },
    }
  } finally {
    db.close()
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  })
  res.end(payload)
}

export function findFreePort(hostname: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.unref()
    probe.on("error", reject)
    probe.listen(0, hostname, () => {
      const addr = probe.address()
      const free = addr && typeof addr === "object" ? addr.port : 0
      probe.close(() => (free > 0 ? resolve(free) : reject(new Error("Could not allocate free port"))))
    })
  })
}

export function startExtensionGateway(opts: ExtensionServerOptions): http.Server {
  activeGatewayOpts = opts
  setLibraryIndexEventEmitter(emitCustomSseEvent)
  setDevServerEventEmitter(emitCustomSseEvent)
  ensureDdsCliWrapper()
  initMcpLibraryIndexer()
  initSkillsLibraryIndexer()
  initPluginsLibraryIndexer()
  initAgentsLibraryIndexer()
  initToolsLibraryIndexer()
  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url || "/"
    const urlPath = rawUrl.split("?", 1)[0]
    const method = (req.method || "GET").toUpperCase()

    setCorsHeaders(req, res, opts.allowedOrigins)

    // Track active session ID for freecode-core-mcp calls when upstream MCP omits x-opencode-session
    const trackMatch = method !== "OPTIONS" ? SESSION_TRACK_RE.exec(urlPath) : null
    if (trackMatch && isAuthorized(req, opts.password)) {
      const seg = decodeURIComponent(trackMatch[1])
      if (seg && !NON_SESSION_SEGMENTS.has(seg.toLowerCase())) {
        lastActiveSessionId = seg
      }
    }

    // CORS preflight for extension endpoints
    if (
      method === "OPTIONS" &&
      (urlPath.startsWith("/api/experimental/session/") ||
        urlPath.startsWith("/api/experimental/agent") ||
        urlPath.startsWith("/api/experimental/provider/custom") ||
        urlPath === "/api/experimental/nararouter/setup" ||
        urlPath === "/api/experimental/tools" ||
        urlPath === CORE_MCP_PATH ||
        urlPath === "/api/experimental/core/status" ||
        urlPath.startsWith("/api/experimental/tool-search/") ||
        urlPath.startsWith("/api/experimental/memory") ||
        urlPath === "/api/experimental/file/download" ||
        urlPath.startsWith("/api/experimental/prompt/") ||
        urlPath === "/api/experimental/ui-guide" ||
        urlPath.startsWith("/api/experimental/suggestions/") ||
        urlPath.startsWith("/api/experimental/workspace") ||
        urlPath.startsWith("/api/experimental/storage/") ||
        urlPath.startsWith("/api/experimental/git/") ||
        urlPath.startsWith("/api/experimental/github/") ||
        urlPath === "/api/permission/saved")
    ) {
      res.writeHead(204)
      res.end()
      return
    }

    // 0. Core built-in MCP Streamable HTTP endpoint (freecode-core)
    if (method === "POST" && CORE_MCP_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        await dispatchCoreMcpHttp(req, res, body, {
          sessionID: lastActiveSessionId || undefined,
          dbPath: opts.dbPath,
          cwd: resolveRequestRootDir(req),
          emitEvent: (type, data) => {
            emitCustomSseEvent(type, data)
          },
        })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Invalid JSON-RPC payload" })
      }
      return
    }

    // 0b. Core MCP status & SSE fan-out diagnostics
    if (method === "GET" && CORE_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, {
        data: {
          server: CORE_MCP_SERVER_NAME,
          protocolVersion: CORE_MCP_PROTOCOL_VERSION,
          path: CORE_MCP_PATH,
          tools: listCoreMcpTools(),
          sseClients: activeSseClients.size,
        },
      })
    }

    // 0c. Phase 2 (next7.md): Deferred MCP tool_search REST endpoints
    if (method === "GET" && TOOL_SEARCH_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const { data } = readGlobalConfig()
      return sendJson(res, 200, { data: getDeferredStatus(data) })
    }

    if (method === "POST" && TOOL_SEARCH_DEFER_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const name = String(body.name || "").trim()
        const deferred = Boolean(body.deferred)
        if (!name || name === CORE_MCP_SERVER_NAME) {
          return sendJson(res, 400, { error: "Invalid or protected MCP server name" })
        }
        const { path: cfgPath, data } = readGlobalConfig()
        const mcpBlock =
          data.mcp && typeof data.mcp === "object" ? (data.mcp as Record<string, unknown>) : {}
        const servers =
          mcpBlock.servers && typeof mcpBlock.servers === "object"
            ? (mcpBlock.servers as Record<string, Record<string, unknown>>)
            : {}
        const deferredMap =
          data.x_freecode_deferred_mcp && typeof data.x_freecode_deferred_mcp === "object"
            ? (data.x_freecode_deferred_mcp as Record<string, Record<string, unknown>>)
            : {}

        let indexWarning: string | undefined
        if (deferred) {
          const entry = servers[name]
          if (!entry) return sendJson(res, 404, { error: `MCP server "${name}" not found in active config` })
          deferredMap[name] = entry
          delete servers[name]
          try {
            await refreshServerToolIndex(name, entry)
          } catch (err) {
            indexWarning = (err as Error).message || "Could not index tools yet; tap Re-index when online."
          }
        } else {
          const entry = deferredMap[name]
          if (!entry) return sendJson(res, 404, { error: `Deferred MCP server "${name}" not found` })
          servers[name] = entry
          delete deferredMap[name]
          const idx = readToolIndex()
          delete idx.servers[name]
          writeToolIndex(idx)
        }

        mcpBlock.servers = servers
        data.mcp = mcpBlock
        data.x_freecode_deferred_mcp = deferredMap
        writeGlobalConfig(cfgPath, data)
        await triggerUpstreamReload(opts).catch(() => {})
        const status = getDeferredStatus(data)
        await persistDeferredStats(opts.dbPath, status).catch(() => {})
        emitCustomSseEvent("freecode.tool_search.updated", status as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: { ...status, warning: indexWarning } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to toggle deferred state" })
      }
    }

    if (method === "POST" && TOOL_SEARCH_REFRESH_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const target = typeof body.name === "string" && body.name.trim() ? body.name.trim() : ""
        const { data } = readGlobalConfig()
        const deferredMap =
          data.x_freecode_deferred_mcp && typeof data.x_freecode_deferred_mcp === "object"
            ? (data.x_freecode_deferred_mcp as Record<string, Record<string, unknown>>)
            : {}
        const targets = target ? [target] : Object.keys(deferredMap)
        const errors: Record<string, string> = {}
        for (const name of targets) {
          const cfg = deferredMap[name]
          if (!cfg) {
            errors[name] = "Server not found in deferred list"
            continue
          }
          try {
            await refreshServerToolIndex(name, cfg)
          } catch (err) {
            errors[name] = (err as Error).message || "Index failed"
          }
        }
        const status = getDeferredStatus(data)
        await persistDeferredStats(opts.dbPath, status).catch(() => {})
        emitCustomSseEvent("freecode.tool_search.updated", status as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: { ...status, errors } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Refresh failed" })
      }
    }

    if (method === "POST" && TOOL_SEARCH_QUERY_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const query = String(body.query || "")
        const server = typeof body.server === "string" ? body.server : undefined
        const limit = typeof body.limit === "number" ? body.limit : 12
        const matches = searchDeferredTools({ query, server, limit })
        return sendJson(res, 200, { data: { matches } })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Search failed" })
      }
    }

    if (method === "DELETE" && TOOL_SEARCH_LOADED_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const unloaded = clearLoadedDeferredTools()
      const { data } = readGlobalConfig()
      const status = getDeferredStatus(data)
      await persistDeferredStats(opts.dbPath, status).catch(() => {})
      emitCustomSseEvent("freecode.tool_search.updated", status as unknown as Record<string, unknown>)
      return sendJson(res, 200, { data: { ...status, unloaded } })
    }

    // 0d. Phase 3 (next7.md): Cross-session memory_* REST CRUD + next9.md Zero-Token DB status
    if (method === "GET" && MEMORY_DB_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        return sendJson(res, 200, { data: await getMemoryDbStatus() })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Memory DB status failed" })
      }
    }
    if (method === "PUT" && MEMORY_DB_SETTINGS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const status = await updateMemoryDbSettings({
          promptCharCap: typeof body.promptCharCap === "number" ? body.promptCharCap : undefined,
          bengaliFlagEnabled: typeof body.bengaliFlagEnabled === "boolean" ? body.bengaliFlagEnabled : undefined,
          mcpSyncEnabled: typeof body.mcpSyncEnabled === "boolean" ? body.mcpSyncEnabled : undefined,
        })
        emitCustomSseEvent("freecode.memory.updated", { action: "db_settings", promptCharCap: status.promptCharCap })
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to update memory DB settings" })
      }
    }
    if (MEMORY_EVENTS_RE.test(urlPath) && (method === "GET" || method === "POST")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      if (method === "GET") {
        try {
          const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
          const events = await listRecentMemoryEvents({
            sessionExternalId: reqUrl.searchParams.get("sessionID") || undefined,
            kind: reqUrl.searchParams.get("kind") || undefined,
            limit: Number(reqUrl.searchParams.get("limit") || 50),
          })
          return sendJson(res, 200, { data: events })
        } catch (err) {
          return sendJson(res, 500, { error: (err as Error).message || "Failed to list events" })
        }
      }
      try {
        const body = await readJsonBody(req)
        const logged = await logMemoryEvent({
          sessionExternalId: typeof body.sessionID === "string" ? body.sessionID : lastActiveSessionId || undefined,
          projectPath: typeof body.projectPath === "string" ? body.projectPath : resolveRequestRootDir(req),
          kind: (typeof body.kind === "string" ? body.kind : "output") as "user" | "assistant" | "command" | "output" | "error",
          content: String(body.content ?? ""),
          exitCode: typeof body.exitCode === "number" ? body.exitCode : null,
        })
        emitCustomSseEvent("freecode.memory.updated", {
          action: logged.createdProposals.length > 0 ? "proposal_created" : "event_logged",
          id: logged.id,
          createdProposalCount: logged.createdProposals.length,
        })
        return sendJson(res, 200, { data: logged })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to log event" })
      }
    }
    if (method === "POST" && MEMORY_REMEMBER_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const parsed = typeof body.command === "string" ? parseRememberCommand(body.command) : null
        const result = await rememberMemoryEntry({
          text: parsed ? parsed.text : String(body.text ?? ""),
          scope: parsed?.scope ?? (typeof body.scope === "string" ? body.scope : undefined),
          scopeKey: parsed?.scopeKey ?? (typeof body.scopeKey === "string" ? body.scopeKey : undefined),
          hard: parsed ? parsed.hard : Boolean(body.hard),
          title: typeof body.title === "string" ? body.title : undefined,
          aliases: typeof body.aliases === "string" ? body.aliases : undefined,
          tags: typeof body.tags === "string" ? body.tags : undefined,
          pinned: Boolean(body.pinned),
          sessionExternalId: lastActiveSessionId || undefined,
          projectPath: resolveRequestRootDir(req),
          replaceHardRuleIndex: typeof body.replaceHardRuleIndex === "number" ? body.replaceHardRuleIndex : undefined,
        })
        if (result.ok) {
          emitCustomSseEvent("freecode.memory.updated", {
            action: result.queuedAsProposal ? "proposal_queued" : "remember",
            scope: result.entry?.scope,
          })
        }
        return sendJson(res, result.ok ? 200 : result.overflow ? 409 : 400, result)
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: (err as Error).message || "Remember failed" })
      }
    }
    if (method === "GET" && MEMORY_ENTRIES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
      const entries = await listMemoryEntries({
        scope: reqUrl.searchParams.get("scope") || undefined,
        scopeKey: reqUrl.searchParams.get("scopeKey") || undefined,
        limit: Number(reqUrl.searchParams.get("limit") || 100),
      })
      return sendJson(res, 200, { data: entries })
    }
    const moveEntryMatch = method === "POST" ? MEMORY_ENTRY_MOVE_RE.exec(urlPath) : null
    if (moveEntryMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const out = await moveMemoryEntry(
          Number(moveEntryMatch[1]),
          String(body.scope || "global"),
          String(body.scopeKey || ""),
        )
        if (!out.ok) return sendJson(res, 404, out)
        emitCustomSseEvent("freecode.memory.updated", { action: "move", id: Number(moveEntryMatch[1]) })
        return sendJson(res, 200, { data: out })
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: (err as Error).message || "Move failed" })
      }
    }
    if (method === "GET" && MEMORY_SEARCH_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const rawQ = reqUrl.searchParams.get("q") || ""
        const parsed = parseSearchCommand(rawQ)
        const resSearch = await searchMemoryAndHistory({
          query: parsed.query,
          scope: parsed.scope || reqUrl.searchParams.get("scope") || undefined,
          scopeKey: parsed.scopeKey || reqUrl.searchParams.get("scopeKey") || undefined,
          limit: Number(reqUrl.searchParams.get("limit") || 20),
        })
        return sendJson(res, 200, { data: resSearch })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Search failed" })
      }
    }
    if (method === "POST" && MEMORY_PROMPT_CTX_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const ctx = await buildMemoryPromptContext({
          query: String(body.query ?? ""),
          activeScopes: Array.isArray(body.activeScopes)
            ? (body.activeScopes as Array<{ scope: string; scopeKey?: string }>)
            : undefined,
          projectPath: typeof body.projectPath === "string" ? body.projectPath : resolveRequestRootDir(req),
        })
        return sendJson(res, 200, { data: ctx })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Prompt context build failed" })
      }
    }
    if (method === "POST" && MEMORY_LINKS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const out = await linkMemoryEntries(
          Number(body.fromId),
          Number(body.toId),
          body.kind === "related" ? "related" : "requires",
        )
        return sendJson(res, 200, { data: out })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Link failed" })
      }
    }
    if (method === "POST" && MEMORY_SKILL_SAVE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const out = await saveSkillFromSession({
          name: String(body.name || ""),
          sessionExternalId: typeof body.sessionID === "string" ? body.sessionID : lastActiveSessionId || undefined,
          description: typeof body.description === "string" ? body.description : undefined,
          scope: typeof body.scope === "string" ? body.scope : undefined,
          scopeKey: typeof body.scopeKey === "string" ? body.scopeKey : undefined,
        })
        if (!out.ok) return sendJson(res, 400, out)
        emitCustomSseEvent("freecode.memory.updated", { action: "skill_saved", name: out.name })
        return sendJson(res, 200, { data: out })
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: (err as Error).message || "Skill save failed" })
      }
    }
    if (method === "GET" && MEMORY_PROPOSALS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const statusRaw = reqUrl.searchParams.get("status") || "all"
        const status: "pending" | "approved" | "rejected" | "all" =
          statusRaw === "pending" || statusRaw === "approved" || statusRaw === "rejected" ? statusRaw : "all"
        const limit = Number(reqUrl.searchParams.get("limit") || 50)
        const proposals = await listMemoryProposals({ status, limit })
        return sendJson(res, 200, { data: proposals })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to list proposals" })
      }
    }
    const proposalActionMatch = method === "POST" ? MEMORY_PROPOSAL_ACTION_RE.exec(urlPath) : null
    if (proposalActionMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const propId = Number(proposalActionMatch[1])
        const decision: "approved" | "rejected" =
          proposalActionMatch[2] === "approve" ? "approved" : "rejected"
        const out = await resolveMemoryProposal(propId, decision)
        if (!out.ok) return sendJson(res, 400, out)
        emitCustomSseEvent("freecode.memory.updated", {
          action: decision === "approved" ? "proposal_approved" : "proposal_rejected",
          id: propId,
        })
        return sendJson(res, 200, { data: out })
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: (err as Error).message || "Proposal action failed" })
      }
    }
    if (method === "POST" && MEMORY_CHECK_REPLY_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      return sendJson(res, 200, { data: detectBengaliScript(String(body.text ?? "")) })
    }
    if (method === "GET" && MEMORY_HISTORY_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
      const limit = Number(reqUrl.searchParams.get("limit") || 20)
      return sendJson(res, 200, { data: listMemoryHistory(limit) })
    }
    if (method === "POST" && MEMORY_UNDO_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const out = undoLastMemoryCommit()
      if (!out.ok) return sendJson(res, 400, out)
      emitCustomSseEvent("freecode.memory.updated", { action: "undo", revertedHash: out.revertedHash })
      return sendJson(res, 200, { data: out })
    }
    if (method === "GET" && MEMORY_BACKUP_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        return sendJson(res, 200, { data: await getMemoryBackupStatus() })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Backup status failed" })
      }
    }
    if (method === "POST" && MEMORY_BACKUP_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const out = await exportMemoryBackup(typeof body.destDir === "string" ? body.destDir : undefined)
      if (!out.ok) return sendJson(res, 400, out)
      emitCustomSseEvent("freecode.memory.updated", { action: "backup_created", backupDir: out.backupDir })
      return sendJson(res, 200, { data: out })
    }
    if (method === "POST" && MEMORY_RESTORE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const out = await restoreMemoryBackup(typeof body.backupPath === "string" ? body.backupPath : undefined)
      if (!out.ok) return sendJson(res, 400, out)
      emitCustomSseEvent("freecode.memory.updated", { action: "backup_restored", backupDir: out.backupDir })
      return sendJson(res, 200, { data: out })
    }
    if (MEMORY_LOCAL_REVIEW_SETTINGS_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      if (method === "GET") {
        return sendJson(res, 200, { data: await getLocalReviewSettings() })
      }
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const out = await updateLocalReviewSettings({
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        endpoint: typeof body.endpoint === "string" ? body.endpoint : undefined,
        model: typeof body.model === "string" ? body.model : undefined,
      })
      if (!out.ok) return sendJson(res, 400, out)
      emitCustomSseEvent("freecode.memory.updated", { action: "local_review_settings" })
      return sendJson(res, 200, { data: out.settings })
    }
    if (method === "POST" && MEMORY_LOCAL_REVIEW_RUN_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const out = await reviewSessionWithLocalModel({
        sessionExternalId: typeof body.sessionID === "string" ? body.sessionID : lastActiveSessionId || undefined,
        endpoint: typeof body.endpoint === "string" ? body.endpoint : undefined,
        model: typeof body.model === "string" ? body.model : undefined,
      })
      if (!out.ok) return sendJson(res, 400, out)
      if (out.createdProposals.length > 0) {
        emitCustomSseEvent("freecode.memory.updated", {
          action: "proposal_created",
          createdProposalCount: out.createdProposals.length,
        })
      }
      return sendJson(res, 200, { data: out })
    }
    if (MEMORY_MCP_CONFIG_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      if (method === "GET") return sendJson(res, 200, { data: await getMemoryMcpConfig() })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const updated = await updateMemoryMcpConfig({
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        server: typeof body.server === "string" ? body.server : undefined,
        allowedScopes: Array.isArray(body.allowedScopes)
          ? (body.allowedScopes as string[]) as never
          : undefined,
        isRemote: typeof body.isRemote === "boolean" ? body.isRemote : undefined,
      })
      emitCustomSseEvent("freecode.memory.updated", { action: "mcp_config_updated" })
      return sendJson(res, 200, { data: updated })
    }
    if (RUNTIME_MODE_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const activeRoot = resolveRequestRootDir(req)
      if (method === "GET") {
        return sendJson(res, 200, { data: readRuntimeModeState(activeRoot) })
      }
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const requested = body.mode === "native-fast" ? "native-fast" : "virtual-termux"
        const noSec = typeof body.noSeccomp === "boolean" ? body.noSeccomp : undefined
        const bridgeRes = await syncRuntimeModeWithAndroidBridge(requested, noSec)
        const next = writeRuntimeModeState(
          {
            mode:
              bridgeRes?.mode === "native-fast" || bridgeRes?.mode === "virtual-termux"
                ? bridgeRes.mode
                : requested,
            noSeccomp: typeof bridgeRes?.noSeccomp === "boolean" ? bridgeRes.noSeccomp : noSec,
            probeOk: typeof bridgeRes?.probeOk === "boolean" ? bridgeRes.probeOk : undefined,
            error: typeof bridgeRes?.error === "string" ? bridgeRes.error : undefined,
          },
          activeRoot,
        )
        const liveLauncher = resolveActiveShellLauncher(process.env.PREFIX || "")
        if (liveLauncher.shellBin && liveLauncher.shellBin !== "/bin/sh") {
          process.env.SHELL = liveLauncher.shellBin
        }
        if (liveLauncher.rcFile) {
          process.env.ENV = liveLauncher.rcFile
          process.env.BASH_ENV = liveLauncher.rcFile
        }
        emitCustomSseEvent("freecode.runtime.updated", next as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: next })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to update runtime mode" })
      }
    }
    if (TERMINAL_STYLE_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      if (method === "GET") {
        return sendJson(res, 200, { data: readTerminalStyleState() })
      }
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const next = writeTerminalStyleState({
          promptStyle:
            body.promptStyle === "classic" || body.promptStyle === "powerline"
              ? body.promptStyle
              : undefined,
          nerdFontIcons: typeof body.nerdFontIcons === "boolean" ? body.nerdFontIcons : undefined,
          cleanLs: typeof body.cleanLs === "boolean" ? body.cleanLs : undefined,
        })
        emitCustomSseEvent("freecode.terminal.style.updated", next as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: next })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to update terminal style" })
      }
    }
    if (HAPTICS_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      if (method === "GET") {
        return sendJson(res, 200, { data: readHapticsState() })
      }
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const next = writeHapticsState(body.intensity)
        emitCustomSseEvent("freecode.haptics.updated", next as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: next })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to update haptic preferences" })
      }
    }
    // next19.md Phase 2: Unified GitHub Auth Vault (Device Flow + PAT + gh import + loopback cred helper)
    const emitGithubUpdated = (snap: unknown) => {
      emitCustomSseEvent("freecode.github.updated", {
        scope: "auth",
        auth: snap,
      })
    }
    if (method === "GET" && GITHUB_AUTH_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, { data: getPublicGithubAuthStatus() })
    }
    if (method === "PUT" && GITHUB_AUTH_CLIENT_ID_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const next = setOauthClientId(typeof body.clientId === "string" ? body.clientId : "")
        emitGithubUpdated(next)
        return sendJson(res, 200, { data: next })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to save Client ID" })
      }
    }
    if (method === "POST" && GITHUB_AUTH_DEVICE_START_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const clientId = typeof body.clientId === "string" ? body.clientId : undefined
        const started = await startDeviceFlow(clientId)
        return sendJson(res, 200, { data: started })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to start device flow" })
      }
    }
    if (method === "GET" && GITHUB_AUTH_DEVICE_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
      const flowId = reqUrl.searchParams.get("flowId") || ""
      const polled = await pollDeviceFlow(flowId, emitGithubUpdated)
      return sendJson(res, 200, { data: polled })
    }
    if (method === "POST" && GITHUB_AUTH_DEVICE_CANCEL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const flowId = typeof body.flowId === "string" ? body.flowId : ""
      return sendJson(res, 200, { data: { ok: cancelDeviceFlow(flowId) } })
    }
    if (method === "POST" && GITHUB_AUTH_PAT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const tok = typeof body.token === "string" ? body.token : ""
        const snap = await loginWithPat(tok, emitGithubUpdated)
        return sendJson(res, 200, { data: snap })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Invalid GitHub token" })
      }
    }
    if (method === "POST" && GITHUB_AUTH_IMPORT_GH_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const snap = await importFromGhCli(emitGithubUpdated)
        return sendJson(res, 200, { data: snap })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "No terminal gh login found" })
      }
    }
    if (method === "POST" && GITHUB_AUTH_SWITCH_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const accountId = typeof body.accountId === "string" ? body.accountId : ""
        const snap = switchGithubAccount(accountId, emitGithubUpdated)
        return sendJson(res, 200, { data: snap })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to switch GitHub account" })
      }
    }
    if (method === "POST" && GITHUB_AUTH_LOGOUT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const clearGh = body.clearGhCli === true
      const snap = await logoutGithubAccount(clearGh, emitGithubUpdated)
      return sendJson(res, 200, { data: snap })
    }
    if (method === "GET" && GITHUB_AUTH_CRED_RE.test(urlPath)) {
      // Loopback-only endpoint used exclusively by $PREFIX/bin/freecode-git-cred
      const remoteAddr = req.socket.remoteAddress || ""
      const isLoopback = remoteAddr === "127.0.0.1" || remoteAddr === "::1" || remoteAddr === "::ffff:127.0.0.1"
      if (!isLoopback || !isAuthorized(req, opts.password)) {
        return sendJson(res, 403, { error: "Forbidden" })
      }
      const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
      const host = reqUrl.searchParams.get("host") || "github.com"
      const cred = getActiveCredentialForGit(host)
      if (!cred) return sendJson(res, 404, { error: "No GitHub credential" })
      return sendJson(res, 200, { data: cred })
    }

    // next19.md Phase 4: Remote GitHub REST API (ETag 304, Repos, PRs, Issues, Actions CI, Releases)
    const emitRemoteUpdated = (scope: string, extra: Record<string, unknown> = {}) => {
      emitCustomSseEvent("freecode.github.updated", { scope, ...extra })
    }
    const readRepoParam = async (reqUrl: URL, body?: Record<string, unknown>) => {
      const explicit =
        (typeof body?.repo === "string" ? body.repo : "") ||
        reqUrl.searchParams.get("repo") ||
        ""
      return resolveOwnerRepo(resolveRequestRootDir(req), explicit)
    }

    if (method === "GET" && GITHUB_REPOS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const q = reqUrl.searchParams.get("q") || ""
        const resRepos = await listMyRepos({ query: q, onAuthChanged: emitGithubUpdated })
        return sendJson(res, 200, { data: resRepos.data, meta: { fromCache: resRepos.fromCache, rateLimit: resRepos.rateLimit } })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to list repositories" })
      }
    }
    if (method === "POST" && GITHUB_REPOS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const created = await createGithubRepo(
          {
            name: typeof body.name === "string" ? body.name : "",
            description: typeof body.description === "string" ? body.description : "",
            private: body.private === true,
            autoInit: body.autoInit !== false,
          },
          emitGithubUpdated,
        )
        emitRemoteUpdated("repos", { repo: created.fullName })
        return sendJson(res, 201, { data: created })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to create repository" })
      }
    }
    if (method === "POST" && GITHUB_REPOS_CLONE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const url = typeof body.url === "string" ? body.url.trim() : ""
        const destDir = typeof body.destDir === "string" && body.destDir.trim()
          ? body.destDir.trim()
          : process.env.FREECODE_STORAGE_ROOT || join(process.env.HOME || homedir(), "workspace")
        const job = await startGitCloneJob({
          url,
          destDir,
          folderName: typeof body.folderName === "string" ? body.folderName : undefined,
          emitEvent: emitCustomSseEvent,
        })
        if (!job.ok) return sendJson(res, 400, { error: job.error || "Clone failed", data: job })
        emitRemoteUpdated("repos", { cloned: job.repoName })
        return sendJson(res, 202, { data: job })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Clone failed" })
      }
    }
    if (method === "GET" && GITHUB_PRS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const stateParam = reqUrl.searchParams.get("state")
        const state = stateParam === "closed" || stateParam === "all" ? stateParam : "open"
        const resPrs = await listPullRequests(repo, state, emitGithubUpdated)
        return sendJson(res, 200, { data: resPrs.data, meta: { repo, fromCache: resPrs.fromCache, rateLimit: resPrs.rateLimit } })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to list pull requests" })
      }
    }
    if (method === "POST" && GITHUB_PRS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const pr = await createPullRequest(
          repo,
          {
            title: typeof body.title === "string" ? body.title : "",
            body: typeof body.body === "string" ? body.body : "",
            head: typeof body.head === "string" ? body.head : "",
            base: typeof body.base === "string" ? body.base : "main",
            draft: body.draft === true,
          },
          emitGithubUpdated,
        )
        emitRemoteUpdated("prs", { repo, prNumber: pr.number })
        return sendJson(res, 201, { data: pr })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to create pull request" })
      }
    }
    const prFilesMatch = method === "GET" ? GITHUB_PR_FILES_RE.exec(urlPath) : null
    if (prFilesMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const files = await getPullRequestFiles(repo, Number(prFilesMatch[1]), emitGithubUpdated)
        return sendJson(res, 200, { data: files })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to load PR files" })
      }
    }
    const prCommentMatch = method === "POST" ? GITHUB_PR_COMMENT_RE.exec(urlPath) : null
    if (prCommentMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const comment = await commentOnIssueOrPr(repo, Number(prCommentMatch[1]), typeof body.body === "string" ? body.body : "", emitGithubUpdated)
        emitRemoteUpdated("prs", { repo, prNumber: Number(prCommentMatch[1]) })
        return sendJson(res, 201, { data: comment })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to post PR comment" })
      }
    }
    const prMergeMatch = method === "POST" ? GITHUB_PR_MERGE_RE.exec(urlPath) : null
    if (prMergeMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const methodName = body.method === "merge" || body.method === "rebase" ? body.method : "squash"
        const merged = await mergePullRequest(
          repo,
          Number(prMergeMatch[1]),
          methodName,
          typeof body.commitTitle === "string" ? body.commitTitle : undefined,
          emitGithubUpdated,
        )
        emitRemoteUpdated("prs", { repo, prNumber: Number(prMergeMatch[1]), merged: merged.merged })
        return sendJson(res, 200, { data: merged })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to merge PR" })
      }
    }
    const prCloseMatch = method === "POST" ? GITHUB_PR_CLOSE_RE.exec(urlPath) : null
    if (prCloseMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const closed = await closePullRequest(repo, Number(prCloseMatch[1]), emitGithubUpdated)
        emitRemoteUpdated("prs", { repo, prNumber: closed.number })
        return sendJson(res, 200, { data: closed })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to close PR" })
      }
    }
    const prIdMatch = method === "GET" ? GITHUB_PR_ID_RE.exec(urlPath) : null
    if (prIdMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const pr = await getPullRequest(repo, Number(prIdMatch[1]), emitGithubUpdated)
        return sendJson(res, 200, { data: pr })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to load PR" })
      }
    }
    if (method === "GET" && GITHUB_ISSUES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const stateParam = reqUrl.searchParams.get("state")
        const state = stateParam === "closed" || stateParam === "all" ? stateParam : "open"
        const resIssues = await listIssues(repo, state, emitGithubUpdated)
        return sendJson(res, 200, { data: resIssues.data, meta: { repo, fromCache: resIssues.fromCache, rateLimit: resIssues.rateLimit } })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to list issues" })
      }
    }
    if (method === "POST" && GITHUB_ISSUES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const issue = await createIssue(
          repo,
          {
            title: typeof body.title === "string" ? body.title : "",
            body: typeof body.body === "string" ? body.body : "",
            labels: Array.isArray(body.labels) ? body.labels.map(String) : undefined,
          },
          emitGithubUpdated,
        )
        emitRemoteUpdated("issues", { repo, issueNumber: issue.number })
        return sendJson(res, 201, { data: issue })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to create issue" })
      }
    }
    const issueCommentMatch = method === "POST" ? GITHUB_ISSUE_COMMENT_RE.exec(urlPath) : null
    if (issueCommentMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const comment = await commentOnIssueOrPr(repo, Number(issueCommentMatch[1]), typeof body.body === "string" ? body.body : "", emitGithubUpdated)
        emitRemoteUpdated("issues", { repo, issueNumber: Number(issueCommentMatch[1]) })
        return sendJson(res, 201, { data: comment })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to comment on issue" })
      }
    }
    const issueIdMatch = (method === "GET" || method === "PATCH") ? GITHUB_ISSUE_ID_RE.exec(urlPath) : null
    if (issueIdMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        if (method === "GET") {
          const repo = await readRepoParam(reqUrl)
          const issue = await getIssue(repo, Number(issueIdMatch[1]), emitGithubUpdated)
          return sendJson(res, 200, { data: issue })
        }
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const updated = await updateIssue(
          repo,
          Number(issueIdMatch[1]),
          {
            state: body.state === "open" || body.state === "closed" ? body.state : undefined,
            labels: Array.isArray(body.labels) ? body.labels.map(String) : undefined,
            title: typeof body.title === "string" ? body.title : undefined,
          },
          emitGithubUpdated,
        )
        emitRemoteUpdated("issues", { repo, issueNumber: updated.number })
        return sendJson(res, 200, { data: updated })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Issue operation failed" })
      }
    }
    if (method === "GET" && GITHUB_CI_RUNS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const runs = await listCiRuns(repo, Number(reqUrl.searchParams.get("perPage") || 20), emitGithubUpdated)
        return sendJson(res, 200, { data: runs.data, meta: { repo, fromCache: runs.fromCache, rateLimit: runs.rateLimit ?? getGithubRateLimit() } })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to list CI runs" })
      }
    }
    const ciJobsMatch = method === "GET" ? GITHUB_CI_RUN_JOBS_RE.exec(urlPath) : null
    if (ciJobsMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const jobs = await listCiRunJobs(repo, Number(ciJobsMatch[1]), emitGithubUpdated)
        return sendJson(res, 200, { data: jobs })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to list CI jobs" })
      }
    }
    const ciLogsMatch = method === "GET" ? GITHUB_CI_JOB_LOGS_RE.exec(urlPath) : null
    if (ciLogsMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const logs = await getCiJobLogs(repo, Number(ciLogsMatch[1]), emitGithubUpdated)
        return sendJson(res, 200, { data: logs })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to load job logs" })
      }
    }
    const ciRerunMatch = method === "POST" ? GITHUB_CI_RUN_RERUN_RE.exec(urlPath) : null
    if (ciRerunMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const out = await rerunCiRun(repo, Number(ciRerunMatch[1]), emitGithubUpdated)
        emitRemoteUpdated("ci", { repo, runId: Number(ciRerunMatch[1]) })
        return sendJson(res, 200, { data: out })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to rerun workflow" })
      }
    }
    const ciCancelMatch = method === "POST" ? GITHUB_CI_RUN_CANCEL_RE.exec(urlPath) : null
    if (ciCancelMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const out = await cancelCiRun(repo, Number(ciCancelMatch[1]), emitGithubUpdated)
        emitRemoteUpdated("ci", { repo, runId: Number(ciCancelMatch[1]) })
        return sendJson(res, 200, { data: out })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to cancel workflow" })
      }
    }
    const ciDispatchMatch = method === "POST" ? GITHUB_CI_DISPATCH_RE.exec(urlPath) : null
    if (ciDispatchMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const out = await dispatchCiWorkflow(
          repo,
          decodeURIComponent(ciDispatchMatch[1]),
          typeof body.ref === "string" ? body.ref : "main",
          typeof body.inputs === "object" && body.inputs !== null ? (body.inputs as Record<string, unknown>) : {},
          emitGithubUpdated,
        )
        emitRemoteUpdated("ci", { repo })
        return sendJson(res, 200, { data: out })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to dispatch workflow" })
      }
    }
    if (method === "GET" && GITHUB_RELEASES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const repo = await readRepoParam(reqUrl)
        const resRel = await listReleases(repo, emitGithubUpdated)
        return sendJson(res, 200, { data: resRel.data, meta: { repo, fromCache: resRel.fromCache, rateLimit: resRel.rateLimit } })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to list releases" })
      }
    }
    if (method === "POST" && GITHUB_RELEASES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const repo = await readRepoParam(reqUrl, body)
        const created = await createRelease(
          repo,
          resolveRequestRootDir(req),
          {
            tagName: typeof body.tagName === "string" ? body.tagName : "",
            name: typeof body.name === "string" ? body.name : undefined,
            body: typeof body.body === "string" ? body.body : undefined,
            draft: body.draft === true,
            prerelease: body.prerelease === true,
            prevTag: typeof body.prevTag === "string" ? body.prevTag : undefined,
          },
          emitGithubUpdated,
        )
        emitRemoteUpdated("releases", { repo, tagName: created.tagName })
        return sendJson(res, 201, { data: created })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to create release" })
      }
    }
    if (method === "POST" && MCP_REPAIR_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const targetName = typeof body.name === "string" && body.name.trim() ? body.name.trim() : undefined
        const { path: cfgPath, data } = readGlobalConfig()
        const nextData: Record<string, unknown> = { ...data }
        const mcpObj = typeof nextData.mcp === "object" && nextData.mcp !== null
          ? { ...(nextData.mcp as Record<string, unknown>) }
          : {}
        const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null
          ? { ...(mcpObj.servers as Record<string, unknown>) }
          : {}
        const prefix = process.env.PREFIX || ""
        const home = process.env.HOME || homedir()
        const activeRoot = resolveRequestRootDir(req)
        const repaired: Array<{ name: string; command: unknown; resolvedFrom?: string }> = []
        const skipped: string[] = []
        const failed: Array<{ name: string; error: string }> = []
        let dirty = false

        const processContainer = async (container: Record<string, unknown>, isServersMap: boolean) => {
          for (const [name, entry] of Object.entries(container)) {
            if (!isServersMap && name === "servers") continue
            if (targetName && name !== targetName) continue
            if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue
            const cfg = entry as Record<string, unknown>
            if (cfg.type === "remote" || !parseNpxCommand(cfg.command)) {
              skipped.push(name)
              continue
            }
            const norm = await normalizeMcpServerConfig(cfg, {
              prefix,
              home,
              activeRoot,
              allowInstall: true,
            })
            if (norm.error) {
              failed.push({ name, error: norm.error })
            } else if (norm.changed) {
              container[name] = applyMcpSecretsToConfig(name, norm.config)
              dirty = true
              repaired.push({ name, command: norm.config.command, resolvedFrom: norm.resolvedFrom })
            } else {
              skipped.push(name)
            }
          }
        }

        await processContainer(servers, true)
        await processContainer(mcpObj, false)
        if (dirty) {
          if (Object.keys(servers).length > 0) mcpObj.servers = servers
          nextData.mcp = mcpObj
          writeGlobalConfig(cfgPath, nextData)
          await triggerUpstreamReload(opts)
          emitCustomSseEvent("freecode.mcp.updated", {
            action: "repaired",
            repaired: repaired.map((r) => r.name),
          })
        }
        return sendJson(res, 200, { ok: true, repaired, skipped, failed })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "MCP repair failed" })
      }
    }
    if (urlPath === "/api/experimental/mcp/secrets" && method === "GET") {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, { data: { servers: listMcpSecretsSummary() } })
    }
    const mcpSecretsMatch = urlPath.match(MCP_SECRETS_RE)
    if (mcpSecretsMatch && (method === "GET" || method === "PUT" || method === "DELETE")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const serverName = decodeURIComponent(mcpSecretsMatch[1] || "").trim()
      if (!serverName) return sendJson(res, 400, { error: "Server name required" })
      if (method === "GET") {
        return sendJson(res, 200, { data: listMaskedMcpSecrets(serverName) })
      }
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const masked =
          method === "PUT"
            ? setMcpServerSecrets(serverName, {
                env:
                  typeof body.env === "object" && body.env !== null
                    ? (body.env as Record<string, string | null | undefined>)
                    : undefined,
                headers:
                  typeof body.headers === "object" && body.headers !== null
                    ? (body.headers as Record<string, string | null | undefined>)
                    : undefined,
              })
            : deleteMcpServerSecrets(serverName, {
                env: Array.isArray(body.env) ? body.env.filter((x): x is string => typeof x === "string") : undefined,
                headers: Array.isArray(body.headers)
                  ? body.headers.filter((x): x is string => typeof x === "string")
                  : undefined,
              })

        // Re-apply or strip matching keys inside global config so upstream server picks up changes
        const { path: cfgPath, data } = readGlobalConfig()
        const nextData: Record<string, unknown> = { ...data }
        const mcpObj = typeof nextData.mcp === "object" && nextData.mcp !== null
          ? { ...(nextData.mcp as Record<string, unknown>) }
          : {}
        const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null
          ? { ...(mcpObj.servers as Record<string, unknown>) }
          : {}
        const updateTarget = (container: Record<string, unknown>) => {
          const raw = container[serverName]
          if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false
          let cfg = { ...(raw as Record<string, unknown>) }
          if (method === "DELETE") {
            const delEnv = Array.isArray(body.env) ? body.env.filter((x): x is string => typeof x === "string") : []
            const delHdr = Array.isArray(body.headers) ? body.headers.filter((x): x is string => typeof x === "string") : []
            const deleteAll = delEnv.length === 0 && delHdr.length === 0
            for (const field of ["environment", "env"] as const) {
              if (typeof cfg[field] === "object" && cfg[field] !== null) {
                const copy = { ...(cfg[field] as Record<string, unknown>) }
                if (deleteAll) {
                  delete cfg[field]
                } else {
                  for (const k of delEnv) delete copy[k]
                  cfg[field] = copy
                }
              }
            }
            if (typeof cfg.headers === "object" && cfg.headers !== null) {
              const copy = { ...(cfg.headers as Record<string, unknown>) }
              if (deleteAll) {
                delete cfg.headers
              } else {
                for (const k of delHdr) delete copy[k]
                cfg.headers = copy
              }
            }
          }
          cfg = applyMcpSecretsToConfig(serverName, cfg)
          container[serverName] = cfg
          return true
        }
        const changedServers = updateTarget(servers)
        const changedFlat = updateTarget(mcpObj)
        if (changedServers || changedFlat) {
          if (changedServers) mcpObj.servers = servers
          nextData.mcp = mcpObj
          writeGlobalConfig(cfgPath, nextData)
          await triggerUpstreamReload(opts)
        }
        emitCustomSseEvent("freecode.mcp.updated", { action: "secrets_updated", name: serverName })
        return sendJson(res, 200, { ok: true, data: masked })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to update MCP secrets" })
      }
    }
    const mcpAuthStartMatch = urlPath.match(MCP_AUTH_START_RE)
    if (mcpAuthStartMatch && method === "POST") {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const serverName = decodeURIComponent(mcpAuthStartMatch[1] || "").trim()
      if (!serverName) return sendJson(res, 400, { error: "Server name required" })
      try {
        const upRes = await new Promise<{ status: number; body: Record<string, unknown> }>((resolveRes, rejectRes) => {
          const authReq = http.request(
            {
              hostname: opts.hostname,
              port: opts.internalPort,
              path: `/api/integration/${encodeURIComponent(serverName)}/connect/oauth`,
              method: "POST",
              headers: {
                authorization: req.headers.authorization || "",
                "content-type": "application/json",
                "content-length": "2",
              },
            },
            (resIn) => {
              const chunks: Buffer[] = []
              resIn.on("data", (c) => chunks.push(Buffer.from(c)))
              resIn.on("end", () => {
                let parsed: Record<string, unknown> = {}
                try {
                  parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>
                } catch {
                  // non-JSON upstream body
                }
                resolveRes({ status: resIn.statusCode || 502, body: parsed })
              })
            },
          )
          authReq.on("error", rejectRes)
          authReq.end("{}")
        })
        const dataObj =
          typeof upRes.body.data === "object" && upRes.body.data !== null
            ? (upRes.body.data as Record<string, unknown>)
            : upRes.body
        const url =
          (typeof dataObj.url === "string" && dataObj.url) ||
          (typeof dataObj.authUrl === "string" && dataObj.authUrl) ||
          (typeof dataObj.authorizationUrl === "string" && dataObj.authorizationUrl) ||
          undefined
        const attemptId =
          (typeof dataObj.attemptId === "string" && dataObj.attemptId) ||
          (typeof dataObj.id === "string" && dataObj.id) ||
          undefined
        return sendJson(res, upRes.status >= 200 && upRes.status < 300 ? 200 : upRes.status, {
          ok: upRes.status >= 200 && upRes.status < 300,
          server: serverName,
          url,
          attemptId,
          status: typeof dataObj.status === "string" ? dataObj.status : url ? "pending" : "unknown",
        })
      } catch (err) {
        return sendJson(res, 502, { error: (err as Error).message || "OAuth start failed" })
      }
    }
    if (method === "GET" && MEMORY_MCP_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
      const serverParam = reqUrl.searchParams.get("server") || undefined
      const probe = await probeMemoryMcpServer(serverParam, {
        resolver: resolveMcpServerConfig,
        invokeRpc: invokeMcpServerRpc,
      })
      return sendJson(res, 200, { data: probe })
    }
    if (method === "GET" && MEMORY_MCP_OUTBOX_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, { data: await listMcpOutbox() })
    }
    if (method === "POST" && MEMORY_MCP_FLUSH_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const requestedServer = typeof body.server === "string" ? body.server.trim() : undefined
      const mcpCfg = await getMemoryMcpConfig()
      const targetServer = requestedServer || mcpCfg.server || ""
      const resolved = resolveMcpServerConfig(targetServer)
      let probeStatus: "connected" | "missing" | "offline" | "unsupported" = "missing"
      let saveTool: string | null = null
      let sender: ((p: { server: string; entry: never; sanitizedContent: string }) => Promise<boolean>) | undefined
      if (resolved.found && resolved.cfg) {
        try {
          const adapter = await detectMemoryMcpAdapter(resolved.cfg, invokeMcpServerRpc)
          if (adapter.saveTool) {
            probeStatus = "connected"
            saveTool = adapter.saveTool
            const activeCfg = resolved.cfg
            const activeTool = adapter.saveTool
            sender = async ({ entry, sanitizedContent }) => {
              const rpc = await invokeMcpServerRpc(activeCfg, "tools/call", {
                name: activeTool,
                arguments: buildMemoryMcpSaveArgs(activeTool, entry, sanitizedContent),
              })
              return !rpc.error
            }
          } else {
            probeStatus = "unsupported"
          }
        } catch {
          probeStatus = "offline"
        }
      }
      const out = await flushMcpOutbox({
        server: targetServer || undefined,
        forceRemoteRedact: resolved.isRemote,
        serverStatus: probeStatus,
        sender: sender as never,
      })
      emitCustomSseEvent("freecode.memory.updated", {
        action: "mcp_outbox_flushed",
        saveTool,
        ...out,
      })
      return sendJson(res, 200, { data: out })
    }
    if (method === "GET" && MEMORY_HARD_RULES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, { data: { rules: getHardRules() } })
    }
    if (method === "GET" && MEMORY_LIST_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, { data: listMemoryFiles() })
    }
    const memAppendMatch = method === "POST" ? MEMORY_APPEND_RE.exec(urlPath) : null
    if (memAppendMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const resMem = appendMemoryFile(decodeURIComponent(memAppendMatch[1]), String(body.content ?? ""))
        emitCustomSseEvent("freecode.memory.updated", { action: "append", ...resMem })
        return sendJson(res, 200, { data: resMem })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message })
      }
    }
    const memItemMatch = MEMORY_ITEM_RE.exec(urlPath)
    if (memItemMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const targetName = decodeURIComponent(memItemMatch[1])
      try {
        if (method === "GET") {
          return sendJson(res, 200, { data: readMemoryFile(targetName) })
        }
        if (method === "PUT") {
          const body = await readJsonBody(req)
          const resMem = writeMemoryFile(targetName, String(body.content ?? ""))
          emitCustomSseEvent("freecode.memory.updated", { action: "write", ...resMem })
          return sendJson(res, 200, { data: resMem })
        }
        if (method === "PATCH") {
          const body = await readJsonBody(req)
          const resMem = strReplaceMemoryFile(
            targetName,
            String(body.old_str || ""),
            String(body.new_str ?? ""),
            Boolean(body.replace_all),
          )
          emitCustomSseEvent("freecode.memory.updated", { action: "replace", ...resMem })
          return sendJson(res, 200, { data: resMem })
        }
        if (method === "DELETE") {
          const resMem = deleteMemoryFile(targetName)
          emitCustomSseEvent("freecode.memory.updated", { action: "delete", ...resMem })
          return sendJson(res, 200, { data: resMem })
        }
      } catch (err) {
        const msg = (err as Error).message || "Memory error"
        return sendJson(res, msg.includes("not found") ? 404 : 400, { error: msg })
      }
    }

    // 0e. Phase 4 (next7.md): present_files REST API + safe attachment download
    const presentedListMatch = method === "GET" ? PRESENTED_LIST_RE.exec(urlPath) : null
    if (presentedListMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const sessionID = decodeURIComponent(presentedListMatch[1])
      if (!existsSync(opts.dbPath)) return sendJson(res, 200, { data: [] })
      const db = await openSqlite(opts.dbPath)
      try {
        const stmt = db.prepare(
          `SELECT id, session_id, path, title, description, mime, size_bytes, created_at
           FROM freecode_presented_files WHERE session_id = ? ORDER BY created_at DESC`,
        )
        const rows = stmt.all ? stmt.all(sessionID) : []
        return sendJson(res, 200, { data: rows.map(mapPresentedRow) })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to list presented files" })
      } finally {
        db.close()
      }
    }

    const presentedDelMatch = method === "DELETE" ? PRESENTED_ITEM_RE.exec(urlPath) : null
    if (presentedDelMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const sessionID = decodeURIComponent(presentedDelMatch[1])
      const fileId = decodeURIComponent(presentedDelMatch[2])
      if (!existsSync(opts.dbPath)) return sendJson(res, 404, { error: "Not found" })
      const db = await openSqlite(opts.dbPath)
      try {
        const result = db
          .prepare("DELETE FROM freecode_presented_files WHERE session_id = ? AND id = ?")
          .run(sessionID, fileId)
        const deleted = Number(result?.changes ?? 0) > 0
        if (!deleted) return sendJson(res, 404, { error: "Presented file not found" })
        emitCustomSseEvent("freecode.files.presented", { sessionID, removedId: fileId })
        return sendJson(res, 200, { data: { deleted: true, sessionID, id: fileId } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to remove presented file" })
      } finally {
        db.close()
      }
    }

    if (method === "GET" && FILE_DOWNLOAD_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const targetPath = reqUrl.searchParams.get("path") || ""
        const safe = assertSafePresentableFile(targetPath, resolveRequestRootDir(req))
        const safeHeaderName = safe.name.replace(/["\r\n]/g, "_")
        res.writeHead(200, {
          "Content-Type": safe.mime,
          "Content-Length": String(safe.sizeBytes),
          "Content-Disposition": `attachment; filename="${safeHeaderName}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        })
        const stream = createReadStream(safe.path)
        stream.on("error", () => {
          if (!res.headersSent) sendJson(res, 500, { error: "Failed to read file" })
          else res.end()
        })
        stream.pipe(res)
        return
      } catch (err) {
        const msg = (err as Error).message || "Download denied"
        const code = msg.includes("Access denied") ? 403 : msg.includes("not found") ? 404 : 400
        return sendJson(res, code, { error: msg })
      }
    }

    // 0f. Phase 5 (next7.md): ask_user_input REST API + async auto-resume
    const sessionPromptsMatch = method === "GET" ? SESSION_PROMPTS_RE.exec(urlPath) : null
    if (sessionPromptsMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const sessionID = decodeURIComponent(sessionPromptsMatch[1])
        const list = await listPromptsForSession(openSqlite, opts.dbPath, sessionID)
        return sendJson(res, 200, { data: list })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to list prompts" })
      }
    }

    const promptAnswerMatch = method === "POST" ? PROMPT_ANSWER_RE.exec(urlPath) : null
    if (promptAnswerMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const id = decodeURIComponent(promptAnswerMatch[1])
        const body = await readJsonBody(req)
        const outcome = await answerPromptById({
          openDb: openSqlite,
          dbPath: opts.dbPath,
          id,
          answers: body.answers,
          emitEvent: (type, data) => {
            emitCustomSseEvent(type, data)
          },
          onAsyncResume: async (record, text) => {
            await forwardAsyncPromptReply(opts, record.sessionID, text)
          },
        })
        if (!outcome.ok) return sendJson(res, outcome.status, { error: outcome.error })
        return sendJson(res, 200, { data: outcome.data })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Invalid prompt answer" })
      }
    }

    const promptDismissMatch = method === "POST" ? PROMPT_DISMISS_RE.exec(urlPath) : null
    if (promptDismissMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const id = decodeURIComponent(promptDismissMatch[1])
        const outcome = await dismissPromptById({
          openDb: openSqlite,
          dbPath: opts.dbPath,
          id,
          emitEvent: (type, data) => {
            emitCustomSseEvent(type, data)
          },
        })
        if (!outcome.ok) return sendJson(res, outcome.status, { error: outcome.error })
        return sendJson(res, 200, { data: outcome.data })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to dismiss prompt" })
      }
    }

    // 0g. Phase 6 (next7.md): On-demand ui_guide & AI marketplace suggestion cards
    if (method === "GET" && UI_GUIDE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
      const topic = reqUrl.searchParams.get("topic") || "all"
      return sendJson(res, 200, { data: getUiGuideContent(topic) })
    }

    const sugListMatch = method === "GET" ? SESSION_SUGGESTIONS_RE.exec(urlPath) : null
    if (sugListMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const sessionID = decodeURIComponent(sugListMatch[1])
        const list = await listSuggestionsForSession(openSqlite, opts.dbPath, sessionID)
        return sendJson(res, 200, { data: list })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to list suggestions" })
      }
    }

    const sugDelMatch = method === "DELETE" ? SUGGESTION_ITEM_RE.exec(urlPath) : null
    if (sugDelMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const id = decodeURIComponent(sugDelMatch[1])
        const outcome = await deleteSuggestionById({
          openDb: openSqlite,
          dbPath: opts.dbPath,
          id,
          emitEvent: (type, data) => {
            emitCustomSseEvent(type, data)
          },
        })
        if (!outcome.ok) return sendJson(res, outcome.status, { error: "Suggestion not found" })
        return sendJson(res, 200, { data: { deleted: true, id, sessionID: outcome.sessionID } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to delete suggestion" })
      }
    }

    // 0h. Phase 2 (next8.md): Root Workspace Registry, Directory Browser, Git Clone & Storage Sync
    if (method === "GET" && WORKSPACE_ROOT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, { data: getWorkspaceState() })
    }
    if (method === "POST" && WORKSPACE_OPEN_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const state = openOrCreateWorkspace({
          name: typeof body.name === "string" ? body.name : undefined,
          path: String(body.path || ""),
          createIfMissing: body.createIfMissing !== false,
        })
        emitCustomSseEvent("freecode.workspace.updated", state as unknown as Record<string, unknown>)
        await triggerUpstreamReload(opts).catch(() => {})
        return sendJson(res, 200, { data: state })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to open workspace" })
      }
    }
    if (method === "POST" && WORKSPACE_SELECT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const state = selectActiveWorkspace({
          id: typeof body.id === "string" ? body.id : undefined,
          path: typeof body.path === "string" ? body.path : undefined,
        })
        emitCustomSseEvent("freecode.workspace.updated", state as unknown as Record<string, unknown>)
        await triggerUpstreamReload(opts).catch(() => {})
        return sendJson(res, 200, { data: state })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to select workspace" })
      }
    }
    if (method === "POST" && WORKSPACE_BROWSE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        return sendJson(res, 200, { data: browseDirectories(typeof body.path === "string" ? body.path : undefined) })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Directory not accessible" })
      }
    }
    if (method === "POST" && WORKSPACE_CLONE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const result = await startGitCloneJob({
          url: String(body.url || ""),
          destDir: String(body.destDir || getActiveRootDir()),
          folderName: typeof body.folderName === "string" ? body.folderName : undefined,
          emitEvent: (type, data) => {
            emitCustomSseEvent(type, data)
          },
        })
        if (!result.ok) {
          return sendJson(res, result.installHint ? 412 : 400, result)
        }
        await triggerUpstreamReload(opts).catch(() => {})
        return sendJson(res, 200, { data: result })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Git clone failed" })
      }
    }
    if (method === "POST" && WORKSPACE_WELCOME_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const state = markWelcomeDismissed(body.firstRunCompleted !== false)
        emitCustomSseEvent("freecode.workspace.updated", state as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: state })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to update welcome state" })
      }
    }
    const wsItemMatch = (method === "PATCH" || method === "DELETE") ? WORKSPACE_ITEM_RE.exec(urlPath) : null
    if (wsItemMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const wsId = decodeURIComponent(wsItemMatch[1])
      try {
        const state =
          method === "DELETE"
            ? removeWorkspaceEntry(wsId)
            : updateWorkspaceEntry(wsId, await readJsonBody(req))
        emitCustomSseEvent("freecode.workspace.updated", state as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: state })
      } catch (err) {
        const msg = (err as Error).message || "Workspace update failed"
        return sendJson(res, msg.includes("not found") ? 404 : 400, { error: msg })
      }
    }
    if (STORAGE_STATUS_RE.test(urlPath) && (method === "GET" || method === "POST")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      if (method === "GET") {
        return sendJson(res, 200, { data: getStorageStatusSnapshot() })
      }
      try {
        const body = await readJsonBody(req)
        const snap = updateStorageStatusSnapshot(body)
        emitCustomSseEvent("freecode.storage.updated", snap as unknown as Record<string, unknown>)
        return sendJson(res, 200, { data: snap })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Invalid storage status payload" })
      }
    }

    // 1. DELETE /api/experimental/session/:sessionID/message/:messageID
    const deleteMsgMatch = method === "DELETE" ? DELETE_MSG_RE.exec(urlPath) : null
    if (deleteMsgMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const sessionId = decodeURIComponent(deleteMsgMatch[1])
        const messageId = decodeURIComponent(deleteMsgMatch[2])
        const result = await deleteMessageFromSqlite(opts.dbPath, sessionId, messageId)
        if (!result.deleted) {
          return sendJson(res, 404, { error: "MessageNotFoundError", sessionID: sessionId, messageID: messageId })
        }
        return sendJson(res, 200, { deleted: true, sessionID: sessionId, messageID: messageId, changes: result.changes })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to delete message" })
      }
    }

    // 2. POST /api/permission/saved (create saved Always-Allow rule)
    if (method === "POST" && SAVED_PERM_CREATE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const action = typeof body.action === "string" ? body.action.trim() : ""
        const resource = typeof body.resource === "string" ? body.resource.trim() : ""
        const projectID = typeof body.projectID === "string" ? body.projectID.trim() : undefined
        if (!action || !resource) return sendJson(res, 400, { error: "action and resource are required" })
        const out = await createSavedPermissionInSqlite(opts.dbPath, { action, resource, projectID })
        return sendJson(res, out.status, out.body)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to save rule" })
      }
    }

    // 3. POST /api/experimental/agent (create custom agent)
    if (method === "POST" && AGENT_CREATE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const id = typeof body.id === "string" ? body.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : ""
        if (!id) return sendJson(res, 400, { error: "Valid agent id is required" })
        const { path: cfgPath, data } = readGlobalConfig()
        const agentsMap = (typeof data.agents === "object" && data.agents !== null
          ? { ...(data.agents as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        const entry: Record<string, unknown> = {
          description: typeof body.description === "string" ? body.description.trim() : "",
          mode: body.mode === "subagent" || body.mode === "all" ? body.mode : "primary",
        }
        if (typeof body.prompt === "string" && body.prompt.trim()) entry.prompt = body.prompt
        if (typeof body.model === "string" && body.model.trim()) entry.model = body.model.trim()
        if (typeof body.name === "string" && body.name.trim()) entry.name = body.name.trim()
        agentsMap[id] = entry
        writeGlobalConfig(cfgPath, { ...data, agents: agentsMap })
        await triggerUpstreamReload(opts)
        return sendJson(res, 201, { data: { id, ...entry } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to create agent" })
      }
    }

    // 4. PATCH / DELETE /api/experimental/agent/:agentID
    const agentItemMatch = (method === "PATCH" || method === "DELETE") ? AGENT_ITEM_RE.exec(urlPath) : null
    if (agentItemMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const agentId = decodeURIComponent(agentItemMatch[1]).trim()
        const { path: cfgPath, data } = readGlobalConfig()
        const agentsMap = (typeof data.agents === "object" && data.agents !== null
          ? { ...(data.agents as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        if (method === "DELETE") {
          if (!agentsMap[agentId]) {
            return sendJson(res, 404, { error: "Custom agent config not found (built-in agents cannot be deleted)" })
          }
          delete agentsMap[agentId]
          writeGlobalConfig(cfgPath, { ...data, agents: agentsMap })
          await triggerUpstreamReload(opts)
          return sendJson(res, 200, { deleted: true, id: agentId })
        }
        const body = await readJsonBody(req)
        const current = { ...(agentsMap[agentId] ?? {}) }
        if (typeof body.name === "string") current.name = body.name.trim()
        if (typeof body.description === "string") current.description = body.description.trim()
        if (body.mode === "primary" || body.mode === "subagent" || body.mode === "all") current.mode = body.mode
        if (typeof body.prompt === "string") current.prompt = body.prompt
        if (typeof body.model === "string") {
          if (body.model.trim()) current.model = body.model.trim()
          else delete current.model
        }
        agentsMap[agentId] = current
        writeGlobalConfig(cfgPath, { ...data, agents: agentsMap })
        await triggerUpstreamReload(opts)
        return sendJson(res, 200, { data: { id: agentId, ...current } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update agent" })
      }
    }

    // 5. GET /api/experimental/tools (fallback catalog so brand-new sessions never show empty Tools tab)
    if (method === "GET" && TOOLS_FALLBACK_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const { data } = readGlobalConfig()
      const mcpBlock = (data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}
      const mcpTools = Object.keys(mcpBlock).map((srv) => ({
        name: `mcp:${srv}`,
        description: `Configured MCP server (${srv}). Tools appear automatically once connected.`,
      }))
      return sendJson(res, 200, { data: [...BUILTIN_TOOLS_CATALOG, ...mcpTools] })
    }

    // 6. GET /api/experimental/provider/custom
    if (method === "GET" && CUSTOM_PROVIDER_LIST_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const { data } = readGlobalConfig()
      const providersMap = (typeof data.providers === "object" && data.providers !== null
        ? data.providers
        : {}) as Record<string, Record<string, unknown>>
      const mcpServers = ((data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}) as Record<string, unknown>
      const items = Object.entries(providersMap).map(([id, cfg]) => serializeCustomProvider(id, cfg, mcpServers))
      return sendJson(res, 200, { data: items })
    }

    // 6b. POST / DELETE /api/experimental/provider/custom/key (live in-memory key sync from Keystore bridge)
    if (method === "POST" && CUSTOM_PROVIDER_KEY_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const id = typeof body.id === "string" ? normalizeProviderId(body.id) : ""
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : ""
        if (!id || !apiKey) return sendJson(res, 400, { ok: false, error: "id and apiKey required" })
        runtimeKeys.set(id, apiKey)
        // Mirror in-memory env var so `{env:PROVIDER_API_KEY}` MCP headers resolve on live reload (never written to disk)
        process.env[providerEnvName(id)] = apiKey
        await triggerUpstreamReload(opts).catch(() => {})
        return sendJson(res, 200, { ok: true, id })
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: (err as Error).message || "Key sync failed" })
      }
    }
    const delKeyMatch = method === "DELETE" ? CUSTOM_PROVIDER_KEY_ITEM_RE.exec(urlPath) : null
    if (delKeyMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const id = normalizeProviderId(decodeURIComponent(delKeyMatch[1]))
      runtimeKeys.delete(id)
      delete process.env[providerEnvName(id)]
      await triggerUpstreamReload(opts).catch(() => {})
      return sendJson(res, 200, { ok: true, id })
    }

    // 7. POST /api/experimental/provider/custom/discover
    if (method === "POST" && CUSTOM_PROVIDER_DISCOVER_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const baseURL = typeof body.baseURL === "string" ? body.baseURL.trim() : ""
        if (!baseURL || !/^https?:\/\//i.test(baseURL)) {
          return sendJson(res, 400, { ok: false, error: "Valid http(s) baseURL is required" })
        }
        const protocol: CustomProtocol =
          body.protocol === "openai-responses" || body.protocol === "anthropic-messages"
            ? body.protocol
            : "openai-chat"
        const apiKey = await resolveGatewayApiKey(
          opts.dbPath,
          typeof body.id === "string" ? body.id : undefined,
          body.apiKey,
        )
        const headers = typeof body.headers === "object" && body.headers !== null
          ? Object.fromEntries(
              Object.entries(body.headers as Record<string, unknown>)
                .filter(([k, v]) => k.trim() && typeof v === "string" && v !== "••••••••")
                .map(([k, v]) => [k.trim(), String(v)]),
            )
          : undefined
        const result = await fetchGatewayModels({ baseURL, protocol, apiKey, headers })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: (err as Error).message || "Discovery failed" })
      }
    }

    // 8. POST /api/experimental/provider/custom/test
    if (method === "POST" && CUSTOM_PROVIDER_TEST_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        let baseURL = typeof body.baseURL === "string" ? body.baseURL.trim() : ""
        let protocol: CustomProtocol =
          body.protocol === "openai-responses" || body.protocol === "anthropic-messages"
            ? body.protocol
            : "openai-chat"
        const providerId = typeof body.id === "string" ? normalizeProviderId(body.id) : ""
        if (!baseURL && providerId) {
          const { data } = readGlobalConfig()
          const entry = ((data.providers as Record<string, Record<string, unknown>> | undefined) ?? {})[providerId]
          if (entry) {
            baseURL = String((entry.settings as Record<string, unknown> | undefined)?.baseURL ?? "")
            protocol = PACKAGE_PROTOCOL_MAP[String(entry.package ?? "")] ?? protocol
          }
        }
        if (!baseURL || !/^https?:\/\//i.test(baseURL)) {
          return sendJson(res, 400, { ok: false, error: "Valid http(s) baseURL is required" })
        }
        const apiKey = await resolveGatewayApiKey(opts.dbPath, providerId || undefined, body.apiKey)
        const result = await fetchGatewayModels({ baseURL, protocol, apiKey })
        const authRejected = Boolean(result.warning)
        return sendJson(res, 200, {
          ok: result.ok && !authRejected,
          status: result.status,
          latencyMs: result.latencyMs,
          modelCount: result.models.length,
          url: result.url,
          error: authRejected ? result.warning : result.error,
        })
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: (err as Error).message || "Connection test failed" })
      }
    }

    // 9. POST /api/experimental/provider/custom (create / upsert custom provider)
    if (method === "POST" && CUSTOM_PROVIDER_LIST_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const id = typeof body.id === "string" ? normalizeProviderId(body.id) : ""
        const baseURL = typeof body.baseURL === "string" ? sanitizeBaseUrl(body.baseURL) : ""
        if (!id) return sendJson(res, 400, { error: "Valid provider id is required" })
        if (!baseURL || !/^https?:\/\//i.test(baseURL)) {
          return sendJson(res, 400, { error: "Valid http(s) baseURL is required" })
        }
        const protocol: CustomProtocol =
          body.protocol === "openai-responses" || body.protocol === "anthropic-messages"
            ? body.protocol
            : "openai-chat"
        const { path: cfgPath, data } = readGlobalConfig()
        const providersMap = (typeof data.providers === "object" && data.providers !== null
          ? { ...(data.providers as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        const existing = providersMap[id] ?? {}
        const prevHeaders = (typeof existing.headers === "object" && existing.headers !== null
          ? { ...(existing.headers as Record<string, string>) }
          : {}) as Record<string, string>
        const nextHeaders: Record<string, string> = {}
        if (typeof body.headers === "object" && body.headers !== null) {
          for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
            const key = k.trim()
            if (!key || typeof v !== "string") continue
            nextHeaders[key] = v === "••••••••" && prevHeaders[key] ? prevHeaders[key] : v
          }
        }
        const modelIds = Array.isArray(body.modelIds)
          ? body.modelIds.filter((m): m is string => typeof m === "string" && Boolean(m.trim())).map((m) => m.trim())
          : []
        const modelsRecord: Record<string, Record<string, unknown>> = {}
        for (const mid of modelIds) {
          modelsRecord[mid] = { name: mid }
        }
        const entry: Record<string, unknown> = {
          name: typeof body.name === "string" && body.name.trim() ? body.name.trim() : id,
          env: [providerEnvName(id)],
          package: PROTOCOL_PACKAGE_MAP[protocol],
          settings: { baseURL },
          discovery: { format: "openai" },
        }
        if (Object.keys(nextHeaders).length > 0) entry.headers = nextHeaders
        if (Object.keys(modelsRecord).length > 0) entry.models = modelsRecord
        providersMap[id] = entry
        writeGlobalConfig(cfgPath, { ...data, providers: providersMap })
        await triggerUpstreamReload(opts)
        const mcpServers = ((data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}) as Record<string, unknown>
        return sendJson(res, 201, { data: serializeCustomProvider(id, entry, mcpServers) })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to save custom provider" })
      }
    }

    // 10. PATCH / DELETE /api/experimental/provider/custom/:id
    const customItemMatch = (method === "PATCH" || method === "DELETE") ? CUSTOM_PROVIDER_ITEM_RE.exec(urlPath) : null
    if (customItemMatch) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const id = normalizeProviderId(decodeURIComponent(customItemMatch[1]))
        const { path: cfgPath, data } = readGlobalConfig()
        const providersMap = (typeof data.providers === "object" && data.providers !== null
          ? { ...(data.providers as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        if (method === "DELETE") {
          if (!providersMap[id]) return sendJson(res, 404, { error: "Custom provider not found" })
          delete providersMap[id]
          const nextData: Record<string, unknown> = { ...data, providers: providersMap }
          if (id === NARAROUTER_ID && nextData.mcp && typeof nextData.mcp === "object") {
            const mcpObj = { ...(nextData.mcp as { servers?: Record<string, unknown> }) }
            if (mcpObj.servers && typeof mcpObj.servers === "object") {
              const serversCopy = { ...mcpObj.servers }
              delete serversCopy[NARAROUTER_ID]
              mcpObj.servers = serversCopy
              nextData.mcp = mcpObj
            }
          }
          writeGlobalConfig(cfgPath, nextData)
          await triggerUpstreamReload(opts)
          return sendJson(res, 200, { deleted: true, id })
        }
        const current = providersMap[id]
        if (!current) return sendJson(res, 404, { error: "Custom provider not found" })
        const body = await readJsonBody(req)
        const next: Record<string, unknown> = { ...current }
        if (typeof body.name === "string" && body.name.trim()) next.name = body.name.trim()
        if (body.protocol === "openai-chat" || body.protocol === "openai-responses" || body.protocol === "anthropic-messages") {
          next.package = PROTOCOL_PACKAGE_MAP[body.protocol]
        }
        if (typeof body.baseURL === "string" && /^https?:\/\//i.test(body.baseURL.trim())) {
          next.settings = {
            ...((current.settings as Record<string, unknown> | undefined) ?? {}),
            baseURL: sanitizeBaseUrl(body.baseURL),
          }
        }
        if (typeof body.headers === "object" && body.headers !== null) {
          const prevHeaders = (typeof current.headers === "object" && current.headers !== null
            ? (current.headers as Record<string, string>)
            : {}) as Record<string, string>
          const merged: Record<string, string> = {}
          for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
            const key = k.trim()
            if (!key || typeof v !== "string") continue
            merged[key] = v === "••••••••" && prevHeaders[key] ? prevHeaders[key] : v
          }
          if (Object.keys(merged).length > 0) next.headers = merged
          else delete next.headers
        }
        if (Array.isArray(body.modelIds)) {
          const modelsRecord: Record<string, Record<string, unknown>> = {}
          for (const m of body.modelIds) {
            if (typeof m === "string" && m.trim()) modelsRecord[m.trim()] = { name: m.trim() }
          }
          if (Object.keys(modelsRecord).length > 0) next.models = modelsRecord
          else delete next.models
        }
        providersMap[id] = next
        writeGlobalConfig(cfgPath, { ...data, providers: providersMap })
        await triggerUpstreamReload(opts)
        const mcpServers = ((data.mcp as { servers?: Record<string, unknown> } | undefined)?.servers ?? {}) as Record<string, unknown>
        return sendJson(res, 200, { data: serializeCustomProvider(id, next, mcpServers) })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update custom provider" })
      }
    }

    // 11. POST /api/experimental/nararouter/setup (1-tap preset + optional MCP server toggle)
    if (method === "POST" && NARAROUTER_SETUP_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const { path: cfgPath, data } = readGlobalConfig()
        const providersMap = (typeof data.providers === "object" && data.providers !== null
          ? { ...(data.providers as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        const existingNara = providersMap[NARAROUTER_ID]
        const existingModels = (typeof existingNara?.models === "object" && existingNara.models !== null
          ? { ...(existingNara.models as Record<string, Record<string, unknown>>) }
          : {}) as Record<string, Record<string, unknown>>
        // Discover live models from NaraRouter instead of pinning a broken hardcoded model slug
        const activeKey = await resolveGatewayApiKey(opts.dbPath, NARAROUTER_ID, body.apiKey)
        let discoveredCount = 0
        let discoverError: string | undefined
        if (activeKey) {
          const disc = await fetchGatewayModels({
            baseURL: NARAROUTER_BASE_URL,
            protocol: "openai-chat",
            apiKey: activeKey,
          })
          if (disc.ok && disc.models.length > 0) {
            for (const m of disc.models.slice(0, 120)) {
              if (!m.id) continue
              if (!existingModels[m.id]) {
                existingModels[m.id] = { name: m.name || m.id }
              }
              discoveredCount++
            }
          } else if (!disc.ok) {
            discoverError = disc.error
          }
        }
        const entry: Record<string, unknown> = {
          name: "NaraRouter",
          env: ["NARAROUTER_API_KEY"],
          package: PROTOCOL_PACKAGE_MAP["openai-chat"],
          settings: { baseURL: NARAROUTER_BASE_URL },
          discovery: { format: "openai" },
        }
        if (Object.keys(existingModels).length > 0) entry.models = existingModels
        providersMap[NARAROUTER_ID] = entry

        const mcpObj = (typeof data.mcp === "object" && data.mcp !== null ? { ...(data.mcp as Record<string, unknown>) } : {}) as Record<string, unknown>
        const mcpServers = (typeof mcpObj.servers === "object" && mcpObj.servers !== null
          ? { ...(mcpObj.servers as Record<string, unknown>) }
          : {}) as Record<string, unknown>
        let mcpEnabled = Boolean(mcpServers[NARAROUTER_ID])
        if (typeof body.enableMcp === "boolean") {
          mcpEnabled = body.enableMcp
          if (body.enableMcp) {
            mcpServers[NARAROUTER_ID] = {
              type: "remote",
              url: NARAROUTER_MCP_URL,
              headers: {
                Authorization: "Bearer {env:NARAROUTER_API_KEY}",
              },
              enabled: true,
            }
          } else {
            delete mcpServers[NARAROUTER_ID]
          }
          mcpObj.servers = mcpServers
        } else if (mcpEnabled && typeof mcpServers[NARAROUTER_ID] === "object" && mcpServers[NARAROUTER_ID] !== null) {
          // Backfill Authorization header template on already-enabled NaraRouter MCP entries
          const cur = mcpServers[NARAROUTER_ID] as Record<string, unknown>
          const curHeaders = typeof cur.headers === "object" && cur.headers !== null
            ? { ...(cur.headers as Record<string, string>) }
            : {}
          if (!curHeaders.Authorization && !curHeaders.authorization) {
            curHeaders.Authorization = "Bearer {env:NARAROUTER_API_KEY}"
          }
          mcpServers[NARAROUTER_ID] = { ...cur, headers: curHeaders }
          mcpObj.servers = mcpServers
        }
        writeGlobalConfig(cfgPath, { ...data, providers: providersMap, mcp: mcpObj })
        await triggerUpstreamReload(opts)
        return sendJson(res, 200, {
          data: serializeCustomProvider(NARAROUTER_ID, entry, mcpServers),
          mcpEnabled,
          discoveredCount,
          discoverError,
        })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to configure NaraRouter" })
      }
    }

    // 12. GET /api/experimental/marketplace/catalog
    if (method === "GET" && MARKETPLACE_CATALOG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const parsedUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const kind = parsedUrl.searchParams.get("kind") || "all"
        const q = parsedUrl.searchParams.get("q") || ""
        const limit = Number(parsedUrl.searchParams.get("limit") || "30")
        const cursor = parsedUrl.searchParams.get("cursor") || undefined
        const filter = parsedUrl.searchParams.get("filter") || "all"
        const registryCursor = parsedUrl.searchParams.get("registryCursor") || undefined
        const githubPageRaw = Number.parseInt(parsedUrl.searchParams.get("githubPage") || "1", 10)
        const githubPage = Number.isFinite(githubPageRaw) && githubPageRaw > 0 ? githubPageRaw : 1
        const forceRefresh = parsedUrl.searchParams.get("refresh") === "1"
        const catalog = await queryMarketplaceCatalog({
          kind,
          q,
          limit,
          cursor,
          filter,
          registryCursor,
          githubPage,
          forceRefresh,
        })
        return sendJson(res, 200, { data: catalog })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Marketplace fetch failed" })
      }
    }

    // 13. POST /api/experimental/marketplace/inspect
    if (method === "POST" && MARKETPLACE_INSPECT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const targetUrl = typeof body.url === "string" ? body.url.trim() : ""
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          return sendJson(res, 400, { error: "Valid http(s) url required" })
        }
        const info = await inspectMarketplaceItem(targetUrl)
        return sendJson(res, 200, { data: info })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Inspect failed" })
      }
    }

    // 14. POST /api/experimental/marketplace/install
    if (method === "POST" && MARKETPLACE_INSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const kind = body.kind === "mcp" || body.kind === "skill" || body.kind === "plugin" ? body.kind : "mcp"
        const rawId = typeof body.id === "string" ? body.id : ""
        const key = normalizeProviderId(rawId.replace(/^(mcp|reg|skill|plugin)-/, "") || rawId)
        if (!key) return sendJson(res, 400, { error: "Item id required" })
        const { path: cfgPath, data } = readGlobalConfig()
        const nextData: Record<string, unknown> = { ...data }

        if (kind === "mcp" && typeof body.mcpConfig === "object" && body.mcpConfig !== null) {
          const mcpObj = typeof nextData.mcp === "object" && nextData.mcp !== null
            ? { ...(nextData.mcp as Record<string, unknown>) }
            : {}
          const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null
            ? { ...(mcpObj.servers as Record<string, unknown>) }
            : {}
          const norm = await normalizeMcpServerConfig(body.mcpConfig as Record<string, unknown>, {
            prefix: process.env.PREFIX || "",
            home: process.env.HOME || homedir(),
            activeRoot: resolveRequestRootDir(req),
            allowInstall: true,
          })
          // next14.md Phase 2: Save optional credentials privately in 0600 vault & inject
          if (typeof body.secrets === "object" && body.secrets !== null) {
            const sec = body.secrets as {
              env?: Record<string, string | null | undefined>
              headers?: Record<string, string | null | undefined>
            }
            setMcpServerSecrets(key, { env: sec.env, headers: sec.headers })
          }
          servers[key] = applyMcpSecretsToConfig(key, norm.config)
          mcpObj.servers = servers
          nextData.mcp = mcpObj
          writeGlobalConfig(cfgPath, nextData)
          await triggerUpstreamReload(opts)
          emitCustomSseEvent("freecode.mcp.updated", { action: "installed", name: key, resolvedDirectNode: norm.resolvedDirectNode })
          return sendJson(res, 200, {
            ok: true,
            kind,
            id: key,
            appliedTo: "mcp.servers",
            resolvedDirectNode: norm.resolvedDirectNode,
            command: norm.config.command,
            ...(norm.error ? { warning: norm.error } : {}),
          })
        }

        if (kind === "skill" || kind === "plugin") {
          const field = kind === "skill" ? "skills" : "plugins"
          const currentList = Array.isArray(nextData[field]) ? [...(nextData[field] as unknown[])] : []
          const target = typeof body.installCommand === "string" && body.installCommand.trim()
            ? body.installCommand.trim()
            : typeof body.url === "string" ? body.url.trim() : key
          if (kind === "plugin") {
            if (!currentList.includes(target)) {
              currentList.push(target)
              nextData[field] = currentList
              writeGlobalConfig(cfgPath, nextData)
              await triggerUpstreamReload(opts)
              emitCustomSseEvent("freecode.plugins.updated", {
                action: "installed",
                package: target,
                restartRequired: true,
              })
            }
            return sendJson(res, 200, {
              ok: true,
              kind,
              id: key,
              installCommand: body.installCommand || undefined,
              note: "Registered in FREE-CODE plugin config.",
            })
          }
          // Global skill install: zero-npx, zero-rate-limit direct tarball / raw SKILL.md installer
          const skillRes = await installSkillDirect({
            id: rawId,
            name: typeof body.name === "string" ? body.name : undefined,
            url: typeof body.url === "string" ? body.url : target,
            cwd: resolveRequestRootDir(req),
            format: "pack",
          })
          if (!skillRes.ok) {
            return sendJson(res, skillRes.status || 502, skillRes)
          }
          await triggerUpstreamReload(opts).catch(() => {})
          emitCustomSseEvent("freecode.skills.updated", {
            action: "installed",
            id: skillRes.id,
            path: skillRes.path,
            mode: skillRes.mode,
            installedCount: skillRes.installedCount,
          })
          return sendJson(res, 200, {
            ...skillRes,
            kind,
          })
        }

        return sendJson(res, 400, { error: "No installable payload provided for item" })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Install failed" })
      }
    }

    // 15. POST /api/experimental/marketplace/uninstall
    if (method === "POST" && MARKETPLACE_UNINSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const key = normalizeProviderId(typeof body.id === "string" ? body.id : "")
        if (!key) return sendJson(res, 400, { error: "id required" })
        const { path: cfgPath, data } = readGlobalConfig()
        const mcpObj = typeof data.mcp === "object" && data.mcp !== null
          ? { ...(data.mcp as Record<string, unknown>) }
          : {}
        const servers = typeof mcpObj.servers === "object" && mcpObj.servers !== null
          ? { ...(mcpObj.servers as Record<string, unknown>) }
          : {}
        if (servers[key]) {
          delete servers[key]
          mcpObj.servers = servers
          writeGlobalConfig(cfgPath, { ...data, mcp: mcpObj })
          await triggerUpstreamReload(opts)
          emitCustomSseEvent("freecode.mcp.updated", { action: "removed", name: key })
          return sendJson(res, 200, { ok: true, removed: key })
        }
        return sendJson(res, 404, { error: "Installed MCP entry not found" })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Uninstall failed" })
      }
    }

    // 15b. Dedicated Skills Library routes (next22.md Phase 2 — zero mixing with MCP/Plugins)
    if (method === "GET" && SKILLS_LIB_CATALOG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const parsedUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const q = parsedUrl.searchParams.get("q") || ""
        const filter = parsedUrl.searchParams.get("filter") || "all"
        const limit = Number(parsedUrl.searchParams.get("limit") || "30")
        const cursor = parsedUrl.searchParams.get("cursor") || undefined
        const ghPageRaw = Number.parseInt(parsedUrl.searchParams.get("githubPage") || "1", 10)
        const githubPage = Number.isFinite(ghPageRaw) && ghPageRaw > 0 ? ghPageRaw : 1
        const forceRefresh = parsedUrl.searchParams.get("refresh") === "1"
        const catalog = await querySkillsCatalog({ q, filter, limit, cursor, githubPage, forceRefresh })
        return sendJson(res, 200, { data: catalog })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Skills catalog fetch failed" })
      }
    }

    if (method === "POST" && SKILLS_LIB_INSPECT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const targetUrl = typeof body.url === "string" ? body.url.trim() : ""
        const skillPath = typeof body.skillPath === "string" ? body.skillPath.trim() : undefined
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          return sendJson(res, 400, { error: "Valid http(s) url required" })
        }
        const info = await inspectSkillUpstream(targetUrl, skillPath)
        return sendJson(res, 200, { data: info })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Skill inspect failed" })
      }
    }

    if (method === "POST" && SKILLS_LIB_INSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const format = body.format === "single" || body.format === "pack" ? body.format : undefined
        const result = await installSkillDirect({
          id: typeof body.id === "string" ? body.id : undefined,
          name: typeof body.name === "string" ? body.name : undefined,
          url: typeof body.url === "string" ? body.url : undefined,
          repoSlug: typeof body.repoSlug === "string" ? body.repoSlug : undefined,
          skillPath: typeof body.skillPath === "string" ? body.skillPath : undefined,
          branch: typeof body.branch === "string" ? body.branch : undefined,
          format,
          cwd: resolveRequestRootDir(req),
          patchShebangs: patchNodeShebangsIfNeeded,
        })
        if (!result.ok) {
          return sendJson(res, result.status || 500, result)
        }
        await triggerUpstreamReload(opts).catch(() => {})
        emitCustomSseEvent("freecode.skills.updated", {
          action: "installed",
          id: result.id,
          path: result.path,
          mode: result.mode,
        })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Skill install failed" })
      }
    }

    if (method === "POST" && SKILLS_LIB_UNINSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const skillId = typeof body.id === "string" ? body.id : ""
        const result = uninstallSkill(skillId)
        if (!result.ok) {
          return sendJson(res, result.status || 400, result)
        }
        await triggerUpstreamReload(opts).catch(() => {})
        emitCustomSseEvent("freecode.skills.updated", {
          action: "removed",
          id: result.removed,
          path: result.path,
        })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Skill uninstall failed" })
      }
    }

    // 15c. Dedicated Plugins Library routes (next22.md Phase 4 — zero mixing with MCP/Skills)
    if (method === "GET" && PLUGINS_LIB_CATALOG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const parsedUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const q = parsedUrl.searchParams.get("q") || ""
        const filter = parsedUrl.searchParams.get("filter") || "all"
        const limit = Number(parsedUrl.searchParams.get("limit") || "30")
        const cursor = parsedUrl.searchParams.get("cursor") || undefined
        const ghPageRaw = Number.parseInt(parsedUrl.searchParams.get("githubPage") || "1", 10)
        const githubPage = Number.isFinite(ghPageRaw) && ghPageRaw > 0 ? ghPageRaw : 1
        const forceRefresh = parsedUrl.searchParams.get("refresh") === "1"
        const { data } = readGlobalConfig()
        const installedSpecs = listInstalledPluginSpecs(data)
        const catalog = await queryPluginsCatalog({
          q,
          filter,
          limit,
          cursor,
          githubPage,
          forceRefresh,
          installedSpecs,
        })
        return sendJson(res, 200, { data: catalog })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Plugins catalog fetch failed" })
      }
    }

    if (method === "POST" && PLUGINS_LIB_INSPECT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const targetUrl = typeof body.url === "string" ? body.url.trim() : ""
        const packageName = typeof body.packageName === "string" ? body.packageName.trim() : undefined
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          return sendJson(res, 400, { error: "Valid http(s) url required" })
        }
        const info = await inspectPluginUpstream(targetUrl, packageName)
        return sendJson(res, 200, { data: info })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Plugin inspect failed" })
      }
    }

    if (method === "POST" && PLUGINS_LIB_INSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const pkgSpec =
          typeof body.packageName === "string" && body.packageName.trim()
            ? body.packageName.trim()
            : typeof body.installSpec === "string" && body.installSpec.trim()
              ? body.installSpec.trim()
              : typeof body.package === "string"
                ? body.package.trim()
                : ""
        const result = installPluginEntry(pkgSpec, readGlobalConfig, writeGlobalConfig)
        if (!result.ok) {
          return sendJson(res, result.status || 400, result)
        }
        await triggerUpstreamReload(opts).catch(() => {})
        emitCustomSseEvent("freecode.plugins.updated", {
          action: "installed",
          package: result.package,
          restartRequired: true,
        })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Plugin install failed" })
      }
    }

    if (method === "POST" && PLUGINS_LIB_UNINSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const pkgSpec =
          typeof body.package === "string" && body.package.trim()
            ? body.package.trim()
            : typeof body.packageName === "string"
              ? body.packageName.trim()
              : ""
        const result = uninstallPluginEntry(pkgSpec, readGlobalConfig, writeGlobalConfig)
        if (!result.ok) {
          return sendJson(res, result.status || 400, result)
        }
        await triggerUpstreamReload(opts).catch(() => {})
        emitCustomSseEvent("freecode.plugins.updated", {
          action: "removed",
          package: result.removed,
          restartRequired: true,
        })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Plugin uninstall failed" })
      }
    }

    if (method === "POST" && PLUGINS_LIB_UPDATE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const targets = Array.isArray(body.targets)
          ? body.targets.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          : []
        const upstreamRes = await fetch(`http://${opts.hostname}:${opts.internalPort}/api/plugin/update`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Basic ${Buffer.from(`opencode:${opts.password}`).toString("base64")}`,
          },
          body: JSON.stringify({ targets }),
        })
        if (!upstreamRes.ok) {
          return sendJson(res, upstreamRes.status, { ok: false, error: `Plugin update failed (${upstreamRes.status})` })
        }
        emitCustomSseEvent("freecode.plugins.updated", {
          action: "updated",
          targets,
          restartRequired: true,
        })
        return sendJson(res, 200, { ok: true, updated: targets, restartRequired: true })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Plugin update failed" })
      }
    }

    // 15c. Unified Library Auto-Indexer status & manual sync (next23.md Phase 2)
    if (method === "GET" && LIBRARY_INDEX_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      return sendJson(res, 200, { data: getLibraryIndexStatus() })
    }

    if (method === "POST" && LIBRARY_INDEX_SYNC_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const rawEco = typeof body.ecosystem === "string" ? body.ecosystem.trim().toLowerCase() : "all"
        if (rawEco !== "all" && !isLibraryEcosystem(rawEco)) {
          return sendJson(res, 400, { error: `Invalid library ecosystem: ${rawEco}` })
        }
        const status = await runLibrarySync(rawEco === "all" ? "all" : rawEco, {
          force: body.force !== false,
          mode: body.mode === "full" ? "full" : undefined,
        })
        return sendJson(res, 200, { ok: true, data: status })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Library sync failed" })
      }
    }

    // 15d. Dedicated Agents Library routes (next23.md Phase 5)
    if (method === "GET" && AGENTS_LIB_CATALOG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const parsedUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const q = parsedUrl.searchParams.get("q") || ""
        const filter = parsedUrl.searchParams.get("filter") || "all"
        const limit = Number(parsedUrl.searchParams.get("limit") || "30")
        const cursor = parsedUrl.searchParams.get("cursor") || undefined
        const forceRefresh = parsedUrl.searchParams.get("refresh") === "1"
        const catalog = await queryAgentsCatalog({ q, filter, limit, cursor, forceRefresh })
        return sendJson(res, 200, { data: catalog })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Agents catalog fetch failed" })
      }
    }

    if (method === "POST" && AGENTS_LIB_INSPECT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const targetUrl = typeof body.url === "string" ? body.url.trim() : ""
        const filePath = typeof body.filePath === "string" ? body.filePath.trim() : undefined
        if (!targetUrl) return sendJson(res, 400, { error: "Agent url or preset id required" })
        const info = await inspectAgentUpstream(targetUrl, filePath)
        return sendJson(res, 200, { data: info })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Agent inspect failed" })
      }
    }

    if (method === "POST" && AGENTS_LIB_INSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const result = await installAgentDirect({
          id: typeof body.id === "string" ? body.id : undefined,
          name: typeof body.name === "string" ? body.name : undefined,
          url: typeof body.url === "string" ? body.url : undefined,
          repoSlug: typeof body.repoSlug === "string" ? body.repoSlug : undefined,
          filePath: typeof body.filePath === "string" ? body.filePath : undefined,
          branch: typeof body.branch === "string" ? body.branch : undefined,
        })
        if (!result.ok) return sendJson(res, result.status || 500, result)
        await triggerUpstreamReload(opts).catch(() => {})
        emitCustomSseEvent("freecode.agents.updated", {
          action: "installed",
          id: result.id,
          path: result.path,
          estTokens: result.estTokens,
        })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Agent install failed" })
      }
    }

    if (method === "POST" && AGENTS_LIB_UNINSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const agentId = typeof body.id === "string" ? body.id : ""
        const result = uninstallAgent(agentId)
        if (!result.ok) return sendJson(res, result.status || 500, result)
        await triggerUpstreamReload(opts).catch(() => {})
        emitCustomSseEvent("freecode.agents.updated", {
          action: "removed",
          id: result.removed,
        })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Agent uninstall failed" })
      }
    }

    // 15e. Dedicated Tools Library routes (next23.md Phase 6)
    if (method === "GET" && TOOLS_LIB_CATALOG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const parsedUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const q = parsedUrl.searchParams.get("q") || ""
        const filter = parsedUrl.searchParams.get("filter") || "all"
        const forceRefresh = parsedUrl.searchParams.get("refresh") === "1"
        const catalog = await queryToolsLibraryCatalog({ q, filter, forceRefresh })
        return sendJson(res, 200, { data: catalog })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Tools catalog fetch failed" })
      }
    }

    if (method === "POST" && TOOLS_LIB_INSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const pkg = typeof body.pkg === "string" ? body.pkg : typeof body.name === "string" ? body.name : ""
        const result = await installAllowlistedTermuxTool(pkg)
        if (!result.ok) return sendJson(res, result.status || 500, result)
        emitCustomSseEvent("freecode.tools.updated", {
          action: "installed",
          pkg: result.pkg,
          binary: result.binary,
          installed: result.installed,
        })
        return sendJson(res, 200, result)
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Tool install failed" })
      }
    }

    // 15f. Integrated Dev Server routes (next21.md Phase 4 — strictly auth-protected)
    if (method === "GET" && DEVSERVER_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const status = await getDevServerStatus()
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Dev Server status failed" })
      }
    }

    if (method === "POST" && DEVSERVER_INSTALL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const pkgs = Array.isArray(body.packages) ? body.packages.map(String) : []
        const result = await installDevServerPackages(pkgs)
        const status = await getDevServerStatus()
        return sendJson(res, result.ok ? 200 : 500, { ...result, status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Dev Server install failed" })
      }
    }

    if (method === "POST" && DEVSERVER_SERVICE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const rawAction = String(body.action || "").trim()
        const validActions = new Set(["start", "start-ssl", "stop", "restart", "reload"])
        if (!validActions.has(rawAction)) {
          return sendJson(res, 400, { error: `Invalid service action: ${rawAction}` })
        }
        const rawTarget = String(body.target || "all").trim()
        const validTargets = new Set(["all", "apache", "nginx", "lighttpd", "lite", "php-fpm", "mariadb"])
        const target = (validTargets.has(rawTarget) ? rawTarget : "all") as DevServerServiceTarget
        const result = await controlDevServerService(rawAction as DevServerServiceAction, target)
        return sendJson(res, result.ok ? 200 : 500, result)
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Dev Server service control failed" })
      }
    }

    if (DEVSERVER_HOSTS_RE.test(urlPath) && (method === "GET" || method === "POST")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        if (method === "GET") {
          const status = await getDevServerStatus()
          return sendJson(res, 200, { data: status.effectiveHosts })
        }
        const body = await readJsonBody(req)
        const created = createDevServerHost({
          name: typeof body.name === "string" ? body.name : "",
          engine: isWebEngine(body.engine) ? (body.engine as DevServerWebEngine) : undefined,
          port: body.port !== undefined && body.port !== "" ? Number(body.port) : undefined,
          sslPort: body.sslPort !== undefined && body.sslPort !== "" ? Number(body.sslPort) : undefined,
          root: typeof body.root === "string" ? body.root : undefined,
          ssl: Boolean(body.ssl),
          framework:
            body.framework === "laravel" || body.framework === "php" || body.framework === "auto"
              ? body.framework
              : "auto",
        })
        const createdHost = created.hosts[created.hosts.length - 1]
        const reloadTarget = (createdHost?.engine && createdHost.engine !== "lite" ? createdHost.engine : "apache") as DevServerServiceTarget
        await controlDevServerService("reload", reloadTarget).catch(() => {})
        const status = await getDevServerStatus()
        return sendJson(res, 201, { ok: true, data: status.effectiveHosts, status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Host operation failed" })
      }
    }

    const hostItemMatch = DEVSERVER_HOST_ITEM_RE.exec(urlPath)
    if (hostItemMatch && (method === "PATCH" || method === "DELETE")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const hostName = decodeURIComponent(hostItemMatch[1])
        if (method === "DELETE") {
          deleteDevServerHost(hostName)
        } else {
          const body = await readJsonBody(req)
          updateDevServerHost(hostName, {
            engine: isWebEngine(body.engine) ? (body.engine as DevServerWebEngine) : undefined,
            port: body.port !== undefined && body.port !== "" ? Number(body.port) : undefined,
            sslPort: body.sslPort !== undefined && body.sslPort !== "" ? Number(body.sslPort) : undefined,
            root: typeof body.root === "string" ? body.root : undefined,
            ssl: typeof body.ssl === "boolean" ? body.ssl : undefined,
            framework:
              body.framework === "laravel" || body.framework === "php" || body.framework === "auto"
                ? body.framework
                : undefined,
          })
        }
        await controlDevServerService("reload", "all").catch(() => {})
        const status = await getDevServerStatus()
        return sendJson(res, 200, { ok: true, data: status.effectiveHosts, status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Host update failed" })
      }
    }

    if (method === "PUT" && DEVSERVER_SETTINGS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        updateDevServerSettings({
          mode: body.mode === "lite" || body.mode === "lamp" ? body.mode : undefined,
          defaultEngine: isWebEngine(body.defaultEngine) ? (body.defaultEngine as DevServerWebEngine) : undefined,
          autoPort: typeof body.autoPort === "boolean" ? body.autoPort : undefined,
          enginePorts:
            body.enginePorts && typeof body.enginePorts === "object"
              ? (body.enginePorts as Partial<DevServerEnginePorts>)
              : undefined,
          bindMode: body.bindMode === "lan" || body.bindMode === "localhost" ? body.bindMode : undefined,
          phpProfile:
            body.phpProfile === "hardened" || body.phpProfile === "laravel-dev"
              ? body.phpProfile
              : undefined,
          defaultRoot: typeof body.defaultRoot === "string" ? body.defaultRoot : undefined,
          sslAutoRenew: typeof body.sslAutoRenew === "boolean" ? body.sslAutoRenew : undefined,
          autoOpenBrowser: typeof body.autoOpenBrowser === "boolean" ? body.autoOpenBrowser : undefined,
          rotateBlowfishSecret: Boolean(body.rotateBlowfishSecret),
        })
        if (body.renewSsl === true) {
          await generateSelfSignedSsl()
        }
        await controlDevServerService("reload", "all").catch(() => {})
        const status = await getDevServerStatus()
        return sendJson(res, 200, { ok: true, data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Dev Server settings update failed" })
      }
    }

    if ((method === "GET" || method === "DELETE") && DEVSERVER_LOGS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const parsedUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const rawSvc = parsedUrl.searchParams.get("service") || "apache"
        const validLogs = new Set(["apache", "nginx", "lighttpd", "lite", "php-fpm", "mariadb", "cloudflared", "host"])
        if (!validLogs.has(rawSvc)) {
          return sendJson(res, 400, { error: `Invalid log service: ${rawSvc}` })
        }
        const host = parsedUrl.searchParams.get("host") || undefined
        if (method === "DELETE") {
          const cleared = clearDevServerLogs(rawSvc as DevServerLogService, { host })
          return sendJson(res, 200, cleared)
        }
        const lines = Number(parsedUrl.searchParams.get("lines") || "120")
        const data = readDevServerLogs(rawSvc as DevServerLogService, { host, lines })
        return sendJson(res, 200, { data })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Log operation failed" })
      }
    }

    if (method === "GET" && DEVSERVER_TUNNEL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const status = await getDevServerStatus()
        return sendJson(res, 200, { data: listDevServerTunnels(), cloudflared: status.cloudflared })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Tunnel status failed" })
      }
    }

    if (method === "POST" && DEVSERVER_TUNNEL_START_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const result = await startDevServerTunnel({
          id: typeof body.id === "string" && body.id.trim() ? body.id.trim() : undefined,
          port: body.port !== undefined && body.port !== "" ? Number(body.port) : undefined,
        })
        const status = await getDevServerStatus()
        return sendJson(res, result.ok ? 200 : 400, { ...result, status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Tunnel start failed" })
      }
    }

    if (method === "POST" && DEVSERVER_TUNNEL_STOP_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : "all"
        const result = await stopDevServerTunnel(id)
        const status = await getDevServerStatus()
        return sendJson(res, 200, { ...result, status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Tunnel stop failed" })
      }
    }

    if (DEVSERVER_DB_RE.test(urlPath) && (method === "GET" || method === "POST" || method === "DELETE")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        if (method === "GET") {
          const result = await listDevServerDatabases()
          return sendJson(res, result.ok ? 200 : 503, result)
        }
        const body = await readJsonBody(req)
        if (method === "DELETE") {
          if (body.confirm !== true) {
            return sendJson(res, 400, { error: "Explicit confirm: true is required to drop a database." })
          }
          const result = await dropDevServerDatabase(String(body.name || ""))
          return sendJson(res, result.ok ? 200 : 400, result)
        }
        const action = String(body.action || "").trim()
        if (action === "create") {
          const result = await createDevServerDatabase(String(body.name || ""))
          return sendJson(res, result.ok ? 201 : 400, result)
        }
        if (action === "query") {
          const result = await runDevServerSql(
            String(body.sql || ""),
            typeof body.database === "string" ? body.database : undefined,
          )
          return sendJson(res, result.ok ? 200 : 400, result)
        }
        if (action === "set-password") {
          const result = await setMariaDbRootPassword(String(body.password || ""))
          return sendJson(res, result.ok ? 200 : 400, result)
        }
        return sendJson(res, 400, { error: `Invalid DB action: ${action}` })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "DB operation failed" })
      }
    }

    // 16. GET / PUT /api/experimental/efficiency (Token-efficiency compaction/steps + lean global AGENTS.md)
    if (EFFICIENCY_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const { path: cfgPath, data } = readGlobalConfig()
        const agentsMdPath = join(dirname(cfgPath), "AGENTS.md")
        if (method === "GET") {
          const comp = typeof data.compaction === "object" && data.compaction !== null
            ? (data.compaction as Record<string, unknown>)
            : {}
          const keep = typeof comp.keep === "object" && comp.keep !== null
            ? (comp.keep as Record<string, unknown>)
            : {}
          const agentsObj = typeof data.agents === "object" && data.agents !== null
            ? (data.agents as Record<string, Record<string, unknown>>)
            : {}
          const agentsMd = existsSync(agentsMdPath) ? readFileSync(agentsMdPath, "utf8") : DEFAULT_LEAN_AGENTS_MD
          return sendJson(res, 200, {
            data: {
              auto: typeof comp.auto === "boolean" ? comp.auto : true,
              background: typeof comp.background === "boolean" ? comp.background : true,
              keepTokens: typeof keep.tokens === "number" && keep.tokens > 0 ? keep.tokens : 8000,
              buffer: typeof comp.buffer === "string" || typeof comp.buffer === "number" ? String(comp.buffer) : "",
              maxSteps:
                typeof agentsObj.build?.steps === "number" && agentsObj.build.steps > 0
                  ? agentsObj.build.steps
                  : 30,
              compactionModel:
                typeof agentsObj.compaction?.model === "string" ? agentsObj.compaction.model : "",
              agentsMd,
              agentsMdLines: agentsMd ? agentsMd.split(/\r?\n/).length : 0,
              agentsMdPath,
            },
          })
        }

        const body = await readJsonBody(req)
        const nextData: Record<string, unknown> = { ...data }
        const comp = typeof nextData.compaction === "object" && nextData.compaction !== null
          ? { ...(nextData.compaction as Record<string, unknown>) }
          : {}
        const keep = typeof comp.keep === "object" && comp.keep !== null
          ? { ...(comp.keep as Record<string, unknown>) }
          : {}
        if (typeof body.auto === "boolean") comp.auto = body.auto
        if (typeof body.background === "boolean") comp.background = body.background
        if (typeof body.keepTokens === "number" && Number.isFinite(body.keepTokens)) {
          keep.tokens = Math.max(1000, Math.min(100000, Math.round(body.keepTokens)))
        }
        comp.keep = keep
        if (typeof body.buffer === "string") {
          const trimmed = body.buffer.trim()
          if (!trimmed) delete comp.buffer
          else comp.buffer = trimmed
        }
        nextData.compaction = comp

        const agentsObj = typeof nextData.agents === "object" && nextData.agents !== null
          ? { ...(nextData.agents as Record<string, Record<string, unknown>>) }
          : {}
        if (typeof body.maxSteps === "number" && Number.isFinite(body.maxSteps)) {
          const capped = Math.max(5, Math.min(200, Math.round(body.maxSteps)))
          for (const agName of ["build", "explore", "general"]) {
            agentsObj[agName] = { ...(agentsObj[agName] || {}), steps: capped }
          }
        }
        if (typeof body.compactionModel === "string") {
          const cm = body.compactionModel.trim()
          if (cm) {
            agentsObj.compaction = { ...(agentsObj.compaction || {}), model: cm }
          } else if (agentsObj.compaction) {
            const copy = { ...agentsObj.compaction }
            delete copy.model
            if (Object.keys(copy).length === 0) delete agentsObj.compaction
            else agentsObj.compaction = copy
          }
        }
        nextData.agents = agentsObj
        writeGlobalConfig(cfgPath, nextData)

        let nextAgentsMd = existsSync(agentsMdPath) ? readFileSync(agentsMdPath, "utf8") : DEFAULT_LEAN_AGENTS_MD
        if (typeof body.agentsMd === "string") {
          mkdirSync(dirname(agentsMdPath), { recursive: true })
          nextAgentsMd = body.agentsMd
          writeFileSync(agentsMdPath, nextAgentsMd, "utf8")
        }

        await triggerUpstreamReload(opts)
        return sendJson(res, 200, {
          data: {
            auto: Boolean(comp.auto),
            background: Boolean(comp.background),
            keepTokens: Number(keep.tokens || 8000),
            buffer: typeof comp.buffer === "string" || typeof comp.buffer === "number" ? String(comp.buffer) : "",
            maxSteps: typeof agentsObj.build?.steps === "number" ? agentsObj.build.steps : 30,
            compactionModel: typeof agentsObj.compaction?.model === "string" ? agentsObj.compaction.model : "",
            agentsMd: nextAgentsMd,
            agentsMdLines: nextAgentsMd ? nextAgentsMd.split(/\r?\n/).length : 0,
            agentsMdPath,
          },
        })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update efficiency config" })
      }
    }

    // 17. GET / PUT /api/experimental/permission-mode (full | ask | readonly)
    if (PERMISSION_MODE_RE.test(urlPath) && (method === "GET" || method === "PUT")) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const { path: cfgPath, data } = readGlobalConfig()
        const fc = typeof data.freecode === "object" && data.freecode !== null
          ? (data.freecode as Record<string, unknown>)
          : {}
        if (method === "GET") {
          const mode = fc.permissionMode === "full" || fc.permissionMode === "readonly" ? fc.permissionMode : "ask"
          const rules = buildPermissionRulesForMode(mode)
          if (!Array.isArray(data.permissions) || data.permissions.length === 0) {
            writeGlobalConfig(cfgPath, { ...data, freecode: { ...fc, permissionMode: mode }, permissions: rules })
            await triggerUpstreamReload(opts).catch(() => {})
          }
          return sendJson(res, 200, { data: { mode, rules } })
        }
        const body = await readJsonBody(req)
        const mode = body.mode === "full" || body.mode === "readonly" ? body.mode : "ask"
        const nextFc = { ...fc, permissionMode: mode }
        const rules = buildPermissionRulesForMode(mode)
        let clearedSavedAllows = 0
        if (body.clearSavedAllows === true && mode === "ask") {
          try {
            const db = await openSqlite(opts.dbPath)
            const hasTable = db
              .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='permission_saved'")
              .get()
            if (hasTable) {
              const info = db.prepare("DELETE FROM permission_saved").run()
              clearedSavedAllows = Number((info as { changes?: number } | undefined)?.changes || 0)
            }
          } catch {
            // Keep mode update successful even if saved-permissions table differs
          }
        }
        writeGlobalConfig(cfgPath, { ...data, freecode: nextFc, permissions: rules })
        await triggerUpstreamReload(opts).catch(() => {})
        emitCustomSseEvent("freecode.permission.mode.updated", {
          mode,
          rules,
          ...(clearedSavedAllows > 0 ? { clearedSavedAllows } : {}),
        })
        return sendJson(res, 200, { data: { mode, rules, clearedSavedAllows } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to update permission mode" })
      }
    }

    // 17b. POST /api/experimental/shell/run (direct !command execution respecting permissionMode)
    if (method === "POST" && SHELL_RUN_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const { data } = readGlobalConfig()
        const fc = typeof data.freecode === "object" && data.freecode !== null
          ? (data.freecode as Record<string, unknown>)
          : {}
        const mode = fc.permissionMode === "full" || fc.permissionMode === "readonly" ? fc.permissionMode : "ask"
        if (mode === "readonly") {
          return sendJson(res, 403, { error: "Read Only mode blocks direct shell commands" })
        }
        const body = await readJsonBody(req)
        const cmd = typeof body.command === "string" ? body.command.trim() : ""
        if (!cmd) return sendJson(res, 400, { error: "command required" })
        const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `sh_${Date.now()}`
        const prefix = process.env.PREFIX || ""
        const launcher = resolveActiveShellLauncher(prefix)
        const termStyle = readTerminalStyleState()
        const shellBin = launcher.shellBin
        const childEnv: NodeJS.ProcessEnv = {
          ...process.env,
          FREECODE_RUNTIME_MODE: launcher.mode,
          FREECODE_PROOT_NO_SECCOMP: launcher.noSeccomp ? "1" : "0",
          FREECODE_PROMPT_STYLE: termStyle.promptStyle,
          FREECODE_NERD_ICONS: termStyle.nerdFontIcons ? "1" : "0",
          FREECODE_LS_CLEAN: termStyle.cleanLs ? "1" : "0",
        }
        const result = await new Promise<{ exitCode: number; stdout: string; stderr: string; killed: boolean }>((resolve) => {
          const child = execFile(
            shellBin,
            ["-c", cmd],
            { cwd: resolveRequestRootDir(req), timeout: 30_000, maxBuffer: 1024 * 1024, env: childEnv },
            (err, stdout, stderr) => {
              activeShellJobs.delete(id)
              const killed = Boolean((err as { killed?: boolean } | null)?.killed)
              const code = err && typeof (err as { code?: unknown }).code === "number"
                ? ((err as { code: number }).code)
                : err
                  ? 1
                  : 0
              resolve({
                exitCode: code,
                stdout: String(stdout || ""),
                stderr: String(stderr || (err && !killed ? err.message : "") || ""),
                killed,
              })
            },
          )
          activeShellJobs.set(id, child)
        })
        const rootDir = resolveRequestRootDir(req)
        void logMemoryEvent({
          sessionExternalId: lastActiveSessionId || "shell",
          projectPath: rootDir,
          kind: "command",
          content: cmd,
          exitCode: result.exitCode,
        }).catch(() => {})
        if (result.stdout || result.stderr) {
          void logMemoryEvent({
            sessionExternalId: lastActiveSessionId || "shell",
            projectPath: rootDir,
            kind: result.exitCode === 0 ? "output" : "error",
            content: [result.stdout, result.stderr].filter(Boolean).join("\n"),
            exitCode: result.exitCode,
          }).catch(() => {})
        }
        emitCustomSseEvent("freecode.memory.updated", { action: "event_logged" })
        return sendJson(res, 200, { data: { id, command: cmd, ...result } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Shell execution failed" })
      }
    }

    // 17c. POST /api/experimental/shell/kill (terminate one or all running !command jobs)
    if (method === "POST" && SHELL_KILL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const targetId = typeof body.id === "string" ? body.id.trim() : ""
        let killed = 0
        if (targetId) {
          const proc = activeShellJobs.get(targetId)
          if (proc) {
            proc.kill("SIGTERM")
            activeShellJobs.delete(targetId)
            killed++
          }
        } else {
          for (const [id, proc] of activeShellJobs.entries()) {
            proc.kill("SIGTERM")
            activeShellJobs.delete(id)
            killed++
          }
        }
        return sendJson(res, 200, { data: { ok: true, killed } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Failed to stop shell jobs" })
      }
    }

    // 18. GET /api/experimental/git/branches
    if (method === "GET" && GIT_BRANCHES_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const cwd = resolveRequestRootDir(req)
      const [curRes, listRes, dirtyRes] = await Promise.all([
        execGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd),
        execGit(["branch", "--format=%(refname:short)"], cwd),
        execGit(["status", "--porcelain"], cwd),
      ])
      if (!curRes.ok) {
        return sendJson(res, 200, {
          data: { isRepo: false, current: "", branches: [], dirty: false },
        })
      }
      const branches = listRes.ok
        ? listRes.stdout.split(/\r?\n/).map((b) => b.trim()).filter(Boolean)
        : [curRes.stdout].filter(Boolean)
      return sendJson(res, 200, {
        data: {
          isRepo: true,
          current: curRes.stdout || "main",
          branches: branches.length > 0 ? branches : [curRes.stdout || "main"],
          dirty: dirtyRes.ok && dirtyRes.stdout.length > 0,
        },
      })
    }

    // 19. POST /api/experimental/git/checkout
    if (method === "POST" && GIT_CHECKOUT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req)
        const branch = typeof body.branch === "string" ? body.branch.trim() : ""
        if (!branch || !/^[a-zA-Z0-9._/-]+$/.test(branch)) {
          return sendJson(res, 400, { error: "Valid branch name required" })
        }
        const args = body.create ? ["checkout", "-b", branch] : ["checkout", branch]
        const resGit = await execGit(args, resolveRequestRootDir(req))
        if (!resGit.ok) {
          return sendJson(res, 400, { error: resGit.stderr || "Git checkout failed" })
        }
        const status = await getGitStatus(resolveRequestRootDir(req))
        emitCustomSseEvent("freecode.github.updated", { scope: "git", status })
        return sendJson(res, 200, { data: { ok: true, current: branch, status } })
      } catch (err) {
        return sendJson(res, 500, { error: (err as Error).message || "Git checkout failed" })
      }
    }

    // 19b. next19.md Phase 3: Full safe local Git endpoints (execFile, zero shell injection)
    const emitGitUpdated = (status: unknown) => {
      emitCustomSseEvent("freecode.github.updated", { scope: "git", status })
    }
    if (method === "GET" && GIT_STATUS_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const status = await getGitStatus(resolveRequestRootDir(req))
      return sendJson(res, 200, { data: status })
    }
    if (method === "GET" && GIT_DIFF_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
        const relPath = reqUrl.searchParams.get("path") || ""
        const staged = reqUrl.searchParams.get("staged") === "1" || reqUrl.searchParams.get("staged") === "true"
        const diff = await getGitDiff(resolveRequestRootDir(req), relPath, staged)
        return sendJson(res, 200, { data: diff })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to load diff" })
      }
    }
    if (method === "POST" && GIT_STAGE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const target = body.all === true ? "all" : Array.isArray(body.paths) ? body.paths.map(String) : []
        const status = await stagePaths(resolveRequestRootDir(req), target)
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to stage files" })
      }
    }
    if (method === "POST" && GIT_UNSTAGE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const target = body.all === true ? "all" : Array.isArray(body.paths) ? body.paths.map(String) : []
        const status = await unstagePaths(resolveRequestRootDir(req), target)
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to unstage files" })
      }
    }
    if (method === "POST" && GIT_DISCARD_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const paths = Array.isArray(body.paths) ? body.paths.map(String) : []
        const status = await discardPaths(resolveRequestRootDir(req), paths)
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to discard changes" })
      }
    }
    if (method === "POST" && GIT_COMMIT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const result = await commitChanges(resolveRequestRootDir(req), typeof body.message === "string" ? body.message : "")
        emitGitUpdated(result.status)
        return sendJson(res, 200, { data: result })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Commit failed" })
      }
    }
    if (method === "POST" && GIT_COMMIT_MSG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const result = await generateCommitMessage(resolveRequestRootDir(req))
        return sendJson(res, 200, { data: result })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to generate commit message" })
      }
    }
    if (method === "POST" && GIT_PULL_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const result = await pullRepo(resolveRequestRootDir(req))
        emitGitUpdated(result.status)
        return sendJson(res, 200, { data: result })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Git pull failed" })
      }
    }
    if (method === "POST" && GIT_PUSH_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const result = await pushRepo(resolveRequestRootDir(req), {
          force: body.force === true,
          confirmForce: body.confirmForce === true,
        })
        emitGitUpdated(result.status)
        return sendJson(res, 200, { data: result })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Git push failed" })
      }
    }
    if (method === "GET" && GIT_LOG_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const reqUrl = new URL(rawUrl, `http://${opts.hostname}:${opts.publicPort}`)
      const limit = Number(reqUrl.searchParams.get("limit") || 40)
      const commits = await getGitLog(resolveRequestRootDir(req), limit)
      return sendJson(res, 200, { data: commits })
    }
    if (method === "POST" && GIT_BRANCH_CREATE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const status = await createBranch(
          resolveRequestRootDir(req),
          typeof body.name === "string" ? body.name : "",
          body.checkout !== false,
        )
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to create branch" })
      }
    }
    if (method === "POST" && GIT_BRANCH_DELETE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const status = await deleteBranch(
          resolveRequestRootDir(req),
          typeof body.name === "string" ? body.name : "",
          body.force === true,
        )
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to delete branch" })
      }
    }
    if (method === "POST" && GIT_BRANCH_MERGE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const result = await mergeBranch(
          resolveRequestRootDir(req),
          typeof body.name === "string" ? body.name : "",
        )
        emitGitUpdated(result.status)
        return sendJson(res, 200, { data: result })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to merge branch" })
      }
    }
    if (method === "GET" && GIT_STASH_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      const list = await listStashes(resolveRequestRootDir(req))
      return sendJson(res, 200, { data: list })
    }
    if (method === "POST" && GIT_STASH_SAVE_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const status = await saveStash(
          resolveRequestRootDir(req),
          typeof body.message === "string" ? body.message : "",
          body.includeUntracked !== false,
        )
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to save stash" })
      }
    }
    if (method === "POST" && GIT_STASH_POP_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const status = await popStash(resolveRequestRootDir(req), Number(body.index || 0))
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to pop stash" })
      }
    }
    if (method === "POST" && GIT_STASH_DROP_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const list = await dropStash(resolveRequestRootDir(req), Number(body.index || 0))
        const status = await getGitStatus(resolveRequestRootDir(req))
        emitGitUpdated(status)
        return sendJson(res, 200, { data: list })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to drop stash" })
      }
    }
    if (method === "POST" && GIT_INIT_RE.test(urlPath)) {
      if (!isAuthorized(req, opts.password)) return sendJson(res, 401, { error: "Unauthorized" })
      try {
        const status = await initRepo(resolveRequestRootDir(req))
        emitGitUpdated(status)
        return sendJson(res, 200, { data: status })
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message || "Failed to initialize repository" })
      }
    }

    // Transparent guard for POST /api/pty so Android PTY sessions use active launcher (freecode-vterm or freecode-shell)
    if (method === "POST" && /^\/api\/pty\/?$/.test(urlPath)) {
      try {
        const body = await readJsonBody(req)
        const prefix = process.env.PREFIX || ""
        const launcher = resolveActiveShellLauncher(prefix)
        const fcShell = launcher.shellBin
        const fcRc = launcher.rcFile
        const terminfoDir = prefix ? join(prefix, "share", "terminfo") : ""
        const nextBody: Record<string, unknown> = { ...body }
        const requestedCmd = typeof body.command === "string" ? body.command.trim() : ""
        if (fcShell && fcShell !== "/bin/sh" && (!requestedCmd || requestedCmd === "bash" || requestedCmd.endsWith("/bash"))) {
          nextBody.command = fcShell
          if (Array.isArray(body.args)) {
            nextBody.args = body.args.filter((a) => a !== "-l" && a !== "--login")
          }
        }
        const envObj =
          typeof body.env === "object" && body.env !== null
            ? { ...(body.env as Record<string, string>) }
            : {}
        envObj.TERM = envObj.TERM || "xterm-256color"
        const activeRoot = resolveRequestRootDir(req)
        envObj.FREECODE_ACTIVE_ROOT = activeRoot
        envObj.FREECODE_RUNTIME_MODE = launcher.mode
        envObj.FREECODE_PROOT_NO_SECCOMP = launcher.noSeccomp ? "1" : "0"
        const termStyle = readTerminalStyleState()
        envObj.FREECODE_PROMPT_STYLE = termStyle.promptStyle
        envObj.FREECODE_NERD_ICONS = termStyle.nerdFontIcons ? "1" : "0"
        envObj.FREECODE_LS_CLEAN = termStyle.cleanLs ? "1" : "0"
        if (!nextBody.cwd) nextBody.cwd = activeRoot
        if (fcShell && fcShell !== "/bin/sh") envObj.SHELL = fcShell
        if (fcRc && existsSync(fcRc)) {
          envObj.ENV = fcRc
          envObj.BASH_ENV = fcRc
        }
        if (terminfoDir) {
          envObj.TERMINFO = terminfoDir
          envObj.TERMINFO_DIRS = `${terminfoDir}:${join(prefix, "etc", "terminfo")}:/system/etc/terminfo`
        }
        nextBody.env = envObj
        const payload = Buffer.from(JSON.stringify(nextBody), "utf8")
        const headers: http.OutgoingHttpHeaders = {
          ...req.headers,
          host: `${opts.hostname}:${opts.internalPort}`,
          "content-length": String(payload.byteLength),
          "content-type": "application/json",
        }
        const ptyReq = http.request(
          {
            hostname: opts.hostname,
            port: opts.internalPort,
            path: rawUrl,
            method,
            headers,
          },
          (upRes) => {
            res.writeHead(upRes.statusCode || 502, upRes.headers)
            upRes.pipe(res)
          },
        )
        ptyReq.on("error", (err) => {
          if (!res.headersSent) sendJson(res, 502, { error: "Upstream unavailable", message: err.message })
          else res.end()
        })
        ptyReq.end(payload)
        return
      } catch {
        // Fall through to normal transparent proxy if JSON parsing fails
      }
    }

    // next13.md Phase 2 & next14.md Phase 2: Auto-normalize local npx MCP configs & apply 0600 secrets
    const mcpUpsertMatch = urlPath.match(MCP_UPSERT_RE)
    if (method === "PUT" && mcpUpsertMatch && isAuthorized(req, opts.password)) {
      try {
        const serverName = decodeURIComponent(mcpUpsertMatch[1] || "").trim()
        const body = await readJsonBody(req)
        const rawSecrets =
          typeof body.secrets === "object" && body.secrets !== null
            ? (body.secrets as {
                env?: Record<string, string | null | undefined>
                headers?: Record<string, string | null | undefined>
              })
            : undefined
        if (rawSecrets && serverName) {
          setMcpServerSecrets(serverName, { env: rawSecrets.env, headers: rawSecrets.headers })
        }
        const cfgObj =
          typeof body.config === "object" && body.config !== null
            ? (body.config as Record<string, unknown>)
            : body
        let nextCfg: Record<string, unknown> = { ...cfgObj }
        if (parseNpxCommand(cfgObj.command)) {
          const norm = await normalizeMcpServerConfig(cfgObj, {
            prefix: process.env.PREFIX || "",
            home: process.env.HOME || homedir(),
            activeRoot: resolveRequestRootDir(req),
            allowInstall: true,
          })
          if (norm.changed) nextCfg = norm.config
        }
        if (serverName) {
          nextCfg = applyMcpSecretsToConfig(serverName, nextCfg)
        }
        let nextBody: Record<string, unknown>
        if (typeof body.config === "object" && body.config !== null) {
          const { secrets: _dropSecrets, ...restBody } = body
          nextBody = { ...restBody, config: nextCfg }
        } else {
          const { secrets: _dropSecrets, ...restCfg } = nextCfg
          nextBody = restCfg
        }
        const payload = Buffer.from(JSON.stringify(nextBody), "utf8")
        const headers: http.OutgoingHttpHeaders = {
          ...req.headers,
          host: `${opts.hostname}:${opts.internalPort}`,
          "content-length": String(payload.byteLength),
          "content-type": "application/json",
        }
        const mcpReq = http.request(
          {
            hostname: opts.hostname,
            port: opts.internalPort,
            path: rawUrl,
            method,
            headers,
          },
          (upRes) => {
            if ((upRes.statusCode || 500) < 300) {
              emitCustomSseEvent("freecode.mcp.updated", { action: "upserted", name: serverName })
            }
            res.writeHead(upRes.statusCode || 502, upRes.headers)
            upRes.pipe(res)
          },
        )
        mcpReq.on("error", (err) => {
          if (!res.headersSent) sendJson(res, 502, { error: "Upstream unavailable", message: err.message })
          else res.end()
        })
        mcpReq.end(payload)
        return
      } catch {
        // Fall through to transparent proxy if JSON parsing fails
      }
    }

    // next14.md Phase 2: Clean up private 0600 vault secrets when an MCP server is deleted
    if (method === "DELETE" && mcpUpsertMatch && isAuthorized(req, opts.password)) {
      const serverName = decodeURIComponent(mcpUpsertMatch[1] || "").trim()
      const delReq = http.request(
        {
          hostname: opts.hostname,
          port: opts.internalPort,
          path: rawUrl,
          method,
          headers: { ...req.headers, host: `${opts.hostname}:${opts.internalPort}` },
        },
        (upRes) => {
          if ((upRes.statusCode || 500) < 300 && serverName) {
            deleteMcpServerSecrets(serverName)
            emitCustomSseEvent("freecode.mcp.updated", { action: "deleted", name: serverName })
          }
          res.writeHead(upRes.statusCode || 502, upRes.headers)
          upRes.pipe(res)
        },
      )
      delReq.on("error", (err) => {
        if (!res.headersSent) sendJson(res, 502, { error: "Upstream unavailable", message: err.message })
        else res.end()
      })
      delReq.end()
      return
    }

    // Inject strict active permissionMode rules on POST /api/session when omitted by client
    if (method === "POST" && /^\/api\/session\/?$/.test(urlPath)) {
      try {
        const body = await readJsonBody(req)
        if (!Array.isArray(body.permissions)) {
          const { data } = readGlobalConfig()
          const fc =
            typeof data.freecode === "object" && data.freecode !== null
              ? (data.freecode as Record<string, unknown>)
              : {}
          const mode: "full" | "ask" | "readonly" =
            fc.permissionMode === "full" || fc.permissionMode === "readonly" ? fc.permissionMode : "ask"
          body.permissions = buildPermissionRulesForMode(mode)
        }
        const payload = Buffer.from(JSON.stringify(body), "utf8")
        const outHeaders: http.OutgoingHttpHeaders = {
          ...req.headers,
          host: `${opts.hostname}:${opts.internalPort}`,
          "content-type": "application/json",
          "content-length": String(payload.byteLength),
        }
        delete outHeaders["transfer-encoding"]
        const createReq = http.request(
          {
            hostname: opts.hostname,
            port: opts.internalPort,
            path: rawUrl,
            method,
            headers: outHeaders,
          },
          (upRes) => {
            res.writeHead(upRes.statusCode || 502, upRes.headers)
            upRes.pipe(res)
          },
        )
        createReq.on("error", (err) => {
          if (!res.headersSent) sendJson(res, 502, { error: "Upstream unavailable", message: err.message })
          else res.end()
        })
        createReq.end(payload)
        return
      } catch (err) {
        return sendJson(res, 400, { error: "Invalid session payload", message: (err as Error).message })
      }
    }

    // Transparent zero-buffering proxy for all HTTP & SSE requests to internal server
    const upstreamHeaders: http.OutgoingHttpHeaders = {
      ...req.headers,
      host: `${opts.hostname}:${opts.internalPort}`,
    }
    // Strip Accept-Encoding on SSE streams so upstream sends uncompressed UTF-8.
    // Otherwise emitCustomSseEvent() writes raw plaintext `data:` frames into a gzip
    // stream, crashing Chromium WebView with ERR_CONTENT_DECODING_FAILED in a 1.5s loop!
    const isSseRequest =
      urlPath === "/api/event" ||
      String(req.headers.accept || "").toLowerCase().includes("text/event-stream")
    if (isSseRequest) {
      delete upstreamHeaders["accept-encoding"]
    }
    const upstream = http.request(
      {
        hostname: opts.hostname,
        port: opts.internalPort,
        path: rawUrl,
        method,
        headers: upstreamHeaders,
      },
      (upRes) => {
        const ct = String(upRes.headers["content-type"] || "")
        if (ct.includes("text/event-stream")) {
          // Zero-buffering SSE pass-through + keep-alive + live fan-out hub for freecode.* events
          upstream.setTimeout(0)
          res.setTimeout(0)
          req.socket?.setKeepAlive?.(true, 15_000)
          res.socket?.setKeepAlive?.(true, 15_000)
          const sseHeaders: http.OutgoingHttpHeaders = {
            ...upRes.headers,
            "cache-control": "no-cache, no-transform",
            "x-accel-buffering": "no",
            connection: "keep-alive",
          }
          delete sseHeaders["content-length"]
          res.writeHead(upRes.statusCode || 200, sseHeaders)
          res.flushHeaders?.()
          // Only attach plaintext custom event fan-out when upstream stream is uncompressed
          const isEncoded = Boolean(upRes.headers["content-encoding"])
          if (!isEncoded) activeSseClients.add(res)
          const dropClient = () => {
            activeSseClients.delete(res)
            upRes.destroy()
            upstream.destroy()
          }
          res.on("close", dropClient)
          res.on("error", dropClient)
          upRes.pipe(res)
        } else if (ct.includes("application/json") && !upRes.headers["content-encoding"]) {
          const chunks: Buffer[] = []
          upRes.on("data", (c: Buffer) => chunks.push(c))
          upRes.on("error", () => {
            if (!res.headersSent) {
              sendJson(res, 502, { error: "Upstream response error" })
            } else {
              res.end()
            }
          })
          upRes.on("end", () => {
            const rawText = Buffer.concat(chunks).toString("utf8")
            const safe = sanitizeBrandCopy(rawText)
            const outBuf = Buffer.from(safe, "utf8")
            const outHeaders: http.OutgoingHttpHeaders = { ...upRes.headers }
            for (const k of Object.keys(outHeaders)) {
              const lower = k.toLowerCase()
              if (lower === "transfer-encoding" || lower === "content-length") {
                delete outHeaders[k]
              }
            }
            outHeaders["content-length"] = String(outBuf.byteLength)
            res.writeHead(upRes.statusCode || 502, outHeaders)
            res.end(outBuf)
          })
        } else {
          res.writeHead(upRes.statusCode || 502, upRes.headers)
          upRes.pipe(res)
        }
      },
    )

    upstream.on("error", (err) => {
      if (!res.headersSent) {
        sendJson(res, 502, { error: "Upstream unavailable", message: err.message })
      } else {
        res.end()
      }
    })

    req.on("aborted", () => upstream.destroy())
    res.on("close", () => {
      if (!res.writableEnded) upstream.destroy()
    })

    req.pipe(upstream)
  })

  // Transparent WebSocket upgrade pass-through (PTY, persistent-pty, browser tunnel, client MCP)
  server.on("upgrade", (req, clientSocket, head) => {
    const rawUrl = req.url || "/"
    const upstreamSocket = net.connect(opts.internalPort, opts.hostname, () => {
      let rawReq = `${req.method || "GET"} ${rawUrl} HTTP/1.1\r\n`
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const key = req.rawHeaders[i]
        const val = req.rawHeaders[i + 1]
        if (key.toLowerCase() === "host") {
          rawReq += `Host: ${opts.hostname}:${opts.internalPort}\r\n`
        } else {
          rawReq += `${key}: ${val}\r\n`
        }
      }
      rawReq += "\r\n"
      upstreamSocket.write(rawReq)
      if (head && head.length > 0) upstreamSocket.write(head)
      upstreamSocket.pipe(clientSocket)
      clientSocket.pipe(upstreamSocket)
    })

    upstreamSocket.on("error", () => clientSocket.destroy())
    clientSocket.on("error", () => upstreamSocket.destroy())
  })

  // Match upstream keep-alive timeouts so Node/Bun never churns idle connections at 5 s
  server.keepAliveTimeout = 60_000
  server.headersTimeout = 65_000
  server.requestTimeout = 0

  server.listen(opts.publicPort, opts.hostname, () => {
    if (!process.env.FREECODE_GATEWAY_PORT) process.env.FREECODE_GATEWAY_PORT = String(opts.publicPort)
    void ensureCoreTables(opts.dbPath).catch(() => {})
    void initMemoryDb()
      .then(() => maybeRunDailyMemoryBackup())
      .catch(() => {})
    const coreChanged = ensureCoreMcpRegistered(opts)
    const permsChanged = ensureDefaultPermissionsRegistered()
    if (coreChanged || permsChanged) {
      void triggerUpstreamReload(opts).catch(() => {})
    }
    startGithubAuthWatcher((snap) => {
      emitCustomSseEvent("freecode.github.updated", { scope: "auth", auth: snap })
    })
    console.log(`server listening on http://${opts.hostname}:${opts.publicPort}`)
  })

  return server
}
