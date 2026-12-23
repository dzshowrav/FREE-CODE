export interface BootstrapState {
  step: "check" | "extract_prefix" | "provision_runtime" | "install_opencode" | "ready" | "error";
  stepLabel: string;
  message: string;
  progress: number;
  ready: boolean;
  error: string | null;
}

export interface ServiceStatusInfo {
  status: "stopped" | "starting" | "running" | "idle" | "error";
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
  sharedPath: string;
  homeStoragePath: string;
  homeDir: string;
  workspaceDir: string;
  apiLevel: number;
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

export interface SessionInfo {
  id: string;
  projectID: string;
  title?: string;
  agent?: string;
  model?: { id: string; providerID: string; variant?: string };
  archived?: boolean;
  time: {
    created: number;
    updated: number;
    busy?: number;
    idle?: number;
  };
  location: {
    directory: string;
    workspaceID?: string;
  };
}

export type ToolStatus = "streaming" | "running" | "completed" | "error";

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
    content?: Array<{ type: string; text?: string }>;
    metadata?: {
      status?: string;
      exit?: number;
      truncated?: boolean;
      files?: FileDiffInfo[];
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
  time: { created: number };
}

export interface AssistantMessage {
  id: string;
  type: "assistant";
  agent: string;
  model: { id: string; providerID: string };
  content: AssistantPart[];
  finish?: string;
  error?: { type: string; message?: string };
  time: { created: number; firstToken?: number; streamed?: number; completed?: number };
}

export interface SystemOrMarkerMessage {
  id: string;
  type: "idle" | "system" | "synthetic" | "shell" | "compaction" | "agent-switched" | "model-switched" | "location-switched" | "skill";
  text?: string;
  description?: string;
  command?: string;
  outcome?: string;
  time: { created: number };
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
  limit: { context: number; input?: number; output: number };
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

export interface OpencodeEvent {
  id: string;
  created?: number;
  type: string;
  location?: { directory: string };
  data: Record<string, any>;
}
