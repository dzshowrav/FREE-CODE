import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  Copy,
  Folder,
  GitFork,
  Globe,
  Layers,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { TerminalLogo } from "./ui/TerminalLogo";
import type {
  AgentInfo,
  CommandInfo,
  PendingFormInfo,
  PermissionReplyDecision,
  PermissionRequest,
  PickedAttachment,
  SessionMessage,
  SkillInfo,
  TodoItem,
  TokenUsageInfo,
} from "../types/opencode";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { LiveThinkingCard } from "./LiveThinkingCard";
import type { RetryStateInfo } from "./RetryStatusBanner";
import { SlashCommandSheet, type BuiltinSlashCommand } from "./SlashCommandSheet";
import { TaskChecklistBar } from "./TaskChecklistBar";
import { ToolCallCard } from "./ToolCallCard";
import { formatTokenCount } from "./ContextUsageModal";
import { InfinityBrandLogo } from "./ui/InfinityBrandLogo";
import { ThreadSkeleton } from "./ui/Skeleton";
import { QueueTray, type TrayShellItem, type TrayToastItem } from "./composer/QueueTray";
import { ComposerActionDock } from "./composer/ComposerActionDock";
import { triggerHaptic } from "../utils/haptics";
import { ComposerMetaBar, type ComposerPermissionMode } from "./composer/ComposerMetaBar";
import { PresentedFilesCard, type PresentedFileItem } from "./PresentedFilesCard";
import { InteractivePromptCard, type InteractivePromptItem } from "./InteractivePromptCard";
import { SuggestedInstallCard, type SuggestedInstallItem } from "./SuggestedInstallCard";

