import React, { useEffect, useMemo, useState } from "react";
import {
  Bot,
  ChevronUp,
  CornerDownRight,
  FolderGit2,
  GitBranch,
  Layers,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  ScrollText,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Terminal,
  Inbox,
  Laptop,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { SessionInfo } from "../types/opencode";
import { BrandMark } from "./ui/BrandMark";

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
  onOpenWelcomeScreen?: () => void;
  onOpenInstructions?: () => void;
  onOpenToolsHub?: () => void;
  onOpenFiles?: () => void;
  onOpenTerminal?: () => void;
  onOpenInspector?: () => void;
  onOpenSecurity?: () => void;
  onOpenDevTools?: () => void;
  onOpenStudio?: () => void;
  onOpenRemote?: () => void;
  onOpenSettings?: () => void;
}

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
  onOpenWelcomeScreen,
  onOpenInstructions,
  onOpenToolsHub,
  onOpenFiles,
  onOpenTerminal,
  onOpenInspector,
  onOpenSecurity,
  onOpenDevTools,
  onOpenStudio,
  onOpenRemote,
  onOpenSettings,
}) => {
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [shutterOpen, setShutterOpen] = useState(false);

  useEffect(() => {
    if (!openMobile) setShutterOpen(false);
  }, [openMobile]);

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

  const railBody = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full bg-[var(--fc-bg-surface)] border-r border-[var(--fc-border)]">
      <div
        className="flex items-center justify-between px-3.5 py-3 border-b border-[var(--fc-border-subtle)]"
        style={isMobileDrawer ? { paddingTop: "calc(12px + var(--fc-safe-top))" } : undefined}
      >
        <BrandMark size={26} state={runningSessions.size > 0 ? "thinking" : "idle"} />
        <button
          type="button"
          aria-label={isMobileDrawer ? "Close sessions drawer" : "Collapse sidebar"}
          onClick={isMobileDrawer ? onCloseMobile : onToggleCollapseDesktop}
          className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
        >
          {isMobileDrawer ? <X className="w-5 h-5" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onNewSession();
            if (isMobileDrawer) onCloseMobile();
          }}
          className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] font-semibold text-[14px] hover:bg-[var(--fc-accent-hover)] transition-colors"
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
          <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter sessions..."
            aria-label="Filter sessions"
            className="fc-focus-ring w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
          />
        </div>
      </div>

      <div className="fc-scroll flex-1 px-2.5 pb-4 space-y-1">
        {ordered.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">No sessions yet</div>
        ) : (
          ordered.map(({ session: s, isChild }) => {
            const active = s.id === activeSessionId;
            const busy = runningSessions.has(s.id);
            const isEditing = editingId === s.id;
            return (
              <div
                key={s.id}
                className={`fc-animate-enter group flex items-center gap-1 rounded-[var(--fc-radius-md)] border transition-colors ${
                  isChild ? "ml-4" : ""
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
                    className="fc-tap-target fc-focus-ring flex-1 min-w-0 flex items-center gap-2 px-2.5 py-2 text-left"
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
                        <span className="text-[13.5px] font-medium text-[var(--fc-text-primary)] truncate">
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
                  className="fc-tap-target fc-focus-ring px-2 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Prototype shop-shutter roll-up workspace menu */}
      <div className="shrink-0 bg-[var(--fc-bg-surface)]">
        <div
          id="fc-sidebar-shutter"
          data-open={shutterOpen ? "true" : "false"}
          aria-hidden={!shutterOpen}
          className="fc-shutter"
          {...(!shutterOpen ? ({ inert: true } as Record<string, boolean>) : {})}
        >
          <div className="fc-shutter-inner">
            <nav
              aria-label="Workspace tools menu"
              className="max-h-[58vh] overflow-y-auto fc-scroll border-t border-[var(--fc-border)] py-1 shadow-[0_-6px_16px_rgba(0,0,0,0.06)]"
            >
              {[
                onOpenInstructions && {
                  label: "System instructions",
                  sub: activeInstructionTitle,
                  Icon: ScrollText,
                  accent: true,
                  action: onOpenInstructions,
                },
                onOpenToolsHub && {
                  label: "Tools, MCP & Skills",
                  Icon: Layers,
                  action: onOpenToolsHub,
                },
                onOpenFiles && {
                  label: "Files & Diffs",
                  Icon: FolderGit2,
                  action: onOpenFiles,
                },
                onOpenTerminal && {
                  label: "Terminal, Shells & Jobs",
                  Icon: Terminal,
                  action: onOpenTerminal,
                },
                onOpenInspector && {
                  label: "Session Inspector",
                  Icon: Inbox,
                  action: onOpenInspector,
                },
                onOpenSecurity && {
                  label: "Credentials & Rules",
                  Icon: ShieldCheck,
                  action: onOpenSecurity,
                },
                onOpenDevTools && {
                  label: "DevTools, Git & Config",
                  Icon: GitBranch,
                  action: onOpenDevTools,
                },
                onOpenStudio && {
                  label: "Studio, Blobs & Voice",
                  Icon: Sparkles,
                  action: onOpenStudio,
                },
                onOpenRemote && {
                  label: "Remote, Pairing & Sync",
                  Icon: Laptop,
                  action: onOpenRemote,
                },
                onOpenSettings && {
                  label: "Settings",
                  Icon: SettingsIcon,
                  action: onOpenSettings,
                },
              ]
                .filter(Boolean)
                .map((item) => {
                  const row = item as {
                    label: string;
                    sub?: string;
                    Icon: React.FC<{ className?: string }>;
                    accent?: boolean;
                    action: () => void;
                  };
                  return (
                    <button
                      key={row.label}
                      type="button"
                      onClick={() => {
                        setShutterOpen(false);
                        row.action();
                        if (isMobileDrawer) onCloseMobile();
                      }}
                      className="fc-focus-ring w-full h-[40px] flex items-center gap-3 px-4 text-left text-[13px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] active:bg-[var(--fc-bg-elevated)] transition-colors"
                    >
                      <row.Icon
                        className={`w-4 h-4 shrink-0 ${
                          row.accent ? "text-[var(--fc-accent)]" : "text-[var(--fc-text-secondary)]"
                        }`}
                      />
                      <span className="truncate flex-1">{row.label}</span>
                      {row.sub && (
                        <span className="text-[11px] font-normal text-[var(--fc-text-muted)] truncate max-w-[96px]">
                          {row.sub}
                        </span>
                      )}
                    </button>
                  );
                })}
            </nav>
          </div>
        </div>

        <button
          type="button"
          aria-expanded={shutterOpen}
          aria-controls="fc-sidebar-shutter"
          onClick={() => setShutterOpen((v) => !v)}
          className="fc-focus-ring w-full min-h-[56px] border-t border-[var(--fc-border)] flex items-center gap-2.5 px-3.5 text-left hover:bg-[var(--fc-bg-hover)] transition-colors"
          style={isMobileDrawer ? { paddingBottom: "var(--fc-safe-bottom)" } : undefined}
        >
          <BrandMark size={26} showWordmark={false} />
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold text-[var(--fc-text-primary)] truncate">
              FREE-CODE Workspace
            </div>
            <div className="text-[11px] text-[var(--fc-text-muted)] truncate">
              Tools, Terminal, Rules & Settings
            </div>
          </div>
          <ChevronUp
            className={`w-4 h-4 text-[var(--fc-text-secondary)] shrink-0 transition-transform duration-300 ${
              shutterOpen ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {!collapsedDesktop && (
        <aside aria-label="Session history" className="hidden md:block w-[276px] shrink-0 h-full">
          {railBody(false)}
        </aside>
      )}

      {openMobile && (
        <div
          className="md:hidden fixed inset-0 z-50 flex bg-[var(--fc-bg-scrim)] backdrop-blur-[2px]"
          onClick={onCloseMobile}
        >
          <div
            className="fc-animate-enter w-[84vw] max-w-[320px] h-full"
            onClick={(e) => e.stopPropagation()}
          >
            {railBody(true)}
          </div>
        </div>
      )}
    </>
  );
};
