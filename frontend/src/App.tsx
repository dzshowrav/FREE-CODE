import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Gauge,
  Menu,
  PanelLeftOpen,
  RefreshCw,
  ScrollText,
  Settings as SettingsIcon,
} from "lucide-react";
import {
  isFormNotFoundError,
  isPermissionNotFoundError,
  opencodeClient,
} from "./api/opencodeClient";
import { setHapticIntensity, triggerHaptic, type HapticIntensity } from "./utils/haptics";
import { nativeBridge } from "./bridge/nativeBridge";
import type {
  AgentInfo,
  AppUpdateState,
  ArtifactContent,
  ArtifactInfo,
  AssistantMessage,
  BootstrapState,
  CommandInfo,
  ContextUsageInfo,
  CustomProviderConfig,
  FileDiffInfo,
  FsEntry,
  GitCommitEntry,
  GithubAuthStatusSnapshot,
  GitStashEntry,
  GitStatusSnapshot,
  IntegrationInfo,
  McpResourceCatalog,
  McpServerConfigInput,
  McpServerInfo,
  ModelInfo,
  OpencodeEvent,
  PendingFormInfo,
  PermissionReplyDecision,
  PermissionRequest,
  PickedAttachment,
  PluginInfo,
  ProviderInfo,
  SavedProviderSummary,
  ServiceStatusInfo,
  SessionInfo,
  SessionMessage,
  SkillInfo,
  StorageStatusInfo,
  TokenUsageInfo,
  ToolPart,
  UsageLimitsInfo,
  WorkspaceState,
} from "./types/opencode";
import { BootstrapSplash } from "./components/BootstrapSplash";
import { LaunchSplash } from "./components/LaunchSplash";
import { CustomClipboardBar } from "./components/ui/CustomClipboardBar";
import { isFreeModel } from "./utils/modelPricing";
import { ChatThread } from "./components/ChatThread";
import { SessionDrawer } from "./components/SessionDrawer";
import type { SidebarPanelView } from "./components/sidebar/ActivityRail";
import type { LocalPreviewArtifact } from "./components/ArtifactPanel";
import type { PresentedFileItem } from "./components/PresentedFilesCard";
import type { InteractivePromptItem } from "./components/InteractivePromptCard";
import type { SuggestedInstallItem } from "./components/SuggestedInstallCard";
import { PermissionDialog } from "./components/PermissionDialog";
import { FormPromptDialog } from "./components/FormPromptDialog";
import { AttachmentSheet } from "./components/AttachmentSheet";
import { ModelPickerSheet } from "./components/ModelPickerSheet";
import { ContextUsageModal, formatTokenCount } from "./components/ContextUsageModal";
import type { HubTab, RegisteredToolInfo } from "./components/WorkspaceHubModal";
import type { LibrarySubTab } from "./components/LibraryHubView";
import { buildInstallByAiPrompt, type InstallByAiEntry } from "./utils/installByAiPrompt";
import type { SystemInstructionPreset } from "./components/SystemInstructionsModal";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";

// Lazy-load secondary heavy screens, drawers & modals to keep initial Android WebView boot fast
const ArtifactPanel = React.lazy(() =>
  import("./components/ArtifactPanel").then((m) => ({ default: m.ArtifactPanel })),
);
const WorkspaceWelcomeScreen = React.lazy(() =>
  import("./components/WorkspaceWelcomeScreen").then((m) => ({ default: m.WorkspaceWelcomeScreen })),
);
const SettingsScreen = React.lazy(() =>
  import("./components/SettingsScreen").then((m) => ({ default: m.SettingsScreen })),
);
const AppUpdateModal = React.lazy(() =>
  import("./components/AppUpdateModal").then((m) => ({ default: m.AppUpdateModal })),
);
const WorkspaceHubModal = React.lazy(() =>
  import("./components/WorkspaceHubModal").then((m) => ({ default: m.WorkspaceHubModal })),
);
const SystemInstructionsModal = React.lazy(() =>
  import("./components/SystemInstructionsModal").then((m) => ({ default: m.SystemInstructionsModal })),
);
const RuntimeControlModal = React.lazy(() =>
  import("./components/RuntimeControlModal").then((m) => ({ default: m.RuntimeControlModal })),
);
const TerminalDrawer = React.lazy(() =>
  import("./components/TerminalDrawer").then((m) => ({ default: m.TerminalDrawer })),
);
const DevServerPanel = React.lazy(() =>
  import("./components/devserver/DevServerPanel").then((m) => ({ default: m.DevServerPanel })),
);
const SessionInspectorModal = React.lazy(() =>
  import("./components/SessionInspectorModal").then((m) => ({ default: m.SessionInspectorModal })),
);
const SecurityCredentialsModal = React.lazy(() =>
  import("./components/SecurityCredentialsModal").then((m) => ({ default: m.SecurityCredentialsModal })),
);
const DevToolsModal = React.lazy(() =>
  import("./components/DevToolsModal").then((m) => ({ default: m.DevToolsModal })),
);
const StudioMediaModal = React.lazy(() =>
  import("./components/StudioMediaModal").then((m) => ({ default: m.StudioMediaModal })),
);
const RemoteSyncModal = React.lazy(() =>
  import("./components/RemoteSyncModal").then((m) => ({ default: m.RemoteSyncModal })),
);

const PanelLoadingFallback: React.FC = () => (
  <div className="flex h-full w-full items-center justify-center bg-[var(--fc-bg-canvas)] text-[12.5px] text-[var(--fc-text-muted)]">
    Loading...
  </div>
);
import { ConfirmActionModal } from "./components/ui/ConfirmActionModal";
import type { BuiltinSlashCommand } from "./components/SlashCommandSheet";
import { ToastStack, type ToastItem } from "./components/ui/ToastStack";
import { CommandPalette } from "./components/ui/CommandPalette";
import { Tooltip } from "./components/ui/Tooltip";
import {
  ACTIVE_EVENT_SET,
  EVENT_INVALIDATION_MAP,
  createKeyedDebouncer,
  type OpencodeEventName,
} from "./sync/opencodeEvents";
import type { RetryStateInfo } from "./components/RetryStatusBanner";
import type { ComposerPermissionMode } from "./components/composer/ComposerMetaBar";
import {
  loadPersistedTrayToasts,
  type TrayShellItem,
  type TrayToastItem,
} from "./components/composer/QueueTray";

type ActiveTab = "chat" | "settings";

const STORAGE_ACTIVE_SESSION = "freecode:activeSessionId";
const STORAGE_SIDEBAR_COLLAPSED = "freecode:sidebarCollapsed";
const STORAGE_THEME = "freecode:theme";
const STORAGE_MOTION = "freecode:motion";
const STORAGE_ACTIVE_MODEL = "freecode:activeModelRef";
const STORAGE_INSTR_PRESETS = "freecode:instructionPresets";
const STORAGE_INSTR_ACTIVE = "freecode:activeInstructionId";
const STORAGE_NARA_WEB_SEARCH = "freecode:naraWebSearch";

