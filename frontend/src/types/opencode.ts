export interface BootstrapState {
  step: "check" | "extract_prefix" | "provision_runtime" | "install_opencode" | "ready" | "error";
  stepLabel: string;
  message: string;
  progress: number;
  ready: boolean;
  error: string | null;
}

export interface ServiceStatusInfo {
  status: "stopped" | "starting" | "restarting" | "running" | "idle" | "error";
  label: string;
  detail: string;
  port: number;
  wakeLockHeld: boolean;
}

export interface ServerConnectionInfo {
  url: string;
  authHeader: string;
  workspaceDir: string;
  status: string;
  detail: string;
  wakeLockHeld: boolean;
}

export interface SavedProviderSummary {
  providerId: string;
  maskedHint: string;
}

export type CustomProviderProtocol = "openai-chat" | "openai-responses" | "anthropic-messages";

export interface CustomProviderConfig {
  id: string;
  name: string;
  protocol: CustomProviderProtocol;
  baseURL: string;
  env: string[];
  headers: Record<string, string>;
  headerKeys: string[];
  modelIds: string[];
  isPreset?: boolean;
  mcpEnabled?: boolean;
  mcpUrl?: string;
}

export interface PickedAttachment {
  name: string;
  mime: string;
  uri: string;
  path?: string;
  kind: "file" | "directory";
  size?: number;
  sourceMode?: "path" | "staged" | "inline";
}

export interface StorageStatusInfo {
  granted: boolean;
  readable?: boolean;
  writable?: boolean;
  error?: string;
  sharedPath: string;
  homeStoragePath: string;
  homeDir: string;
  workspaceDir: string;
  workspaceName?: string;
  sdCards?: string[];
  osRestricted?: string[];
  apiLevel: number;
}

export interface WorkspaceEntry {
  id: string;
  name: string;
  path: string;
  source: "default" | "folder" | "clone";
  repoUrl?: string;
  lastOpenedAt: number;
  pinned: boolean;
  exists: boolean;
  writable: boolean;
}

export interface WorkspaceState {
  version: number;
  activeRoot: string;
  activeName: string;
  firstRunCompleted: boolean;
  lastSelectedAt: number;
  workspaces: WorkspaceEntry[];
}

export interface CloneProgressEvent {
  jobId: string;
  repoName: string;
  destDir: string;
  percent: number;
  line: string;
  status: "running" | "done" | "error";
  error?: string;
}

export interface DirectoryBrowseResult {
  path: string;
  parent: string | null;
  canWrite: boolean;
  dirs: Array<{ name: string; path: string }>;
  quickRoots: Array<{ label: string; path: string }>;
}

export interface LocalDirEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
  size: number;
}

export interface LocalDirListing {
  path: string;
  parent: string;
  readable: boolean;
  entries: LocalDirEntry[];
}

export interface ServerInfoResponse {
  version: string;
  pid: number;
  hostname?: string;
  urls: string[];
  paths: { tmp: string };
}

export interface TokenUsageInfo {
  input: number;
  output: number;
  reasoning: number;
  cache: {
    read: number;
    write: number;
  };
}

export interface SessionRevertInfo {
  messageID: string;
  snapshot?: string;
  diff?: string;
}

export interface SessionInfo {
  id: string;
  parentID?: string;
  projectID: string;
  title?: string;
  agent?: string;
  model?: { id: string; providerID: string; variant?: string };
  cost?: number;
  tokens?: TokenUsageInfo;
  outcome?: "succeeded" | "failed" | "interrupted";
  archived?: boolean;
  revert?: SessionRevertInfo;
  time: {
    created: number;
    updated: number;
    busy?: number;
    idle?: number;
    viewed?: number;
    archived?: number;
  };
  location: {
    directory: string;
    workspaceID?: string;
  };
}

export type ToolStatus = "streaming" | "running" | "completed" | "error";

export interface TodoItem {
  content: string;
  status: "pending" | "in_progress" | "completed" | "cancelled";
}

export interface FileDiffInfo {
  file: string;
  patch: string;
  additions: number;
  deletions: number;
  status: "added" | "deleted" | "modified";
}

