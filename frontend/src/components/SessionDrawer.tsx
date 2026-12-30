import React, { useMemo, useState } from "react";
import {
  Bot,
  CornerDownRight,
  FolderGit2,
  GitBranch,
  Inbox,
  Laptop,
  Layers,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { TerminalGlyph } from "./ui/TerminalLogo";
import type {
  GitCommitEntry,
  GithubAuthStatusSnapshot,
  GitStashEntry,
  GitStatusSnapshot,
  SessionInfo,
} from "../types/opencode";
import { BrandMark } from "./ui/BrandMark";
import { ActivityRail, type SidebarPanelView } from "./sidebar/ActivityRail";
import { GitHubPanel } from "./github/GitHubPanel";

const DevServerSidebarPanel = React.lazy(() =>
  import("./devserver/DevServerSidebarPanel").then((m) => ({ default: m.DevServerSidebarPanel })),
);

interface SessionDrawerProps {
  openMobile: boolean;
  onCloseMobile: () => void;
  collapsedDesktop: boolean;
  onToggleCollapseDesktop: () => void;
  sessions: SessionInfo[];
  activeSessionId: string | null;
  runningSessions: Set<string>;
  pendingPromptSessions?: Set<string>;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onRenameSession?: (id: string, title: string) => void;
  activeInstructionTitle?: string;
  activeWorkspaceName?: string;
  activeWorkspacePath?: string;
  activeView?: SidebarPanelView;
  onChangeView?: (view: SidebarPanelView) => void;
  settingsActive?: boolean;
  gitChangeCount?: number;
  ciFailed?: boolean;
  hasAppUpdate?: boolean;
  githubAuth?: GithubAuthStatusSnapshot | null;
  onGithubAuthChange?: (next: GithubAuthStatusSnapshot) => void;
  gitStatus?: GitStatusSnapshot | null;
  gitCommits?: GitCommitEntry[];
  gitStashes?: GitStashEntry[];
  gitLoading?: boolean;
  onGitStatusChange?: (next: GitStatusSnapshot) => void;
  onGitStashesChange?: (next: GitStashEntry[]) => void;
  onRefreshGit?: () => void;
  githubRefreshSignal?: number;
  onCiFailureChange?: (failed: boolean) => void;
  onAskAiPrompt?: (prompt: string) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
  onOpenWelcomeScreen?: () => void;
  onOpenInstructions?: () => void;
  onOpenToolsHub?: () => void;
  onOpenFiles?: () => void;
  onOpenTerminal?: () => void;
  onOpenDevServer?: () => void;
  onOpenSwitchEdition?: () => void;
  onDevServerRunningChange?: (running: boolean) => void;
  devServerRunning?: boolean;
  onOpenInspector?: () => void;
  onOpenSecurity?: () => void;
  onOpenDevTools?: () => void;
  onOpenStudio?: () => void;
  onOpenRemote?: () => void;
  onOpenSettings?: () => void;
}

interface QuickActionRow {
  label: string;
  sub?: string;
  Icon: React.FC<{ className?: string }>;
  accent?: boolean;
  action: () => void;
}

const VIEW_TITLES: Record<SidebarPanelView, string> = {
  chats: "Chats",
  files: "Files & Workspace",
  github: "GitHub",
  devserver: "Dev Server",
  studio: "Studio & Inspector",
  security: "Security & Rules",
};

/**
 * VS Code-style double-layered sidebar (next19.md Phase 1):
 * Layer 1 = fixed vertical ActivityRail (1-tap navigation, live badges, zero rolling shutter).
 * Layer 2 = contextual panel switching instantly between Chats, Files, GitHub, Studio, Security.
 */
export const SessionDrawer: React.FC<SessionDrawerProps> = ({
  openMobile,
  onCloseMobile,
  collapsedDesktop,
  onToggleCollapseDesktop,
  sessions,
  activeSessionId,
  runningSessions,
  pendingPromptSessions,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onRenameSession,
  activeInstructionTitle,
  activeWorkspaceName,
  activeWorkspacePath,
  activeView: controlledView,
  onChangeView,
  settingsActive = false,
  gitChangeCount = 0,
  ciFailed = false,
  hasAppUpdate = false,
  githubAuth = null,
  onGithubAuthChange,
  gitStatus = null,
  gitCommits = [],
  gitStashes = [],
  gitLoading = false,
  onGitStatusChange,
  onGitStashesChange,
  onRefreshGit,
  githubRefreshSignal = 0,
  onCiFailureChange,
  onAskAiPrompt,
  onToast,
  onOpenWelcomeScreen,
  onOpenInstructions,
  onOpenToolsHub,
  onOpenFiles,
  onOpenTerminal,
  onOpenDevServer,
  onOpenSwitchEdition,
  onDevServerRunningChange,
  devServerRunning = false,
  onOpenInspector,
  onOpenSecurity,
  onOpenDevTools,
  onOpenStudio,
  onOpenRemote,
  onOpenSettings,
}) => {
  const [internalView, setInternalView] = useState<SidebarPanelView>("chats");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const activeView = controlledView ?? internalView;
  const setActiveView = (view: SidebarPanelView) => {
    setInternalView(view);
    onChangeView?.(view);
  };

  const ordered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? sessions.filter((s) => (s.title || s.id).toLowerCase().includes(q))
      : sessions;

    if (q) {
      return filtered.map((s) => ({ session: s, isChild: Boolean(s.parentID) }));
    }

    const byParent = new Map<string, SessionInfo[]>();
    const roots: SessionInfo[] = [];
    const presentIds = new Set(filtered.map((s) => s.id));

    for (const s of filtered) {
      if (s.parentID && presentIds.has(s.parentID)) {
        const list = byParent.get(s.parentID) ?? [];
        list.push(s);
        byParent.set(s.parentID, list);
      } else {
        roots.push(s);
      }
    }

    const result: Array<{ session: SessionInfo; isChild: boolean }> = [];
    for (const r of roots) {
      result.push({ session: r, isChild: Boolean(r.parentID) });
      const children = byParent.get(r.id) ?? [];
      for (const c of children) {
        result.push({ session: c, isChild: true });
      }
    }
    return result;
  }, [sessions, search]);

  const commitRename = (id: string) => {
    const trimmed = editTitle.trim();
    setEditingId(null);
    if (trimmed && onRenameSession) {
      onRenameSession(id, trimmed);
    }
  };

  const renderQuickRows = (rows: Array<QuickActionRow | undefined | false>, isMobileDrawer: boolean) => (
    <div className="p-2.5 space-y-1.5">
      {rows.filter(Boolean).map((item) => {
        const row = item as QuickActionRow;
        return (
          <button
            key={row.label}
            type="button"
            onClick={() => {
              row.action();
              if (isMobileDrawer) onCloseMobile();
            }}
            className="fc-focus-ring w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)]/70 border border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50 hover:bg-[var(--fc-bg-hover)] text-left transition-colors"
          >
            <row.Icon
              className={`w-4 h-4 shrink-0 ${
                row.accent ? "text-[var(--fc-accent)]" : "text-[var(--fc-text-secondary)]"
              }`}
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-[var(--fc-text-primary)] truncate">
                {row.label}
              </div>
              {row.sub && (
                <div className="text-[11px] text-[var(--fc-text-muted)] truncate">{row.sub}</div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );

  const railBody = (isMobileDrawer: boolean) => (
    <div className="flex h-full bg-[var(--fc-bg-surface)] border-r border-[var(--fc-border)]">
      {/* Layer 1: VS Code-style fixed Activity Rail */}
      <ActivityRail
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenHub={
          onOpenToolsHub
            ? () => {
                onOpenToolsHub();
                if (isMobileDrawer) onCloseMobile();
              }
            : undefined
        }
        onOpenTerminal={
          onOpenTerminal
            ? () => {
                onOpenTerminal();
                if (isMobileDrawer) onCloseMobile();
              }
            : undefined
        }
        onOpenDevServer={
          onOpenDevServer
            ? () => {
                onOpenDevServer();
                if (isMobileDrawer) onCloseMobile();
              }
            : undefined
        }
        devServerRunning={devServerRunning}
        onOpenSettings={
          onOpenSettings
            ? () => {
                onOpenSettings();
                if (isMobileDrawer) onCloseMobile();
              }
            : undefined
        }
        settingsActive={settingsActive}
        hasRunningChat={runningSessions.size > 0}
        hasPendingPrompt={Boolean(pendingPromptSessions && pendingPromptSessions.size > 0)}
        gitChangeCount={gitChangeCount}
        ciFailed={ciFailed}
        hasAppUpdate={hasAppUpdate}
        isMobileDrawer={isMobileDrawer}
      />

      {/* Layer 2: Contextual Side Panel */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        <div
          className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-[var(--fc-border-subtle)] shrink-0"
          style={isMobileDrawer ? { paddingTop: "calc(10px + var(--fc-safe-top))" } : undefined}
        >
          <div className="flex items-center gap-2 min-w-0">
            <BrandMark size={26} showWordmark={false} />
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-[var(--fc-text-primary)] truncate">
                {VIEW_TITLES[activeView]}
              </div>
              <div className="text-[10.5px] text-[var(--fc-text-muted)] truncate">
                {activeWorkspaceName || "FREE-CODE"}
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label={isMobileDrawer ? "Close sessions drawer" : "Collapse sidebar"}
            onClick={isMobileDrawer ? onCloseMobile : onToggleCollapseDesktop}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
          >
            {isMobileDrawer ? <X className="w-5 h-5" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {/* Chats Panel */}
        {activeView === "chats" && (
          <>
            <div className="p-2.5 space-y-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onNewSession();
                  if (isMobileDrawer) onCloseMobile();
                }}
                className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] font-semibold text-[13.5px] hover:bg-[var(--fc-accent-hover)] transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>New session</span>
              </button>

              {onOpenWelcomeScreen && (
                <button
                  type="button"
                  aria-label="Switch root workspace directory"
                  onClick={() => {
                    onOpenWelcomeScreen();
                    if (isMobileDrawer) onCloseMobile();
                  }}
                  className="fc-focus-ring w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] hover:border-[var(--fc-accent)] text-left transition-colors"
                >
                  <FolderGit2 className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {activeWorkspaceName || "workspace"}
                    </div>
                    <div className="text-[10.5px] fc-mono text-[var(--fc-text-muted)] truncate">
                      {activeWorkspacePath || "~/workspace"}
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-[var(--fc-accent)] shrink-0">
                    Switch
                  </span>
                </button>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--fc-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter sessions..."
                  aria-label="Filter sessions"
                  className="fc-focus-ring w-full min-h-[36px] pl-8 pr-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                />
              </div>
            </div>

            <div
              className="fc-scroll flex-1 px-2 pb-4 space-y-1 overflow-y-auto"
              style={isMobileDrawer ? { paddingBottom: "calc(16px + var(--fc-safe-bottom))" } : undefined}
            >
              {ordered.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
                  No sessions yet
                </div>
              ) : (
                ordered.map(({ session: s, isChild }) => {
                  const active = s.id === activeSessionId;
                  const busy = runningSessions.has(s.id);
                  const isEditing = editingId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`fc-animate-enter group flex items-center gap-1 rounded-[var(--fc-radius-md)] border transition-colors ${
                        isChild ? "ml-3" : ""
                      } ${
                        active
                          ? "bg-[var(--fc-bg-active)] border-[var(--fc-accent)]/40"
                          : "border-transparent hover:bg-[var(--fc-bg-hover)]"
                      }`}
                    >
                      {isEditing ? (
                        <form
                          noValidate
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitRename(s.id);
                          }}
                          className="flex-1 flex items-center gap-1 px-2 py-1"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onBlur={() => commitRename(s.id)}
                            className="fc-focus-ring w-full px-2 py-1 rounded bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
                          />
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSession(s.id);
                            if (isMobileDrawer) onCloseMobile();
                          }}
                          className="fc-tap-target fc-focus-ring flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 text-left"
                        >
                          {isChild ? (
                            <CornerDownRight className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0" />
                          ) : null}
                          {s.parentID ? (
                            <Bot
                              className={`w-4 h-4 shrink-0 ${
                                busy
                                  ? "text-[var(--fc-accent)] animate-pulse"
                                  : active
                                    ? "text-[var(--fc-accent)]"
                                    : "text-[var(--fc-text-secondary)]"
                              }`}
                            />
                          ) : (
                            <MessageSquare
                              className={`w-4 h-4 shrink-0 ${
                                busy
                                  ? "text-[var(--fc-accent)] animate-pulse"
                                  : active
                                    ? "text-[var(--fc-accent)]"
                                    : "text-[var(--fc-text-muted)]"
                              }`}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[13px] font-medium text-[var(--fc-text-primary)] truncate">
                                {s.title || (s.parentID ? "Subagent task" : "New conversation")}
                              </span>
                              {pendingPromptSessions?.has(s.id) && (
                                <span
                                  aria-label="Waiting for your input"
                                  title="Waiting for your input"
                                  className="w-2 h-2 rounded-full bg-[var(--fc-accent)] shrink-0 animate-pulse"
                                />
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--fc-text-muted)] truncate">
                              {new Date(s.time.updated || s.time.created).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                              {s.parentID ? " · subagent" : ""}
                              {typeof s.cost === "number" && s.cost > 0 ? ` · $${s.cost.toFixed(3)}` : ""}
                              {busy ? " · running" : ""}
                            </div>
                          </div>
                        </button>
                      )}

                      {!isEditing && onRenameSession && (
                        <button
                          type="button"
                          aria-label={`Rename session ${s.title || s.id}`}
                          onClick={() => {
                            setEditTitle(s.title || "");
                            setEditingId(s.id);
                          }}
                          className="fc-focus-ring p-1.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete session ${s.title || s.id}`}
                        onClick={() => onDeleteSession(s.id)}
                        className="fc-tap-target fc-focus-ring px-1.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* Files & Workspace Panel */}
        {activeView === "files" && (
          <div className="flex-1 overflow-y-auto fc-scroll">
            <div className="p-2.5 pb-1">
              <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                  Active Root
                </div>
                <div className="mt-0.5 text-[12.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                  {activeWorkspaceName || "workspace"}
                </div>
                <div className="text-[10.5px] fc-mono text-[var(--fc-text-muted)] break-all">
                  {activeWorkspacePath || "~/workspace"}
                </div>
              </div>
            </div>
            {renderQuickRows(
              [
                onOpenFiles && {
                  label: "Files & Diffs",
                  sub: "Artifacts, previews & edits",
                  Icon: FolderGit2,
                  accent: true,
                  action: onOpenFiles,
                },
                onOpenWelcomeScreen && {
                  label: "Switch Root Folder",
                  sub: "Change active workspace",
                  Icon: FolderGit2,
                  action: onOpenWelcomeScreen,
                },
                onOpenDevTools && {
                  label: "DevTools, Git & Config",
                  sub: "Branches, env & config",
                  Icon: GitBranch,
                  action: onOpenDevTools,
                },
                onOpenToolsHub && {
                  label: "Tools, MCP & Skills",
                  sub: "Capabilities hub",
                  Icon: Layers,
                  action: onOpenToolsHub,
                },
              ],
              isMobileDrawer,
            )}
          </div>
        )}

        {/* GitHub / Source Control Panel (next19.md Phase 5: full Changes/History/PRs/Issues/CI/Repos + 1-tap AI) */}
        {activeView === "github" && (
          <div className="flex-1 overflow-y-auto fc-scroll">
            <GitHubPanel
              auth={githubAuth}
              onAuthChange={(next) => onGithubAuthChange?.(next)}
              gitStatus={gitStatus}
              gitCommits={gitCommits}
              gitStashes={gitStashes}
              gitLoading={gitLoading}
              remoteRefreshSignal={githubRefreshSignal}
              onGitStatusChange={(next) => onGitStatusChange?.(next)}
              onGitStashesChange={onGitStashesChange}
              onRefreshGit={() => onRefreshGit?.()}
              onCiFailureChange={onCiFailureChange}
              onAskAi={(prompt) => {
                onAskAiPrompt?.(prompt);
                if (isMobileDrawer) onCloseMobile();
              }}
              onToast={onToast}
            />
            {renderQuickRows(
              [
                onOpenTerminal && {
                  label: "Open Terminal",
                  sub: "Run git / gh directly",
                  Icon: TerminalGlyph,
                  action: onOpenTerminal,
                },
              ],
              isMobileDrawer,
            )}
          </div>
        )}

        {/* GitHub-style inline Dev Server Panel (next24.md Phase 4: parallel Apache2/Nginx/Lighttpd/Lite + auto free-port) */}
        {activeView === "devserver" && (
          <div className="flex-1 overflow-y-auto fc-scroll">
            <React.Suspense
              fallback={
                <div className="px-3 py-4 text-[11.5px] text-[var(--fc-text-muted)]">
                  Loading Dev Server...
                </div>
              }
            >
              <DevServerSidebarPanel
                active={activeView === "devserver"}
                onExpandFullView={() => {
                  onOpenDevServer?.();
                  if (isMobileDrawer) onCloseMobile();
                }}
                onOpenSwitchEdition={() => {
                  onOpenSwitchEdition?.();
                  if (isMobileDrawer) onCloseMobile();
                }}
                onAskAi={(prompt) => {
                  onAskAiPrompt?.(prompt);
                  if (isMobileDrawer) onCloseMobile();
                }}
                onStatusSummaryChange={onDevServerRunningChange}
                onToast={onToast}
              />
            </React.Suspense>
          </div>
        )}

        {/* Studio & Inspector Panel */}
        {activeView === "studio" && (
          <div className="flex-1 overflow-y-auto fc-scroll">
            {renderQuickRows(
              [
                onOpenStudio && {
                  label: "Studio, Blobs & Voice",
                  sub: "Media & generated output",
                  Icon: Sparkles,
                  accent: true,
                  action: onOpenStudio,
                },
                onOpenInspector && {
                  label: "Session Inspector",
                  sub: "Tokens, timing & debug",
                  Icon: Inbox,
                  action: onOpenInspector,
                },
                onOpenRemote && {
                  label: "Remote, Pairing & Sync",
                  sub: "Devices & remote access",
                  Icon: Laptop,
                  action: onOpenRemote,
                },
              ],
              isMobileDrawer,
            )}
          </div>
        )}

        {/* Security & Rules Panel */}
        {activeView === "security" && (
          <div className="flex-1 overflow-y-auto fc-scroll">
            {renderQuickRows(
              [
                onOpenSecurity && {
                  label: "Credentials & Rules",
                  sub: "API keys, MCP secrets & policy",
                  Icon: ShieldCheck,
                  action: onOpenSecurity,
                },
                onOpenRemote && {
                  label: "Remote, Pairing & Sync",
                  sub: "Trusted pairing settings",
                  Icon: Laptop,
                  action: onOpenRemote,
                },
              ],
              isMobileDrawer,
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {!collapsedDesktop && (
        <aside aria-label="Session history" className="hidden md:block w-[308px] shrink-0 h-full">
          {railBody(false)}
        </aside>
      )}

      {openMobile && (
        <div
          className="md:hidden fixed inset-0 z-50 flex bg-[var(--fc-bg-scrim)] backdrop-blur-[2px]"
          onClick={onCloseMobile}
        >
          <div
            className="fc-animate-enter w-[86vw] max-w-[340px] h-full"
            onClick={(e) => e.stopPropagation()}
          >
            {railBody(true)}
          </div>
        </div>
      )}
    </>
  );
};
