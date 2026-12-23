import React, { useEffect, useState } from "react";
import {
  BookOpen,
  Bot,
  ChevronRight,
  Cpu,
  Download,
  Plug,
  Plus,
  Power,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react";
import type {
  AgentInfo,
  McpResourceCatalog,
  McpServerConfigInput,
  McpServerInfo,
  PluginInfo,
  SkillInfo,
} from "../types/opencode";
import { Modal } from "./ui/Modal";
import { SegmentedControl } from "./ui/SegmentedControl";

export type HubTab = "mcp" | "skills" | "plugins" | "agents";

interface WorkspaceHubModalProps {
  open: boolean;
  initialTab: HubTab;
  onClose: () => void;
  mcpServers: McpServerInfo[];
  mcpResources: McpResourceCatalog;
  skills: SkillInfo[];
  plugins: PluginInfo[];
  agents: AgentInfo[];
  activeAgentId: string;
  onRefresh: () => void;
  onAddMcp: (name: string, config: McpServerConfigInput) => Promise<void>;
  onToggleMcp: (name: string, connect: boolean) => Promise<void>;
  onRemoveMcp: (name: string) => Promise<void>;
  onRunSkill: (skill: SkillInfo) => Promise<void>;
  onCheckPluginUpdates: () => Promise<void>;
  onUpdatePlugins: (targets: string[]) => Promise<void>;
  onAddPluginPackage: (pkg: string) => Promise<void>;
  onSelectAgent: (agentId: string) => Promise<void>;
  onMentionAgent: (agentName: string) => void;
}

export const WorkspaceHubModal: React.FC<WorkspaceHubModalProps> = ({
  open,
  initialTab,
  onClose,
  mcpServers,
  mcpResources,
  skills,
  plugins,
  agents,
  activeAgentId,
  onRefresh,
  onAddMcp,
  onToggleMcp,
  onRemoveMcp,
  onRunSkill,
  onCheckPluginUpdates,
  onUpdatePlugins,
  onAddPluginPackage,
  onSelectAgent,
  onMentionAgent,
}) => {
  const [tab, setTab] = useState<HubTab>(initialTab);
  const [busy, setBusy] = useState(false);

  // Add MCP form
  const [mcpName, setMcpName] = useState("");
  const [mcpMode, setMcpMode] = useState<"local" | "remote">("local");
  const [mcpTarget, setMcpTarget] = useState("");

  // Skill preview
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);

  // Add Plugin form
  const [pluginSpec, setPluginSpec] = useState("");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleAddMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = mcpName.trim();
    const target = mcpTarget.trim();
    if (!name || !target) return;
    setBusy(true);
    try {
      if (mcpMode === "local") {
        await onAddMcp(name, { type: "local", command: target.split(/\s+/) });
      } else {
        await onAddMcp(name, { type: "remote", url: target });
      }
      setMcpName("");
      setMcpTarget("");
    } finally {
      setBusy(false);
    }
  };

  const handleAddPlugin = async (e: React.FormEvent) => {
    e.preventDefault();
    const spec = pluginSpec.trim();
    if (!spec) return;
    setBusy(true);
    try {
      await onAddPluginPackage(spec);
      setPluginSpec("");
    } finally {
      setBusy(false);
    }
  };

  const outdatedPlugins = plugins.filter(
    (p) => p.source.type === "package" && p.source.outdated,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="OpenCode Capabilities Hub"
      subtitle="MCP servers, Skills, Plugins & Agents"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <SegmentedControl
              ariaLabel="Capabilities section"
              value={tab}
              onChange={setTab}
              options={[
                { value: "mcp", label: `MCP (${mcpServers.length})`, icon: <Server className="w-3.5 h-3.5" /> },
                { value: "skills", label: `Skills (${skills.length})`, icon: <BookOpen className="w-3.5 h-3.5" /> },
                { value: "plugins", label: `Plugins (${plugins.length})`, icon: <Plug className="w-3.5 h-3.5" /> },
                { value: "agents", label: `Agents (${agents.length})`, icon: <Bot className="w-3.5 h-3.5" /> },
              ]}
            />
          </div>
          <button
            type="button"
            aria-label="Refresh capabilities"
            disabled={busy}
            onClick={onRefresh}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} />
          </button>
        </div>

        {/* MCP TAB */}
        {tab === "mcp" && (
          <div className="space-y-4">
            <form
              onSubmit={handleAddMcp}
              className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-3 space-y-2.5"
            >
              <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
                Add MCP Server
              </div>
              <SegmentedControl
                ariaLabel="MCP transport"
                value={mcpMode}
                onChange={setMcpMode}
                options={[
                  { value: "local", label: "Local stdio command" },
                  { value: "remote", label: "Remote URL (HTTP/SSE)" },
                ]}
              />
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="Server name (e.g. filesystem)"
                  className="fc-focus-ring sm:w-40 min-h-[42px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                />
                <input
                  type="text"
                  value={mcpTarget}
                  onChange={(e) => setMcpTarget(e.target.value)}
                  placeholder={
                    mcpMode === "local"
                      ? "Command (e.g. npx -y @modelcontextprotocol/server-memory)"
                      : "Endpoint URL (https://...)"
                  }
                  className="fc-focus-ring flex-1 min-h-[42px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                />
                <button
                  type="submit"
                  disabled={busy || !mcpName.trim() || !mcpTarget.trim()}
                  className="fc-tap-target fc-focus-ring inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  Add
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {mcpServers.length === 0 ? (
                <div className="py-6 text-center text-[13px] text-[var(--fc-text-muted)]">
                  No MCP servers configured yet. Add a local or remote MCP server above.
                </div>
              ) : (
                mcpServers.map((s) => {
                  const connected = s.status.status === "connected";
                  const failed = s.status.status === "failed" || s.status.status === "needs_auth";
                  return (
                    <div
                      key={s.name}
                      className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-semibold text-[var(--fc-text-primary)] truncate">
                            {s.title || s.name}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] font-medium ${
                              connected
                                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                                : failed
                                  ? "bg-[var(--fc-danger-soft)] text-[var(--fc-danger)]"
                                  : "bg-[var(--fc-bg-surface)] text-[var(--fc-text-muted)] border border-[var(--fc-border)]"
                            }`}
                          >
                            {s.status.status}
                          </span>
                        </div>
                        {"error" in s.status && s.status.error && (
                          <div className="text-[11.5px] text-[var(--fc-danger)] truncate mt-0.5">
                            {s.status.error}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await onToggleMcp(s.name, !connected);
                            } finally {
                              setBusy(false);
                            }
                          }}
                          aria-label={connected ? `Disconnect ${s.name}` : `Connect ${s.name}`}
                          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] text-[var(--fc-text-primary)]"
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>{connected ? "Disconnect" : "Connect"}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${s.name}`}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await onRemoveMcp(s.name);
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="fc-tap-target fc-focus-ring p-2 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {mcpResources.resources.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[var(--fc-border-subtle)]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                  MCP Resources ({mcpResources.resources.length})
                </div>
                <div className="space-y-1 max-h-40 fc-scroll">
                  {mcpResources.resources.map((r) => (
                    <div
                      key={`${r.server}-${r.uri}`}
                      className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[12px]"
                    >
                      <div className="font-medium text-[var(--fc-text-primary)] truncate">
                        {r.name} <span className="text-[var(--fc-text-muted)]">· {r.server}</span>
                      </div>
                      <div className="fc-mono text-[11px] text-[var(--fc-text-secondary)] truncate">
                        {r.uri}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SKILLS TAB */}
        {tab === "skills" && (
          <div className="space-y-2">
            {skills.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)] space-y-1">
                <div>No skills found in workspace or `~/.claude/skills` / `~/.config/opencode/skills`.</div>
                <div className="text-[12px]">
                  Add any `SKILL.md` folder to discover and activate skills here.
                </div>
              </div>
            ) : (
              skills.map((sk) => {
                const openSk = expandedSkillId === sk.id;
                return (
                  <div
                    key={sk.id}
                    className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => setExpandedSkillId(openSk ? null : sk.id)}
                        className="fc-focus-ring flex-1 min-w-0 flex items-center gap-2 text-left"
                      >
                        <ChevronRight
                          className={`w-4 h-4 text-[var(--fc-text-muted)] shrink-0 transition-transform ${
                            openSk ? "rotate-90" : ""
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[var(--fc-text-primary)] truncate">
                            {sk.name}
                          </div>
                          {sk.description && (
                            <div className="text-[12px] text-[var(--fc-text-secondary)] truncate">
                              {sk.description}
                            </div>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onRunSkill(sk);
                          onClose();
                        }}
                        className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold shrink-0"
                      >
                        Activate
                      </button>
                    </div>
                    {openSk && (
                      <div className="border-t border-[var(--fc-border-subtle)] px-3.5 py-2.5 bg-[var(--fc-bg-canvas)]">
                        <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] mb-1.5 truncate">
                          {sk.path}
                        </div>
                        <pre className="fc-selectable fc-mono text-[12px] max-h-48 overflow-auto whitespace-pre-wrap break-words text-[var(--fc-text-secondary)]">
                          {sk.content || "(Body loads dynamically when invoked)"}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* PLUGINS TAB */}
        {tab === "plugins" && (
          <div className="space-y-4">
            <form onSubmit={handleAddPlugin} className="flex gap-2">
              <input
                type="text"
                value={pluginSpec}
                onChange={(e) => setPluginSpec(e.target.value)}
                placeholder="npm package or plugin path (e.g. opencode-my-plugin)"
                className="fc-focus-ring flex-1 min-h-[42px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
              />
              <button
                type="submit"
                disabled={busy || !pluginSpec.trim()}
                className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                Install
              </button>
            </form>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--fc-text-secondary)]">
                Loaded server & tool plugins
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onCheckPluginUpdates();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="fc-focus-ring px-2.5 py-1 rounded bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
                >
                  Check updates
                </button>
                {outdatedPlugins.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const targets = outdatedPlugins
                        .map((p) => (p.source.type === "package" ? p.source.target : ""))
                        .filter(Boolean);
                      setBusy(true);
                      try {
                        await onUpdatePlugins(targets);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Update ({outdatedPlugins.length})
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2 max-h-64 fc-scroll pr-0.5">
              {plugins.length === 0 ? (
                <div className="py-6 text-center text-[13px] text-[var(--fc-text-muted)]">
                  No plugins reported yet.
                </div>
              ) : (
                plugins.map((pl, idx) => {
                  const title =
                    pl.id ||
                    (pl.source.type === "package"
                      ? pl.source.target
                      : pl.source.type === "local"
                        ? pl.source.path
                        : pl.source.type);
                  return (
                    <div
                      key={`${title}-${idx}`}
                      className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Cpu className="w-3.5 h-3.5 text-[var(--fc-text-secondary)] shrink-0" />
                          <span className="fc-mono text-[13px] font-medium text-[var(--fc-text-primary)] truncate">
                            {title}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--fc-text-muted)] mt-0.5 truncate">
                          {pl.source.type}
                          {pl.source.type === "package" && pl.source.version
                            ? ` · v${pl.source.version}`
                            : ""}
                          {pl.source.type === "package" && pl.source.outdated ? " · update available" : ""}
                        </div>
                        {pl.state.status === "failed" && (
                          <div className="text-[11px] text-[var(--fc-danger)] truncate mt-0.5">
                            {pl.state.error}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] font-medium shrink-0 ${
                          pl.state.status === "active"
                            ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                            : "bg-[var(--fc-danger-soft)] text-[var(--fc-danger)]"
                        }`}
                      >
                        {pl.state.status}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* AGENTS & SUBAGENTS TAB */}
        {tab === "agents" && (
          <div className="space-y-2">
            {agents.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
                No agents discovered yet.
              </div>
            ) : (
              agents
                .filter((a) => !a.hidden)
                .map((ag) => {
                  const isActive = ag.id === activeAgentId;
                  const canBePrimary = ag.mode === "primary" || ag.mode === "all";
                  return (
                    <div
                      key={ag.id}
                      className={`rounded-[var(--fc-radius-md)] border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                        isActive
                          ? "bg-[var(--fc-accent-soft)]/50 border-[var(--fc-accent)]/45"
                          : "bg-[var(--fc-bg-tool)] border-[var(--fc-border)]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-semibold text-[var(--fc-text-primary)] truncate">
                            {ag.name || ag.id}
                          </span>
                          <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[10.5px] text-[var(--fc-text-secondary)]">
                            {ag.mode}
                          </span>
                        </div>
                        {ag.description && (
                          <div className="text-[12px] text-[var(--fc-text-secondary)] mt-0.5">
                            {ag.description}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onMentionAgent(ag.name || ag.id);
                            onClose();
                          }}
                          className="fc-tap-target fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
                        >
                          @{ag.id}
                        </button>
                        {canBePrimary && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onSelectAgent(ag.id);
                              onClose();
                            }}
                            className={`fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] font-semibold ${
                              isActive
                                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border border-[var(--fc-accent)]/40"
                                : "bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                            }`}
                          >
                            {isActive ? "Active" : "Use"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