export const App: React.FC = () => {
  const [bootstrap, setBootstrap] = useState<BootstrapState>(() => nativeBridge.getBootstrapState());
  const [serviceStatus, setServiceStatus] = useState<ServiceStatusInfo>(() => nativeBridge.getServiceStatus());
  const prevServiceStatusRef = useRef<ServiceStatusInfo["status"]>(serviceStatus.status);
  const serviceEverStartedRef = useRef<boolean>(
    serviceStatus.status === "starting" ||
      serviceStatus.status === "running" ||
      serviceStatus.status === "idle",
  );
  if (
    serviceStatus.status === "starting" ||
    serviceStatus.status === "running" ||
    serviceStatus.status === "idle"
  ) {
    serviceEverStartedRef.current = true;
  }
  const [sseConnected, setSseConnected] = useState(false);
  const [initialHydrated, setInitialHydrated] = useState(false);
  const [launchSplashDismissed, setLaunchSplashDismissed] = useState(false);

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    const saved = localStorage.getItem(STORAGE_THEME);
    return saved === "dark" ? "dark" : "light";
  });
  const [motionPref, setMotionPref] = useState<"system" | "full" | "reduced">(() => {
    const saved = localStorage.getItem(STORAGE_MOTION);
    return saved === "full" || saved === "reduced" ? saved : "system";
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>("chat");
  const [drawerOpenMobile, setDrawerOpenMobile] = useState(false);
  const [sidebarCollapsedDesktop, setSidebarCollapsedDesktop] = useState<boolean>(
    () => localStorage.getItem(STORAGE_SIDEBAR_COLLAPSED) === "true",
  );
  const [sidebarView, setSidebarView] = useState<SidebarPanelView>(() => {
    const saved = localStorage.getItem("freecode:sidebar-view");
    return saved === "files" || saved === "github" || saved === "studio" || saved === "security"
      ? saved
      : "chats";
  });
  const [artifactOpen, setArtifactOpen] = useState(false);
  const [artifactInitialTab, setArtifactInitialTab] = useState<"artifacts" | "outputs" | "diffs" | "files">("artifacts");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [contextModalOpen, setContextModalOpen] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [hubTab, setHubTab] = useState<HubTab>("tools");
  const [librarySubTab, setLibrarySubTab] = useState<LibrarySubTab>("mcp");
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [runtimeOpen, setRuntimeOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [devServerOpen, setDevServerOpen] = useState(false);
  const [devServerRunning, setDevServerRunning] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [remoteOpen, setRemoteOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: "delete"; messageId: string; role: "user" | "assistant" }
    | { kind: "undo"; messageId: string }
    | { kind: "shell"; command: string }
    | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [liveStreamStats, setLiveStreamStats] = useState<{
    estimatedOutputTokens: number;
    tokensPerSec: number;
  }>({ estimatedOutputTokens: 0, tokensPerSec: 0 });
  const [retryState, setRetryState] = useState<RetryStateInfo | null>(null);
  const [permissionMode, setPermissionMode] = useState<ComposerPermissionMode>("ask");
  const permissionModeRef = useRef<ComposerPermissionMode>("ask");
  permissionModeRef.current = permissionMode;
  const [gitState, setGitState] = useState<{
    isRepo: boolean;
    current: string;
    branches: string[];
    dirty: boolean;
  }>({ isRepo: false, current: "", branches: [], dirty: false });
  const [trayShells, setTrayShells] = useState<TrayShellItem[]>([]);
  const [trayToasts, setTrayToasts] = useState<TrayToastItem[]>(() => loadPersistedTrayToasts());

  const loadComposerMeta = useCallback(async () => {
    try {
      const [mode, git] = await Promise.all([
        opencodeClient.getPermissionMode().catch(() => permissionModeRef.current),
        opencodeClient.getGitBranches().catch(() => ({
          isRepo: false,
          current: "",
          branches: [],
          dirty: false,
        })),
      ]);
      setPermissionMode(mode);
      setGitState(git);
    } catch {
      // Keep safe defaults offline
    }
  }, []);

  useEffect(() => {
    if (sseConnected) {
      void loadComposerMeta();
    }
  }, [sseConnected, loadComposerMeta]);
  const streamCharsRef = useRef(0);
  const streamStartMsRef = useRef(0);
  const sessionStartTimesRef = useRef<Map<string, number>>(new Map());
  const streamRafRef = useRef<number | null>(null);
  const [instructionPresets, setInstructionPresets] = useState<SystemInstructionPreset[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_INSTR_PRESETS);
      return raw ? (JSON.parse(raw) as SystemInstructionPreset[]) : [];
    } catch {
      return [];
    }
  });
  const [activeInstructionId, setActiveInstructionId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_INSTR_ACTIVE),
  );
  const [registeredTools, setRegisteredTools] = useState<RegisteredToolInfo[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageStatusInfo>(() => nativeBridge.getStorageStatus());

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_ACTIVE_SESSION),
  );
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [runningSessions, setRunningSessions] = useState<Set<string>>(() => new Set());
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);
  const [externalDraftInsert, setExternalDraftInsert] = useState<string | undefined>(undefined);

  // Workspace, diffs & artifacts
  const [diffs, setDiffs] = useState<FileDiffInfo[]>([]);
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>(() => {
    const nativeWs = nativeBridge.getActiveWorkspace();
    return {
      version: 1,
      activeRoot: nativeWs.path || "",
      activeName: nativeWs.name || "workspace",
      firstRunCompleted: Boolean(nativeWs.firstRunCompleted),
      lastSelectedAt: Date.now(),
      workspaces: [],
    };
  });
  const [showWelcomeScreen, setShowWelcomeScreen] = useState(false);
  const activeWorkspaceRootRef = useRef<string>(workspaceState.activeRoot || "");
  useEffect(() => {
    activeWorkspaceRootRef.current = workspaceState.activeRoot || "";
  }, [workspaceState.activeRoot]);

  // Hydrate workspace registry & push native storage report to backend whenever connected
  useEffect(() => {
    if (!sseConnected) return;
    void opencodeClient
      .getWorkspaceState()
      .then((ws) => {
        if (ws && Array.isArray(ws.workspaces)) {
          setWorkspaceState(ws);
          if (ws.activeRoot) {
            activeWorkspaceRootRef.current = ws.activeRoot;
            opencodeClient.setWorkspaceDir(ws.activeRoot);
          }
        }
      })
      .catch(() => {});
    void opencodeClient
      .getHaptics()
      .then((hp) => {
        if (hp?.intensity) setHapticIntensity(hp.intensity);
      })
      .catch(() => {});
    const report = nativeBridge.getFullStorageReport();
    setStorageStatus(report);
    void opencodeClient.syncStorageReportApi(report).catch(() => {});
  }, [sseConnected]);
  const [presentedFiles, setPresentedFiles] = useState<PresentedFileItem[]>([]);
  const [sessionPrompts, setSessionPrompts] = useState<InteractivePromptItem[]>([]);
  const [submittingPromptId, setSubmittingPromptId] = useState<string | null>(null);
  const [pendingPromptSessions, setPendingPromptSessions] = useState<Set<string>>(() => new Set());
  const [sessionSuggestions, setSessionSuggestions] = useState<SuggestedInstallItem[]>([]);
  const [files, setFiles] = useState<FsEntry[]>([]);
  const [currentBrowseDir, setCurrentBrowseDir] = useState("");
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactInfo[]>([]);
  const [activeArtifact, setActiveArtifact] = useState<ArtifactContent | null>(null);
  const [localPreview, setLocalPreview] = useState<LocalPreviewArtifact | null>(null);

  // Models, Providers, Agents, Commands, Skills, MCP, Plugins, Usage
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationInfo[]>([]);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [serverCommands, setServerCommands] = useState<CommandInfo[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerInfo[]>([]);
  const [mcpResources, setMcpResources] = useState<McpResourceCatalog>({ resources: [], templates: [] });
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [contextUsage, setContextUsage] = useState<ContextUsageInfo | null>(null);
  const [usageLimits, setUsageLimits] = useState<UsageLimitsInfo | null>(null);

  const [savedProviders, setSavedProviders] = useState<SavedProviderSummary[]>(() =>
    nativeBridge.listSavedProviders(),
  );
  const [customProviders, setCustomProviders] = useState<CustomProviderConfig[]>([]);
  const [naraWebSearch, setNaraWebSearch] = useState<boolean>(
    () => localStorage.getItem(STORAGE_NARA_WEB_SEARCH) === "true",
  );
  const [activeModelRef, setActiveModelRef] = useState<string>(
    () => localStorage.getItem(STORAGE_ACTIVE_MODEL) ?? "",
  );
  const [activeVariant, setActiveVariant] = useState<string | undefined>(undefined);
  const [activeAgentId, setActiveAgentId] = useState<string>("build");
  const [logs, setLogs] = useState<string[]>([]);

  const [pendingPermissions, setPendingPermissions] = useState<PermissionRequest[]>([]);
  const [replyingPermission, setReplyingPermission] = useState(false);
  const [expandedPermissionId, setExpandedPermissionId] = useState<string | null>(null);
  const [pendingForms, setPendingForms] = useState<PendingFormInfo[]>([]);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [expandedFormId, setExpandedFormId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [compactionDelta, setCompactionDelta] = useState("");
  const [compactionError, setCompactionError] = useState<string | null>(null);
  const [sseReconnectTick, setSseReconnectTick] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [appUpdateState, setAppUpdateState] = useState<AppUpdateState | null>(() =>
    nativeBridge.getAppUpdateState(),
  );
  const [githubAuth, setGithubAuth] = useState<GithubAuthStatusSnapshot | null>(() => {
    try {
      const raw = nativeBridge.getGithubAuthMeta();
      if (!raw) return null;
      const parsed = JSON.parse(raw) as GithubAuthStatusSnapshot;
      return parsed && typeof parsed.status === "string" ? parsed : null;
    } catch {
      return null;
    }
  });
  const applyGithubAuth = useCallback((next: GithubAuthStatusSnapshot) => {
    setGithubAuth(next);
    try {
      if (next.status === "disconnected") {
        nativeBridge.clearGithubAuthMeta();
      } else {
        nativeBridge.syncGithubAuthMeta(
          JSON.stringify({
            connected: next.connected,
            status: next.status,
            oauthConfigured: next.oauthConfigured,
            updatedAt: next.updatedAt,
            activeAccount: next.activeAccount,
          }),
        );
      }
    } catch {
      // Non-fatal mirror sync
    }
  }, []);
  const [gitStatus, setGitStatus] = useState<GitStatusSnapshot | null>(null);
  const [gitCommits, setGitCommits] = useState<GitCommitEntry[]>([]);
  const [gitStashes, setGitStashes] = useState<GitStashEntry[]>([]);
  const [gitLoading, setGitLoading] = useState(false);
  const [ciFailed, setCiFailed] = useState(false);
  const [githubRefreshSignal, setGithubRefreshSignal] = useState(0);
  const [prefillDraft, setPrefillDraft] = useState<{ nonce: number; text: string } | null>(null);

  const applyGitStatus = useCallback((next: GitStatusSnapshot) => {
    setGitStatus(next);
    setGitState({
      isRepo: next.isRepo,
      current: next.branch,
      branches: next.branches,
      dirty: next.dirty,
    });
  }, []);

  const refreshGitAll = useCallback(async () => {
    setGitLoading(true);
    try {
      const st = await opencodeClient.getGitStatus();
      applyGitStatus(st);
      if (st.isRepo) {
        const [log, stashList] = await Promise.all([
          opencodeClient.getGitLog(40).catch(() => []),
          opencodeClient.listGitStashes().catch(() => []),
        ]);
        setGitCommits(log);
        setGitStashes(stashList);
      } else {
        setGitCommits([]);
        setGitStashes([]);
      }
    } catch {
      // Keep prior state cleanly when backend is offline
    } finally {
      setGitLoading(false);
    }
  }, [applyGitStatus]);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [dismissedUpdateBannerVer, setDismissedUpdateBannerVer] = useState<string>("");

  const activeSessionRef = useRef<string | null>(activeSessionId);
  activeSessionRef.current = activeSessionId;

  useEffect(() => {
    const onUpdateState = (ev: Event) => {
      const detail = (ev as CustomEvent<AppUpdateState>).detail;
      if (detail && typeof detail.status === "string") {
        setAppUpdateState(detail);
      }
    };
    window.addEventListener("freecode:update-state", onUpdateState);
    const initial = nativeBridge.getAppUpdateState();
    if (initial) setAppUpdateState(initial);
    return () => window.removeEventListener("freecode:update-state", onUpdateState);
  }, []);

  const activeWsRoot = workspaceState.activeRoot;
  useEffect(() => {
    if (serviceStatus.status === "running" || serviceStatus.status === "idle") {
      void opencodeClient.getGithubAuthStatus().then(applyGithubAuth).catch(() => {});
      void refreshGitAll();
    }
  }, [serviceStatus.status, activeWsRoot, refreshGitAll, applyGithubAuth]);

  const hasVisibleAppUpdate = Boolean(
    appUpdateState &&
      appUpdateState.latestVersion &&
      appUpdateState.latestVersion !== appUpdateState.skippedVersion &&
      ["available", "downloading", "verifying", "permission_needed", "ready_to_install"].includes(
        appUpdateState.status,
      ),
  );
  const showUpdateBanner =
    hasVisibleAppUpdate &&
    appUpdateState!.latestVersion !== dismissedUpdateBannerVer &&
    activeTab === "chat";
  const importedMcpSignaturesRef = useRef<Map<string, string>>(new Map());
  const syncDebouncerRef = useRef(createKeyedDebouncer(200));
  const wasSseConnectedRef = useRef(false);
  const runningSessionsRef = useRef<Set<string>>(new Set());
  const lastMessagesSyncRef = useRef<{ sessionId: string; at: number }>({ sessionId: "", at: 0 });
  useEffect(() => {
    runningSessionsRef.current = runningSessions;
  }, [runningSessions]);

  // Safety-net reconciliation while a turn is actively running so a slow device
  // or transient SSE drop during reload never leaves a pending approval dock hidden.
  const isActiveSessionStreaming = Boolean(activeSessionId && runningSessions.has(activeSessionId));
  useEffect(() => {
    if (!activeSessionId || !isActiveSessionStreaming) return;
    let cancelled = false;
    const poll = () => {
      if (cancelled || permissionModeRef.current !== "ask") return;
      void opencodeClient
        .listPendingPermissions(activeSessionId)
        .then((perms) => {
          if (cancelled || !Array.isArray(perms)) return;
          setPendingPermissions((prev) => {
            if (
              prev.length === perms.length &&
              prev.every((p, idx) => p.id === perms[idx]?.id)
            ) {
              return prev;
            }
            return perms;
          });
        })
        .catch(() => {});
    };
    const timer = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeSessionId, isActiveSessionStreaming]);

  const syncConnectionFromNative = useCallback(() => {
    const conn = nativeBridge.getServerConnectionInfo();
    opencodeClient.configure(conn.url, conn.authHeader, conn.workspaceDir);
    return conn;
  }, []);

  const composerVisibleRef = useRef<boolean>(true);

  const pushToast = useCallback((message: string, tone: ToastItem["tone"] = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (composerVisibleRef.current) {
      const durationMs = tone === "danger" ? 4500 : 3200;
      setTrayToasts((prev) => [
        { id, message, tone, createdAt: Date.now(), durationMs },
        ...prev.slice(0, 9),
      ]);
      setTimeout(() => {
        setTrayToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs + 150);
      return;
    }
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(STORAGE_THEME, theme);
    nativeBridge.setSystemBarTheme(theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE_MOTION, motionPref);
    const systemReduced = nativeBridge.isSystemReduceAnimationsEnabled();
    const effectiveReduced =
      motionPref === "reduced" || (motionPref === "system" && systemReduced);
    document.documentElement.setAttribute("data-motion", effectiveReduced ? "reduced" : "full");
  }, [motionPref]);

  useEffect(() => {
    localStorage.setItem(STORAGE_SIDEBAR_COLLAPSED, String(sidebarCollapsedDesktop));
  }, [sidebarCollapsedDesktop]);

  useEffect(() => {
    if (activeSessionId) {
      localStorage.setItem(STORAGE_ACTIVE_SESSION, activeSessionId);
    } else {
      localStorage.removeItem(STORAGE_ACTIVE_SESSION);
    }
  }, [activeSessionId]);

  const activeInstruction = useMemo(
    () => instructionPresets.find((p) => p.id === activeInstructionId) ?? null,
    [instructionPresets, activeInstructionId],
  );

  const syncGlobalInstructions = useCallback(
    (content: string) => {
      nativeBridge.saveGlobalInstructions(content);
      const home = storageStatus.homeDir;
      if (home) {
        void opencodeClient
          .writeFileText(`${home}/.config/opencode/FREECODE_INSTRUCTIONS.md`, content.trim() ? `${content}\n` : "")
          .catch(() => {});
      }
    },
    [storageStatus.homeDir],
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_INSTR_PRESETS, JSON.stringify(instructionPresets));
    } catch {
      // Ignore quota errors
    }
  }, [instructionPresets]);

  useEffect(() => {
    if (activeInstructionId) {
      localStorage.setItem(STORAGE_INSTR_ACTIVE, activeInstructionId);
    } else {
      localStorage.removeItem(STORAGE_INSTR_ACTIVE);
    }
    syncGlobalInstructions(activeInstruction?.content ?? "");
  }, [activeInstructionId, activeInstruction?.content, syncGlobalInstructions]);

  useEffect(() => {
    window.__freeCodeHandleBack = () => {
      if (confirmAction) {
        setConfirmAction(null);
        return true;
      }
      if (remoteOpen) {
        setRemoteOpen(false);
        return true;
      }
      if (studioOpen) {
        setStudioOpen(false);
        return true;
      }
      if (devToolsOpen) {
        setDevToolsOpen(false);
        return true;
      }
      if (devServerOpen) {
        setDevServerOpen(false);
        return true;
      }
      if (securityOpen) {
        setSecurityOpen(false);
        return true;
      }
      if (inspectorOpen) {
        setInspectorOpen(false);
        return true;
      }
      if (runtimeOpen) {
        setRuntimeOpen(false);
        setTerminalOpen(false);
        return true;
      }
      if (instructionsOpen) {
        setInstructionsOpen(false);
        return true;
      }
      if (hubOpen) {
        setHubOpen(false);
        return true;
      }
      if (contextModalOpen) {
        setContextModalOpen(false);
        return true;
      }
      if (paletteOpen) {
        setPaletteOpen(false);
        return true;
      }
      if (modelModalOpen) {
        setModelModalOpen(false);
        return true;
      }
      if (attachSheetOpen) {
        setAttachSheetOpen(false);
        return true;
      }
      if (drawerOpenMobile) {
        setDrawerOpenMobile(false);
        return true;
      }
      if (artifactOpen) {
        setArtifactOpen(false);
        return true;
      }
      if (activeTab === "settings") {
        setActiveTab("chat");
        return true;
      }
      return false;
    };
  }, [
    confirmAction,
    remoteOpen,
    studioOpen,
    devToolsOpen,
    devServerOpen,
    securityOpen,
    inspectorOpen,
    runtimeOpen,
    instructionsOpen,
    hubOpen,
    contextModalOpen,
    paletteOpen,
    modelModalOpen,
    attachSheetOpen,
    drawerOpenMobile,
    artifactOpen,
    activeTab,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setBootstrap(nativeBridge.getBootstrapState());
    setServiceStatus(nativeBridge.getServiceStatus());
    setStorageStatus(nativeBridge.getStorageStatus());
    syncConnectionFromNative();

    const onBoot = (e: Event) => {
      const detail = (e as CustomEvent<BootstrapState>).detail;
      if (detail) setBootstrap(detail);
    };
    const onSvc = (e: Event) => {
      const detail = (e as CustomEvent<ServiceStatusInfo>).detail;
      if (detail) {
        const prev = prevServiceStatusRef.current;
        prevServiceStatusRef.current = detail.status;
        setServiceStatus(detail);
        setLogs(nativeBridge.getRecentLogs());
        syncConnectionFromNative();
        // Auto-reconnect SSE & reload metadata seamlessly once restart finishes without tearing down UI
        if (
          (prev === "restarting" || prev === "starting") &&
          (detail.status === "running" || detail.status === "idle")
        ) {
          setSseReconnectTick((n) => n + 1);
          pushToast("FREE-CODE engine is back online", "success");
        }
      }
    };
    const onStorage = (e: Event) => {
      const detail = (e as CustomEvent<StorageStatusInfo>).detail;
      if (detail) {
        setStorageStatus(detail);
        void opencodeClient.syncStorageReportApi(detail).catch(() => {});
      }
    };
    const onPicked = (e: Event) => {
      const att = (e as CustomEvent<PickedAttachment>).detail;
      if (att) {
        setAttachments((prev) => [...prev, att]);
        pushToast(`Attached ${att.name}`, "success");
      }
    };
    const onAttachError = (e: Event) => {
      const detail = (e as CustomEvent<{ error?: string }>).detail;
      if (detail?.error) pushToast(detail.error, "danger");
    };
    const onAgentLog = (e: Event) => {
      const detail = (e as CustomEvent<{ line?: string }>).detail;
      if (detail?.line) {
        setLogs((prev) => [...prev.slice(-149), detail.line!]);
      }
    };
    const onNativeConfigChanged = () => {
      syncDebouncerRef.current.schedule("native-config", () => {
        void loadCapabilities();
        void refreshMetadata(false);
      });
    };
    const onNativeKeystoreChanged = () => {
      setSavedProviders(nativeBridge.listSavedProviders());
      syncDebouncerRef.current.schedule("native-keystore", () => {
        void refreshMetadata(false);
      });
    };
    const onNativeWorkspaceChanged = () => {
      syncDebouncerRef.current.schedule("native-workspace", () => {
        void loadWorkspaceArtifacts(activeSessionRef.current);
        void loadCapabilities();
      });
    };
    window.addEventListener("freecode:bootstrap", onBoot);
    window.addEventListener("freecode:service-status", onSvc);
    window.addEventListener("freecode:storage-status", onStorage);
    window.addEventListener("freecode:file-picked", onPicked);
    window.addEventListener("freecode:attachment-error", onAttachError);
    window.addEventListener("freecode:agent-log", onAgentLog);
    window.addEventListener("freecode:config-file-changed", onNativeConfigChanged);
    window.addEventListener("freecode:keystore-changed", onNativeKeystoreChanged);
    window.addEventListener("freecode:workspace-changed", onNativeWorkspaceChanged);
    return () => {
      window.removeEventListener("freecode:bootstrap", onBoot);
      window.removeEventListener("freecode:service-status", onSvc);
      window.removeEventListener("freecode:storage-status", onStorage);
      window.removeEventListener("freecode:file-picked", onPicked);
      window.removeEventListener("freecode:attachment-error", onAttachError);
      window.removeEventListener("freecode:agent-log", onAgentLog);
      window.removeEventListener("freecode:config-file-changed", onNativeConfigChanged);
      window.removeEventListener("freecode:keystore-changed", onNativeKeystoreChanged);
      window.removeEventListener("freecode:workspace-changed", onNativeWorkspaceChanged);
    };
  }, [pushToast, syncConnectionFromNative]);

  const loadWorkspaceArtifacts = useCallback(
    async (sessionId: string | null, dirPath = currentBrowseDir) => {
      try {
        const [fileEntries, diffEntries, artifactList] = await Promise.all([
          opencodeClient.listFiles(dirPath || undefined).catch(() => [] as FsEntry[]),
          sessionId
            ? opencodeClient.listSessionDiffs(sessionId).catch(() => [] as FileDiffInfo[])
            : Promise.resolve([]),
          opencodeClient.listArtifacts(sessionId || undefined).catch(() => [] as ArtifactInfo[]),
        ]);
        setFiles(fileEntries);
        if (diffEntries.length > 0) setDiffs(diffEntries);
        setArtifacts(artifactList);
      } catch {
        // Ignore transient boot errors
      }
    },
    [currentBrowseDir],
  );

  const applyWorkspaceUpdate = useCallback(
    (wsData: WorkspaceState) => {
      if (!wsData || !Array.isArray(wsData.workspaces)) return;
      const prevNorm = (activeWorkspaceRootRef.current || "").replace(/\/+$/, "");
      const nextRoot = wsData.activeRoot || "";
      const nextNorm = nextRoot.replace(/\/+$/, "");
      setWorkspaceState(wsData);
      if (!nextRoot) return;
      activeWorkspaceRootRef.current = nextRoot;
      opencodeClient.setWorkspaceDir(nextRoot);
      if (prevNorm === nextNorm) return;
      nativeBridge.setActiveWorkspace(nextRoot, wsData.activeName);
      setCurrentBrowseDir("");
      const switchedRoot = Boolean(prevNorm && prevNorm !== nextNorm);
      if (switchedRoot) {
        activeSessionRef.current = null;
        setActiveSessionId(null);
        localStorage.removeItem(STORAGE_ACTIVE_SESSION);
        setMessages([]);
        setDiffs([]);
        setPresentedFiles([]);
        setSessionPrompts([]);
        setSessionSuggestions([]);
        setPendingPermissions([]);
        setPendingForms([]);
        setExpandedPermissionId(null);
        setExpandedFormId(null);
        setContextUsage(null);
        setCompacting(false);
        setCompactionError(null);
        void loadWorkspaceArtifacts(null, "");
        void loadComposerMeta();
        const label = wsData.activeName || nextNorm.split("/").pop() || "workspace";
        pushToast(`Switched root to ${label} — next message starts there`, "info");
      } else {
        void loadWorkspaceArtifacts(activeSessionRef.current, "");
        void loadComposerMeta();
      }
    },
    [loadComposerMeta, loadWorkspaceArtifacts, pushToast],
  );

  const persistMcpToConfig = useCallback(
    async (name: string, cfg: McpServerConfigInput | null) => {
      const docs = await opencodeClient.getConfig().catch(() => []);
      const globalDoc = docs.find((d) => d.type === "document" && d.path && d.path.includes(".config/opencode"));
      const configPath =
        globalDoc?.path ||
        (storageStatus.homeDir ? `${storageStatus.homeDir}/.config/opencode/opencode.json` : "opencode.json");
      const baseInfo: Record<string, unknown> = globalDoc?.info ? { ...globalDoc.info } : {};
      const mcpBlock: Record<string, unknown> =
        typeof baseInfo.mcp === "object" && baseInfo.mcp !== null
          ? { ...(baseInfo.mcp as Record<string, unknown>) }
          : {};
      const servers: Record<string, unknown> =
        typeof mcpBlock.servers === "object" && mcpBlock.servers !== null
          ? { ...(mcpBlock.servers as Record<string, unknown>) }
          : {};
      if (cfg) {
        servers[name] = cfg;
      } else {
        delete servers[name];
      }
      baseInfo.mcp = { ...mcpBlock, servers };
      await opencodeClient.writeFileText(configPath, JSON.stringify(baseInfo, null, 2) + "\n");
    },
    [storageStatus.homeDir],
  );

  const syncMcpJsonConfigs = useCallback(
    async (existingServers: McpServerInfo[] = [], manualToast = false): Promise<number> => {
      const wsDir = (opencodeClient.getWorkspaceDir() || storageStatus.workspaceDir || "").replace(/\/+$/, "");
      const homeDir = (storageStatus.homeDir || "").replace(/\/+$/, "");
      const candidates = Array.from(
        new Set(
          [
            wsDir ? `${wsDir}/mcp.json` : "",
            wsDir ? `${wsDir}/.mcp.json` : "",
            wsDir ? `${wsDir}/.opencode/mcp.json` : "",
            homeDir ? `${homeDir}/mcp.json` : "",
            homeDir ? `${homeDir}/.mcp.json` : "",
            homeDir ? `${homeDir}/.claude.json` : "",
          ].filter(Boolean),
        ),
      );

      let imported = 0;
      for (const filePath of candidates) {
        const raw = nativeBridge.readLocalFileText(filePath);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          const mcpRoot =
            typeof parsed.mcpServers === "object" && parsed.mcpServers !== null
              ? (parsed.mcpServers as Record<string, unknown>)
              : typeof (parsed.mcp as Record<string, unknown> | undefined)?.servers === "object"
                ? ((parsed.mcp as Record<string, unknown>).servers as Record<string, unknown>)
                : null;
          if (!mcpRoot) continue;

          for (const [rawName, val] of Object.entries(mcpRoot)) {
            if (!val || typeof val !== "object") continue;
            const entry = val as Record<string, unknown>;
            const name = rawName.trim().replace(/[^a-zA-Z0-9_-]/g, "-");
            if (!name) continue;

            let cfg: McpServerConfigInput | null = null;
            if (typeof entry.command === "string" && entry.command.trim()) {
              const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
              const envObj =
                typeof entry.env === "object" && entry.env !== null
                  ? (entry.env as Record<string, string>)
                  : typeof entry.environment === "object" && entry.environment !== null
                    ? (entry.environment as Record<string, string>)
                    : undefined;
              cfg = {
                type: "local",
                command: [entry.command.trim(), ...args],
                ...(envObj ? { environment: envObj } : {}),
                ...(typeof entry.cwd === "string" && entry.cwd.trim() ? { cwd: entry.cwd.trim() } : {}),
              };
            } else if (Array.isArray(entry.command) && entry.command.length > 0) {
              const envObj =
                typeof entry.env === "object" && entry.env !== null
                  ? (entry.env as Record<string, string>)
                  : typeof entry.environment === "object" && entry.environment !== null
                    ? (entry.environment as Record<string, string>)
                    : undefined;
              cfg = {
                type: "local",
                command: entry.command.map(String),
                ...(envObj ? { environment: envObj } : {}),
              };
            } else if (typeof entry.url === "string" && entry.url.trim()) {
              cfg = {
                type: "remote",
                url: entry.url.trim(),
                ...(typeof entry.headers === "object" && entry.headers !== null
                  ? { headers: entry.headers as Record<string, string> }
                  : {}),
              };
            }
            if (!cfg) continue;

            const sig = JSON.stringify(cfg);
            const alreadyConnected = existingServers.some(
              (s) => s.name === name && s.status?.status === "connected",
            );
            if (!manualToast && importedMcpSignaturesRef.current.get(name) === sig && alreadyConnected) {
              continue;
            }
            if (manualToast || importedMcpSignaturesRef.current.get(name) !== sig || !existingServers.some((s) => s.name === name)) {
              await persistMcpToConfig(name, cfg).catch(() => {});
              await opencodeClient.addMcpServer(name, cfg);
              await opencodeClient.connectMcpServer(name).catch(() => {});
              importedMcpSignaturesRef.current.set(name, sig);
              imported += 1;
            }
          }
        } catch {
          // Ignore invalid JSON config candidate
        }
      }

      if (imported > 0) {
        const [refreshedMcp, refreshedRes] = await Promise.all([
          opencodeClient.listMcpServers().catch(() => [] as McpServerInfo[]),
          opencodeClient.listMcpResources().catch(() => ({ resources: [], templates: [] })),
        ]);
        setMcpServers(refreshedMcp);
        setMcpResources(refreshedRes);
        if (manualToast) {
          pushToast(`Imported & connected ${imported} MCP server${imported === 1 ? "" : "s"} from mcp.json`, "success");
        }
      } else if (manualToast) {
        pushToast("No new MCP entries found in mcp.json / .mcp.json", "info");
      }
      return imported;
    },
    [persistMcpToConfig, pushToast, storageStatus.homeDir, storageStatus.workspaceDir],
  );

  const capabilitiesFollowupRef = useRef<number | null>(null);
  const loadCapabilities = useCallback(async () => {
    const sid = activeSessionRef.current;
    const [agList, cmdList, skList, mcpList, mcpRes, plList, limits, toolList] = await Promise.all([
      opencodeClient.listAgents().catch(() => [] as AgentInfo[]),
      opencodeClient.listCommands().catch(() => [] as CommandInfo[]),
      opencodeClient.listSkills().catch(() => [] as SkillInfo[]),
      opencodeClient.listMcpServers().catch(() => [] as McpServerInfo[]),
      opencodeClient.listMcpResources().catch(() => ({ resources: [], templates: [] })),
      opencodeClient.listPlugins().catch(() => [] as PluginInfo[]),
      opencodeClient.getUsageLimits().catch(() => null),
      sid
        ? opencodeClient.getSessionContextTools(sid).catch(() => [] as RegisteredToolInfo[])
        : Promise.resolve([] as RegisteredToolInfo[]),
    ]);
    setAgents(agList);
    setServerCommands(cmdList);
    setSkills(skList);
    setMcpServers(mcpList);
    setMcpResources(mcpRes);
    setPlugins(plList);
    if (limits) setUsageLimits(limits);
    if (toolList.length > 0) {
      setRegisteredTools(toolList);
    } else {
      const fallbackTools = await opencodeClient.listExperimentalTools();
      if (fallbackTools.length > 0) setRegisteredTools(fallbackTools);
    }
    void syncMcpJsonConfigs(mcpList, false);
  }, [syncMcpJsonConfigs]);

  // Follow-up refresh catches async OpenCode location reloads without manual restart
  const refreshCapabilitiesLive = useCallback(() => {
    void loadCapabilities();
    if (capabilitiesFollowupRef.current !== null) {
      window.clearTimeout(capabilitiesFollowupRef.current);
    }
    capabilitiesFollowupRef.current = window.setTimeout(() => {
      capabilitiesFollowupRef.current = null;
      void loadCapabilities();
    }, 850);
  }, [loadCapabilities]);

  const loadSessionMessages = useCallback(
    async (sessionId: string, options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      const now = Date.now();
      // Dedupe overlapping background syncs (e.g. reconnect-sync + server.connected firing together)
      if (
        silent &&
        lastMessagesSyncRef.current.sessionId === sessionId &&
        now - lastMessagesSyncRef.current.at < 1500
      ) {
        return;
      }
      if (!silent) {
        setLoadingMessages(true);
      }
      try {
        const [msgs, perms, formsList, diffEntries, ctxUsage, presentedList, promptList, sugList] = await Promise.all([
          opencodeClient.listMessages(sessionId),
          opencodeClient.listPendingPermissions(sessionId).catch(() => null),
          opencodeClient.listPendingForms(sessionId).catch(() => null),
          opencodeClient.listSessionDiffs(sessionId).catch(() => [] as FileDiffInfo[]),
          opencodeClient.getSessionContextUsage(sessionId).catch(() => null),
          opencodeClient.listPresentedFiles(sessionId).catch(() => [] as PresentedFileItem[]),
          opencodeClient.listSessionPrompts(sessionId).catch(() => [] as InteractivePromptItem[]),
          opencodeClient.listSessionSuggestions(sessionId).catch(() => [] as SuggestedInstallItem[]),
        ]);
        lastMessagesSyncRef.current = { sessionId, at: Date.now() };
        const isStreamingNow = runningSessionsRef.current.has(sessionId);
        setMessages((prev) => {
          if (!silent || !isStreamingNow || prev.length === 0) {
            return msgs;
          }
          // Preserve live in-flight assistant chunks that haven't been flushed to server DB yet
          const prevById = new Map(prev.map((m) => [m.id, m]));
          const serverIds = new Set(msgs.map((m) => m.id));
          const merged = msgs.map((srvMsg) => {
            if (srvMsg.type !== "assistant") return srvMsg;
            const localMsg = prevById.get(srvMsg.id);
            if (!localMsg || localMsg.type !== "assistant") return srvMsg;
            const localLen = JSON.stringify(localMsg.content).length;
            const srvLen = JSON.stringify(srvMsg.content).length;
            return localLen > srvLen ? localMsg : srvMsg;
          });
          // Keep any trailing local placeholder/streaming assistant turn not yet returned by server
          const trailingMsg = prev[prev.length - 1];
          if (trailingMsg && trailingMsg.type === "assistant" && !serverIds.has(trailingMsg.id)) {
            merged.push(trailingMsg);
          }
          return merged;
        });
        if (perms !== null) {
          setPendingPermissions(perms);
          setExpandedPermissionId((prev) =>
            prev && perms.some((p) => p.id === prev) ? prev : null,
          );
        }
        if (formsList !== null) {
          setPendingForms(formsList);
          setExpandedFormId((prev) =>
            prev && formsList.some((f) => f.id === prev) ? prev : null,
          );
        }
        setContextUsage(ctxUsage);
        setPresentedFiles(presentedList);
        setSessionPrompts(promptList);
        setSessionSuggestions(sugList);
        const hasPending = promptList.some(
          (p) => p.status === "pending" || p.status === "pending_async",
        );
        setPendingPromptSessions((prev) => {
          const next = new Set(prev);
          if (hasPending) next.add(sessionId);
          else next.delete(sessionId);
          return next;
        });

        if (diffEntries.length > 0) {
          setDiffs(diffEntries);
        } else {
          const metaDiffs: FileDiffInfo[] = [];
          for (const m of msgs) {
            if (m.type !== "assistant") continue;
            for (const part of m.content) {
              if (part.type === "tool" && Array.isArray(part.state.metadata?.files)) {
                metaDiffs.push(...part.state.metadata.files);
              }
            }
          }
          setDiffs(metaDiffs);
        }
      } catch (err) {
        if (!silent) {
          pushToast(`Failed to load messages: ${(err as Error).message}`, "danger");
        }
      } finally {
        if (!silent) {
          setLoadingMessages(false);
        }
      }
    },
    [pushToast],
  );

  const refreshMetadata = useCallback(
    async (manual = false) => {
      if (manual) setSyncing(true);
      try {
        syncConnectionFromNative();
        setServiceStatus(nativeBridge.getServiceStatus());
        setSavedProviders(nativeBridge.listSavedProviders());
        setLogs(nativeBridge.getRecentLogs());

        await opencodeClient.getInfo();

        const [provList, modelList, integList, sessList, customList] = await Promise.all([
          opencodeClient.listProviders(),
          opencodeClient.listModels(),
          opencodeClient.listIntegrations(),
          opencodeClient.listSessions(),
          opencodeClient.listCustomProviders().catch(() => []),
        ]);
        setProviders(provList);
        setModels(modelList);
        setIntegrations(integList);
        setSessions(sessList);
        setCustomProviders(customList);
        void loadCapabilities();

        const chatModels = modelList.filter((m) => m.enabled && (!m.type || m.type === "chat"));
        const currentValid =
          activeModelRef && chatModels.some((m) => `${m.providerID}/${m.id}` === activeModelRef);
        if (!currentValid && chatModels.length > 0) {
          const savedIds = new Set(nativeBridge.listSavedProviders().map((p) => p.providerId));
          const preferred = chatModels.find((m) => savedIds.has(m.providerID)) || chatModels[0];
          const ref = `${preferred.providerID}/${preferred.id}`;
          setActiveModelRef(ref);
          localStorage.setItem(STORAGE_ACTIVE_MODEL, ref);
        }

        if (manual) {
          if (!sseConnected) setSseReconnectTick((n) => n + 1);
          if (chatModels.length === 0) {
            pushToast(
              `Synced ${integList.length} integrations — add an API key below to enable models`,
              "info",
            );
          } else {
            pushToast(
              `Synced ${provList.length} providers, ${chatModels.length} models, ${sessList.length} sessions`,
              "success",
            );
          }
        }
        return sessList;
      } catch (err) {
        setSavedProviders(nativeBridge.listSavedProviders());
        setLogs(nativeBridge.getRecentLogs());
        const svc = nativeBridge.getServiceStatus();
        setServiceStatus(svc);
        if (manual) {
          if (svc.status === "stopped" || svc.status === "error") {
            nativeBridge.ensureAgentStarted();
          }
          pushToast(`Sync failed: ${(err as Error).message} (${svc.label}: ${svc.detail})`, "danger");
        }
        return [];
      } finally {
        if (manual) setSyncing(false);
      }
    },
    [activeModelRef, loadCapabilities, pushToast, sseConnected, syncConnectionFromNative],
  );

  useEffect(() => {
    if (!bootstrap.ready) return;

    syncConnectionFromNative();
    let cancelled = false;
    let unsubscribeSse: (() => void) | null = null;

    const init = async () => {
      try {
        const svcNow = nativeBridge.getServiceStatus();
        if (svcNow.status === "stopped") nativeBridge.ensureAgentStarted();

        let serverUp = false;
        for (let i = 0; i < 120; i++) {
          if (cancelled) return;
          syncConnectionFromNative();
          try {
            await opencodeClient.getInfo();
            serverUp = true;
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 500));
          }
        }
        if (cancelled || !serverUp) {
          setLogs(nativeBridge.getRecentLogs());
          if (!cancelled) {
            setInitialHydrated(true);
            setLaunchSplashDismissed(true);
            pushToast("Timed out waiting for FREE-CODE local engine", "danger");
          }
          return;
        }

        if (!cancelled) {
          // Connect SSE immediately once /api/info responds so warm relaunch dismisses LaunchSplash without blocking
          unsubscribeSse = opencodeClient.subscribeEvents(
            (ev: OpencodeEvent) => handleOpencodeEvent(ev),
            (connected) => {
              setSseConnected(connected);
              if (connected && wasSseConnectedRef.current === false) {
                syncDebouncerRef.current.schedule("reconnect-sync", () => {
                  void refreshMetadata(false);
                  if (activeSessionRef.current) {
                    void loadSessionMessages(activeSessionRef.current, { silent: true });
                    void loadWorkspaceArtifacts(activeSessionRef.current);
                  }
                });
              }
              wasSseConnectedRef.current = connected;
            },
          );
          // Best-effort workspace config watches so external edits emit filesystem.changed immediately
          void Promise.allSettled([
            opencodeClient.watchFile("mcp.json"),
            opencodeClient.watchFile(".mcp.json"),
            opencodeClient.watchFile("opencode.json"),
          ]);
        }

        const sessList = await refreshMetadata();
        let targetId = activeSessionRef.current;
        if (!targetId || !sessList.some((s) => s.id === targetId)) {
          if (sessList.length > 0) {
            targetId = sessList[0].id;
          } else {
            const created = await opencodeClient.createSession({ title: "New workspace session" });
            setSessions([created]);
            targetId = created.id;
          }
        }
        if (targetId && !cancelled) {
          setActiveSessionId(targetId);
          const chosen = sessList.find((s) => s.id === targetId);
          if (chosen?.agent) setActiveAgentId(chosen.agent);
          if (chosen?.model?.variant) setActiveVariant(chosen.model.variant);
          await loadSessionMessages(targetId);
          void loadWorkspaceArtifacts(targetId, "");
        }
        if (!cancelled) setInitialHydrated(true);
      } catch (err) {
        if (!cancelled) {
          setInitialHydrated(true);
          setLaunchSplashDismissed(true);
          pushToast(`Agent connection error: ${(err as Error).message}`, "danger");
        }
      }
    };

    void init();
    const debouncer = syncDebouncerRef.current;
    return () => {
      cancelled = true;
      debouncer.clear();
      unsubscribeSse?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap.ready, serviceStatus.status === "running" || serviceStatus.status === "idle", sseReconnectTick]);

  const handleOpencodeEvent = useCallback(
    (ev: OpencodeEvent) => {
      const sid = ev.data?.sessionID as string | undefined;
      const evType = ev.type;
      const debouncer = syncDebouncerRef.current;

      // Dispatch central debounced invalidations for every active backend event
      if (ACTIVE_EVENT_SET.has(evType)) {
        const slices = EVENT_INVALIDATION_MAP[evType as OpencodeEventName];
        for (const slice of slices) {
          if (slice === "noop_acknowledged") continue;
          if (slice === "full_resync") {
            debouncer.schedule("full_resync", () => {
              void refreshMetadata(false);
              if (activeSessionRef.current) {
                void loadSessionMessages(activeSessionRef.current, { silent: true });
                void loadWorkspaceArtifacts(activeSessionRef.current);
              }
            });
          } else if (slice === "sessions") {
            debouncer.schedule("sessions", () => {
              void opencodeClient.listSessions().then(setSessions).catch(() => {});
            });
          } else if (slice === "capabilities") {
            debouncer.schedule("capabilities", () => {
              void loadCapabilities();
            });
          } else if (slice === "providers") {
            debouncer.schedule("providers", () => {
              void refreshMetadata(false);
            });
          } else if (slice === "artifacts") {
            debouncer.schedule("artifacts", () => {
              void loadWorkspaceArtifacts(activeSessionRef.current);
            });
          } else if (slice === "messages" && sid && sid === activeSessionRef.current) {
            debouncer.schedule(`messages:${sid}`, () => {
              void loadSessionMessages(sid, { silent: true });
            });
          } else if (slice === "context" && sid && sid === activeSessionRef.current) {
            debouncer.schedule(`context:${sid}`, () => {
              void opencodeClient
                .getSessionContextUsage(sid)
                .then((u) => {
                  if (u) setContextUsage(u);
                })
                .catch(() => {});
            });
          }
        }
      }

      if (evType === "permission.asked") {
        const req: PermissionRequest = {
          id: ev.data.id,
          sessionID: ev.data.sessionID,
          action: ev.data.action,
          resources: ev.data.resources ?? [],
          save: ev.data.save,
          metadata: ev.data.metadata,
          source: ev.data.source,
          message: ev.data.message,
        };
        const activeMode = permissionModeRef.current;
        if (activeMode === "full") {
          void opencodeClient
            .replyPermission(req.sessionID, req.id, "once")
            .then(() => pushToast(`Auto-approved ${req.action} (Full mode)`, "info"))
            .catch((err) => {
              if (isPermissionNotFoundError(err)) return;
              setPendingPermissions((prev) =>
                prev.some((p) => p.id === req.id) ? prev : [...prev, req],
              );
            });
          return;
        }
        if (
          activeMode === "readonly" &&
          !/^(read|glob|grep|list|ls|ui_guide|memory_list|memory_search|memory_get|webfetch|websearch)$/i.test(
            req.action || "",
          )
        ) {
          void opencodeClient
            .replyPermission(req.sessionID, req.id, "reject", "Blocked by Read Only mode")
            .then(() => pushToast(`Blocked ${req.action} (Read Only mode)`, "caution"))
            .catch(() => {});
          return;
        }
        setPendingPermissions((prev) =>
          prev.some((p) => p.id === req.id) ? prev : [...prev, req],
        );
        return;
      }

      if (evType === "permission.replied") {
        const reqId = ev.data?.requestID;
        setPendingPermissions((prev) => prev.filter((p) => p.id !== reqId));
        return;
      }

      if (evType === "form.created") {
        const f = ev.data?.form as PendingFormInfo | undefined;
        if (f && f.id) {
          setPendingForms((prev) => (prev.some((x) => x.id === f.id) ? prev : [...prev, f]));
        }
        return;
      }

      if (evType === "form.replied" || evType === "form.cancelled") {
        const fid = ev.data?.id as string | undefined;
        if (fid) setPendingForms((prev) => prev.filter((f) => f.id !== fid));
        return;
      }

      if (evType === "tui.toast.show" && ev.data?.message) {
        const variant = ev.data?.variant === "error" ? "danger" : ev.data?.variant === "warning" ? "caution" : ev.data?.variant === "success" ? "success" : "info";
        pushToast(String(ev.data.message), variant);
        return;
      }

      if (evType === "tui.session.select" && ev.data?.sessionID) {
        const nextSid = String(ev.data.sessionID);
        setPendingPermissions([]);
        setPendingForms([]);
        setExpandedPermissionId(null);
        setExpandedFormId(null);
        setActiveSessionId(nextSid);
        void loadSessionMessages(nextSid);
        return;
      }

      if (evType === "tui.prompt.append" && typeof ev.data?.text === "string") {
        setExternalDraftInsert(ev.data.text);
        return;
      }

      if (evType === "installation.update-available" && ev.data?.version) {
        pushToast(`FREE-CODE update available: ${String(ev.data.version)}`, "info");
        return;
      }

      if (!sid) return;

      if (evType === "session.compaction.started" && sid === activeSessionRef.current) {
        setCompacting(true);
        setCompactionDelta("");
        setCompactionError(null);
        return;
      }

      if (evType === "session.compaction.delta" && sid === activeSessionRef.current) {
        const text = typeof ev.data?.text === "string" ? ev.data.text : "";
        if (text) setCompactionDelta((prev) => prev + text);
        return;
      }

      if (evType === "session.compaction.ended" && sid === activeSessionRef.current) {
        setCompacting(false);
        setCompactionDelta("");
        setCompactionError(null);
        pushToast("Context compacted", "success");
        return;
      }

      if (evType === "session.compaction.failed" && sid === activeSessionRef.current) {
        setCompacting(false);
        const errMsg =
          (ev.data?.error?.message as string | undefined) ||
          (ev.data?.error?.type as string | undefined) ||
          "Context compaction failed";
        setCompactionError(errMsg);
        pushToast(errMsg, "danger");
        return;
      }

      if (evType === "session.retry.scheduled" && sid === activeSessionRef.current) {
        const attempt = typeof ev.data?.attempt === "number" ? ev.data.attempt : 1;
        const at = typeof ev.data?.at === "number" ? ev.data.at : Date.now() + 5000;
        const errObj =
          typeof ev.data?.error === "object" && ev.data?.error !== null
            ? (ev.data.error as { type?: string; message?: string })
            : undefined;
        const errType = errObj?.type ? String(errObj.type) : undefined;
        const errMsg =
          (errObj?.message ? String(errObj.message) : undefined) ||
          (typeof ev.data?.message === "string" ? ev.data.message : undefined);
        setRetryState({
          sessionId: sid,
          attempt,
          at,
          errorType: errType,
          errorMessage: errMsg,
        });
        return;
      }

      if (evType === "session.agent.selected" && sid === activeSessionRef.current) {
        if (ev.data?.agent) setActiveAgentId(String(ev.data.agent));
        return;
      }

      if (evType === "session.model.selected" && sid === activeSessionRef.current) {
        const m = ev.data?.model as { providerID?: string; id?: string; variant?: string } | undefined;
        if (m?.providerID && m?.id) {
          const ref = `${m.providerID}/${m.id}`;
          setActiveModelRef(ref);
          localStorage.setItem(STORAGE_ACTIVE_MODEL, ref);
          setActiveVariant(m.variant);
        }
        return;
      }

      if (evType === "session.execution.started") {
        const now = Date.now();
        sessionStartTimesRef.current.set(sid, now);
        setRunningSessions((prev) => new Set(prev).add(sid));
        if (sid === activeSessionRef.current) {
          streamCharsRef.current = 0;
          streamStartMsRef.current = now;
          setLiveStreamStats({ estimatedOutputTokens: 0, tokensPerSec: 0 });
        }
        return;
      }

      if (
        evType === "session.execution.succeeded" ||
        evType === "session.execution.failed" ||
        evType === "session.execution.interrupted" ||
        evType === "session.idle"
      ) {
        const startedAt =
          sessionStartTimesRef.current.get(sid) ??
          (sid === activeSessionRef.current ? streamStartMsRef.current : 0);
        const turnElapsedMs = startedAt ? Date.now() - startedAt : 0;
        sessionStartTimesRef.current.delete(sid);
        if (sid === activeSessionRef.current) {
          streamCharsRef.current = 0;
          streamStartMsRef.current = 0;
          setLiveStreamStats({ estimatedOutputTokens: 0, tokensPerSec: 0 });
          setRetryState(null);
        }
        setRunningSessions((prev) => {
          const next = new Set(prev);
          next.delete(sid);
          return next;
        });
        if (evType === "session.execution.succeeded" && turnElapsedMs > 5000) {
          triggerHaptic("confirm");
        }
        if (evType === "session.execution.failed") {
          triggerHaptic("reject");
          const errMsg =
            (ev.data?.error?.message as string | undefined) ||
            (ev.data?.error?.type as string | undefined) ||
            (ev.data?.message as string | undefined) ||
            "Agent execution failed — check model/API key in Settings";
          pushToast(errMsg, "danger");
        }
        return;
      }

      if (evType === "session.status" && ev.data?.status?.type) {
        if (ev.data.status.type === "busy") {
          if (!sessionStartTimesRef.current.has(sid)) {
            sessionStartTimesRef.current.set(sid, Date.now());
          }
          setRunningSessions((prev) => new Set(prev).add(sid));
        } else if (ev.data.status.type === "idle") {
          sessionStartTimesRef.current.delete(sid);
          setRunningSessions((prev) => {
            const next = new Set(prev);
            next.delete(sid);
            return next;
          });
        }
        return;
      }

      // Forward custom FREE-CODE core MCP live events to any mounted panels/modals (zero reload sync)
      if (
        evType === "freecode.tool_search.updated" ||
        evType === "freecode.memory.updated" ||
        evType === "freecode.files.presented" ||
        evType === "freecode.prompt.asked" ||
        evType === "freecode.prompt.resolved" ||
        evType === "freecode.marketplace.suggested" ||
        evType === "freecode.workspace.updated" ||
        evType === "freecode.workspace.clone.progress" ||
        evType === "freecode.storage.updated" ||
        evType === "freecode.runtime.updated" ||
        evType === "freecode.terminal.style.updated" ||
        evType === "freecode.mcp.updated" ||
        evType === "freecode.skills.updated" ||
        evType === "freecode.plugins.updated" ||
        evType === "freecode.agents.updated" ||
        evType === "freecode.tools.updated" ||
        evType === "freecode.library.index.updated" ||
        evType === "freecode.devserver.updated" ||
        evType === "freecode.permission.mode.updated" ||
        evType === "freecode.haptics.updated" ||
        evType === "freecode.github.updated"
      ) {
        if (evType === "freecode.files.presented") {
          const payload = (ev.data || {}) as {
            sessionID?: string;
            files?: PresentedFileItem[];
            removedId?: string;
          };
          if (!payload.sessionID || payload.sessionID === activeSessionRef.current) {
            if (payload.removedId) {
              setPresentedFiles((prev) => prev.filter((f) => f.id !== payload.removedId));
            } else if (Array.isArray(payload.files) && payload.files.length > 0) {
              setPresentedFiles((prev) => {
                const seen = new Set(prev.map((p) => p.id));
                const added = payload.files!.filter((f) => !seen.has(f.id));
                return added.length > 0 ? [...added, ...prev] : prev;
              });
            }
          }
        } else if (evType === "freecode.prompt.asked") {
          const item = ev.data as unknown as InteractivePromptItem;
          if (item && item.id) {
            if (item.sessionID) {
              setPendingPromptSessions((prev) => new Set(prev).add(item.sessionID));
            }
            if (!item.sessionID || item.sessionID === activeSessionRef.current) {
              setSessionPrompts((prev) =>
                prev.some((p) => p.id === item.id) ? prev : [...prev, item],
              );
            }
          }
        } else if (evType === "freecode.prompt.resolved") {
          const item = ev.data as unknown as InteractivePromptItem;
          if (item && item.id) {
            if (!item.sessionID || item.sessionID === activeSessionRef.current) {
              setSessionPrompts((prev) => {
                const next = prev.map((p) => (p.id === item.id ? { ...p, ...item } : p));
                if (item.sessionID) {
                  const stillPending = next.some(
                    (p) => p.status === "pending" || p.status === "pending_async",
                  );
                  setPendingPromptSessions((sPrev) => {
                    const sNext = new Set(sPrev);
                    if (stillPending) sNext.add(item.sessionID);
                    else sNext.delete(item.sessionID);
                    return sNext;
                  });
                }
                return next;
              });
            } else if (item.sessionID) {
              setPendingPromptSessions((sPrev) => {
                const sNext = new Set(sPrev);
                sNext.delete(item.sessionID);
                return sNext;
              });
            }
          }
        } else if (evType === "freecode.marketplace.suggested") {
          const payload = (ev.data || {}) as {
            action?: "add" | "remove";
            id?: string;
            sessionID?: string;
            suggestion?: SuggestedInstallItem;
          };
          if (payload.action === "remove" && payload.id) {
            setSessionSuggestions((prev) => prev.filter((s) => s.id !== payload.id));
          } else if (payload.suggestion && payload.suggestion.id) {
            const sug = payload.suggestion;
            if (!sug.sessionID || sug.sessionID === activeSessionRef.current) {
              setSessionSuggestions((prev) => {
                const rest = prev.filter((s) => s.id !== sug.id);
                return [sug, ...rest];
              });
            }
          }
        } else if (evType === "freecode.workspace.updated") {
          const wsData = ev.data as unknown as WorkspaceState;
          applyWorkspaceUpdate(wsData);
        } else if (evType === "freecode.storage.updated") {
          const st = ev.data as unknown as StorageStatusInfo;
          if (st && typeof st.granted === "boolean") setStorageStatus(st);
        } else if (evType === "freecode.terminal.style.updated") {
          const ts = (ev.data || {}) as {
            promptStyle?: "powerline" | "classic";
            nerdFontIcons?: boolean;
            cleanLs?: boolean;
          };
          const detail: Record<string, unknown> = {};
          if (ts.promptStyle === "powerline" || ts.promptStyle === "classic") {
            detail.promptStyle = ts.promptStyle;
          }
          if (typeof ts.nerdFontIcons === "boolean") detail.nerdFontIcons = ts.nerdFontIcons;
          if (typeof ts.cleanLs === "boolean") detail.cleanLs = ts.cleanLs;
          if (Object.keys(detail).length > 0 && typeof window !== "undefined") {
            try {
              const raw = localStorage.getItem("freecode:terminalPrefs");
              const cur = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
              localStorage.setItem("freecode:terminalPrefs", JSON.stringify({ ...cur, ...detail }));
            } catch {
              // ignore storage errors
            }
            window.dispatchEvent(new CustomEvent("freecode:terminal-prefs-changed", { detail }));
          }
        } else if (evType === "freecode.mcp.updated") {
          void loadComposerMeta();
          refreshCapabilitiesLive();
          window.dispatchEvent(new CustomEvent("freecode:mcp-updated", { detail: ev.data }));
        } else if (evType === "freecode.skills.updated") {
          refreshCapabilitiesLive();
          window.dispatchEvent(new CustomEvent("freecode:skills-updated", { detail: ev.data }));
        } else if (evType === "freecode.plugins.updated") {
          refreshCapabilitiesLive();
          window.dispatchEvent(new CustomEvent("freecode:plugins-updated", { detail: ev.data }));
        } else if (evType === "freecode.agents.updated") {
          refreshCapabilitiesLive();
          window.dispatchEvent(new CustomEvent("freecode:agents-updated", { detail: ev.data }));
        } else if (evType === "freecode.tools.updated") {
          refreshCapabilitiesLive();
          window.dispatchEvent(new CustomEvent("freecode:tools-updated", { detail: ev.data }));
        } else if (evType === "freecode.library.index.updated") {
          window.dispatchEvent(new CustomEvent("freecode:library-index-updated", { detail: ev.data }));
        } else if (evType === "freecode.devserver.updated") {
          window.dispatchEvent(new CustomEvent("freecode:devserver-updated", { detail: ev.data }));
        } else if (evType === "freecode.permission.mode.updated") {
          const pm = (ev.data || {}) as { mode?: ComposerPermissionMode };
          if (pm.mode === "full" || pm.mode === "ask" || pm.mode === "readonly") {
            setPermissionMode(pm.mode);
          }
        } else if (evType === "freecode.haptics.updated") {
          const hp = (ev.data || {}) as { intensity?: HapticIntensity };
          if (
            hp.intensity === "off" ||
            hp.intensity === "light" ||
            hp.intensity === "medium" ||
            hp.intensity === "strong"
          ) {
            setHapticIntensity(hp.intensity);
          }
        } else if (evType === "freecode.github.updated") {
          const payload = (ev.data || {}) as {
            scope?: string;
            auth?: GithubAuthStatusSnapshot;
            status?: GitStatusSnapshot;
          };
          if (payload.scope === "git") {
            if (payload.status && typeof payload.status.isRepo === "boolean") {
              applyGitStatus(payload.status);
            }
            void refreshGitAll();
          } else if (
            payload.scope === "prs" ||
            payload.scope === "issues" ||
            payload.scope === "ci" ||
            payload.scope === "repos" ||
            payload.scope === "releases"
          ) {
            setGithubRefreshSignal((n) => n + 1);
          } else if (payload.auth && typeof payload.auth.status === "string") {
            applyGithubAuth(payload.auth);
            setGithubRefreshSignal((n) => n + 1);
          } else {
            void opencodeClient.getGithubAuthStatus().then(applyGithubAuth).catch(() => {});
            setGithubRefreshSignal((n) => n + 1);
          }
        }
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(evType, { detail: ev.data }));
        }
        return;
      }

      // Global OpenCode native capability events (have no sessionID — handle before session filter!)
      if (
        evType === "mcp.status.changed" ||
        evType === "mcp.resources.changed" ||
        evType === "skill.updated" ||
        evType === "plugin.updated" ||
        evType === "agent.updated" ||
        evType === "config.updated"
      ) {
        refreshCapabilitiesLive();
        if (evType === "mcp.status.changed" || evType === "mcp.resources.changed") {
          void loadComposerMeta();
          window.dispatchEvent(new CustomEvent("freecode:mcp-updated", { detail: ev.data }));
        } else if (evType === "skill.updated") {
          window.dispatchEvent(new CustomEvent("freecode:skills-updated", { detail: ev.data }));
        } else if (evType === "plugin.updated") {
          window.dispatchEvent(new CustomEvent("freecode:plugins-updated", { detail: ev.data }));
        } else if (evType === "agent.updated") {
          window.dispatchEvent(new CustomEvent("freecode:agents-updated", { detail: ev.data }));
        } else if (evType === "config.updated") {
          void loadComposerMeta();
        }
        return;
      }

      if (sid !== activeSessionRef.current) return;

      if (evType === "session.step.started") {
        setRetryState(null);
        const msgId = ev.data.assistantMessageID as string;
        const model = ev.data.model ?? { id: "agent", providerID: "opencode" };
        setMessages((prev) => {
          if (prev.some((m) => m.id === msgId)) return prev;
          const placeholder: AssistantMessage = {
            id: msgId,
            type: "assistant",
            agent: ev.data.agent ?? activeAgentId,
            model,
            content: [],
            time: { created: ev.created ?? Date.now() },
          };
          return [...prev, placeholder];
        });
      } else if (evType === "session.step.failed") {
        const errMsg = (ev.data?.error?.message as string | undefined) || "Step failed";
        pushToast(errMsg, "danger");
      } else if (evType === "session.text.delta") {
        setRetryState((prev) => (prev ? null : prev));
        const msgId = ev.data.assistantMessageID as string;
        const delta = (ev.data.delta as string) ?? "";
        if (sid === activeSessionRef.current && delta.length > 0) {
          if (!streamStartMsRef.current) streamStartMsRef.current = Date.now();
          streamCharsRef.current += delta.length;
          if (streamRafRef.current === null) {
            streamRafRef.current = window.setTimeout(() => {
              streamRafRef.current = null;
              const est = Math.ceil(streamCharsRef.current / 4);
              const elapsedSec = Math.max(0.25, (Date.now() - streamStartMsRef.current) / 1000);
              setLiveStreamStats({
                estimatedOutputTokens: est,
                tokensPerSec: Math.round(est / elapsedSec),
              });
            }, 100);
          }
        }
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.type !== "assistant") return m;
            const parts = [...m.content];
            const last = parts[parts.length - 1];
            if (last && last.type === "text") {
              parts[parts.length - 1] = { ...last, text: last.text + delta };
            } else {
              parts.push({ type: "text", text: delta });
            }
            return { ...m, content: parts };
          }),
        );
      } else if (evType === "session.reasoning.delta") {
        setRetryState((prev) => (prev ? null : prev));
        const msgId = ev.data.assistantMessageID as string;
        const delta = (ev.data.delta as string) ?? "";
        if (sid === activeSessionRef.current && delta.length > 0) {
          if (!streamStartMsRef.current) streamStartMsRef.current = Date.now();
          streamCharsRef.current += delta.length;
          if (streamRafRef.current === null) {
            streamRafRef.current = window.setTimeout(() => {
              streamRafRef.current = null;
              const est = Math.ceil(streamCharsRef.current / 4);
              const elapsedSec = Math.max(0.25, (Date.now() - streamStartMsRef.current) / 1000);
              setLiveStreamStats({
                estimatedOutputTokens: est,
                tokensPerSec: Math.round(est / elapsedSec),
              });
            }, 100);
          }
        }
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.type !== "assistant") return m;
            const parts = [...m.content];
            const last = parts[parts.length - 1];
            if (last && last.type === "reasoning") {
              parts[parts.length - 1] = { ...last, text: last.text + delta };
            } else {
              parts.push({ type: "reasoning", text: delta });
            }
            return { ...m, content: parts };
          }),
        );
      } else if (evType === "session.tool.input.started") {
        setRetryState((prev) => (prev ? null : prev));
        const msgId = ev.data.assistantMessageID as string;
        const callId = ev.data.id as string;
        const name = ev.data.name as string;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.type !== "assistant") return m;
            if (m.content.some((p) => p.type === "tool" && p.id === callId)) return m;
            const toolPart: ToolPart = {
              type: "tool",
              id: callId,
              name,
              state: { status: "streaming", input: "" },
            };
            return { ...m, content: [...m.content, toolPart] };
          }),
        );
      } else if (evType === "session.tool.input.delta") {
        const msgId = ev.data.assistantMessageID as string;
        const callId = ev.data.id as string;
        const delta = (ev.data.delta as string) ?? "";
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.type !== "assistant") return m;
            return {
              ...m,
              content: m.content.map((p) =>
                p.type === "tool" && p.id === callId && p.state.status === "streaming"
                  ? {
                      ...p,
                      state: {
                        ...p.state,
                        input:
                          (typeof p.state.input === "string" ? p.state.input : "") + delta,
                      },
                    }
                  : p,
              ),
            };
          }),
        );
      } else if (evType === "session.tool.called") {
        setRetryState((prev) => (prev ? null : prev));
        const msgId = ev.data.assistantMessageID as string;
        const callId = ev.data.id as string;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.type !== "assistant") return m;
            return {
              ...m,
              content: m.content.map((p) =>
                p.type === "tool" && p.id === callId
                  ? { ...p, state: { ...p.state, status: "running", input: ev.data.input } }
                  : p,
              ),
            };
          }),
        );
      } else if (evType === "session.tool.progress") {
        const msgId = ev.data.assistantMessageID as string;
        const callId = ev.data.id as string;
        const progressMeta = ev.data.metadata;
        if (progressMeta && typeof progressMeta === "object") {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== msgId || m.type !== "assistant") return m;
              return {
                ...m,
                content: m.content.map((p) =>
                  p.type === "tool" && p.id === callId
                    ? {
                        ...p,
                        state: {
                          ...p.state,
                          metadata: { ...(p.state.metadata ?? {}), ...progressMeta },
                        },
                      }
                    : p,
                ),
              };
            }),
          );
        }
      } else if (evType === "session.tool.success") {
        const msgId = ev.data.assistantMessageID as string;
        const callId = ev.data.id as string;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.type !== "assistant") return m;
            return {
              ...m,
              content: m.content.map((p) =>
                p.type === "tool" && p.id === callId
                  ? {
                      ...p,
                      state: {
                        ...p.state,
                        status: "completed",
                        content: ev.data.content,
                        metadata: ev.data.metadata,
                      },
                    }
                  : p,
              ),
            };
          }),
        );
        if (Array.isArray(ev.data.metadata?.files)) {
          setDiffs((prev) => [...prev, ...ev.data.metadata.files]);
        }
      } else if (evType === "session.tool.failed") {
        const msgId = ev.data.assistantMessageID as string;
        const callId = ev.data.id as string;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.type !== "assistant") return m;
            return {
              ...m,
              content: m.content.map((p) =>
                p.type === "tool" && p.id === callId
                  ? { ...p, state: { ...p.state, status: "error", error: ev.data.error } }
                  : p,
              ),
            };
          }),
        );
      }
    },
    [
      activeAgentId,
      applyWorkspaceUpdate,
      loadCapabilities,
      refreshCapabilitiesLive,
      loadSessionMessages,
      loadWorkspaceArtifacts,
      pushToast,
      refreshMetadata,
    ],
  );

  const handleSelectSession = async (id: string) => {
    setActiveSessionId(id);
    setCompacting(false);
    setCompactionError(null);
    const chosen = sessions.find((s) => s.id === id);
    if (chosen?.model?.providerID && chosen.model.id) {
      const ref = `${chosen.model.providerID}/${chosen.model.id}`;
      setActiveModelRef(ref);
      localStorage.setItem(STORAGE_ACTIVE_MODEL, ref);
      setActiveVariant(chosen.model.variant);
    }
    if (chosen?.agent) {
      setActiveAgentId(chosen.agent);
    }
    setActiveTab("chat");
    await loadSessionMessages(id);
    await loadWorkspaceArtifacts(id);
  };

  const handlePrefillConsumed = useCallback((nonce: number) => {
    setPrefillDraft((prev) => (prev && prev.nonce === nonce ? null : prev));
  }, []);

  const handleNewSession = async () => {
    try {
      const modelParsed = parseModelRef(activeModelRef, activeVariant);
      const created = await opencodeClient.createSession({
        title: "New conversation",
        model: modelParsed,
        agent: activeAgentId,
      });
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setMessages([]);
      setDiffs([]);
      setPresentedFiles([]);
      setSessionPrompts([]);
      setSessionSuggestions([]);
      setContextUsage(null);
      setPrefillDraft(null);
      setActiveTab("chat");
      pushToast("Created new session", "success");
    } catch (err) {
      pushToast(`Could not create session: ${(err as Error).message}`, "danger");
    }
  };

  const handleDeleteSession = async (id: string) => {
    const pruneSessionLocally = async () => {
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeSessionId === id) {
        if (remaining.length > 0) {
          await handleSelectSession(remaining[0].id);
        } else {
          await handleNewSession();
        }
      }
    };
    try {
      await opencodeClient.deleteSession(id);
      await pruneSessionLocally();
      pushToast("Session deleted");
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.includes("404") || msg.includes("SessionNotFoundError")) {
        await pruneSessionLocally();
        const refreshed = await opencodeClient.listSessions().catch(() => null);
        if (refreshed) setSessions(refreshed);
        pushToast("Removed stale session", "info");
        return;
      }
      pushToast(`Delete failed: ${msg}`, "danger");
    }
  };

  const handleRenameSession = async (id: string, title: string) => {
    try {
      await opencodeClient.updateSession(id, { title });
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title } : s)));
      pushToast(`Renamed session to "${title}"`, "success");
    } catch (err) {
      pushToast(`Rename failed: ${(err as Error).message}`, "danger");
    }
  };

  const ensureActiveSession = async (fallbackTitle: string): Promise<string> => {
    if (activeSessionId) return activeSessionId;
    const created = await opencodeClient.createSession({
      title: fallbackTitle.slice(0, 40) || "New session",
      model: parseModelRef(activeModelRef, activeVariant),
      agent: activeAgentId,
    });
    setSessions((prev) => [created, ...prev]);
    setActiveSessionId(created.id);
    return created.id;
  };

  const handleSend = async (text: string) => {
    let sid = activeSessionId;
    const pendingAttachments = [...attachments];
    try {
      syncConnectionFromNative();
      sid = await ensureActiveSession(text || pendingAttachments[0]?.name || "New session");

      const filesToSend = pendingAttachments.map((a) => ({
        uri: a.uri,
        name: a.name,
        description: a.path ? `Local ${a.kind} path: ${a.path}` : undefined,
        ...(a.path ? { source: { type: "uri" as const, uri: a.uri } } : {}),
      }));
      const uiFiles = pendingAttachments.map((a) => ({
        uri: a.uri,
        name: a.name,
        mime: a.mime,
      }));
      setAttachments([]);

      // Always include explicit readable absolute paths in prompt text so even text-only models
      // immediately see attached files & folders (including paths outside workspace).
      const attachmentContext =
        pendingAttachments.length > 0
          ? `\n\n[Attached files & folders — accessible via read/glob/grep/shell tools]\n${pendingAttachments
              .map((a) => `- ${a.kind}: ${a.path || a.uri} (${a.name})`)
              .join("\n")}`
          : "";
      const promptTextToSend = `${text}${attachmentContext}`;

      // Extract @agent mentions matching known agents
      const agentMentions: Array<{ name: string; mention?: { start: number; end: number; text: string } }> = [];
      for (const m of text.matchAll(/(?:^|\s)(@([a-zA-Z0-9_-]+))/g)) {
        const mentionText = m[1];
        const aName = m[2];
        if (agents.some((a) => a.name === aName || a.id === aName)) {
          const start = (m.index ?? 0) + (m[0].length - mentionText.length);
          agentMentions.push({
            name: aName,
            mention: { start, end: start + mentionText.length, text: mentionText },
          });
        }
      }

      const optimisticUser: SessionMessage = {
        id: `local_${Date.now()}`,
        type: "user",
        text,
        files: uiFiles,
        time: { created: Date.now() },
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setRunningSessions((prev) => new Set(prev).add(sid!));

      void opencodeClient
        .logMemoryEvent({
          sessionID: sid,
          projectPath: workspaceState.activeRoot || opencodeClient.getWorkspaceDir(),
          kind: "user",
          content: promptTextToSend,
        })
        .catch(() => {});

      await opencodeClient.sendPrompt(
        sid,
        promptTextToSend,
        filesToSend,
        agentMentions.length > 0 ? { agents: agentMentions } : undefined,
      );
    } catch (err) {
      if (pendingAttachments.length > 0) {
        setAttachments((prev) => (prev.length === 0 ? pendingAttachments : prev));
      }
      if (sid) {
        setRunningSessions((prev) => {
          const next = new Set(prev);
          next.delete(sid!);
          return next;
        });
      }
      pushToast(`Prompt failed: ${(err as Error).message}`, "danger");
    }
  };

  const handleEditUserMessage = async (msgId: string, newText: string) => {
    if (!activeSessionId || !newText.trim()) return;
    try {
      await opencodeClient.stageSessionRevert(activeSessionId, msgId, true);
      await opencodeClient.commitSessionRevert(activeSessionId).catch(() => {});
      const [refreshedSessions] = await Promise.all([
        opencodeClient.listSessions().catch(() => sessions),
        loadSessionMessages(activeSessionId),
      ]);
      setSessions(refreshedSessions);
      await handleSend(newText.trim());
    } catch (err) {
      pushToast(`Edit failed: ${(err as Error).message}`, "danger");
    }
  };

  const handleRunSlashCommand = async (cmd: BuiltinSlashCommand, args: string) => {
    const name = cmd.name.toLowerCase();
    try {
      switch (name) {
        case "new":
          await handleNewSession();
          return;
        case "remember": {
          if (!args.trim()) {
            pushToast("Usage: /remember [--me | --hard | --scope lang:kotlin] <text>", "caution");
            return;
          }
          const res = await opencodeClient.rememberMemory({ command: args.trim() });
          if (res.queuedAsProposal) {
            pushToast("Memory file full — saved as pending proposal", "caution");
          } else if (res.ok && res.entry) {
            pushToast(`Remembered [${res.entry.scope}${res.entry.scopeKey ? `:${res.entry.scopeKey}` : ""}]`, "success");
          } else {
            pushToast(res.error || "Could not save memory", "danger");
          }
          return;
        }
        case "search": {
          if (!args.trim()) {
            pushToast("Usage: /search [--scope category:build] <words>", "caution");
            return;
          }
          const found = await opencodeClient.searchMemoryAndHistory({ q: args.trim() });
          const total = found.memoryHits.length + found.eventHits.length;
          const top =
            found.memoryHits[0]?.title ||
            found.eventHits[0]?.content.slice(0, 60) ||
            "no matches";
          pushToast(
            total > 0
              ? `Found ${found.memoryHits.length} memory, ${found.eventHits.length} history — ${top}`
              : `No offline matches for "${args.trim()}"`,
            total > 0 ? "success" : "info",
          );
          return;
        }
        case "skill": {
          if (!args.trim()) {
            setHubTab("skills");
            setHubOpen(true);
            return;
          }
          const m = args.trim().match(/^save\s+(\S+)(?:\s+([\s\S]*))?$/i);
          if (!m) {
            pushToast("Usage: /skill save <name> [description]", "caution");
            return;
          }
          const saved = await opencodeClient.saveSkillFromSession({
            name: m[1],
            sessionID: activeSessionId || undefined,
            description: m[2]?.trim() || undefined,
          });
          if (saved.ok) {
            pushToast(`Saved skill "${saved.name}" (${saved.commandCount ?? 0} commands)`, "success");
          } else {
            pushToast(saved.error || "Skill save failed", "danger");
          }
          return;
        }
        case "memory": {
          const sub = args.trim().toLowerCase();
          if (sub === "undo") {
            try {
              const out = await opencodeClient.undoMemoryChange();
              if (out.ok) {
                pushToast(`Reverted memory commit ${out.revertedHash ?? ""}: ${out.revertedMessage ?? ""}`.trim(), "success");
              } else {
                pushToast(out.error || "Nothing to undo", "caution");
              }
            } catch (err) {
              pushToast((err as Error).message || "Undo failed", "danger");
            }
            return;
          }
          if (sub === "history") {
            try {
              const hist = await opencodeClient.getMemoryHistory(5);
              if (!hist.gitAvailable) {
                pushToast("git is not installed on this device", "caution");
              } else if (hist.commits.length === 0) {
                pushToast("No memory git snapshots yet", "info");
              } else {
                const top = hist.commits[0];
                pushToast(`${hist.commits.length} snapshots — latest ${top.shortHash}: ${top.message}`, "info");
              }
            } catch (err) {
              pushToast((err as Error).message || "History failed", "danger");
            }
            return;
          }
          setInstructionsOpen(true);
          return;
        }
        case "models":
          setModelModalOpen(true);
          return;
        case "agents":
          setHubTab("agents");
          setHubOpen(true);
          return;
        case "mcps":
        case "mcp":
          setHubTab("mcp");
          setHubOpen(true);
          return;
        case "skills":
          setHubTab("skills");
          setHubOpen(true);
          return;
        case "plugins":
          setHubTab("plugins");
          setHubOpen(true);
          return;
        case "artifacts":
          setArtifactInitialTab("artifacts");
          setArtifactOpen(true);
          void loadWorkspaceArtifacts(activeSessionId);
          return;
        case "command":
        case "commands":
        case "palette":
          setPaletteOpen(true);
          return;
        case "usage":
          if (activeSessionId) {
            const u = await opencodeClient.getSessionContextUsage(activeSessionId);
            setContextUsage(u);
          }
          setContextModalOpen(true);
          return;
        case "sessions":
        case "resume":
          setDrawerOpenMobile(true);
          setPaletteOpen(true);
          return;
        case "settings":
          setActiveTab("settings");
          return;
        case "restart":
          nativeBridge.restartAgentServer();
          pushToast("Restarting FREE-CODE engine...", "info");
          return;
        case "compact": {
          const sid = await ensureActiveSession("Compacted session");
          setCompacting(true);
          setCompactionError(null);
          await opencodeClient.compactSession(sid);
          pushToast("Compacting session context...", "info");
          return;
        }
        case "fork": {
          const sid = await ensureActiveSession("Forked session");
          const forked = await opencodeClient.forkSession(sid);
          setSessions((prev) => [forked, ...prev]);
          await handleSelectSession(forked.id);
          pushToast("Forked conversation", "success");
          return;
        }
        case "undo": {
          if (!activeSessionId || messages.length === 0) return;
          const lastUser = [...messages].reverse().find((m) => m.type === "user");
          const targetId = lastUser?.id || messages[messages.length - 1].id;
          setConfirmAction({ kind: "undo", messageId: targetId });
          return;
        }
        case "redo": {
          if (!activeSessionId) return;
          await opencodeClient.clearSessionRevert(activeSessionId);
          await loadSessionMessages(activeSessionId);
          pushToast("Restored reverted turn", "success");
          return;
        }
        case "rename": {
          if (!activeSessionId || !args.trim()) {
            pushToast("Usage: /rename <new title>", "caution");
            return;
          }
          await handleRenameSession(activeSessionId, args.trim());
          return;
        }
        case "shell": {
          if (!args.trim()) {
            pushToast("Usage: /shell <command>", "caution");
            return;
          }
          const sid = await ensureActiveSession(args.trim());
          await opencodeClient.runSessionShell(sid, args.trim());
          pushToast(`Running: ${args.trim()}`, "info");
          return;
        }
        case "export": {
          if (!activeSessionId) return;
          const data = await opencodeClient.exportSession(activeSessionId);
          const jsonText = JSON.stringify(data, null, 2);
          setLocalPreview({
            id: `export-${Date.now()}`,
            title: `Session Export (${activeSessionId.slice(0, 8)})`,
            lang: "json",
            code: jsonText,
          });
          setArtifactInitialTab("artifacts");
          setArtifactOpen(true);
          pushToast("Opened session export in Artifacts", "success");
          return;
        }
        case "help": {
          const helpMd = [
            "### Built-in & Server Slash Commands",
            "- `/init` — Guided `AGENTS.md` workspace setup",
            "- `/review` — Review uncommitted/commit/PR changes",
            "- `/compact` — Compact context window",
            "- `/fork` — Fork conversation into a child branch",
            "- `/undo` / `/redo` — Revert or restore last turn & file edits",
            "- `/rename <title>` — Rename current session",
            "- `/shell <cmd>` — Execute direct shell command in workspace",
            "- `/mcps`, `/skills`, `/plugins`, `/agents` — Open Capabilities Hub",
            "- `/artifacts`, `/usage`, `/models`, `/export`, `/restart`",
          ].join("\n");
          setLocalPreview({
            id: `help-${Date.now()}`,
            title: "Slash Commands Help",
            lang: "markdown",
            code: helpMd,
          });
          setArtifactInitialTab("artifacts");
          setArtifactOpen(true);
          return;
        }
        default: {
          const sid = await ensureActiveSession(`/${cmd.name}`);
          const matchedSkill = skills.find(
            (s) => s.name.toLowerCase() === name || s.id.toLowerCase() === name,
          );
          if (cmd.source === "skill" || (!serverCommands.some((c) => c.name.toLowerCase() === name) && matchedSkill)) {
            if (matchedSkill) {
              await opencodeClient.activateSessionSkill(sid, matchedSkill.id);
              pushToast(`Activated skill: ${matchedSkill.name}`, "success");
              return;
            }
          }
          setRunningSessions((prev) => new Set(prev).add(sid));
          await opencodeClient.runSessionCommand(sid, cmd.name, args);
          pushToast(`Executed /${cmd.name}`, "success");
        }
      }
    } catch (err) {
      pushToast(`Command /${cmd.name} failed: ${(err as Error).message}`, "danger");
    }
  };

  const executeDirectShell = useCallback(
    (cmd: string) => {
      const jobId = `sh_${Date.now()}`;
      setTrayShells((prev) => [...prev, { id: jobId, cmd }]);
      pushToast(`Running: ${cmd}`, "info");
      void opencodeClient
        .runShellJob(cmd, jobId)
        .then((res) => {
          const outText = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
          setMessages((prev) => [
            ...prev,
            {
              id: `local_shell_${jobId}`,
              type: "shell",
              command: cmd,
              output: outText || (res.killed ? "(stopped by user)" : "(no output)"),
              exit: res.exitCode,
              time: { created: Date.now() },
            } as unknown as SessionMessage,
          ]);
          pushToast(`Exit ${res.exitCode}: ${cmd}`, res.exitCode === 0 ? "success" : "danger");
        })
        .catch((e) => pushToast(`Shell command failed: ${(e as Error).message}`, "danger"))
        .finally(() => {
          setTrayShells((prev) => prev.filter((s) => s.id !== jobId));
        });
    },
    [pushToast],
  );

  const handleInterrupt = async () => {
    const hadShells = trayShells.length > 0;
    if (hadShells) {
      await opencodeClient.killShellJob().catch(() => {});
      setTrayShells([]);
    }
    if (!activeSessionId) {
      if (hadShells) pushToast("Stopped running shell jobs", "caution");
      return;
    }
    try {
      await opencodeClient.interruptSession(activeSessionId);
      pushToast(hadShells ? "Stopped task & shell jobs" : "Stopped running task", "caution");
      // Re-sync pending prompts so stopped runs never leave stale approval cards
      void opencodeClient
        .listPendingPermissions(activeSessionId)
        .then((perms) => {
          setPendingPermissions(perms);
          setExpandedPermissionId((prev) =>
            prev && perms.some((p) => p.id === prev) ? prev : null,
          );
        })
        .catch(() => {});
      void opencodeClient
        .listPendingForms(activeSessionId)
        .then((formsList) => {
          setPendingForms(formsList);
          setExpandedFormId((prev) =>
            prev && formsList.some((f) => f.id === prev) ? prev : null,
          );
        })
        .catch(() => {});
    } catch (err) {
      if (!hadShells) {
        pushToast(`Interrupt failed: ${(err as Error).message}`, "danger");
      } else {
        pushToast("Stopped running shell jobs", "caution");
      }
    }
  };

  const handleReplyPermission = async (
    request: PermissionRequest,
    decision: PermissionReplyDecision,
    message?: string,
  ) => {
    setReplyingPermission(true);
    try {
      await opencodeClient.replyPermission(request.sessionID, request.id, decision, message);
      setPendingPermissions((prev) => prev.filter((p) => p.id !== request.id));
      setExpandedPermissionId((prev) => (prev === request.id ? null : prev));
      pushToast(
        decision === "reject" ? "Tool call denied" : "Tool call approved",
        decision === "reject" ? "caution" : "success",
      );
    } catch (err) {
      if (isPermissionNotFoundError(err)) {
        // Stale/expired request no longer exists on server — clear immediately instead of deadlocking
        setPendingPermissions((prev) => prev.filter((p) => p.id !== request.id));
        setExpandedPermissionId((prev) => (prev === request.id ? null : prev));
        void opencodeClient
          .listPendingPermissions(request.sessionID)
          .then((perms) => setPendingPermissions(perms))
          .catch(() => {});
        pushToast("Permission already resolved or expired", "info");
        return;
      }
      pushToast(`Permission reply failed: ${(err as Error).message}`, "danger");
    } finally {
      setReplyingPermission(false);
    }
  };

  const handleDismissPermission = (request: PermissionRequest) => {
    setPendingPermissions((prev) => prev.filter((p) => p.id !== request.id));
    setExpandedPermissionId((prev) => (prev === request.id ? null : prev));
    // Best-effort reject on backend; silently ignore stale/network errors
    void opencodeClient
      .replyPermission(request.sessionID, request.id, "reject", "Dismissed by user")
      .catch(() => {});
  };

  const handleSubmitForm = async (form: PendingFormInfo, answer: Record<string, unknown>) => {
    setSubmittingForm(true);
    try {
      await opencodeClient.replyForm(form.sessionID, form.id, answer);
      setPendingForms((prev) => prev.filter((f) => f.id !== form.id));
      setExpandedFormId((prev) => (prev === form.id ? null : prev));
    } catch (err) {
      if (isFormNotFoundError(err)) {
        setPendingForms((prev) => prev.filter((f) => f.id !== form.id));
        setExpandedFormId((prev) => (prev === form.id ? null : prev));
        void opencodeClient
          .listPendingForms(form.sessionID)
          .then((formsList) => setPendingForms(formsList))
          .catch(() => {});
        pushToast("Prompt already resolved or expired", "info");
        return;
      }
      pushToast(`Form reply failed: ${(err as Error).message}`, "danger");
    } finally {
      setSubmittingForm(false);
    }
  };

  const handleCancelForm = async (form: PendingFormInfo) => {
    setSubmittingForm(true);
    try {
      await opencodeClient.cancelForm(form.sessionID, form.id, "Cancelled by user");
      setPendingForms((prev) => prev.filter((f) => f.id !== form.id));
      setExpandedFormId((prev) => (prev === form.id ? null : prev));
      pushToast("Cancelled prompt", "caution");
    } catch (err) {
      if (isFormNotFoundError(err)) {
        setPendingForms((prev) => prev.filter((f) => f.id !== form.id));
        setExpandedFormId((prev) => (prev === form.id ? null : prev));
        pushToast("Prompt already resolved or expired", "info");
        return;
      }
      pushToast(`Cancel failed: ${(err as Error).message}`, "danger");
    } finally {
      setSubmittingForm(false);
    }
  };

  const handleDismissForm = (form: PendingFormInfo) => {
    setPendingForms((prev) => prev.filter((f) => f.id !== form.id));
    setExpandedFormId((prev) => (prev === form.id ? null : prev));
    void opencodeClient
      .cancelForm(form.sessionID, form.id, "Dismissed by user")
      .catch(() => {});
  };

  const handleSelectModel = async (
    ref: string,
    variantOverride?: string,
    webSearchOverride?: boolean,
  ) => {
    const cleanRef = ref.trim();
    const initialParsed = parseModelRef(cleanRef, variantOverride ?? activeVariant);
    if (!initialParsed) {
      setModelModalOpen(false);
      return;
    }

    const parsed = { ...initialParsed };
    const isNara = parsed.providerID === "nararouter";
    if (!isNara && naraWebSearch) {
      setNaraWebSearch(false);
      localStorage.setItem(STORAGE_NARA_WEB_SEARCH, "false");
    }

    if (isNara) {
      const wsEnabled = webSearchOverride ?? naraWebSearch;
      const baseId = parsed.id.replace(/:online$/, "");
      const onlineId = `${baseId}:online`;
      const onlineExists = models.some(
        (m) => m.providerID === "nararouter" && m.id === onlineId,
      );
      if (wsEnabled) {
        if (onlineExists) {
          parsed.id = onlineId;
        } else {
          // Never send an unregistered :online model ID (causes Model unavailable)
          parsed.id = baseId;
          if (webSearchOverride === true) {
            setNaraWebSearch(false);
            localStorage.setItem(STORAGE_NARA_WEB_SEARCH, "false");
            pushToast(`:online variant is not registered for ${baseId} — using base model`, "caution");
          }
        }
      } else {
        parsed.id = baseId;
      }
    }

    const nextRef = `${parsed.providerID}/${parsed.id}`;
    const targetModel = models.find(
      (m) => m.providerID === parsed.providerID && m.id === parsed.id,
    );
    const allowedVariants = (targetModel?.variants ?? []).map((v) => v.id);
    if (parsed.variant && !allowedVariants.includes(parsed.variant)) {
      parsed.variant = undefined;
    }
    setActiveVariant(parsed.variant);
    setActiveModelRef(nextRef);
    localStorage.setItem(STORAGE_ACTIVE_MODEL, nextRef);
    setRetryState(null);

    if (activeSessionId) {
      try {
        await opencodeClient.switchSessionModel(activeSessionId, parsed);
        pushToast(`Switched model to ${parsed.id}${parsed.variant ? ` (${parsed.variant})` : ""}`, "success");
      } catch (err) {
        pushToast(`Model switch failed: ${(err as Error).message}`, "danger");
      }
    }
    setModelModalOpen(false);
  };

  const handleSelectAgent = async (agentId: string) => {
    setActiveAgentId(agentId);
    if (activeSessionId) {
      try {
        await opencodeClient.switchSessionAgent(activeSessionId, agentId);
        pushToast(`Switched agent to ${agentId}`, "success");
      } catch (err) {
        pushToast(`Agent switch failed: ${(err as Error).message}`, "danger");
      }
    }
  };

  const handleCycleAgent = () => {
    const primary = agents.filter((a) => !a.hidden && (a.mode === "primary" || a.mode === "all"));
    if (primary.length === 0) {
      setHubTab("agents");
      setHubOpen(true);
      return;
    }
    const idx = primary.findIndex((a) => a.id === activeAgentId);
    const next = primary[(idx + 1) % primary.length];
    void handleSelectAgent(next.id);
  };

  const handleSaveProviderKey = async (providerId: string, apiKey: string) => {
    syncConnectionFromNative();
    const res = nativeBridge.saveProviderKey(providerId, apiKey);
    let syncedLive = res.syncedLive;
    let syncErr: string | null = null;
    if (!syncedLive) {
      try {
        await opencodeClient.connectIntegrationKey(providerId, apiKey);
        syncedLive = true;
      } catch (err) {
        syncErr = (err as Error).message;
      }
    }
    setSavedProviders(nativeBridge.listSavedProviders());
    await refreshMetadata(false);
    if (syncedLive) {
      pushToast(`Connected ${providerId} (${res.maskedHint})`, "success");
    } else {
      pushToast(
        `Saved ${providerId} key to Keystore — tap Restart server or Sync (${syncErr ?? "daemon starting"})`,
        "caution",
      );
    }
  };

  const handleBrowseDir = async (dirPath: string) => {
    setCurrentBrowseDir(dirPath);
    try {
      const entries = await opencodeClient.listFiles(dirPath || undefined);
      setFiles(entries);
    } catch (err) {
      pushToast(`Directory read failed: ${(err as Error).message}`, "danger");
    }
  };

  const handleSearchWorkspaceFiles = async (query: string) => {
    try {
      const entries = await opencodeClient.findFiles(query, 60);
      setFiles(entries);
    } catch {
      // Fall back silently while typing
    }
  };

  const handleSelectWorkspaceFile = async (relPath: string) => {
    setSelectedFilePath(relPath);
    try {
      const content = await opencodeClient.readFileText(relPath);
      setSelectedFileContent(content);
    } catch (err) {
      setSelectedFileContent(`Unable to read file: ${(err as Error).message}`);
    }
  };

  const handlePreviewPresentedFile = (file: PresentedFileItem) => {
    void (async () => {
      try {
        let code = nativeBridge.readLocalFileText(file.path);
        if (code === null) {
          code = await opencodeClient.fetchPresentedFileText(file.path);
        }
        const ext = file.name.split(".").pop()?.toLowerCase() || "txt";
        setLocalPreview({
          id: file.id,
          title: file.title || file.name,
          lang: ext === "htm" ? "html" : ext,
          code,
        });
        setArtifactInitialTab("artifacts");
        setArtifactOpen(true);
      } catch (err) {
        pushToast(`Preview failed: ${(err as Error).message}`, "danger");
      }
    })();
  };

  const handleRemovePresentedFile = (file: PresentedFileItem) => {
    if (!activeSessionId) return;
    void opencodeClient
      .deletePresentedFile(activeSessionId, file.id)
      .then(() => {
        setPresentedFiles((prev) => prev.filter((p) => p.id !== file.id));
        pushToast(`Removed ${file.name} from outputs`);
      })
      .catch((e) => pushToast(`Remove failed: ${(e as Error).message}`, "danger"));
  };

  const handleAnswerPrompt = (promptId: string, answers: Record<string, string | string[]>) => {
    setSubmittingPromptId(promptId);
    void opencodeClient
      .answerPrompt(promptId, answers)
      .then((res) => {
        const resolved = res as unknown as InteractivePromptItem & { asyncResumed?: boolean };
        setSessionPrompts((prev) => {
          const next = prev.map((p) =>
            p.id === promptId ? { ...p, status: "answered" as const, answers, resolvedAt: Date.now() } : p,
          );
          if (activeSessionId) {
            const stillPending = next.some(
              (p) => p.status === "pending" || p.status === "pending_async",
            );
            setPendingPromptSessions((sPrev) => {
              const sNext = new Set(sPrev);
              if (stillPending) sNext.add(activeSessionId);
              else sNext.delete(activeSessionId);
              return sNext;
            });
          }
          return next;
        });
        pushToast(
          resolved?.asyncResumed ? "Answer sent as follow-up reply" : "Answer submitted",
          "success",
        );
      })
      .catch((e) => pushToast(`Submit failed: ${(e as Error).message}`, "danger"))
      .finally(() => setSubmittingPromptId((prev) => (prev === promptId ? null : prev)));
  };

  const handleDismissPrompt = (promptId: string) => {
    setSubmittingPromptId(promptId);
    void opencodeClient
      .dismissPrompt(promptId)
      .then(() => {
        setSessionPrompts((prev) => {
          const next = prev.map((p) =>
            p.id === promptId ? { ...p, status: "dismissed" as const, resolvedAt: Date.now() } : p,
          );
          if (activeSessionId) {
            const stillPending = next.some(
              (p) => p.status === "pending" || p.status === "pending_async",
            );
            setPendingPromptSessions((sPrev) => {
              const sNext = new Set(sPrev);
              if (stillPending) sNext.add(activeSessionId);
              else sNext.delete(activeSessionId);
              return sNext;
            });
          }
          return next;
        });
        pushToast("Question skipped", "info");
      })
      .catch((e) => pushToast(`Skip failed: ${(e as Error).message}`, "danger"))
      .finally(() => setSubmittingPromptId((prev) => (prev === promptId ? null : prev)));
  };

  const handleDismissSuggestion = (id: string) => {
    setSessionSuggestions((prev) => prev.filter((s) => s.id !== id));
    void opencodeClient.deleteSuggestion(id).catch(() => {});
  };

  const handleOpenCodeAsArtifact = (code: string, lang: string) => {
    setLocalPreview({
      id: `local-art-${Date.now()}`,
      title: `${(lang || "code").toUpperCase()} Preview`,
      lang: lang || "txt",
      code,
    });
    setArtifactInitialTab("artifacts");
    setArtifactOpen(true);
    void loadWorkspaceArtifacts(activeSessionId);
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const isActiveRunning = activeSessionId ? runningSessions.has(activeSessionId) : false;

  const activeModelObj = useMemo(
    () => models.find((m) => `${m.providerID}/${m.id}` === activeModelRef),
    [models, activeModelRef],
  );
  const availableVariants = useMemo(() => {
    // Only expose variants actually registered by the backend for the selected model
    return (activeModelObj?.variants ?? []).map((v) => v.id);
  }, [activeModelObj]);

  // Real token & context calculation from live session/assistant messages + ContextUsage API
  const { sessionTokens, sessionCost, contextUsed, contextLimit } = useMemo(() => {
    const totals: TokenUsageInfo = {
      input: 0,
      output: 0,
      reasoning: 0,
      cache: { read: 0, write: 0 },
    };
    let costSum = 0;
    let lastContext = 0;

    for (const m of messages) {
      if (m.type !== "assistant") continue;
      if (m.tokens) {
        totals.input += m.tokens.input || 0;
        totals.output += m.tokens.output || 0;
        totals.reasoning += m.tokens.reasoning || 0;
        totals.cache.read += m.tokens.cache?.read || 0;
        totals.cache.write += m.tokens.cache?.write || 0;
        lastContext =
          (m.tokens.input || 0) +
          (m.tokens.cache?.read || 0) +
          (m.tokens.cache?.write || 0) +
          (m.tokens.output || 0);
      }
      if (typeof m.cost === "number") costSum += m.cost;
    }

    const finalTokens =
      totals.input + totals.output > 0
        ? totals
        : activeSession?.tokens ?? totals;
    const finalCost = costSum > 0 ? costSum : activeSession?.cost ?? 0;
    const measured = contextUsage?.window.measured || lastContext;
    const limit = contextUsage?.window.limit || activeModelObj?.limit.context || 128_000;

    return {
      sessionTokens: finalTokens,
      sessionCost: finalCost,
      contextUsed: measured,
      contextLimit: limit,
    };
  }, [messages, activeSession, contextUsage, activeModelObj]);

  const activeSubagents = useMemo(
    () =>
      sessions
        .filter((s) => activeSessionId && s.parentID === activeSessionId)
        .map((s) => ({
          id: s.id,
          title: s.title,
          busy: runningSessions.has(s.id),
        })),
    [sessions, activeSessionId, runningSessions],
  );

  const combinedTrayShells = useMemo(() => {
    const live: TrayShellItem[] = [...trayShells];
    const seen = new Set(live.map((s) => s.id));
    for (const m of messages) {
      if (m.type !== "assistant") continue;
      for (const part of m.content) {
        if (
          part.type === "tool" &&
          /^(bash|shell)$/i.test(part.name) &&
          (part.state.status === "running" || part.state.status === "streaming")
        ) {
          const id = `tool_${part.id || m.id}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const inp = part.state.input as Record<string, unknown> | undefined;
          const cmd =
            typeof inp?.command === "string" && inp.command.trim()
              ? inp.command.trim()
              : typeof inp?.cmd === "string" && inp.cmd.trim()
                ? inp.cmd.trim()
                : `${part.name}...`;
          live.push({ id, cmd });
        }
      }
    }
    return live;
  }, [trayShells, messages]);

  const showBootstrap = !bootstrap.ready || Boolean(bootstrap.error);
  const showLaunchSplash =
    !showBootstrap &&
    nativeBridge.isAndroidHost() &&
    !launchSplashDismissed &&
    serviceStatus.status !== "error" &&
    serviceStatus.status !== "restarting" &&
    !(serviceEverStartedRef.current && serviceStatus.status === "stopped");

  const launchSplashOverlay = showLaunchSplash ? (
    <LaunchSplash
      serviceStatus={serviceStatus}
      connected={sseConnected && initialHydrated}
      onDismissed={() => setLaunchSplashDismissed(true)}
    />
  ) : null;

  if (showBootstrap) {
    return (
      <BootstrapSplash
        state={bootstrap}
        connected={sseConnected}
        onRetry={() => nativeBridge.startBootstrap()}
      />
    );
  }

  const showWelcomeGate =
    showWelcomeScreen ||
    (nativeBridge.isAndroidHost() &&
      (!workspaceState.firstRunCompleted || !workspaceState.activeRoot));
  composerVisibleRef.current = activeTab === "chat" && !showLaunchSplash && !showWelcomeGate;

  if (showWelcomeGate) {
    return (
      <>
        {launchSplashOverlay}
        <CustomClipboardBar />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
        <ErrorBoundary fallbackTitle="Welcome screen failed to load">
          <React.Suspense fallback={<PanelLoadingFallback />}>
            <WorkspaceWelcomeScreen
              workspaceState={workspaceState}
              storageStatus={storageStatus}
              canDismiss={Boolean(workspaceState.activeRoot && workspaceState.firstRunCompleted)}
              onDismissToChat={() => setShowWelcomeScreen(false)}
              onRequestStorageAccess={() => nativeBridge.requestStorageAccess()}
              onWorkspaceActivated={(next) => {
                applyWorkspaceUpdate(next);
                setShowWelcomeScreen(false);
              }}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      </>
    );
  }

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)]">
      <CustomClipboardBar />
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      <SessionDrawer
        openMobile={drawerOpenMobile}
        onCloseMobile={() => setDrawerOpenMobile(false)}
        collapsedDesktop={sidebarCollapsedDesktop}
        onToggleCollapseDesktop={() => setSidebarCollapsedDesktop((v) => !v)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        runningSessions={runningSessions}
        pendingPromptSessions={pendingPromptSessions}
        onSelectSession={(id) => void handleSelectSession(id)}
        onNewSession={() => void handleNewSession()}
        onDeleteSession={(id) => void handleDeleteSession(id)}
        onRenameSession={(id, title) => void handleRenameSession(id, title)}
        activeInstructionTitle={activeInstruction?.title}
        activeWorkspaceName={workspaceState.activeName}
        activeWorkspacePath={workspaceState.activeRoot || storageStatus.workspaceDir}
        activeView={sidebarView}
        onChangeView={(view) => {
          setSidebarView(view);
          localStorage.setItem("freecode:sidebar-view", view);
        }}
        settingsActive={activeTab === "settings"}
        gitChangeCount={gitStatus?.totalChanges ?? 0}
        ciFailed={ciFailed}
        hasAppUpdate={hasVisibleAppUpdate}
        githubAuth={githubAuth}
        onGithubAuthChange={applyGithubAuth}
        gitStatus={gitStatus}
        gitCommits={gitCommits}
        gitStashes={gitStashes}
        gitLoading={gitLoading}
        githubRefreshSignal={githubRefreshSignal}
        onGitStatusChange={applyGitStatus}
        onGitStashesChange={setGitStashes}
        onRefreshGit={() => void refreshGitAll()}
        onCiFailureChange={setCiFailed}
        onAskAiPrompt={(prompt) => {
          setActiveTab("chat");
          setPrefillDraft({ nonce: Date.now(), text: prompt });
          pushToast("Prompt added to composer — review & send", "info");
        }}
        onToast={pushToast}
        onOpenWelcomeScreen={() => setShowWelcomeScreen(true)}
        onOpenInstructions={() => setInstructionsOpen(true)}
        onOpenToolsHub={() => {
          void loadCapabilities();
          setHubTab("tools");
          setHubOpen(true);
        }}
        onOpenFiles={() => {
          setActiveTab("chat");
          setArtifactInitialTab(
            diffs.length > 0 && !localPreview && artifacts.length === 0
              ? "diffs"
              : "artifacts",
          );
          setArtifactOpen(true);
          void loadWorkspaceArtifacts(activeSessionId);
        }}
        onOpenTerminal={() => setTerminalOpen(true)}
        onOpenDevServer={() => setDevServerOpen(true)}
        devServerRunning={devServerRunning}
        onOpenInspector={() => setInspectorOpen(true)}
        onOpenSecurity={() => setSecurityOpen(true)}
        onOpenDevTools={() => setDevToolsOpen(true)}
        onOpenStudio={() => setStudioOpen(true)}
        onOpenRemote={() => setRemoteOpen(true)}
        onOpenSettings={() => {
          setArtifactOpen(false);
          setActiveTab("settings");
          void refreshMetadata();
        }}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {serviceStatus.status === "restarting" && (
          <div
            role="status"
            aria-live="polite"
            className="shrink-0 flex items-center justify-center gap-2 px-3 py-1.5 bg-[var(--fc-accent-soft)] border-b border-[var(--fc-accent)]/30 text-[12px] font-medium text-[var(--fc-accent)]"
          >
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{serviceStatus.detail || "Restarting FREE-CODE engine..."}</span>
          </div>
        )}
        {/* Top App Bar */}
        <header
          className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--fc-border)] bg-[var(--fc-bg-surface)]"
          style={{ paddingTop: "calc(8px + var(--fc-safe-top))" }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              aria-label="Open sessions"
              onClick={() => setDrawerOpenMobile(true)}
              className="md:hidden relative fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
            >
              <Menu className="w-5 h-5" />
              {hasVisibleAppUpdate && (
                <span
                  aria-label="Update available"
                  className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--fc-accent)] ring-2 ring-[var(--fc-bg-canvas)]"
                />
              )}
            </button>
            {sidebarCollapsedDesktop && (
              <Tooltip label="Expand sessions">
                <button
                  type="button"
                  aria-label="Expand sidebar"
                  onClick={() => setSidebarCollapsedDesktop(false)}
                  className="hidden md:inline-flex fc-tap-target fc-focus-ring items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
            {activeTab === "settings" ? (
              <div className="min-w-0 px-1 text-[15px] font-semibold text-[var(--fc-text-primary)] truncate">
                Settings
              </div>
            ) : (
              (() => {
                const headerPct =
                  contextLimit > 0 ? Math.min(100, Math.round((contextUsed / contextLimit) * 100)) : 0;
                return (
                  <Tooltip label="Token & context usage (/usage)">
                    <button
                      type="button"
                      aria-label="Inspect token and context usage"
                      onClick={() => {
                        if (activeSessionId) {
                          void opencodeClient
                            .getSessionContextUsage(activeSessionId)
                            .then((u) => {
                              if (u) setContextUsage(u);
                            })
                            .catch(() => {});
                        }
                        setContextModalOpen(true);
                      }}
                      className="fc-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50 text-[11px] shrink-0 fc-mono"
                    >
                      <Gauge
                        className={`w-3.5 h-3.5 shrink-0 ${
                          headerPct >= 85
                            ? "text-[var(--fc-danger)]"
                            : headerPct >= 65
                              ? "text-[var(--fc-caution)]"
                              : "text-[var(--fc-accent)]"
                        }`}
                      />
                      <span className="text-[var(--fc-text-primary)]">
                        {formatTokenCount(
                          contextUsed + (isActiveRunning ? liveStreamStats?.estimatedOutputTokens ?? 0 : 0),
                        )}
                        /{formatTokenCount(contextLimit)}
                      </span>
                      <span className="text-[var(--fc-text-muted)]">{headerPct}%</span>
                      {isActiveRunning && (liveStreamStats?.tokensPerSec ?? 0) > 0 && (
                        <span className="text-[var(--fc-accent)] hidden sm:inline">
                          {liveStreamStats!.tokensPerSec} tok/s
                        </span>
                      )}
                      {sessionCost > 0 && (
                        <span className="text-[var(--fc-accent)] hidden sm:inline">
                          ${sessionCost.toFixed(3)}
                        </span>
                      )}
                    </button>
                  </Tooltip>
                );
              })()
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Tooltip label={activeInstruction?.title ? `System instructions (${activeInstruction.title})` : "System instructions"}>
              <button
                type="button"
                aria-label="System instructions"
                onClick={() => setInstructionsOpen(true)}
                className="relative fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-accent)] hover:bg-[var(--fc-bg-hover)]"
              >
                <ScrollText className="w-[18px] h-[18px]" />
                {activeInstruction && (
                  <span
                    aria-label="Custom instructions active"
                    className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[var(--fc-accent)] ring-2 ring-[var(--fc-bg-surface)]"
                  />
                )}
              </button>
            </Tooltip>

            <Tooltip label="Settings">
              <button
                type="button"
                aria-label="Settings"
                onClick={() => {
                  setArtifactOpen(false);
                  setActiveTab((t) => (t === "settings" ? "chat" : "settings"));
                }}
                className={`inline-flex relative fc-tap-target fc-focus-ring items-center justify-center rounded-[var(--fc-radius-sm)] transition-colors ${
                  activeTab === "settings"
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                    : "text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                }`}
              >
                <SettingsIcon className="w-[18px] h-[18px]" />
                {hasVisibleAppUpdate && (
                  <span
                    aria-label="Update available"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--fc-accent)] ring-2 ring-[var(--fc-bg-canvas)]"
                  />
                )}
              </button>
            </Tooltip>
          </div>
        </header>

        {/* Non-blocking 1-line update alert strip (next18.md) */}
        {showUpdateBanner && appUpdateState && (
          <div
            role="status"
            aria-label="App update available"
            className="shrink-0 flex items-center gap-2 px-3 py-1.5 bg-[var(--fc-accent-soft)] border-b border-[var(--fc-accent)]/30 text-[12px] text-[var(--fc-text-primary)]"
          >
            <span className="inline-block w-2 h-2 rounded-full bg-[var(--fc-accent)] shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {appUpdateState.status === "ready_to_install"
                ? `v${appUpdateState.latestVersion} ready to install`
                : appUpdateState.status === "downloading"
                  ? `Downloading v${appUpdateState.latestVersion}…`
                  : `Update v${appUpdateState.latestVersion} available${appUpdateState.isPreRelease ? " (Pre-release)" : ""}`}
            </span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic("tap");
                setUpdateModalOpen(true);
              }}
              className="fc-focus-ring px-2.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold shrink-0"
            >
              {appUpdateState.status === "ready_to_install" ? "Install" : "Update"}
            </button>
            <button
              type="button"
              onClick={() => setDismissedUpdateBannerVer(appUpdateState.latestVersion)}
              className="fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] text-[11px] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
            >
              Later
            </button>
          </div>
        )}

        {/* Workspace body + Secondary Artifact side panel */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <main className="flex-1 min-w-0 h-full overflow-hidden">
            {activeTab === "chat" ? (
              <ChatThread
                messages={messages}
                loading={loadingMessages}
                running={isActiveRunning}
                activeModelLabel={activeModelRef || "Configure in Settings"}
                activeModelIsFree={Boolean(activeModelObj && isFreeModel(activeModelObj))}
                activeAgentId={activeAgentId}
                agents={agents}
                availableVariants={availableVariants}
                activeVariant={activeVariant}
                onSelectVariant={(v) => {
                  setActiveVariant(v);
                  if (activeModelRef) void handleSelectModel(activeModelRef, v);
                }}
                webSearchEnabled={naraWebSearch}
                onToggleWebSearch={() => {
                  const next = !naraWebSearch;
                  if (activeModelRef.toLowerCase().startsWith("nararouter/")) {
                    const baseId = activeModelRef.slice("nararouter/".length).replace(/:online$/, "");
                    const onlineExists = models.some(
                      (m) => m.providerID === "nararouter" && m.id === `${baseId}:online`,
                    );
                    if (next && !onlineExists) {
                      setNaraWebSearch(false);
                      localStorage.setItem(STORAGE_NARA_WEB_SEARCH, "false");
                      pushToast(`Web search (:online) is not listed for ${baseId} on NaraRouter`, "caution");
                      return;
                    }
                    setNaraWebSearch(next);
                    localStorage.setItem(STORAGE_NARA_WEB_SEARCH, String(next));
                    void handleSelectModel(activeModelRef, activeVariant, next);
                    pushToast(
                      next ? "NaraRouter web search (:online) enabled" : "NaraRouter web search disabled",
                      "info",
                    );
                  } else {
                    pushToast("Select a NaraRouter model with :online support first", "caution");
                  }
                }}
                onCycleAgent={handleCycleAgent}
                onSelectAgent={(agentId) => void handleSelectAgent(agentId)}
                contextUsed={contextUsed}
                contextLimit={contextLimit}
                sessionTokens={sessionTokens}
                sessionCost={sessionCost}
                activeSubagents={activeSubagents}
                serverCommands={serverCommands}
                skills={skills}
                attachments={attachments}
                onRemoveAttachment={(i) => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                onAttachFile={() => {
                  setStorageStatus(nativeBridge.getStorageStatus());
                  setAttachSheetOpen(true);
                }}
                onSend={(text) => {
                  setPrefillDraft(null);
                  void handleSend(text);
                }}
                prefillDraft={prefillDraft}
                onPrefillConsumed={handlePrefillConsumed}
                onRunSlashCommand={(cmd, args) => void handleRunSlashCommand(cmd, args)}
                onInterrupt={() => void handleInterrupt()}
                onOpenDiffPanel={() => {
                  setArtifactInitialTab("diffs");
                  setArtifactOpen(true);
                  void loadWorkspaceArtifacts(activeSessionId);
                }}
                onOpenModelPicker={() => setModelModalOpen(true)}
                onOpenContextModal={() => {
                  if (activeSessionId) {
                    void opencodeClient
                      .getSessionContextUsage(activeSessionId)
                      .then((u) => {
                        if (u) setContextUsage(u);
                      })
                      .catch(() => {});
                  }
                  setContextModalOpen(true);
                }}
                onOpenHub={() => {
                  void loadCapabilities();
                  setHubTab("tools");
                  setHubOpen(true);
                }}
                onOpenSubagent={(sid) => void handleSelectSession(sid)}
                onOpenCodeAsArtifact={handleOpenCodeAsArtifact}
                onForkAtMessage={(msgId) => {
                  if (!activeSessionId) return;
                  void opencodeClient
                    .forkSession(activeSessionId, msgId)
                    .then((forked) => {
                      setSessions((prev) => [forked, ...prev]);
                      void handleSelectSession(forked.id);
                      pushToast("Forked session from message", "success");
                    })
                    .catch((e) => pushToast(`Fork failed: ${(e as Error).message}`, "danger"));
                }}
                onRevertToMessage={(msgId) => {
                  if (!activeSessionId) return;
                  setConfirmAction({ kind: "undo", messageId: msgId });
                }}
                onDeleteMessage={(msgId, role) => {
                  if (!activeSessionId) return;
                  setConfirmAction({ kind: "delete", messageId: msgId, role });
                }}
                liveStreamStats={liveStreamStats}
                retryState={retryState && retryState.sessionId === activeSessionId ? retryState : null}
                onEditUserMessage={(msgId, newText) => void handleEditUserMessage(msgId, newText)}
                isReverted={Boolean(activeSession?.revert)}
                onUndoRevert={() => {
                  if (!activeSessionId) return;
                  void opencodeClient
                    .clearSessionRevert(activeSessionId)
                    .then(async () => {
                      const updated = await opencodeClient.listSessions().catch(() => sessions);
                      setSessions(updated);
                      await loadSessionMessages(activeSessionId);
                      pushToast("Restored reverted turn", "success");
                    })
                    .catch((e) => pushToast(`Redo failed: ${(e as Error).message}`, "danger"));
                }}
                externalDraftInsert={externalDraftInsert}
                onClearExternalDraftInsert={() => setExternalDraftInsert(undefined)}
                trayShells={combinedTrayShells}
                trayToasts={trayToasts}
                onDismissTrayToast={(id) => setTrayToasts((prev) => prev.filter((t) => t.id !== id))}
                permissionMode={permissionMode}
                environmentLabel={serviceStatus.status === "running" || serviceStatus.status === "idle" ? "Local" : "Offline"}
                connectionConnected={sseConnected}
                connectionLabel={sseConnected ? "Connected" : serviceStatus.label}
                presentedFiles={presentedFiles}
                onPreviewPresentedFile={handlePreviewPresentedFile}
                onRemovePresentedFile={handleRemovePresentedFile}
                onToast={pushToast}
                prompts={sessionPrompts}
                submittingPromptId={submittingPromptId}
                onAnswerPrompt={handleAnswerPrompt}
                onDismissPrompt={handleDismissPrompt}
                pendingPermissions={pendingPermissions}
                replyingPermission={replyingPermission}
                onReplyPermission={(req, decision, msg) =>
                  void handleReplyPermission(req, decision, msg)
                }
                onExpandPermission={(req) => setExpandedPermissionId(req.id)}
                onDismissPermission={handleDismissPermission}
                pendingForms={pendingForms}
                submittingForm={submittingForm}
                onSubmitForm={(f, ans) => void handleSubmitForm(f, ans)}
                onCancelForm={(f) => void handleCancelForm(f)}
                onExpandForm={(f) => setExpandedFormId(f.id)}
                onDismissForm={handleDismissForm}
                suggestions={sessionSuggestions}
                onOpenLibrary={(kind) => {
                  const subMap: Record<SuggestedInstallItem["kind"], LibrarySubTab> = {
                    mcp: "mcp",
                    skill: "skills",
                    plugin: "plugins",
                    agent: "agents",
                    tool: "tools",
                  };
                  setLibrarySubTab(subMap[kind] || "mcp");
                  setHubTab("marketplace");
                  setHubOpen(true);
                }}
                onDismissSuggestion={handleDismissSuggestion}
                onMarketplaceInstalled={() => void loadCapabilities()}
                onChangePermissionMode={(mode) => {
                  const prevMode = permissionModeRef.current;
                  setPermissionMode(mode);
                  void opencodeClient
                    .setPermissionMode(mode)
                    .then((applied) => {
                      if (applied === "full" || applied === "ask" || applied === "readonly") {
                        setPermissionMode(applied);
                      }
                      pushToast(`Permission mode: ${applied || mode}`, "info");
                    })
                    .catch((e) => {
                      setPermissionMode(prevMode);
                      pushToast(`Permission update failed (reverted to ${prevMode}): ${(e as Error).message}`, "danger");
                    });
                }}
                gitBranch={gitState.current}
                gitBranches={gitState.branches}
                gitIsRepo={gitState.isRepo}
                gitDirty={gitState.dirty}
                onRefreshBranches={() => void loadComposerMeta()}
                onCheckoutBranch={(branch, create) => {
                  void opencodeClient
                    .checkoutGitBranch(branch, create)
                    .then(() => {
                      pushToast(`${create ? "Created" : "Switched"} branch: ${branch}`, "success");
                      void loadComposerMeta();
                    })
                    .catch((e) => pushToast(`Git checkout failed: ${(e as Error).message}`, "danger"));
                }}
                onRunShellShortcut={(cmd) => {
                  if (permissionMode === "readonly") {
                    pushToast("Read Only mode blocks direct !shell commands", "caution");
                    return;
                  }
                  if (permissionMode === "ask") {
                    setConfirmAction({ kind: "shell", command: cmd });
                    return;
                  }
                  executeDirectShell(cmd);
                }}
                onOpenTerminal={() => setTerminalOpen(true)}
                onOpenEnvironment={() => setRemoteOpen(true)}
              />
            ) : (
              <ErrorBoundary fallbackTitle="Settings failed to load">
                <React.Suspense fallback={<PanelLoadingFallback />}>
                  <SettingsScreen
                    theme={theme}
                onChangeTheme={(next) => {
                  triggerHaptic("tick");
                  setTheme(next);
                }}
                motionPref={motionPref}
                onChangeMotionPref={(next) => {
                  triggerHaptic("tick");
                  setMotionPref(next);
                }}
                serviceStatus={serviceStatus}
                storageStatus={storageStatus}
                syncing={syncing}
                onRestartServer={() => {
                  prevServiceStatusRef.current = "restarting";
                  setServiceStatus((prev) => ({
                    ...prev,
                    status: "restarting",
                    label: "Restarting",
                    detail: "Restarting FREE-CODE engine...",
                  }));
                  nativeBridge.restartAgentServer();
                  pushToast("Restarting FREE-CODE engine...", "info");
                }}
                onRepairRuntime={() => {
                  const res = nativeBridge.repairRuntime();
                  pushToast(res.message, res.ok ? "success" : "danger");
                }}
                onRebootstrap={() => {
                  nativeBridge.rebootstrap();
                  pushToast("Starting full clean runtime reset...", "info");
                }}
                onRequestStorageAccess={() => {
                  nativeBridge.requestStorageAccess();
                }}
                activeWorkspaceName={workspaceState.activeName}
                activeWorkspacePath={workspaceState.activeRoot || storageStatus.workspaceDir}
                onOpenWelcomeScreen={() => setShowWelcomeScreen(true)}
                onToggleWakeLock={(enabled) => {
                  nativeBridge.setWakeLockEnabled(enabled);
                  setServiceStatus(nativeBridge.getServiceStatus());
                }}
                providers={providers}
                models={models}
                integrations={integrations}
                activeModelRef={activeModelRef}
                onSelectModel={(ref) => void handleSelectModel(ref)}
                savedProviders={savedProviders}
                onSaveProviderKey={handleSaveProviderKey}
                onDeleteProviderKey={(pid) => {
                  nativeBridge.deleteProviderKey(pid);
                  setSavedProviders(nativeBridge.listSavedProviders());
                  void refreshMetadata(false);
                  pushToast(`Removed key for ${pid}`, "caution");
                }}
                logs={logs}
                onRefreshData={() => void refreshMetadata(true)}
                onOpenInstructions={() => setInstructionsOpen(true)}
                activeInstructionTitle={activeInstruction?.title}
                onOpenHub={(tab) => {
                  void loadCapabilities();
                  setHubTab(tab);
                  setHubOpen(true);
                }}
                mcpCount={mcpServers.length}
                skillCount={skills.length}
                pluginCount={plugins.length}
                agentCount={agents.length}
                customProviders={customProviders}
                onCustomProvidersChanged={() => {
                  void refreshMetadata(false);
                }}
                appUpdateState={appUpdateState}
                onOpenUpdateModal={() => setUpdateModalOpen(true)}
                onCheckAppUpdate={() => {
                  const next = nativeBridge.checkForAppUpdate(true);
                  if (next) setAppUpdateState(next);
                  else pushToast("Update check is available inside the Android app", "info");
                }}
                onToast={pushToast}
              />
                </React.Suspense>
              </ErrorBoundary>
            )}
          </main>

          {artifactOpen && (
            <ErrorBoundary fallbackTitle="Files & Diffs panel failed to load">
              <React.Suspense fallback={null}>
                <ArtifactPanel
                  open={artifactOpen}
            onClose={() => setArtifactOpen(false)}
            initialTab={artifactInitialTab}
            diffs={diffs}
            presentedFiles={presentedFiles}
            onPreviewPresentedFile={handlePreviewPresentedFile}
            onRemovePresentedFile={handleRemovePresentedFile}
            onToast={pushToast}
            files={files}
            currentBrowseDir={currentBrowseDir}
            activeRootPath={workspaceState.activeRoot || storageStatus.workspaceDir}
            selectedFilePath={selectedFilePath}
            selectedFileContent={selectedFileContent}
            artifacts={artifacts}
            activeArtifact={activeArtifact}
            localPreview={localPreview}
            onClearLocalPreview={() => setLocalPreview(null)}
            onBrowseDir={(dir) => void handleBrowseDir(dir)}
            onSearchFiles={(q) => void handleSearchWorkspaceFiles(q)}
            onSelectFile={(p) => void handleSelectWorkspaceFile(p)}
            onAttachWorkspacePath={(entry) => {
              const abs = entry.path.startsWith("/")
                ? entry.path
                : `${opencodeClient.getWorkspaceDir()}/${entry.path}`;
              const built = nativeBridge.resolveLocalPathAttachment(abs);
              if (built.ok && built.attachment) {
                setAttachments((prev) => [...prev, built.attachment!]);
                pushToast(`Attached ${built.attachment.name}`, "success");
              } else {
                pushToast(built.error || "Could not attach workspace item", "danger");
              }
            }}
            onSelectArtifact={(id) => {
              void opencodeClient
                .getArtifact(id)
                .then(setActiveArtifact)
                .catch((e) => pushToast(`Could not load artifact: ${(e as Error).message}`, "danger"));
            }}
            onDeleteArtifact={(id) => {
              void opencodeClient
                .deleteArtifact(id)
                .then(() => {
                  setArtifacts((prev) => prev.filter((a) => a.id !== id));
                  if (activeArtifact?.info.id === id) setActiveArtifact(null);
                  pushToast("Deleted artifact");
                })
                .catch((e) => pushToast(`Delete artifact failed: ${(e as Error).message}`, "danger"));
            }}
            onPublishLocalPreview={(prev) => {
              const ext = prev.lang === "html" || prev.lang === "svg" ? `.${prev.lang}` : ".txt";
              const entryName = `index${ext}`;
              void opencodeClient
                .createArtifact({
                  title: prev.title,
                  entry: entryName,
                  files: { [entryName]: prev.code },
                  sessionID: activeSessionId || undefined,
                })
                .then((created) => {
                  setLocalPreview(null);
                  void loadWorkspaceArtifacts(activeSessionId);
                  void opencodeClient.getArtifact(created.id).then(setActiveArtifact).catch(() => {});
                  pushToast(`Saved artifact: ${created.title}`, "success");
                })
                .catch((e) => pushToast(`Artifact save failed: ${(e as Error).message}`, "danger"));
            }}
            onRefresh={() => void loadWorkspaceArtifacts(activeSessionId)}
          />
              </React.Suspense>
            </ErrorBoundary>
          )}
        </div>
      </div>

      {/* Expanded Permission Gate Modal (only when user clicks Expand or off chat tab) */}
      {updateModalOpen && (
        <ErrorBoundary fallbackTitle="Update dialog failed to load">
          <React.Suspense fallback={null}>
            <AppUpdateModal
              open={updateModalOpen}
        state={appUpdateState}
        onClose={() => setUpdateModalOpen(false)}
        onCheckNow={() => {
          const next = nativeBridge.checkForAppUpdate(true);
          if (next) setAppUpdateState(next);
        }}
        onDownload={() => {
          nativeBridge.downloadAppUpdate();
        }}
        onCancelDownload={() => {
          nativeBridge.cancelAppUpdateDownload();
        }}
        onInstall={() => {
          const res = nativeBridge.installAppUpdate();
          if (res.startsWith("error:")) {
            pushToast(`Install failed: ${res.slice(6)}`, "danger");
          }
        }}
        onOpenInstallPermission={() => {
          nativeBridge.openInstallPermissionSettings();
        }}
        onSkipVersion={(ver) => {
          nativeBridge.skipAppUpdateVersion(ver);
          setDismissedUpdateBannerVer(ver);
          pushToast(`Skipped update v${ver}`, "info");
        }}
        onClearCache={() => {
          nativeBridge.clearAppUpdateCache();
          pushToast("Cleared cached update APK", "caution");
        }}
      />
          </React.Suspense>
        </ErrorBoundary>
      )}

      <PermissionDialog
        request={
          pendingPermissions[0] &&
          (expandedPermissionId === pendingPermissions[0].id || activeTab !== "chat")
            ? pendingPermissions[0]
            : null
        }
        submitting={replyingPermission}
        onReply={(req, decision, msg) => {
          setExpandedPermissionId(null);
          void handleReplyPermission(req, decision, msg);
        }}
      />

      {/* Expanded Tool Form Modal (only when user clicks Expand or off chat tab) */}
      <FormPromptDialog
        form={
          pendingForms[0] &&
          (expandedFormId === pendingForms[0].id || activeTab !== "chat")
            ? pendingForms[0]
            : null
        }
        submitting={submittingForm}
        onSubmit={(f, ans) => {
          setExpandedFormId(null);
          void handleSubmitForm(f, ans);
        }}
        onCancel={(f) => {
          setExpandedFormId(null);
          void handleCancelForm(f);
        }}
      />

      {/* Quick Model Picker Sheet */}
      <ModelPickerSheet
        open={modelModalOpen}
        onClose={() => setModelModalOpen(false)}
        providers={providers}
        models={models}
        activeModelRef={activeModelRef}
        onSelectModel={(ref) => void handleSelectModel(ref)}
      />

      {/* File, Folder & Local Path Attachment Sheet */}
      <AttachmentSheet
        open={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        storageStatus={storageStatus}
        onAttach={(att) => {
          setAttachments((prev) => [...prev, att]);
          pushToast(`Attached ${att.name}`, "success");
        }}
        onError={(msg) => pushToast(msg, "danger")}
      />

      {/* Real Token & Context HUD Modal */}
      <ContextUsageModal
        open={contextModalOpen}
        onClose={() => setContextModalOpen(false)}
        contextLimit={contextLimit}
        sessionTokens={sessionTokens}
        sessionCost={sessionCost}
        contextUsage={contextUsage}
        usageLimits={usageLimits}
        running={isActiveRunning}
        compacting={compacting}
        compactionDelta={compactionDelta}
        compactionError={compactionError}
        onCompact={() => {
          if (!activeSessionId) return;
          setCompacting(true);
          setCompactionError(null);
          void opencodeClient
            .compactSession(activeSessionId)
            .then(() => {
              pushToast("Compacting session context...", "info");
            })
            .catch((e) => {
              setCompacting(false);
              const msg = (e as Error).message || "Compact failed";
              setCompactionError(msg);
              pushToast(`Compact failed: ${msg}`, "danger");
            });
        }}
        onRefresh={() => {
          if (activeSessionId) {
            void opencodeClient
              .getSessionContextUsage(activeSessionId)
              .then((u) => {
                if (u) setContextUsage(u);
              })
              .catch(() => {});
          }
          void opencodeClient.getUsageLimits().then((l) => l && setUsageLimits(l)).catch(() => {});
        }}
      />

      {/* MCP, Skills, Plugins & Agents Hub */}
      {hubOpen && (
        <ErrorBoundary fallbackTitle="Capabilities Hub failed to load">
          <React.Suspense fallback={null}>
            <WorkspaceHubModal
              open={hubOpen}
        initialTab={hubTab}
        initialLibraryTab={librarySubTab}
        onClose={() => setHubOpen(false)}
        tools={registeredTools}
        mcpServers={mcpServers}
        mcpResources={mcpResources}
        skills={skills}
        plugins={plugins}
        agents={agents}
        activeAgentId={activeAgentId}
        onRefresh={() => void loadCapabilities()}
        onToast={pushToast}
        onInstallByAi={(entry: InstallByAiEntry) => {
          const prompt = buildInstallByAiPrompt(entry);
          setHubOpen(false);
          setActiveTab("chat");
          void (async () => {
            await handleNewSession();
            setPrefillDraft({ nonce: Date.now(), text: prompt });
            pushToast("Install prompt ready — tap Send to start.", "info");
          })();
        }}
        onSyncMcpJson={() => syncMcpJsonConfigs(mcpServers, true)}
        onAddMcp={async (name, cfg) => {
          await persistMcpToConfig(name, cfg);
          await opencodeClient.addMcpServer(name, cfg);
          await opencodeClient.connectMcpServer(name);
          await loadCapabilities();
          pushToast(`Added & connected MCP server ${name}`, "success");
        }}
        onToggleMcp={async (name, connect) => {
          if (connect) {
            await opencodeClient.connectMcpServer(name);
            pushToast(`Connected MCP: ${name}`, "success");
          } else {
            await opencodeClient.disconnectMcpServer(name);
            pushToast(`Disconnected MCP: ${name}`, "caution");
          }
          await loadCapabilities();
        }}
        onRemoveMcp={async (name) => {
          await persistMcpToConfig(name, null).catch(() => {});
          await opencodeClient.removeMcpServer(name);
          await loadCapabilities();
          pushToast(`Removed MCP: ${name}`);
        }}
        onRunSkill={async (sk) => {
          const sid = await ensureActiveSession(`Skill: ${sk.name}`);
          await opencodeClient.activateSessionSkill(sid, sk.id);
          setActiveTab("chat");
          pushToast(`Activated skill: ${sk.name}`, "success");
        }}
        onCheckPluginUpdates={async () => {
          const list = await opencodeClient.checkPluginUpdates();
          setPlugins(list);
          pushToast("Checked plugin updates", "info");
        }}
        onUpdatePlugins={async (targets) => {
          await opencodeClient.updatePlugins(targets);
          await loadCapabilities();
          pushToast("Updated plugins", "success");
        }}
        onAddPluginPackage={async (pkg) => {
          const docs = await opencodeClient.getConfig().catch(() => []);
          const globalDoc = docs.find((d) => d.type === "document" && d.path && d.path.includes(".config/opencode"));
          const configPath =
            globalDoc?.path ||
            (storageStatus.homeDir ? `${storageStatus.homeDir}/.config/opencode/opencode.json` : "opencode.json");
          const baseInfo: Record<string, unknown> = globalDoc?.info ? { ...globalDoc.info } : {};
          const existingList = Array.isArray(baseInfo.plugins) ? [...baseInfo.plugins] : [];
          const already = existingList.some(
            (item) => item === pkg || (typeof item === "object" && item !== null && (item as { package?: string }).package === pkg),
          );
          if (!already) {
            existingList.push(pkg);
          }
          baseInfo.plugins = existingList;
          await opencodeClient.writeFileText(configPath, JSON.stringify(baseInfo, null, 2) + "\n");
          await loadCapabilities();
          pushToast(`Added plugin "${pkg}" — restart engine to load`, "success");
        }}
        onSelectAgent={handleSelectAgent}
        onMentionAgent={(name) => {
          setActiveTab("chat");
          setExternalDraftInsert(`@${name}`);
        }}
        onAgentsChanged={() => void loadCapabilities()}
      />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Global System Instructions Modal */}
      {instructionsOpen && (
        <ErrorBoundary fallbackTitle="System Instructions failed to load">
          <React.Suspense fallback={null}>
            <SystemInstructionsModal
              open={instructionsOpen}
        onClose={() => setInstructionsOpen(false)}
        presets={instructionPresets}
        activePresetId={activeInstructionId}
        onSelectPreset={setActiveInstructionId}
        onUpsertPreset={(preset) => {
          setInstructionPresets((prev) => {
            const exists = prev.some((p) => p.id === preset.id);
            return exists ? prev.map((p) => (p.id === preset.id ? preset : p)) : [preset, ...prev];
          });
        }}
        onDeletePreset={(id) => {
          setInstructionPresets((prev) => prev.filter((p) => p.id !== id));
          if (activeInstructionId === id) setActiveInstructionId(null);
          pushToast("Deleted instruction preset");
        }}
        models={models}
      />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Phase 2 Control Panels */}
      {runtimeOpen && (
        <ErrorBoundary fallbackTitle="Runtime Controls failed to load">
          <React.Suspense fallback={null}>
            <RuntimeControlModal
              open={runtimeOpen}
              activeSessionId={activeSessionId}
              onClose={() => setRuntimeOpen(false)}
              onOpenFullTerminal={() => {
                setRuntimeOpen(false);
                setTerminalOpen(true);
              }}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {terminalOpen && (
        <ErrorBoundary fallbackTitle="Terminal failed to load">
          <React.Suspense fallback={null}>
            <TerminalDrawer
              open={terminalOpen}
              onClose={() => setTerminalOpen(false)}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {inspectorOpen && (
        <ErrorBoundary fallbackTitle="Session Inspector failed to load">
          <React.Suspense fallback={null}>
            <SessionInspectorModal
              open={inspectorOpen}
              activeSessionId={activeSessionId}
              onClose={() => setInspectorOpen(false)}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {securityOpen && (
        <ErrorBoundary fallbackTitle="Security & Credentials failed to load">
          <React.Suspense fallback={null}>
            <SecurityCredentialsModal
              open={securityOpen}
              onClose={() => setSecurityOpen(false)}
              onToast={pushToast}
              onMetadataChanged={() => void refreshMetadata(false)}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {devToolsOpen && (
        <ErrorBoundary fallbackTitle="DevTools failed to load">
          <React.Suspense fallback={null}>
            <DevToolsModal
              open={devToolsOpen}
              onClose={() => setDevToolsOpen(false)}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {devServerOpen && (
        <ErrorBoundary fallbackTitle="Dev Server failed to load">
          <React.Suspense fallback={null}>
            <DevServerPanel
              open={devServerOpen}
              onClose={() => setDevServerOpen(false)}
              onOpenSwitchEdition={() => {
                setArtifactOpen(false);
                setActiveTab("settings");
              }}
              onSendDebugToAi={(prompt) => {
                setActiveTab("chat");
                setPrefillDraft({ nonce: Date.now(), text: prompt });
                pushToast("Dev Server logs added to composer — review & send", "info");
              }}
              onStatusSummaryChange={setDevServerRunning}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {studioOpen && (
        <ErrorBoundary fallbackTitle="Media Studio failed to load">
          <React.Suspense fallback={null}>
            <StudioMediaModal
              open={studioOpen}
              activeSessionId={activeSessionId}
              activeModel={
                activeModelRef && activeModelRef.includes("/")
                  ? {
                      providerID: activeModelRef.split("/")[0],
                      id: activeModelRef.slice(activeModelRef.indexOf("/") + 1),
                      variant: activeVariant,
                    }
                  : null
              }
              models={models}
              onClose={() => setStudioOpen(false)}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {remoteOpen && (
        <ErrorBoundary fallbackTitle="Remote & Sync failed to load">
          <React.Suspense fallback={null}>
            <RemoteSyncModal
              open={remoteOpen}
              activeSessionId={activeSessionId}
              onClose={() => setRemoteOpen(false)}
              onToast={pushToast}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      <ConfirmActionModal
        open={confirmAction !== null}
        busy={confirmBusy}
        tone={confirmAction?.kind === "delete" ? "danger" : "caution"}
        title={
          confirmAction?.kind === "delete"
            ? "Delete message?"
            : confirmAction?.kind === "shell"
              ? "Run shell command?"
              : "Undo from this message?"
        }
        description={
          confirmAction?.kind === "delete"
            ? `Permanently delete this ${confirmAction.role === "user" ? "user message" : "AI response"} from the session? This cannot be undone.`
            : confirmAction?.kind === "shell"
              ? `Execute directly in workspace: ${confirmAction.command}`
              : "Undo now permanently removes this turn and subsequent messages immediately. Or choose 'Undo (keep Redo)' to stage it with the restore banner."
        }
        primaryLabel={
          confirmAction?.kind === "delete"
            ? "Delete permanently"
            : confirmAction?.kind === "shell"
              ? "Run command"
              : "Undo now"
        }
        primaryTone={confirmAction?.kind === "delete" ? "danger" : "caution"}
        secondaryLabel={confirmAction?.kind === "undo" ? "Undo (keep Redo)" : undefined}
        onCancel={() => {
          if (!confirmBusy) setConfirmAction(null);
        }}
        onPrimary={() => {
          if (!confirmAction) return;
          if (confirmAction.kind === "shell") {
            const cmd = confirmAction.command;
            setConfirmAction(null);
            executeDirectShell(cmd);
            return;
          }
          if (!activeSessionId) return;
          setConfirmBusy(true);
          if (confirmAction.kind === "delete") {
            const target = confirmAction.messageId;
            void opencodeClient
              .deleteSessionMessage(activeSessionId, target)
              .then(async () => {
                setMessages((prev) => prev.filter((m) => m.id !== target));
                const [updated] = await Promise.all([
                  opencodeClient.listSessions().catch(() => sessions),
                  opencodeClient
                    .getSessionContextUsage(activeSessionId)
                    .then((u) => setContextUsage(u))
                    .catch(() => {}),
                ]);
                setSessions(updated);
                pushToast("Message deleted", "success");
              })
              .catch((e) => pushToast(`Delete failed: ${(e as Error).message}`, "danger"))
              .finally(() => {
                setConfirmBusy(false);
                setConfirmAction(null);
              });
          } else {
            const target = confirmAction.messageId;
            void opencodeClient
              .stageSessionRevert(activeSessionId, target, true)
              .then(() => opencodeClient.commitSessionRevert(activeSessionId))
              .then(async () => {
                const updated = await opencodeClient.listSessions().catch(() => sessions);
                setSessions(updated);
                await loadSessionMessages(activeSessionId);
                pushToast("Turn undone immediately", "caution");
              })
              .catch((e) => pushToast(`Undo failed: ${(e as Error).message}`, "danger"))
              .finally(() => {
                setConfirmBusy(false);
                setConfirmAction(null);
              });
          }
        }}
        onSecondary={() => {
          if (!confirmAction || confirmAction.kind !== "undo" || !activeSessionId) return;
          setConfirmBusy(true);
          const target = confirmAction.messageId;
          void opencodeClient
            .stageSessionRevert(activeSessionId, target, true)
            .then(async () => {
              const updated = await opencodeClient.listSessions().catch(() => sessions);
              setSessions(updated);
              await loadSessionMessages(activeSessionId);
              pushToast("Reverted turn staged — Redo available", "caution");
            })
            .catch((e) => pushToast(`Undo failed: ${(e as Error).message}`, "danger"))
            .finally(() => {
              setConfirmBusy(false);
              setConfirmAction(null);
            });
        }}
      />

      {/* Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        sessions={sessions}
        onSelectSession={(id) => void handleSelectSession(id)}
        onNewSession={() => void handleNewSession()}
        onOpenSettings={() => {
          setActiveTab("settings");
          void refreshMetadata();
        }}
        onOpenFiles={() => {
          setActiveTab("chat");
          setArtifactInitialTab(
            diffs.length > 0 && !localPreview && artifacts.length === 0
              ? "diffs"
              : "artifacts",
          );
          setArtifactOpen(true);
          void loadWorkspaceArtifacts(activeSessionId);
        }}
        onRestartServer={() => {
          nativeBridge.restartAgentServer();
          pushToast("FREE-CODE engine restarted", "info");
        }}
        onOpenHub={(tab) => {
          void loadCapabilities();
          setHubTab(tab);
          setHubOpen(true);
        }}
        onOpenUsage={() => setContextModalOpen(true)}
      />
      {launchSplashOverlay}
    </div>
  );
};

function parseModelRef(
  ref: string,
  variant?: string,
): { id: string; providerID: string; variant?: string } | undefined {
  const idx = ref.indexOf("/");
  if (idx <= 0) return undefined;
  return {
    providerID: ref.slice(0, idx),
    id: ref.slice(idx + 1),
    ...(variant ? { variant } : {}),
  };
}