interface ChatThreadProps {
  messages: SessionMessage[];
  loading: boolean;
  running: boolean;
  activeModelLabel: string;
  activeModelIsFree?: boolean;
  activeAgentId: string;
  agents: AgentInfo[];
  availableVariants: string[];
  activeVariant?: string;
  onSelectVariant: (variant: string | undefined) => void;
  webSearchEnabled?: boolean;
  onToggleWebSearch?: () => void;
  onCycleAgent: () => void;
  onSelectAgent?: (agentId: string) => void;
  contextUsed: number;
  contextLimit: number;
  sessionTokens: TokenUsageInfo;
  sessionCost: number;
  activeSubagents: Array<{ id: string; title?: string; busy?: boolean }>;
  serverCommands: CommandInfo[];
  skills: SkillInfo[];
  attachments: PickedAttachment[];
  onRemoveAttachment: (index: number) => void;
  onAttachFile: () => void;
  onSend: (text: string) => void;
  prefillDraft?: { nonce: number; text: string } | null;
  onPrefillConsumed?: (nonce: number) => void;
  onRunSlashCommand: (cmd: BuiltinSlashCommand, args: string) => void;
  onInterrupt: () => void;
  onOpenDiffPanel: () => void;
  onOpenModelPicker: () => void;
  onOpenContextModal: () => void;
  onOpenHub: () => void;
  onOpenSubagent: (sessionId: string) => void;
  onOpenCodeAsArtifact: (code: string, lang: string) => void;
  onForkAtMessage: (messageId: string) => void;
  onRevertToMessage: (messageId: string) => void;
  onDeleteMessage?: (messageId: string, role: "user" | "assistant") => void;
  onEditUserMessage?: (messageId: string, newText: string) => void;
  liveStreamStats?: { estimatedOutputTokens: number; tokensPerSec: number };
  retryState?: RetryStateInfo | null;
  isReverted?: boolean;
  onUndoRevert?: () => void;
  externalDraftInsert?: string;
  onClearExternalDraftInsert?: () => void;
  // Phase 8: Next-gen composer, live queue tray & meta-pills
  trayShells?: TrayShellItem[];
  trayToasts?: TrayToastItem[];
  onDismissTrayToast?: (id: string) => void;
  onRunShellShortcut?: (cmd: string) => void;
  permissionMode?: ComposerPermissionMode;
  onChangePermissionMode?: (mode: ComposerPermissionMode) => void;
  gitBranch?: string;
  gitBranches?: string[];
  gitIsRepo?: boolean;
  gitDirty?: boolean;
  onCheckoutBranch?: (branch: string, create?: boolean) => void;
  onRefreshBranches?: () => void;
  onOpenTerminal?: () => void;
  onOpenEnvironment?: () => void;
  environmentLabel?: string;
  connectionConnected?: boolean;
  connectionLabel?: string;
  // next7.md Phase 4: present_files output cards
  presentedFiles?: PresentedFileItem[];
  onPreviewPresentedFile?: (file: PresentedFileItem) => void;
  onRemovePresentedFile?: (file: PresentedFileItem) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
  // next7.md Phase 5: ask_user_input choice cards
  prompts?: InteractivePromptItem[];
  submittingPromptId?: string | null;
  onAnswerPrompt?: (id: string, answers: Record<string, string | string[]>) => void;
  onDismissPrompt?: (id: string) => void;
  pendingPermissions?: PermissionRequest[];
  replyingPermission?: boolean;
  onReplyPermission?: (
    request: PermissionRequest,
    decision: PermissionReplyDecision,
    message?: string,
  ) => void;
  onExpandPermission?: (request: PermissionRequest) => void;
  onDismissPermission?: (request: PermissionRequest) => void;
  pendingForms?: PendingFormInfo[];
  submittingForm?: boolean;
  onSubmitForm?: (form: PendingFormInfo, answer: Record<string, unknown>) => void;
  onCancelForm?: (form: PendingFormInfo) => void;
  onExpandForm?: (form: PendingFormInfo) => void;
  onDismissForm?: (form: PendingFormInfo) => void;
  // next7.md Phase 6: AI marketplace suggestion cards
  suggestions?: SuggestedInstallItem[];
  onDismissSuggestion?: (id: string) => void;
  onMarketplaceInstalled?: () => void;
  onOpenLibrary?: (kind: SuggestedInstallItem["kind"]) => void;
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  messages,
  loading,
  running,
  activeModelLabel,
  activeModelIsFree = false,
  activeAgentId,
  agents,
  availableVariants,
  activeVariant,
  onSelectVariant,
  webSearchEnabled = false,
  onToggleWebSearch,
  onCycleAgent,
  onSelectAgent,
  contextUsed,
  contextLimit,
  sessionCost,
  activeSubagents,
  serverCommands,
  skills,
  attachments,
  onRemoveAttachment,
  onAttachFile,
  onSend,
  onRunSlashCommand,
  onInterrupt,
  onOpenDiffPanel,
  onOpenModelPicker,
  onOpenContextModal,
  onOpenHub,
  onOpenSubagent,
  onOpenCodeAsArtifact,
  onForkAtMessage,
  onRevertToMessage,
  onDeleteMessage,
  onEditUserMessage,
  liveStreamStats,
  retryState,
  isReverted,
  onUndoRevert,
  externalDraftInsert,
  onClearExternalDraftInsert,
  trayShells = [],
  trayToasts = [],
  onDismissTrayToast,
  onRunShellShortcut,
  permissionMode = "ask",
  onChangePermissionMode,
  gitBranch = "main",
  gitBranches = [],
  gitIsRepo = false,
  gitDirty = false,
  onCheckoutBranch,
  onRefreshBranches,
  onOpenTerminal,
  onOpenEnvironment,
  environmentLabel = "Local",
  connectionConnected,
  connectionLabel,
  presentedFiles = [],
  onPreviewPresentedFile,
  onRemovePresentedFile,
  onToast,
  prompts = [],
  submittingPromptId = null,
  onAnswerPrompt,
  onDismissPrompt,
  pendingPermissions = [],
  replyingPermission = false,
  onReplyPermission,
  onExpandPermission,
  onDismissPermission,
  pendingForms = [],
  submittingForm = false,
  onSubmitForm,
  onCancelForm,
  onExpandForm,
  onDismissForm,
  suggestions = [],
  onDismissSuggestion,
  onMarketplaceInstalled,
  onOpenLibrary,
  prefillDraft = null,
  onPrefillConsumed,
}) => {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [trigger, setTrigger] = useState<{
    mode: "slash" | "mention" | "skill" | null;
    query: string;
    atIndex: number;
  }>({ mode: null, query: "", atIndex: 0 });
  const endRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const composerShellRef = useRef<HTMLDivElement | null>(null);
  const [composerHeight, setComposerHeight] = useState(148);
  const autoScrollRef = useRef(true);
  const scrollStopTimerRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(0);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastPrefillNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!prefillDraft || prefillDraft.nonce === lastPrefillNonceRef.current) return;
    lastPrefillNonceRef.current = prefillDraft.nonce;
    setDraft(prefillDraft.text);
    onPrefillConsumed?.(prefillDraft.nonce);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [prefillDraft, onPrefillConsumed]);
  const [chipMenu, setChipMenu] = useState<{
    kind: "agent" | "effort";
    bottom: number;
    left: number;
  } | null>(null);

  const selectableAgents = useMemo(() => {
    const primary = agents.filter((a) => !a.hidden && (a.mode === "primary" || a.mode === "all"));
    return primary.length > 0 ? primary : agents.filter((a) => !a.hidden);
  }, [agents]);

  const openChipMenu = (kind: "agent" | "effort", targetEl: HTMLElement) => {
    setChipMenu((prev) => {
      if (prev?.kind === kind) return null;
      const rect = targetEl.getBoundingClientRect();
      const vw = typeof window !== "undefined" ? window.innerWidth : 390;
      const vh = typeof window !== "undefined" ? window.innerHeight : 800;
      return {
        kind,
        bottom: Math.max(12, vh - rect.top + 6),
        left: Math.max(8, Math.min(vw - 208, rect.left)),
      };
    });
  };

  useEffect(() => {
    if (!chipMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChipMenu(null);
    };
    const onResize = () => setChipMenu(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [chipMenu]);

  const checkAtBottom = (el: HTMLDivElement) =>
    el.scrollHeight - el.scrollTop - el.clientHeight < 48;

  const handleThreadScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const atBottom = checkAtBottom(el);
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 4;
    lastScrollTopRef.current = el.scrollTop;
    setIsAtBottom(atBottom);
    setIsUserScrolling(true);
    if (scrolledUp && !atBottom) {
      autoScrollRef.current = false;
    } else if (atBottom) {
      autoScrollRef.current = true;
    }
    if (scrollStopTimerRef.current !== null) {
      window.clearTimeout(scrollStopTimerRef.current);
    }
    scrollStopTimerRef.current = window.setTimeout(() => {
      setIsUserScrolling(false);
    }, 180);

    // Prototype sticky-track scroll physics for tall open tool/diff cards
    requestAnimationFrame(() => {
      const containerTop = el.getBoundingClientRect().top;
      const tracks = el.querySelectorAll<HTMLElement>(".fc-card-track");
      tracks.forEach((track) => {
        const dist = Number(track.dataset.fcDistance || 0);
        const body = track.querySelector<HTMLElement>(".fc-card-body");
        if (!body) return;
        if (dist <= 0) {
          body.style.transform = "";
          return;
        }
        const moved = Math.min(dist, Math.max(0, containerTop - track.getBoundingClientRect().top));
        body.style.transform = moved > 0 ? `translateY(${-moved}px)` : "";
      });
    });
  };

  const handleUserScrollIntent = () => {
    const el = scrollContainerRef.current;
    if (el && !checkAtBottom(el)) {
      autoScrollRef.current = false;
    }
  };

  const scrollToBottomAndResume = () => {
    autoScrollRef.current = true;
    setIsAtBottom(true);
    setIsUserScrolling(false);
    const el = scrollContainerRef.current;
    if (el && typeof el.scrollTo === "function") {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  };

  useEffect(() => {
    return () => {
      if (scrollStopTimerRef.current !== null) {
        window.clearTimeout(scrollStopTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (externalDraftInsert) {
      setDraft((prev) => (prev ? `${prev} ${externalDraftInsert}` : externalDraftInsert));
      onClearExternalDraftInsert?.();
      setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [externalDraftInsert, onClearExternalDraftInsert]);

  useEffect(() => {
    const el = composerShellRef.current;
    if (!el) return;
    const updateHeight = () => {
      const next = Math.ceil(el.getBoundingClientRect().height);
      if (next > 0) setComposerHeight(next);
    };
    updateHeight();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!autoScrollRef.current) return;
    const el = scrollContainerRef.current;
    if (el && typeof el.scrollTo === "function") {
      el.scrollTo({ top: el.scrollHeight, behavior: running ? "auto" : "smooth" });
    } else {
      endRef.current?.scrollIntoView({ behavior: running ? "auto" : "smooth" });
    }
    setIsAtBottom(true);
  }, [messages, running, liveStreamStats?.estimatedOutputTokens, composerHeight]);

  // Extract latest todos from any todowrite tool calls
  const latestTodos = useMemo<TodoItem[]>(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.type !== "assistant") continue;
      for (let j = m.content.length - 1; j >= 0; j--) {
        const p = m.content[j];
        if (p.type === "tool" && p.name.toLowerCase() === "todowrite") {
          const metaTodos = p.state.metadata?.todos;
          if (Array.isArray(metaTodos)) return metaTodos;
          const inputTodos = (p.state.input as { todos?: TodoItem[] } | undefined)?.todos;
          if (Array.isArray(inputTodos)) return inputTodos;
        }
      }
    }
    return [];
  }, [messages]);

  // Live thinking state derivation
  const activeStepLabel = useMemo(() => {
    let step = "Thinking & planning...";
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.type === "assistant") {
        for (let j = m.content.length - 1; j >= 0; j--) {
          const part = m.content[j];
          if (part.type === "tool" && (part.state.status === "running" || part.state.status === "streaming")) {
            step = `Running ${part.name}...`;
            break;
          }
          if (part.type === "reasoning" && part.text.trim()) {
            step = part.text.trim().split("\n").pop()?.slice(0, 56) || "Reasoning...";
            break;
          }
        }
        break;
      }
    }
    return step;
  }, [messages]);

  const detectTrigger = (val: string) => {
    if (val.startsWith("/")) {
      const spaceIdx = val.indexOf(" ");
      if (spaceIdx === -1) {
        setTrigger({ mode: "slash", query: val.slice(1), atIndex: 0 });
        return;
      }
    }
    const mentionMatch = val.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
    if (mentionMatch) {
      const idx = val.lastIndexOf("@");
      setTrigger({ mode: "mention", query: mentionMatch[1] || "", atIndex: idx });
      return;
    }
    const skillMatch = val.match(/(?:^|\s)\$([a-zA-Z0-9_.-]*)$/);
    if (skillMatch) {
      const idx = val.lastIndexOf("$");
      setTrigger({ mode: "skill", query: skillMatch[1] || "", atIndex: idx });
      return;
    }
    setTrigger({ mode: null, query: "", atIndex: 0 });
  };

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed && attachments.length === 0) return;
    triggerHaptic("tap");

    if (trimmed.startsWith("!") && trimmed.length > 1) {
      const cmd = trimmed.slice(1).trim();
      setDraft("");
      setTrigger({ mode: null, query: "", atIndex: 0 });
      if (textareaRef.current) textareaRef.current.style.height = "auto";
      if (onRunShellShortcut) {
        onRunShellShortcut(cmd);
      } else {
        onSend(trimmed);
      }
      return;
    }

    if (trimmed.startsWith("/")) {
      const withoutSlash = trimmed.slice(1);
      const firstSpace = withoutSlash.search(/\s/);
      const cmdName = (firstSpace === -1 ? withoutSlash : withoutSlash.slice(0, firstSpace)).toLowerCase();
      const args = firstSpace === -1 ? "" : withoutSlash.slice(firstSpace + 1).trim();
      const isServer = serverCommands.some((c) => c.name.toLowerCase() === cmdName);
      const isSkill = skills.some((s) => s.name.toLowerCase() === cmdName);
      setDraft("");
      setTrigger({ mode: null, query: "", atIndex: 0 });
      if (textareaRef.current) textareaRef.current.style.height = "auto";
      onRunSlashCommand(
        {
          name: cmdName,
          description: "",
          source: isServer ? "server" : isSkill ? "skill" : "client",
        },
        args,
      );
      return;
    }

    setDraft("");
    setTrigger({ mode: null, query: "", atIndex: 0 });
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    onSend(trimmed);
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard blocked in some WebView contexts
    }
  };

  return (
    <div className="relative flex flex-col h-full min-h-0">
      <TaskChecklistBar
        todos={latestTodos}
        activeSubagents={activeSubagents}
        onOpenSubagent={onOpenSubagent}
      />

      {isReverted && onUndoRevert && (
        <div className="border-b border-[var(--fc-caution)]/30 bg-[var(--fc-caution-soft)] px-3 py-1.5 flex items-center justify-between gap-2 text-[12px]">
          <span className="text-[var(--fc-caution)] font-medium">
            Reverted turn staged — send a new message or restore
          </span>
          <button
            type="button"
            onClick={onUndoRevert}
            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] font-medium"
          >
            <RotateCcw className="w-3 h-3" />
            Redo
          </button>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onScroll={handleThreadScroll}
        onTouchStart={() => {
          setIsUserScrolling(true);
        }}
        onTouchMove={handleUserScrollIntent}
        onWheel={(e) => {
          if (e.deltaY < 0) autoScrollRef.current = false;
        }}
        style={{ paddingBottom: `${composerHeight + 12}px` }}
        className="relative fc-scroll flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-4"
      >
        {loading ? (
          <ThreadSkeleton />
        ) : messages.length === 0 && presentedFiles.length === 0 && prompts.length === 0 && suggestions.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-md mx-auto px-4 space-y-3.5">
            <InfinityBrandLogo width={88} state="idle" />
            <h2 className="text-[18px] font-semibold text-[var(--fc-text-primary)]">
              Ready in local workspace
            </h2>
            <p className="text-[13.5px] text-[var(--fc-text-secondary)]">
              Ask FREE-CODE to edit files, run commands, launch subagents, or type{" "}
              <span className="fc-mono text-[var(--fc-accent)]">/</span> for slash commands.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
              {["/init", "/review", "/mcps", "/skills", "/agents"].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => {
                    const name = cmd.slice(1);
                    onRunSlashCommand(
                      {
                        name,
                        description: "",
                        source: name === "init" || name === "review" ? "server" : "client",
                      },
                      "",
                    );
                  }}
                  className="fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] fc-mono text-[11.5px] text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] hover:border-[var(--fc-accent)]/40"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-5 pb-4 min-w-0">
            {messages.map((msg, msgIdx) => {
              if (msg.type === "user") {
                const isEditing = editingMsgId === msg.id;
                return (
                  <div key={msg.id} className="fc-animate-enter flex flex-col items-end gap-1 group">
                    <div
                      className={`${
                        isEditing ? "w-full max-w-[96%]" : "max-w-[88%] sm:max-w-[78%]"
                      } rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-user)] border border-[var(--fc-border)] px-4 py-3 text-[15px] text-[var(--fc-text-primary)]`}
                    >
                      {msg.files && msg.files.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {msg.files.map((f, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-secondary)]"
                            >
                              {f.mime === "application/x-directory" && (
                                <Folder className="w-3 h-3 text-[var(--fc-accent)] shrink-0" />
                              )}
                              <span>{f.name || f.filename || "attachment"}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            autoFocus
                            rows={3}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            aria-label="Edit message"
                            className="fc-focus-ring w-full p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] resize-y min-h-[72px]"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsgId(null);
                                setEditDraft("");
                              }}
                              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] font-medium text-[var(--fc-text-secondary)]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!editDraft.trim()}
                              onClick={() => {
                                const updated = editDraft.trim();
                                setEditingMsgId(null);
                                setEditDraft("");
                                if (updated && onEditUserMessage) {
                                  onEditUserMessage(msg.id, updated);
                                }
                              }}
                              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-40"
                            >
                              Save & resend
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="fc-selectable whitespace-pre-wrap [overflow-wrap:anywhere]">{msg.text}</div>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1 pr-1 text-[11px] text-[var(--fc-text-muted)]">
                        {onEditUserMessage && !msg.id.startsWith("local_") && (
                          <button
                            type="button"
                            aria-label="Edit message"
                            onClick={() => {
                              setEditingMsgId(msg.id);
                              setEditDraft(msg.text || "");
                            }}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Copy message"
                          onClick={() => handleCopyMessage(msg.id, msg.text || "")}
                          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3 h-3 text-[var(--fc-accent)]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedId === msg.id ? "Copied" : "Copy"}</span>
                        </button>
                        {!msg.id.startsWith("local_") && (
                          <button
                            type="button"
                            aria-label="Undo from this message"
                            onClick={() => onRevertToMessage(msg.id)}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-caution)]"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                        )}
                        {onDeleteMessage && !msg.id.startsWith("local_") && (
                          <button
                            type="button"
                            aria-label="Delete user message"
                            onClick={() => onDeleteMessage(msg.id, "user")}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              }

              if (msg.type === "assistant") {
                const isLastMessage = msgIdx === messages.length - 1;
                const isTurnRunning = running && isLastMessage && !msg.time.completed;
                const reasoningParts = msg.content.filter((p) => p.type === "reasoning") as Array<{
                  type: "reasoning";
                  text: string;
                }>;
                const combinedReasoning = reasoningParts
                  .map((r) => r.text.trim())
                  .filter(Boolean)
                  .join("\n\n");
                const visibleParts = msg.content.filter((p) => p.type !== "reasoning");
                const plainText = visibleParts
                  .filter((p) => p.type === "text")
                  .map((p) => (p as { text: string }).text)
                  .join("\n\n");
                const tokTotal = msg.tokens
                  ? msg.tokens.input +
                    msg.tokens.output +
                    msg.tokens.reasoning +
                    msg.tokens.cache.read
                  : 0;
                const durationSec =
                  msg.time.completed && msg.time.created
                    ? Math.max(1, (msg.time.completed - msg.time.created) / 1000)
                    : undefined;
                const turnModelLabel =
                  msg.model.providerID && msg.model.providerID !== "opencode"
                    ? `${msg.model.providerID}/${msg.model.id}`
                    : msg.model.id;
                let turnStep = activeStepLabel;
                if (isTurnRunning) {
                  const lastRunningTool = [...visibleParts]
                    .reverse()
                    .find(
                      (p) =>
                        p.type === "tool" &&
                        (p.state.status === "running" || p.state.status === "streaming"),
                    );
                  if (lastRunningTool && lastRunningTool.type === "tool") {
                    turnStep = `Running ${lastRunningTool.name}...`;
                  } else if (combinedReasoning) {
                    turnStep =
                      combinedReasoning.split("\n").pop()?.slice(0, 64) || "Reasoning...";
                  }
                }

                return (
                  <div key={msg.id} className="fc-animate-enter space-y-2 group">
                    <LiveThinkingCard
                      running={isTurnRunning}
                      modelLabel={turnModelLabel}
                      agentLabel={msg.agent}
                      activeStepLabel={turnStep}
                      reasoningText={combinedReasoning}
                      timestampMs={msg.time.created}
                      completedDurationSec={durationSec}
                      onOpenCodeAsArtifact={onOpenCodeAsArtifact}
                    />

                    <div className="fc-selectable text-[15px] leading-relaxed text-[var(--fc-text-primary)]">
                      {visibleParts.map((part, idx) => {
                        if (part.type === "tool") {
                          return (
                            <ToolCallCard
                              key={part.id || idx}
                              tool={part}
                              onInspectDiff={onOpenDiffPanel}
                              onOpenSubagent={onOpenSubagent}
                            />
                          );
                        }
                        return (
                          <MarkdownRenderer
                            key={idx}
                            text={part.text}
                            onOpenCodeAsArtifact={onOpenCodeAsArtifact}
                            onSubmitGenerativeUI={onSend}
                          />
                        );
                      })}
                      {msg.error && (
                        <div className="mt-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[13px] text-[var(--fc-danger)]">
                          {msg.error.message || msg.error.type}
                        </div>
                      )}
                      {plainText && /[\u0980-\u09FF]/.test(plainText) && (
                        <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[11px] font-medium text-[var(--fc-caution)]">
                          Bengali script detected — Hard rule: use Banglish (English letters)
                        </div>
                      )}
                    </div>

                    {/* Message Token / Cost / Actions Row */}
                    {(!isTurnRunning || Boolean(msg.error)) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--fc-text-muted)]">
                        <div className="flex items-center gap-2 fc-mono">
                          {tokTotal > 0 && (
                            <span>
                              {formatTokenCount(msg.tokens!.input)} in ·{" "}
                              {formatTokenCount(msg.tokens!.output)} out
                            </span>
                          )}
                          {typeof msg.cost === "number" && msg.cost > 0 && (
                            <span>· ${msg.cost.toFixed(4)}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          {plainText && (
                            <button
                              type="button"
                              aria-label="Copy response"
                              onClick={() => handleCopyMessage(msg.id, plainText)}
                              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                            >
                              {copiedId === msg.id ? (
                                <Check className="w-3 h-3 text-[var(--fc-accent)]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedId === msg.id ? "Copied" : "Copy"}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label="Fork from here"
                            onClick={() => onForkAtMessage(msg.id)}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                          >
                            <GitFork className="w-3 h-3" />
                            <span>Fork</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Undo to before this response"
                            onClick={() => onRevertToMessage(msg.id)}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-caution)]"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                          {onDeleteMessage && !msg.id.startsWith("local_") && (
                            <button
                              type="button"
                              aria-label="Delete response"
                              onClick={() => onDeleteMessage(msg.id, "assistant")}
                              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              if (msg.type === "shell") {
                const out =
                  typeof msg.output === "string" ? msg.output : msg.output?.text || "";
                return (
                  <div
                    key={msg.id}
                    className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px] fc-mono text-[var(--fc-text-secondary)] min-w-0">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fc-text-primary)] min-w-0 break-all">
                        <TerminalLogo size={14} animated={false} />
                        <span className="min-w-0 [overflow-wrap:anywhere]">$ {msg.command}</span>
                      </span>
                      {typeof msg.exit === "number" && (
                        <span className="shrink-0">exit {msg.exit}</span>
                      )}
                    </div>
                    {out && (
                      <pre className="fc-selectable fc-mono text-[12px] max-h-48 overflow-auto whitespace-pre-wrap break-words text-[var(--fc-text-secondary)]">
                        {out}
                      </pre>
                    )}
                  </div>
                );
              }

              if (msg.type === "skill") {
                return (
                  <div
                    key={msg.id}
                    className="flex items-center justify-center gap-1.5 text-[12px] text-[var(--fc-text-secondary)] py-1"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--fc-caution)]" />
                    <span>Skill activated: {msg.name || msg.skill}</span>
                  </div>
                );
              }

              if (msg.type === "compaction") {
                return (
                  <div
                    key={msg.id}
                    className="my-1 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] text-[12px] text-[var(--fc-text-secondary)] text-center"
                  >
                    Context compacted{msg.summary ? ` — ${msg.summary.slice(0, 120)}` : ""}
                  </div>
                );
              }

              if (msg.type === "system" || msg.type === "synthetic") {
                return (
                  <div key={msg.id} className="text-center text-[12px] text-[var(--fc-text-muted)] py-1">
                    {msg.description || msg.text}
                  </div>
                );
              }

              return null;
            })}

            {presentedFiles.length > 0 && (
              <div className="pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)] mb-1">
                  Presented Outputs ({presentedFiles.length})
                </div>
                <PresentedFilesCard
                  files={presentedFiles}
                  onPreview={onPreviewPresentedFile}
                  onRemove={onRemovePresentedFile}
                  onToast={onToast}
                />
              </div>
            )}

            {prompts.some((p) => p.status === "answered" || p.status === "dismissed") && (
              <div className="pt-1 space-y-2">
                {prompts
                  .filter((p) => p.status === "answered" || p.status === "dismissed")
                  .map((p) => (
                    <InteractivePromptCard
                      key={p.id}
                      prompt={p}
                      submitting={submittingPromptId === p.id}
                      onAnswer={(id, ans) => onAnswerPrompt?.(id, ans)}
                      onDismiss={(id) => onDismissPrompt?.(id)}
                    />
                  ))}
              </div>
            )}

            {suggestions.length > 0 && (
              <div className="pt-1 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                  Suggested Extensions ({suggestions.length})
                </div>
                {suggestions.map((sug) => (
                  <SuggestedInstallCard
                    key={sug.id}
                    suggestion={sug}
                    onDismiss={(id) => onDismissSuggestion?.(id)}
                    onInstalled={onMarketplaceInstalled}
                    onOpenLibrary={onOpenLibrary}
                    onToast={onToast}
                  />
                ))}
              </div>
            )}

            {running &&
              (messages.length === 0 || messages[messages.length - 1]?.type !== "assistant") && (
                <LiveThinkingCard
                  running={true}
                  modelLabel={activeModelLabel}
                  agentLabel={activeAgentId}
                  activeStepLabel={activeStepLabel}
                  onOpenCodeAsArtifact={onOpenCodeAsArtifact}
                />
              )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Semi-transparent floating Scroll-to-Bottom button */}
      {!isAtBottom && !isUserScrolling && messages.length > 0 && (
        <button
          type="button"
          aria-label="Scroll to bottom"
          onClick={scrollToBottomAndResume}
          style={{ bottom: `${composerHeight + 12}px` }}
          className="fc-tap-target fc-focus-ring absolute right-4 z-30 inline-flex items-center justify-center w-11 h-11 rounded-full bg-[var(--fc-bg-surface)]/80 backdrop-blur-md border border-[var(--fc-border)] shadow-[var(--fc-shadow-md)] text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-surface)] transition-opacity duration-150"
        >
          <ArrowDown className="w-5 h-5" />
        </button>
      )}

      {/* Floating frosted Composer with smooth ChatGPT-style bottom fade */}
      <div
        ref={composerShellRef}
        className="fc-composer-shell bg-transparent absolute inset-x-0 bottom-0 z-20 px-3 pt-1.5 pb-2.5 pointer-events-none"
      >
        <div className="fc-composer-fade" aria-hidden="true" />
        <div className="relative z-[1] max-w-3xl mx-auto pointer-events-auto">
          <SlashCommandSheet
            mode={trigger.mode}
            query={trigger.query}
            serverCommands={serverCommands}
            agents={agents}
            skills={skills}
            onPickSlash={(cmd) => {
              if (cmd.argsHint) {
                setDraft(`/${cmd.name} `);
                setTrigger({ mode: null, query: "", atIndex: 0 });
                setTimeout(() => textareaRef.current?.focus(), 20);
              } else {
                setDraft("");
                setTrigger({ mode: null, query: "", atIndex: 0 });
                onRunSlashCommand(cmd, "");
              }
            }}
            onPickMention={(agentName) => {
              const next = `${draft.slice(0, trigger.atIndex)}@${agentName} `;
              setDraft(next);
              setTrigger({ mode: null, query: "", atIndex: 0 });
              setTimeout(() => textareaRef.current?.focus(), 20);
            }}
            onPickSkill={(skillName) => {
              const next = `${draft.slice(0, trigger.atIndex)}$${skillName} `;
              setDraft(next);
              setTrigger({ mode: null, query: "", atIndex: 0 });
              setTimeout(() => textareaRef.current?.focus(), 20);
            }}
          />

          <div className="relative">
            {/* Non-blocking docked approvals, forms & active questions */}
            <ComposerActionDock
              pendingPermissions={pendingPermissions}
              replyingPermission={replyingPermission}
              onReplyPermission={onReplyPermission}
              onExpandPermission={onExpandPermission}
              onDismissPermission={onDismissPermission}
              pendingForms={pendingForms}
              submittingForm={submittingForm}
              onSubmitForm={onSubmitForm}
              onCancelForm={onCancelForm}
              onExpandForm={onExpandForm}
              onDismissForm={onDismissForm}
              activePrompt={
                prompts.find((p) => p.status === "pending" || p.status === "pending_async") ?? null
              }
              pendingPromptCount={
                prompts.filter((p) => p.status === "pending" || p.status === "pending_async").length
              }
              submittingPrompt={Boolean(
                submittingPromptId &&
                  prompts.some(
                    (p) =>
                      p.id === submittingPromptId &&
                      (p.status === "pending" || p.status === "pending_async"),
                  ),
              )}
              onAnswerPrompt={onAnswerPrompt}
              onDismissPrompt={onDismissPrompt}
            />

            {/* Tucked live queue tray (retry strip + countdown toasts + spinning shells) */}
            <QueueTray
              shells={trayShells}
              toasts={trayToasts}
              onDismissToast={onDismissTrayToast}
              retry={retryState}
              onSwitchModel={onOpenModelPicker}
            />

            {/* Compact + Attach / Context Popover */}
            {plusMenuOpen && (
              <div
                role="menu"
                aria-label="Add context"
                className="absolute left-0 bottom-[calc(100%+6px)] z-40 min-w-[190px] rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] p-1 shadow-[var(--fc-shadow-lg)] space-y-0.5 fc-animate-enter"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    onAttachFile();
                  }}
                  className="fc-focus-ring w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] text-left"
                >
                  <Paperclip className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                  <span>Add file / folder</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    const next = `${draft}${draft && !draft.endsWith(" ") ? " " : ""}/`;
                    setDraft(next);
                    detectTrigger(next);
                    setTimeout(() => textareaRef.current?.focus(), 20);
                  }}
                  className="fc-focus-ring w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                  <span>Command or skill (/)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    const next = `${draft}${draft && !draft.endsWith(" ") ? " " : ""}$`;
                    setDraft(next);
                    detectTrigger(next);
                    setTimeout(() => textareaRef.current?.focus(), 20);
                  }}
                  className="fc-focus-ring w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--fc-caution)]" />
                  <span>Use skill ($)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setDraft((d) => (d.startsWith("!") ? d : `!${d}`));
                    setTimeout(() => textareaRef.current?.focus(), 20);
                  }}
                  className="fc-focus-ring w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] text-left"
                >
                  <TerminalLogo size={14} animated={false} />
                  <span>Run shell (!)</span>
                </button>
              </div>
            )}

            <div
              className="relative z-[2]"
              style={{
                ["--fc-work-radius" as string]: "16px",
                ["--fc-work-inner-bg" as string]: "var(--fc-bg-surface)",
              }}
            >
              {running && <span className="fc-work-ambient is-working" aria-hidden="true" />}
              {running && <span className="fc-work-ring is-working fc-work-ring-reverse" aria-hidden="true" />}
              <div
                className={`relative z-[2] space-y-2 rounded-[var(--fc-radius-lg)] border p-2 shadow-[var(--fc-shadow-md)] focus-within:border-[var(--fc-border-focus)] transition-colors ${
                  running
                    ? "bg-transparent border-transparent"
                    : "bg-[var(--fc-bg-surface)]/95 backdrop-blur-md border-[var(--fc-border)]"
                }`}
              >
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {attachments.map((att, idx) => (
                    <span
                      key={idx}
                      title={att.path || att.uri}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)]/90 border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
                    >
                      {att.kind === "directory" && (
                        <Folder className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
                      )}
                      <span className="truncate max-w-[180px]">{att.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${att.name}`}
                        onClick={() => onRemoveAttachment(idx)}
                        className="p-0.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex items-end gap-1.5">
                <button
                  type="button"
                  aria-label="Attach file"
                  onClick={() => setPlusMenuOpen((v) => !v)}
                  className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-full text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
                >
                  <Plus className={`w-5 h-5 transition-transform ${plusMenuOpen ? "rotate-45 text-[var(--fc-accent)]" : ""}`} />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft(val);
                    detectTrigger(val);
                    e.target.style.height = "auto";
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      submit();
                    } else if (e.key === "Escape") {
                      setPlusMenuOpen(false);
                    }
                  }}
                  placeholder="Ask anything... @agents, $skills, /commands, !shell"
                  aria-label="Message prompt"
                  className="flex-1 min-h-[40px] max-h-[140px] py-2 bg-transparent text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] resize-none outline-none leading-snug"
                />

                {(running || trayShells.length > 0) && (
                  <button
                    type="button"
                    aria-label="Stop running task"
                    onClick={() => {
                      triggerHaptic("reject");
                      onInterrupt();
                    }}
                    className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-full bg-[var(--fc-text-primary)] text-[var(--fc-text-inverse)] shrink-0"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                )}

                <div className="relative shrink-0">
                  <button
                    type="button"
                    aria-label="Send message"
                    onClick={submit}
                    disabled={!draft.trim() && attachments.length === 0}
                    className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-full bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] disabled:opacity-35 hover:bg-[var(--fc-accent-hover)] transition-colors"
                  >
                    <ArrowUp className="w-5 h-5" />
                  </button>
                  {trayShells.length > 0 && (
                    <span
                      aria-label={`${trayShells.length} active shell jobs`}
                      className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--fc-text-primary)] text-[var(--fc-text-inverse)] text-[9.5px] font-bold flex items-center justify-center"
                    >
                      {trayShells.length}
                    </span>
                  )}
                </div>
              </div>

              {/* Bottom Chips (Context/Token HUD moved to top-right header) */}
              <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto fc-scroll-x text-[11px] text-[var(--fc-text-muted)] px-0.5">
                  <button
                    type="button"
                    onClick={onOpenModelPicker}
                    aria-label="Change active model"
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)]/90 border border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50 text-[var(--fc-text-secondary)] max-w-[165px]"
                  >
                    <span className="fc-mono text-[var(--fc-text-primary)] truncate">
                      {activeModelLabel}
                    </span>
                    {activeModelIsFree && (
                      <span className="shrink-0 px-1 py-0.5 rounded bg-[#39845B]/15 text-[#39845B] text-[9.5px] font-semibold leading-none">
                        Free
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      if (selectableAgents.length === 0 && !onSelectAgent) {
                        onCycleAgent();
                        return;
                      }
                      openChipMenu("agent", e.currentTarget);
                    }}
                    aria-label="Switch active agent"
                    aria-haspopup="menu"
                    aria-expanded={chipMenu?.kind === "agent"}
                    className={`fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)]/90 border text-[var(--fc-text-secondary)] shrink-0 ${
                      chipMenu?.kind === "agent"
                        ? "border-[var(--fc-accent)] text-[var(--fc-text-primary)]"
                        : "border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50"
                    }`}
                  >
                    <Bot className="w-3 h-3 text-[var(--fc-accent)]" />
                    <span className="font-medium text-[var(--fc-text-primary)]">{activeAgentId}</span>
                  </button>

                  {availableVariants.length > 0 && (
                    <button
                      type="button"
                      aria-label="Select reasoning effort variant"
                      aria-haspopup="menu"
                      aria-expanded={chipMenu?.kind === "effort"}
                      onClick={(e) => openChipMenu("effort", e.currentTarget)}
                      className={`fc-focus-ring px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)]/90 border text-[var(--fc-text-primary)] shrink-0 ${
                        chipMenu?.kind === "effort"
                          ? "border-[var(--fc-accent)]"
                          : "border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50"
                      }`}
                    >
                      {activeVariant ? `effort: ${activeVariant}` : "effort: auto"}
                    </button>
                  )}

                  {onToggleWebSearch && activeModelLabel.toLowerCase().startsWith("nararouter/") && (
                    <button
                      type="button"
                      aria-label="Toggle NaraRouter web search (:online)"
                      aria-pressed={webSearchEnabled}
                      onClick={onToggleWebSearch}
                      className={`fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] border shrink-0 transition-colors ${
                        webSearchEnabled
                          ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/50 text-[var(--fc-accent)] font-semibold"
                          : "bg-[var(--fc-bg-canvas)]/90 border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                      }`}
                    >
                      <Globe className="w-3 h-3" />
                      <span>:online</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onOpenHub}
                    aria-label="Open registered tools"
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)]/90 border border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50 text-[var(--fc-text-secondary)] shrink-0"
                  >
                    <Layers className="w-3 h-3" />
                    <span>Tools</span>
                  </button>
              </div>
              </div>
            </div>

            {/* Bottom Meta-Pills Bar: Environment | Permission Mode | Git Branch | Radial */}
            {onChangePermissionMode && onCheckoutBranch && onRefreshBranches && (
              <ComposerMetaBar
                environmentLabel={environmentLabel}
                permissionMode={permissionMode}
                onChangePermissionMode={onChangePermissionMode}
                gitBranch={gitBranch}
                gitBranches={gitBranches}
                gitIsRepo={gitIsRepo}
                gitDirty={gitDirty}
                onCheckoutBranch={onCheckoutBranch}
                onRefreshBranches={onRefreshBranches}
                running={running}
                activeShellCount={trayShells.length}
                onClickRadial={() => onOpenTerminal?.()}
                onOpenEnvironment={onOpenEnvironment}
                connectionConnected={connectionConnected}
                connectionLabel={connectionLabel}
              />
            )}

            {/* Viewport-safe fixed popover for Agent & Reasoning Effort pills (never clipped by overflow-x-auto) */}
            {chipMenu && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setChipMenu(null)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  aria-label={chipMenu.kind === "agent" ? "Select agent" : "Select reasoning effort"}
                  style={{ bottom: `${chipMenu.bottom}px`, left: `${chipMenu.left}px` }}
                  className="fixed z-50 min-w-[172px] max-w-[230px] max-h-[220px] overflow-y-auto fc-scroll rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] shadow-xl p-1 space-y-0.5"
                >
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                    {chipMenu.kind === "agent" ? "Agent" : "Reasoning effort"}
                  </div>
                  {chipMenu.kind === "agent" ? (
                    selectableAgents.length === 0 ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setChipMenu(null);
                          onOpenHub();
                        }}
                        className="fc-focus-ring w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] text-left"
                      >
                        <span>Manage agents...</span>
                      </button>
                    ) : (
                      selectableAgents.map((agent) => {
                        const isCurrent = agent.id === activeAgentId;
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isCurrent}
                            onClick={() => {
                              setChipMenu(null);
                              if (onSelectAgent) onSelectAgent(agent.id);
                              else onCycleAgent();
                            }}
                            className={`fc-focus-ring w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] text-left transition-colors ${
                              isCurrent
                                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] font-semibold"
                                : "text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate flex items-center gap-1.5">
                                <Bot className="w-3 h-3 shrink-0" />
                                <span className="truncate">{agent.id}</span>
                              </div>
                              {agent.description && (
                                <div className="text-[10px] font-normal text-[var(--fc-text-muted)] truncate">
                                  {agent.description}
                                </div>
                              )}
                            </div>
                            {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })
                    )
                  ) : (
                    [
                      { value: undefined as string | undefined, label: "auto", hint: "Model default" },
                      ...availableVariants.map((v) => ({ value: v, label: v, hint: undefined })),
                    ].map((opt) => {
                      const isCurrent = (activeVariant ?? undefined) === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isCurrent}
                          onClick={() => {
                            setChipMenu(null);
                            onSelectVariant(opt.value);
                          }}
                          className={`fc-focus-ring w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] text-left transition-colors ${
                            isCurrent
                              ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] font-semibold"
                              : "text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate">{opt.label}</div>
                            {opt.hint && (
                              <div className="text-[10px] font-normal text-[var(--fc-text-muted)]">
                                {opt.hint}
                              </div>
                            )}
                          </div>
                          {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