export interface ToolPart {
  type: "tool";
  id: string;
  name: string;
  state: {
    status: ToolStatus;
    input?: unknown;
    output?: unknown;
    content?: Array<{ type: string; text?: string }>;
    metadata?: {
      status?: string;
      exit?: number;
      truncated?: boolean;
      files?: FileDiffInfo[];
      todos?: TodoItem[];
      sessionID?: string;
      [key: string]: unknown;
    };
    error?: { type: string; message?: string };
  };
  time?: {
    created?: number;
    ran?: number;
    completed?: number;
  };
}

export interface TextPart {
  type: "text";
  text: string;
}

export interface ReasoningPart {
  type: "reasoning";
  text: string;
  time?: { created?: number; completed?: number };
}

export type AssistantPart = ToolPart | TextPart | ReasoningPart;

export interface UserMessage {
  id: string;
  type: "user";
  text: string;
  files?: Array<{
    uri?: string;
    url?: string;
    name?: string;
    filename?: string;
    mime?: string;
    description?: string;
    source?: { type: string; uri?: string };
  }>;
  agents?: Array<{ name: string }>;
  skills?: Array<{ id: string }>;
  time: { created: number };
}

export interface AssistantMessage {
  id: string;
  type: "assistant";
  agent: string;
  model: { id: string; providerID: string; variant?: string };
  content: AssistantPart[];
  finish?: string;
  cost?: number;
  tokens?: TokenUsageInfo;
  error?: { type: string; message?: string };
  time: { created: number; firstToken?: number; streamed?: number; completed?: number };
}

export interface SystemOrMarkerMessage {
  id: string;
  type:
    | "idle"
    | "system"
    | "synthetic"
    | "shell"
    | "compaction"
    | "agent-switched"
    | "model-switched"
    | "location-switched"
    | "skill";
  text?: string;
  description?: string;
  command?: string;
  status?: string;
  exit?: number;
  output?: { text?: string } | string;
  agent?: string;
  model?: { id: string; providerID: string; variant?: string };
  skill?: string;
  name?: string;
  summary?: string;
  cost?: number;
  tokens?: TokenUsageInfo;
  outcome?: string;
  time: { created: number; completed?: number };
}

export type SessionMessage = UserMessage | AssistantMessage | SystemOrMarkerMessage;

export interface PermissionRequest {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  save?: string[];
  metadata?: Record<string, unknown>;
  source?: { type: "tool"; messageID: string; id: string };
  message?: string;
}

export type PermissionReplyDecision = "once" | "always" | "reject";

export interface FormFieldOption {
  value: string;
  label: string;
  description?: string;
}

export interface FormWhenCondition {
  key: string;
  op: "eq" | "neq";
  value: string | number | boolean;
}

export interface FormFieldInfo {
  key: string;
  type: "string" | "number" | "integer" | "boolean" | "multiselect" | "external";
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  placeholder?: string;
  default?: unknown;
  options?: FormFieldOption[];
  custom?: boolean;
  url?: string;
  when?: FormWhenCondition[];
}

export interface PendingFormInfo {
  id: string;
  sessionID: string;
  title: string;
  metadata?: Record<string, unknown>;
  fields: FormFieldInfo[];
}

export interface ProviderInfo {
  id: string;
  name: string;
  activation: "auto" | "enabled" | "disabled";
  integrationID?: string;
}

export interface ModelInfo {
  id: string;
  modelID: string;
  providerID: string;
  name: string;
  type?: string;
  status: string;
  enabled: boolean;
  variants?: Array<{ id: string }>;
  experimental?: {
    defaultVariant?: string;
    promotion?: { factor: number; until: string };
  };
  limit: { context: number; input?: number; output: number };
  cost?: Array<{
    tier?: { type: "context"; size: number };
    input: number;
    output: number;
    cache?: { read: number; write: number };
  }>;
}

export interface IntegrationInfo {
  id: string;
  name: string;
  methods: Array<{ id: string; type: string; label?: string }>;
  connections?: Array<{ id: string; label?: string }>;
}

