import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Command,
  FolderGit2,
  Menu,
  MessageSquare,
  PanelLeftOpen,
  Settings as SettingsIcon,
} from "lucide-react";
import { opencodeClient } from "./api/opencodeClient";
import { nativeBridge } from "./bridge/nativeBridge";
import type {
  AssistantMessage,
  BootstrapState,
  FileDiffInfo,
  FsEntry,
  IntegrationInfo,
  ModelInfo,
  OpencodeEvent,
  PendingFormInfo,
  PermissionReplyDecision,
  PermissionRequest,
  PickedAttachment,
  ProviderInfo,
  SavedProviderSummary,
  ServiceStatusInfo,
  SessionInfo,
  SessionMessage,
  StorageStatusInfo,
  ToolPart,
} from "./types/opencode";
import { BootstrapSplash } from "./components/BootstrapSplash";
import { ChatThread } from "./components/ChatThread";
import { SessionDrawer } from "./components/SessionDrawer";
import { ArtifactPanel } from "./components/ArtifactPanel";
import { SettingsScreen } from "./components/SettingsScreen";
import { PermissionDialog } from "./components/PermissionDialog";
import { FormPromptDialog } from "./components/FormPromptDialog";
import { AttachmentSheet } from "./components/AttachmentSheet";
import { ModelPickerSheet } from "./components/ModelPickerSheet";
import { ToastStack, type ToastItem } from "./components/ui/ToastStack";
import { CommandPalette } from "./components/ui/CommandPalette";
import { Tooltip } from "./components/ui/Tooltip";

type ActiveTab = "chat" | "settings";

const STORAGE_ACTIVE_SESSION = "freecode:activeSessionId";
const STORAGE_SIDEBAR_COLLAPSED = "freecode:sidebarCollapsed";
const STORAGE_THEME = "freecode:theme";
const STORAGE_MOTION = "freecode:motion";
const STORAGE_ACTIVE_MODEL = "freecode:activeModelRef";

