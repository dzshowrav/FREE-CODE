import React, { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Bot, Gauge, Layers, MessageSquarePlus, RefreshCw, Search, Server, Settings, Terminal } from "lucide-react";
import type { SessionInfo } from "../../types/opencode";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  sessions: SessionInfo[];
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onOpenSettings: () => void;
  onOpenFiles: () => void;
  onRestartServer: () => void;
  onOpenHub?: (tab: "tools" | "mcp" | "skills" | "plugins" | "agents") => void;
  onOpenUsage?: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  sessions,
  onSelectSession,
  onNewSession,
  onOpenSettings,
  onOpenFiles,
  onRestartServer,
  onOpenHub,
  onOpenUsage,
}) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const actions = useMemo(
    () => [
      {
        id: "new-session",
        label: "New chat session",
        meta: "Create fresh thread",
        icon: <MessageSquarePlus className="w-4 h-4 text-[var(--fc-accent)]" />,
        run: () => {
          onNewSession();
          onClose();
        },
      },
      {
        id: "open-files",
        label: "Open artifacts, diffs & workspace",
        meta: "HTML previews, diffs & files",
        icon: <Terminal className="w-4 h-4 text-[var(--fc-text-secondary)]" />,
        run: () => {
          onOpenFiles();
          onClose();
        },
      },
      ...(onOpenHub
        ? [
            {
              id: "open-tools",
              label: "Inspect registered tools",
              meta: "Built-in, plugin & MCP tools",
              icon: <Terminal className="w-4 h-4 text-[var(--fc-accent)]" />,
              run: () => {
                onOpenHub("tools");
                onClose();
              },
            },
            {
              id: "open-mcp",
              label: "Manage MCP servers (/mcps)",
              meta: "Stdio & remote SSE/HTTP tools",
              icon: <Server className="w-4 h-4 text-[var(--fc-accent)]" />,
              run: () => {
                onOpenHub("mcp");
                onClose();
              },
            },
            {
              id: "open-skills",
              label: "Browse & activate Skills (/skills)",
              meta: "SKILL.md workflows",
              icon: <BookOpen className="w-4 h-4 text-[var(--fc-caution)]" />,
              run: () => {
                onOpenHub("skills");
                onClose();
              },
            },
            {
              id: "open-plugins",
              label: "Manage Plugins (/plugins)",
              meta: "Extensions & updates",
              icon: <Layers className="w-4 h-4 text-[var(--fc-text-secondary)]" />,
              run: () => {
                onOpenHub("plugins");
                onClose();
              },
            },
            {
              id: "open-agents",
              label: "Switch Agents & Subagents (/agents)",
              meta: "Build, Plan & child runners",
              icon: <Bot className="w-4 h-4 text-[var(--fc-accent)]" />,
              run: () => {
                onOpenHub("agents");
                onClose();
              },
            },
          ]
        : []),
      ...(onOpenUsage
        ? [
            {
              id: "open-usage",
              label: "Inspect Tokens & Context HUD (/usage)",
              meta: "Window, cache & cost breakdown",
              icon: <Gauge className="w-4 h-4 text-[var(--fc-accent)]" />,
              run: () => {
                onOpenUsage();
                onClose();
              },
            },
          ]
        : []),
      {
        id: "open-settings",
        label: "Open settings & providers",
        meta: "Models, API keys, daemon",
        icon: <Settings className="w-4 h-4 text-[var(--fc-text-secondary)]" />,
        run: () => {
          onOpenSettings();
          onClose();
        },
      },
      {
        id: "restart-server",
        label: "Restart FREE-CODE engine",
        meta: "Reload local daemon",
        icon: <RefreshCw className="w-4 h-4 text-[var(--fc-caution)]" />,
        run: () => {
          onRestartServer();
          onClose();
        },
      },
    ],
    [onNewSession, onOpenFiles, onOpenSettings, onRestartServer, onClose],
  );

  const q = query.trim().toLowerCase();
  const filteredActions = actions.filter((a) => !q || a.label.toLowerCase().includes(q));
  const filteredSessions = sessions
    .filter((s) => !q || (s.title || s.id).toLowerCase().includes(q))
    .slice(0, 8);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12dvh] px-4 bg-[var(--fc-bg-scrim)] backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="fc-animate-enter w-full max-w-lg rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)] overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[var(--fc-border-subtle)]">
          <Search className="w-4 h-4 text-[var(--fc-text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Switch session or run action..."
            aria-label="Command palette search"
            className="w-full min-h-[40px] bg-transparent text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] outline-none"
          />
        </div>

        <div className="fc-scroll max-h-[55dvh] p-2 space-y-3">
          {filteredActions.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                Actions
              </div>
              <div className="space-y-0.5">
                {filteredActions.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={a.run}
                    className="fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-[var(--fc-radius-sm)] hover:bg-[var(--fc-bg-hover)] text-left"
                  >
                    <span className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[var(--fc-text-primary)]">
                      {a.icon}
                      {a.label}
                    </span>
                    <span className="text-[12px] text-[var(--fc-text-muted)]">{a.meta}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredSessions.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                Sessions
              </div>
              <div className="space-y-0.5">
                {filteredSessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onSelectSession(s.id);
                      onClose();
                    }}
                    className="fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-[var(--fc-radius-sm)] hover:bg-[var(--fc-bg-hover)] text-left"
                  >
                    <span className="text-[14px] text-[var(--fc-text-primary)] truncate">
                      {s.title || "Untitled session"}
                    </span>
                    <span className="text-[11px] fc-mono text-[var(--fc-text-muted)] shrink-0">
                      {s.id.slice(0, 10)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredActions.length === 0 && filteredSessions.length === 0 && (
            <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
              No matching sessions or commands
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