export interface FsEntry {
  name: string;
  path: string;
  type: "file" | "directory" | "symlink";
  size?: number;
}

export interface CommandInfo {
  name: string;
  description?: string;
}

export interface AgentInfo {
  id: string;
  name: string;
  description?: string;
  mode: "subagent" | "primary" | "all";
  hidden: boolean;
  color?: string;
  model?: { id: string; providerID: string; variant?: string };
}

export interface SkillInfo {
  id: string;
  name: string;
  description?: string;
  autoinvoke?: boolean;
  path: string;
  content: string;
}

export type McpServerStatus =
  | { status: "connected" }
  | { status: "pending" }
  | { status: "disabled" }
  | { status: "failed"; error: string }
  | { status: "needs_auth"; error: string };

export interface McpServerInfo {
  name: string;
  status: McpServerStatus;
  title?: string;
  integrationID?: string;
}

export interface McpResourceCatalog {
  resources: Array<{
    server: string;
    name: string;
    uri: string;
    description?: string;
    mimeType?: string;
  }>;
  templates: Array<{
    server: string;
    name: string;
    uriTemplate: string;
    description?: string;
    mimeType?: string;
  }>;
}

export type McpServerConfigInput =
  | {
      type: "local";
      command: string[];
      cwd?: string;
      environment?: Record<string, string>;
      disabled?: boolean;
    }
  | {
      type: "remote";
      url: string;
      headers?: Record<string, string>;
      disabled?: boolean;
    };

export interface PluginInfo {
  id?: string;
  source:
    | { type: "builtin" }
    | { type: "package"; target: string; version?: string; outdated?: true; updating?: true }
    | { type: "local"; path: string }
    | { type: "sdk" };
  features: {
    server?: true;
    tui?: true;
    rpc?: true;
    gui?: true;
  };
  state: { status: "active" } | { status: "failed"; error: string; ref?: string };
}

export interface ArtifactInfo {
  id: string;
  provider: string;
  sessionID?: string;
  title: string;
  entry: string;
  url: string;
  visibility?: "local" | "private" | "public";
  time: { created: number; updated: number };
}

export interface ArtifactContent {
  info: ArtifactInfo;
  files: Record<string, string>;
  omitted: Record<string, number>;
  source: "live" | "snapshot";
}

export interface ContextUsageBucket {
  id: string;
  tokens: number;
  count: number;
  items: Array<{ id: string; label: string; tokens: number; chars: number }>;
}

export interface ContextUsageInfo {
  sessionID: string;
  throughSeq: number;
  compacted: boolean;
  compactionCount: number;
  estimatedTotal: number;
  window: {
    measured: number;
    limit: number;
    compactionTrigger?: number;
    reserve?: number;
    lastOutput: number;
    lastReasoning: number;
    model?: { id: string; providerID: string; variant?: string };
  };
  cache: {
    last: { input: number; cacheRead: number; cacheWrite: number };
    session: { input: number; cacheRead: number; cacheWrite: number };
    misses: number;
  };
  buckets: ContextUsageBucket[];
}

export interface UsageLimitsInfo {
  workspace: { id: string; name?: string; usageURL: string };
  go?: {
    rolling: { percent: number; limited: boolean; resetsAt: number };
    weekly: { percent: number; limited: boolean; resetsAt: number };
    monthly: { percent: number; limited: boolean; resetsAt: number };
  };
  budgets: Array<{
    id: string;
    limit: number;
    spent: number;
    resetsAt: number;
  }>;
}

export interface OpencodeEvent {
  id: string;
  created?: number;
  type: string;
  location?: { directory: string };
  data: Record<string, any>;
}

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "up_to_date"
  | "available"
  | "downloading"
  | "verifying"
  | "permission_needed"
  | "ready_to_install"
  | "error";

export type AppEdition = "lite" | "hybrid" | "full";

export interface EditionAssetInfo {
  edition: AppEdition;
  label: string;
  summary: string;
  available: boolean;
  assetName: string;
  assetSize: number;
  assetSha256: string;
  downloadUrl: string;
  releaseUrl: string;
}