export const App: React.FC = () => {
  const [bootstrap, setBootstrap] = useState<BootstrapState>(() => nativeBridge.getBootstrapState());
  const [serviceStatus, setServiceStatus] = useState<ServiceStatusInfo>(() => nativeBridge.getServiceStatus());
  const [sseConnected, setSseConnected] = useState(false);

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    const saved = localStorage.getItem(STORAGE_THEME);
    return saved === "light" ? "light" : "dark";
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
  const [artifactOpen, setArtifactOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatusInfo>(() => nativeBridge.getStorageStatus());

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_ACTIVE_SESSION),
  );
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [runningSessions, setRunningSessions] = useState<Set<string>>(() => new Set());
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);

  const [diffs, setDiffs] = useState<FileDiffInfo[]>([]);
  const [files, setFiles] = useState<FsEntry[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string | null>(null);

  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationInfo[]>([]);
  const [savedProviders, setSavedProviders] = useState<SavedProviderSummary[]>(() =>
    nativeBridge.listSavedProviders(),
  );
  const [activeModelRef, setActiveModelRef] = useState<string>(
    () => localStorage.getItem(STORAGE_ACTIVE_MODEL) ?? "",
  );
  const [logs, setLogs] = useState<string[]>([]);

  const [pendingPermissions, setPendingPermissions] = useState<PermissionRequest[]>([]);
  const [replyingPermission, setReplyingPermission] = useState(false);
  const [pendingForms, setPendingForms] = useState<PendingFormInfo[]>([]);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sseReconnectTick, setSseReconnectTick] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const activeSessionRef = useRef<string | null>(activeSessionId);
  activeSessionRef.current = activeSessionId;

  const syncConnectionFromNative = useCallback(() => {
    const conn = nativeBridge.getServerConnectionInfo();
    opencodeClient.configure(conn.url, conn.authHeader, conn.workspaceDir);
    return conn;
  }, []);

  const pushToast = useCallback((message: string, tone: ToastItem["tone"] = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // Theme & reduced-motion synchronization
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(STORAGE_THEME, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE_MOTION, motionPref);
    const systemReduced = nativeBridge.isSystemReduceAnimationsEnabled();
    const effectiveReduced =
      motionPref === "reduced" || (motionPref === "system" && systemReduced);
    document.documentElement.setAttribute("data-motion", effectiveReduced ? "reduced" : "full");
  }, [motionPref]);

  // Persist drawer & active session
  useEffect(() => {
    localStorage.setItem(STORAGE_SIDEBAR_COLLAPSED, String(sidebarCollapsedDesktop));
  }, [sidebarCollapsedDesktop]);

  useEffect(() => {
    if (activeSessionId) {
      localStorage.setItem(STORAGE_ACTIVE_SESSION, activeSessionId);
    }
  }, [activeSessionId]);

  // Android back button integration
  useEffect(() => {
    window.__freeCodeHandleBack = () => {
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
  }, [paletteOpen, modelModalOpen, attachSheetOpen, drawerOpenMobile, artifactOpen, activeTab]);

  // Keyboard shortcut Ctrl+K / Cmd+K for Command Palette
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

  // Native Android events (bootstrap, service status, file picker)
  useEffect(() => {
    // Re-read current state immediately on mount so events emitted before React hydration are never lost.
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
        setServiceStatus(detail);
        setLogs(nativeBridge.getRecentLogs());
        syncConnectionFromNative();
      }
    };
    const onStorage = (e: Event) => {
      const detail = (e as CustomEvent<StorageStatusInfo>).detail;
      if (detail) setStorageStatus(detail);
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
    window.addEventListener("freecode:bootstrap", onBoot);
    window.addEventListener("freecode:service-status", onSvc);
    window.addEventListener("freecode:storage-status", onStorage);
    window.addEventListener("freecode:file-picked", onPicked);
    window.addEventListener("freecode:attachment-error", onAttachError);
    return () => {
      window.removeEventListener("freecode:bootstrap", onBoot);
      window.removeEventListener("freecode:service-status", onSvc);
      window.removeEventListener("freecode:storage-status", onStorage);
      window.removeEventListener("freecode:file-picked", onPicked);
      window.removeEventListener("freecode:attachment-error", onAttachError);
    };
  }, [pushToast, syncConnectionFromNative]);

  const loadWorkspaceArtifacts = useCallback(async (sessionId: string | null) => {
    try {
      const [fileEntries, diffEntries] = await Promise.all([
        opencodeClient.listFiles().catch(() => [] as FsEntry[]),
        sessionId ? opencodeClient.listSessionDiffs(sessionId).catch(() => [] as FileDiffInfo[]) : Promise.resolve([]),
      ]);
      setFiles(fileEntries);
      if (diffEntries.length > 0) {
        setDiffs(diffEntries);
      }
    } catch {
      // Ignore transient errors while booting
    }
  }, []);

  const loadSessionMessages = useCallback(async (sessionId: string) => {
    setLoadingMessages(true);
    try {
      const [msgs, perms, formsList, diffEntries] = await Promise.all([
        opencodeClient.listMessages(sessionId),
        opencodeClient.listPendingPermissions(sessionId).catch(() => [] as PermissionRequest[]),
        opencodeClient.listPendingForms(sessionId).catch(() => [] as PendingFormInfo[]),
        opencodeClient.listSessionDiffs(sessionId).catch(() => [] as FileDiffInfo[]),
      ]);
      setMessages(msgs);
      if (perms.length > 0) setPendingPermissions(perms);
      if (formsList.length > 0) setPendingForms(formsList);

      // Merge any edit/write tool metadata diffs as fallback when git repo isn't initialized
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
      pushToast(`Failed to load messages: ${(err as Error).message}`, "danger");
    } finally {
      setLoadingMessages(false);
    }
  }, [pushToast]);

  const refreshMetadata = useCallback(async (manual = false) => {
    if (manual) setSyncing(true);
    try {
      syncConnectionFromNative();
      setServiceStatus(nativeBridge.getServiceStatus());
      setSavedProviders(nativeBridge.listSavedProviders());
      setLogs(nativeBridge.getRecentLogs());

      await opencodeClient.getInfo();

      const [provList, modelList, integList, sessList] = await Promise.all([
        opencodeClient.listProviders(),
        opencodeClient.listModels(),
        opencodeClient.listIntegrations(),
        opencodeClient.listSessions(),
      ]);
      setProviders(provList);
      setModels(modelList);
      setIntegrations(integList);
      setSessions(sessList);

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
        if (!sseConnected) {
          setSseReconnectTick((n) => n + 1);
        }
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
  }, [activeModelRef, pushToast, sseConnected, syncConnectionFromNative]);

  // Configure opencode client and subscribe to SSE once bootstrap is ready & server is up
  useEffect(() => {
    if (!bootstrap.ready) return;

    syncConnectionFromNative();

    let cancelled = false;
    let unsubscribeSse: (() => void) | null = null;

    const init = async () => {
      try {
        const svcNow = nativeBridge.getServiceStatus();
        if (svcNow.status === "stopped") {
          nativeBridge.ensureAgentStarted();
        }

        // Wait for server /api/info readiness (up to 60s for cold models.dev snapshot init)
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
          if (!cancelled) pushToast("Timed out waiting for opencode server /api/info", "danger");
          return;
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
          await loadSessionMessages(targetId);
          await loadWorkspaceArtifacts(targetId);
        }

        if (!cancelled) {
          unsubscribeSse = opencodeClient.subscribeEvents(
            (ev: OpencodeEvent) => handleOpencodeEvent(ev),
            (connected) => setSseConnected(connected),
          );
        }
      } catch (err) {
        if (!cancelled) {
          pushToast(`Agent connection error: ${(err as Error).message}`, "danger");
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      unsubscribeSse?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap.ready, serviceStatus.status === "running" || serviceStatus.status === "idle", sseReconnectTick]);

  const handleOpencodeEvent = useCallback((ev: OpencodeEvent) => {
    const sid = ev.data?.sessionID as string | undefined;

    if (ev.type === "session.created") {
      void opencodeClient.listSessions().then(setSessions).catch(() => {});
      return;
    }

    if (ev.type === "permission.asked") {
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
      setPendingPermissions((prev) => (prev.some((p) => p.id === req.id) ? prev : [...prev, req]));
      return;
    }

    if (ev.type === "permission.replied") {
      const reqId = ev.data?.requestID;
      setPendingPermissions((prev) => prev.filter((p) => p.id !== reqId));
      return;
    }

    if (ev.type === "form.created") {
      const f = ev.data?.form as PendingFormInfo | undefined;
      if (f && f.id) {
        setPendingForms((prev) => (prev.some((x) => x.id === f.id) ? prev : [...prev, f]));
      }
      return;
    }

    if (ev.type === "form.replied" || ev.type === "form.cancelled") {
      const fid = ev.data?.id as string | undefined;
      if (fid) setPendingForms((prev) => prev.filter((f) => f.id !== fid));
      return;
    }

    if (ev.type === "provider.updated" || ev.type === "model.updated") {
      void refreshMetadata();
      return;
    }

    if (!sid) return;

    if (ev.type === "session.execution.started") {
      setRunningSessions((prev) => new Set(prev).add(sid));
    } else if (
      ev.type === "session.execution.succeeded" ||
      ev.type === "session.execution.failed" ||
      ev.type === "session.execution.interrupted"
    ) {
      setRunningSessions((prev) => {
        const next = new Set(prev);
        next.delete(sid);
        return next;
      });
      if (ev.type === "session.execution.failed") {
        const errMsg =
          (ev.data?.error?.message as string | undefined) ||
          (ev.data?.error?.type as string | undefined) ||
          (ev.data?.message as string | undefined) ||
          "Agent execution failed — check model/API key in Settings";
        pushToast(errMsg, "danger");
      }
      if (sid === activeSessionRef.current) {
        void loadSessionMessages(sid);
        void loadWorkspaceArtifacts(sid);
      }
      return;
    }

    if (sid !== activeSessionRef.current) return;

    // Live incremental updates for active conversation
    if (ev.type === "session.step.started") {
      const msgId = ev.data.assistantMessageID as string;
      const model = ev.data.model ?? { id: "agent", providerID: "opencode" };
      setMessages((prev) => {
        if (prev.some((m) => m.id === msgId)) return prev;
        const placeholder: AssistantMessage = {
          id: msgId,
          type: "assistant",
          agent: ev.data.agent ?? "build",
          model,
          content: [],
          time: { created: ev.created ?? Date.now() },
        };
        return [...prev, placeholder];
      });
    } else if (ev.type === "session.text.delta") {
      const msgId = ev.data.assistantMessageID as string;
      const delta = (ev.data.delta as string) ?? "";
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
    } else if (ev.type === "session.tool.input.started") {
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
    } else if (ev.type === "session.tool.called") {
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
    } else if (ev.type === "session.tool.success") {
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
    } else if (ev.type === "session.tool.failed") {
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
  }, [loadSessionMessages, loadWorkspaceArtifacts, pushToast, refreshMetadata]);

  const handleSelectSession = async (id: string) => {
    setActiveSessionId(id);
    const chosen = sessions.find((s) => s.id === id);
    if (chosen?.model?.providerID && chosen.model.id) {
      const ref = `${chosen.model.providerID}/${chosen.model.id}`;
      setActiveModelRef(ref);
      localStorage.setItem(STORAGE_ACTIVE_MODEL, ref);
    }
    setActiveTab("chat");
    await loadSessionMessages(id);
    await loadWorkspaceArtifacts(id);
  };

  const handleNewSession = async () => {
    try {
      const modelParsed = parseModelRef(activeModelRef);
      const created = await opencodeClient.createSession({
        title: "New conversation",
        model: modelParsed,
      });
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setMessages([]);
      setDiffs([]);
      setActiveTab("chat");
      pushToast("Created new session", "success");
    } catch (err) {
      pushToast(`Could not create session: ${(err as Error).message}`, "danger");
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await opencodeClient.deleteSession(id);
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeSessionId === id) {
        if (remaining.length > 0) {
          await handleSelectSession(remaining[0].id);
        } else {
          await handleNewSession();
        }
      }
      pushToast("Session deleted");
    } catch (err) {
      pushToast(`Delete failed: ${(err as Error).message}`, "danger");
    }
  };

  const handleSend = async (text: string) => {
    let sid = activeSessionId;
    const pendingAttachments = [...attachments];
    try {
      syncConnectionFromNative();
      if (!sid) {
        const created = await opencodeClient.createSession({
          title: text.slice(0, 40) || pendingAttachments[0]?.name || "New session",
          model: parseModelRef(activeModelRef),
        });
        setSessions((prev) => [created, ...prev]);
        sid = created.id;
        setActiveSessionId(sid);
      }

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

      const optimisticUser: SessionMessage = {
        id: `local_${Date.now()}`,
        type: "user",
        text,
        files: uiFiles,
        time: { created: Date.now() },
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setRunningSessions((prev) => new Set(prev).add(sid!));

      await opencodeClient.sendPrompt(sid, text, filesToSend);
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

  const handleInterrupt = async () => {
    if (!activeSessionId) return;
    try {
      await opencodeClient.interruptSession(activeSessionId);
      pushToast("Stopped running task", "caution");
    } catch (err) {
      pushToast(`Interrupt failed: ${(err as Error).message}`, "danger");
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
      pushToast(
        decision === "reject" ? "Tool call denied" : "Tool call approved",
        decision === "reject" ? "caution" : "success",
      );
    } catch (err) {
      pushToast(`Permission reply failed: ${(err as Error).message}`, "danger");
    } finally {
      setReplyingPermission(false);
    }
  };

  const handleSubmitForm = async (form: PendingFormInfo, answer: Record<string, unknown>) => {
    setSubmittingForm(true);
    try {
      await opencodeClient.replyForm(form.sessionID, form.id, answer);
      setPendingForms((prev) => prev.filter((f) => f.id !== form.id));
    } catch (err) {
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
      pushToast("Cancelled prompt", "caution");
    } catch (err) {
      pushToast(`Cancel failed: ${(err as Error).message}`, "danger");
    } finally {
      setSubmittingForm(false);
    }
  };

  const handleSelectModel = async (ref: string) => {
    setActiveModelRef(ref);
    localStorage.setItem(STORAGE_ACTIVE_MODEL, ref);
    const parsed = parseModelRef(ref);
    if (parsed && activeSessionId) {
      try {
        await opencodeClient.switchSessionModel(activeSessionId, parsed);
        pushToast(`Switched model to ${parsed.id}`, "success");
      } catch (err) {
        pushToast(`Model switch failed: ${(err as Error).message}`, "danger");
      }
    }
    setModelModalOpen(false);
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

  const handleSelectWorkspaceFile = async (relPath: string) => {
    setSelectedFilePath(relPath);
    try {
      const content = await opencodeClient.readFileText(relPath);
      setSelectedFileContent(content);
    } catch (err) {
      setSelectedFileContent(`Unable to read file: ${(err as Error).message}`);
    }
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const isActiveRunning = activeSessionId ? runningSessions.has(activeSessionId) : false;

  if (!bootstrap.ready) {
    return (
      <BootstrapSplash
        state={bootstrap}
        onRetry={() => nativeBridge.startBootstrap()}
      />
    );
  }

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)]">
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
        onSelectSession={(id) => void handleSelectSession(id)}
        onNewSession={() => void handleNewSession()}
        onDeleteSession={(id) => void handleDeleteSession(id)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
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
              className="md:hidden fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
            >
              <Menu className="w-5 h-5" />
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
            <div className="min-w-0 px-1">
              <div className="text-[15px] font-semibold text-[var(--fc-text-primary)] truncate">
                {activeTab === "settings" ? "Settings" : activeSession?.title || "FREE-CODE"}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--fc-text-muted)]">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full ${
                    sseConnected ? "bg-[var(--fc-accent)]" : "bg-[var(--fc-caution)]"
                  }`}
                />
                <span>{sseConnected ? "Connected" : serviceStatus.label}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <Tooltip label="Command palette (Ctrl+K)">
              <button
                type="button"
                aria-label="Open command palette"
                onClick={() => setPaletteOpen(true)}
                className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
              >
                <Command className="w-4 h-4" />
              </button>
            </Tooltip>

            <Tooltip label="Workspace and diffs">
              <button
                type="button"
                aria-label="Toggle files and diffs panel"
                onClick={() => {
                  setActiveTab("chat");
                  setArtifactOpen((v) => !v);
                  void loadWorkspaceArtifacts(activeSessionId);
                }}
                className={`fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] transition-colors ${
                  artifactOpen
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                    : "text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                }`}
              >
                <FolderGit2 className="w-4 h-4" />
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
                className={`hidden md:inline-flex fc-tap-target fc-focus-ring items-center justify-center rounded-[var(--fc-radius-sm)] transition-colors ${
                  activeTab === "settings"
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                    : "text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                }`}
              >
                <SettingsIcon className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        </header>

        {/* Workspace body + Secondary Artifact side panel */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <main className="flex-1 min-w-0 h-full overflow-hidden">
            {activeTab === "chat" ? (
              <ChatThread
                messages={messages}
                loading={loadingMessages}
                running={isActiveRunning}
                activeModelLabel={activeModelRef || "Configure in Settings"}
                attachments={attachments}
                onRemoveAttachment={(i) => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                onAttachFile={() => {
                  setStorageStatus(nativeBridge.getStorageStatus());
                  setAttachSheetOpen(true);
                }}
                onSend={(text) => void handleSend(text)}
                onInterrupt={() => void handleInterrupt()}
                onOpenDiffPanel={() => {
                  setArtifactOpen(true);
                  void loadWorkspaceArtifacts(activeSessionId);
                }}
                onOpenModelPicker={() => setModelModalOpen(true)}
              />
            ) : (
              <SettingsScreen
                theme={theme}
                onChangeTheme={setTheme}
                motionPref={motionPref}
                onChangeMotionPref={setMotionPref}
                serviceStatus={serviceStatus}
                storageStatus={storageStatus}
                syncing={syncing}
                onRestartServer={() => {
                  nativeBridge.restartAgentServer();
                  setSseReconnectTick((n) => n + 1);
                  pushToast("Restarting opencode server...", "info");
                }}
                onRebootstrap={() => {
                  nativeBridge.rebootstrap();
                  pushToast("Re-running Termux & opencode bootstrap...", "info");
                }}
                onRequestStorageAccess={() => {
                  nativeBridge.requestStorageAccess();
                }}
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
                  pushToast(`Removed key for ${pid} and restarting agent`);
                }}
                logs={logs}
                onRefreshData={() => void refreshMetadata(true)}
              />
            )}
          </main>

          <ArtifactPanel
            open={artifactOpen}
            onClose={() => setArtifactOpen(false)}
            diffs={diffs}
            files={files}
            selectedFilePath={selectedFilePath}
            selectedFileContent={selectedFileContent}
            onSelectFile={(p) => void handleSelectWorkspaceFile(p)}
            onRefresh={() => void loadWorkspaceArtifacts(activeSessionId)}
          />
        </div>

        {/* One-handed Bottom Navigation on phone */}
        <nav
          aria-label="Primary navigation"
          style={{ paddingBottom: "var(--fc-safe-bottom)" }}
          className="md:hidden shrink-0 grid grid-cols-3 border-t border-[var(--fc-border)] bg-[var(--fc-bg-surface)]"
        >
          <button
            type="button"
            onClick={() => setActiveTab("chat")}
            className={`fc-tap-target fc-focus-ring flex flex-col items-center justify-center py-1.5 text-[11px] font-medium ${
              activeTab === "chat" ? "text-[var(--fc-accent)]" : "text-[var(--fc-text-secondary)]"
            }`}
          >
            <MessageSquare className="w-5 h-5 mb-0.5" />
            <span>Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpenMobile(true)}
            className="fc-tap-target fc-focus-ring flex flex-col items-center justify-center py-1.5 text-[11px] font-medium text-[var(--fc-text-secondary)]"
          >
            <Menu className="w-5 h-5 mb-0.5" />
            <span>Sessions</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setArtifactOpen(false);
              setActiveTab("settings");
              void refreshMetadata();
            }}
            className={`fc-tap-target fc-focus-ring flex flex-col items-center justify-center py-1.5 text-[11px] font-medium ${
              activeTab === "settings" ? "text-[var(--fc-accent)]" : "text-[var(--fc-text-secondary)]"
            }`}
          >
            <SettingsIcon className="w-5 h-5 mb-0.5" />
            <span>Settings</span>
          </button>
        </nav>
      </div>

      {/* Custom Permission Gate Modal */}
      <PermissionDialog
        request={pendingPermissions[0] ?? null}
        submitting={replyingPermission}
        onReply={(req, decision, msg) => void handleReplyPermission(req, decision, msg)}
      />

      {/* Interactive Tool Form Modal (websearch provider prompt, question tool, etc.) */}
      <FormPromptDialog
        form={pendingForms[0] ?? null}
        submitting={submittingForm}
        onSubmit={(f, ans) => void handleSubmitForm(f, ans)}
        onCancel={(f) => void handleCancelForm(f)}
      />

      {/* Quick Model Picker Sheet (replaces nested Modal/BottomSheet) */}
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
          setArtifactOpen(true);
          void loadWorkspaceArtifacts(activeSessionId);
        }}
        onRestartServer={() => {
          nativeBridge.restartAgentServer();
          pushToast("opencode server restarted", "info");
        }}
      />
    </div>
  );
};

function parseModelRef(ref: string): { id: string; providerID: string } | undefined {
  const idx = ref.indexOf("/");
  if (idx <= 0) return undefined;
  return { providerID: ref.slice(0, idx), id: ref.slice(idx + 1) };
}