export interface EditionInfoSnapshot {
  currentEdition: AppEdition;
  currentVersion: string;
  latestVersion: string;
  bundled: string[];
  dbUi: string[];
  availableEditions: EditionAssetInfo[];
}

export type DevServerMode = "lamp" | "lite";
export type DevServerWebEngine = "apache" | "nginx" | "lighttpd" | "lite";
export type DevServerBindMode = "localhost" | "lan";
export type DevServerPhpProfile = "laravel-dev" | "hardened";
export type DevServerFramework = "auto" | "laravel" | "php";
export type DevServerServiceTarget = "all" | "apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb";
export type DevServerServiceAction = "start" | "start-ssl" | "stop" | "restart" | "reload";
export type DevServerLogService = "apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb" | "cloudflared" | "host";

export interface DevServerTunnelInfo {
  id: string;
  targetPort: number;
  publicUrl: string | null;
  running: boolean;
  pid: number | null;
  startedAt: number;
  error: string | null;
}

export interface DevServerEnginePorts {
  apache: { http: number; ssl: number };
  nginx: { http: number; ssl: number };
  lighttpd: { http: number; ssl: number };
  lite: { http: number };
}

export interface DevServerHost {
  name: string;
  engine?: DevServerWebEngine;
  port: number;
  sslPort: number;
  root: string;
  ssl: boolean;
  framework: DevServerFramework;
}

export interface DevServerEffectiveHost extends DevServerHost {
  engine: DevServerWebEngine;
  resolvedFramework: "laravel" | "php";
  docRoot: string;
  activePort?: number;
  autoFallback?: boolean;
  url: string;
  sslUrl: string;
}

export interface DevServerServiceStatus {
  id: "apache" | "nginx" | "lighttpd" | "php-fpm" | "mariadb" | "lite";
  installed: boolean;
  running: boolean;
  pid: number | null;
  port: number | null;
  sslPort: number | null;
  preferredPort?: number | null;
  activePort?: number | null;
  autoFallback?: boolean;
  reason?: string | null;
  url?: string | null;
  sslUrl?: string | null;
  version: string;
  socket?: string;
}

export interface DevServerInstallState {
  running: boolean;
  percent: number;
  step: string;
  total: number;
  lines: string[];
  error: string | null;
  ok: boolean | null;
  updatedAt: number;
}

export interface DevServerStatusSnapshot {
  config: {
    version: 1;
    mode: DevServerMode;
    defaultEngine?: DevServerWebEngine;
    autoPort?: boolean;
    enginePorts?: DevServerEnginePorts;
    bindMode: DevServerBindMode;
    phpProfile: DevServerPhpProfile;
    defaultPort: number;
    defaultSslPort: number;
    defaultRoot: string;
    sslAutoRenew: boolean;
    autoOpenBrowser?: boolean;
    mariadbRootPasswordSet: boolean;
    hasBlowfishSecret: boolean;
    hosts: DevServerHost[];
    updatedAt: number;
  };
  prefix: string;
  bindHost: string;
  services: {
    apache: DevServerServiceStatus;
    nginx?: DevServerServiceStatus;
    lighttpd?: DevServerServiceStatus;
    "php-fpm": DevServerServiceStatus;
    mariadb: DevServerServiceStatus;
    lite: DevServerServiceStatus;
  };
  composerVersion: string;
  ssl: {
    exists: boolean;
    expiresSoon: boolean;
    certPath: string;
    keyPath: string;
  };
  dbUi: {
    adminerInstalled: boolean;
    phpmyadminInstalled: boolean;
    adminerUrl: string;
    phpmyadminUrl: string;
  };
  pack: {
    edition: string;
    bundled: string[];
    dbUi: string[];
    missingPackages: string[];
  };
  cloudflared?: {
    installed: boolean;
    version: string;
  };
  tunnels?: DevServerTunnelInfo[];
  lastInstall?: DevServerInstallState;
  effectiveHosts: DevServerEffectiveHost[];
}

export interface AppUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  currentEdition?: AppEdition;
  targetEdition?: AppEdition | "";
  availableEditions?: EditionAssetInfo[];
  latestVersion: string;
  releaseName: string;
  releaseUrl: string;
  publishedAt: string;
  changelog: string;
  isPreRelease: boolean;
  assetName: string;
  assetSize: number;
  assetSha256: string;
  downloadUrl: string;
  downloadedBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  lastCheckedAt: number;
  autoCheck: boolean;
  skippedVersion: string;
  cachedApkVersion: string;
  cachedApkSize: number;
  canInstallUnknownApps: boolean;
  error: string | null;
  errorCode: string | null;
}

export type GithubAuthSource = "device" | "pat" | "gh-cli";
export type GithubAccountStatus = "connected" | "needs_reauth";

export interface GithubAccountPublic {
  id: string;
  login: string;
  name: string;
  email: string;
  avatarUrl: string;
  scopes: string[];
  source: GithubAuthSource;
  status: GithubAccountStatus;
  updatedAt: number;
}

export interface GithubAuthStatusSnapshot {
  connected: boolean;
  status: "disconnected" | "connected" | "needs_reauth";
  activeAccount: GithubAccountPublic | null;
  accounts: GithubAccountPublic[];
  oauthConfigured: boolean;
  oauthClientIdHint: string;
  ghCliAvailable: boolean;
  updatedAt: number;
  error?: string;
}

export interface GithubDeviceFlowStartResult {
  flowId: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface GithubDeviceFlowPollResult {
  status: "pending" | "slow_down" | "authorized" | "expired" | "denied" | "error";
  interval?: number;
  error?: string;
  authStatus?: GithubAuthStatusSnapshot;
}

// next19.md Phase 3: Local Git types
export interface GitFileEntry {
  path: string;
  oldPath?: string;
  code: string;
  group: "staged" | "unstaged" | "untracked" | "conflict";
}

export interface GitStatusSnapshot {
  isRepo: boolean;
  branch: string;
  upstream: string;
  ahead: number;
  behind: number;
  remoteUrl: string;
  ownerRepo: string;
  staged: GitFileEntry[];
  unstaged: GitFileEntry[];
  untracked: GitFileEntry[];
  conflicts: GitFileEntry[];
  totalChanges: number;
  dirty: boolean;
  branches: string[];
  updatedAt: number;
}

export interface GitDiffResult {
  path: string;
  staged: boolean;
  diff: string;
  truncated: boolean;
}

export interface GitCommitEntry {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  dateIso: string;
  relativeTime: string;
  subject: string;
}

export interface GitStashEntry {
  index: number;
  ref: string;
  message: string;
}

// next19.md Phase 4: Remote GitHub REST types
export interface GithubRateLimitInfo {
  limit: number;
  remaining: number;
  resetAt: number;
}

export interface GithubRepoItem {
  id: number;
  name: string;
  fullName: string;
  description: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  cloneUrl: string;
  stars: number;
  openIssues: number;
  language: string;
  updatedAt: string;
}

export interface GithubPrItem {
  number: number;
  title: string;
  state: string;
  draft: boolean;
  author: string;
  headRef: string;
  baseRef: string;
  htmlUrl: string;
  body: string;
  comments: number;
  createdAt: string;
  updatedAt: string;
  mergeable?: boolean | null;
}

export interface GithubPrFileItem {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch: string;
}

export interface GithubIssueItem {
  number: number;
  title: string;
  state: string;
  author: string;
  labels: string[];
  htmlUrl: string;
  body: string;
  comments: number;
  createdAt: string;
  updatedAt: string;
}

export interface GithubCiRunItem {
  id: number;
  name: string;
  workflowId: number;
  headBranch: string;
  headSha: string;
  status: string;
  conclusion: string | null;
  event: string;
  htmlUrl: string;
  runNumber: number;
  createdAt: string;
  updatedAt: string;
}

export interface GithubCiJobItem {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt: string;
  completedAt: string;
  steps: Array<{ name: string; status: string; conclusion: string | null }>;
}

export interface GithubReleaseItem {
  id: number;
  tagName: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  htmlUrl: string;
  publishedAt: string;
}
