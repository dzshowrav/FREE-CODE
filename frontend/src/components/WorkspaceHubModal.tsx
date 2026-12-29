import React, { useEffect, useState } from "react";
import {
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileJson,
  KeyRound,
  LogIn,
  Pencil,
  Plug,
  Plus,
  Power,
  RefreshCw,
  Server,
  Store,
  Trash2,
  Wrench,
} from "lucide-react";
import type {
  AgentInfo,
  McpResourceCatalog,
  McpServerConfigInput,
  McpServerInfo,
  PluginInfo,
  SkillInfo,
} from "../types/opencode";
import { CustomSwitch } from "./ui/CustomSwitch";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";
import { SegmentedControl } from "./ui/SegmentedControl";
import { opencodeClient } from "../api/opencodeClient";
const MarketplaceView = React.lazy(() =>
  import("./MarketplaceView").then((m) => ({ default: m.MarketplaceView })),
);
import { McpSecretsModal } from "./McpSecretsModal";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { diagnoseMcpUiError } from "../utils/mcpDiagnostics";

export type HubTab = "tools" | "mcp" | "skills" | "plugins" | "agents" | "marketplace";

export interface RegisteredToolInfo {
  name: string;
  description?: string;
  parameters?: unknown;
}

interface WorkspaceHubModalProps {
  open: boolean;
  initialTab: HubTab;
  onClose: () => void;
  tools?: RegisteredToolInfo[];
  mcpServers: McpServerInfo[];
  mcpResources: McpResourceCatalog;
  skills: SkillInfo[];
  plugins: PluginInfo[];
  agents: AgentInfo[];
  activeAgentId: string;
  onRefresh: () => void;
  onSyncMcpJson?: () => Promise<number>;
  onAddMcp: (name: string, config: McpServerConfigInput) => Promise<void>;
  onToggleMcp: (name: string, connect: boolean) => Promise<void>;
  onRemoveMcp: (name: string) => Promise<void>;
  onRunSkill: (skill: SkillInfo) => Promise<void>;
  onCheckPluginUpdates: () => Promise<void>;
  onUpdatePlugins: (targets: string[]) => Promise<void>;
  onAddPluginPackage: (pkg: string) => Promise<void>;
  onSelectAgent: (agentId: string) => Promise<void>;
  onMentionAgent: (agentName: string) => void;
  onAgentsChanged?: () => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const WorkspaceHubModal: React.FC<WorkspaceHubModalProps> = ({
  open,
  initialTab,
  onClose,
  tools = [],
  mcpServers,
  mcpResources,
  skills,
  plugins,
  agents,
  activeAgentId,
  onRefresh,
  onSyncMcpJson,
  onAddMcp,
  onToggleMcp,
  onRemoveMcp,
  onRunSkill,
  onCheckPluginUpdates,
  onUpdatePlugins,
  onAddPluginPackage,
  onSelectAgent,
  onMentionAgent,
  onAgentsChanged,
  onToast,
}) => {
  const [tab, setTab] = useState<HubTab>(initialTab);
  const [deferredStatus, setDeferredStatus] = useState<{
    deferredServers: Array<{
      name: string;
      type: "remote" | "local";
      toolCount: number;
      estTotalTokens: number;
      updatedAt: number;
    }>;
    eagerServers: string[];
    indexedToolCount: number;
    loadedTools: Array<{ server: string; tool: string; summary: string; estTokens: number }>;
    savedTokensEst: number;
  } | null>(null);
  const [deferredSearchResults, setDeferredSearchResults] = useState<
    Array<{ server: string; tool: string; summary: string; estTokens: number }>
  >([]);
  const [deferredBusy, setDeferredBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    const loadDeferred = () => {
      void opencodeClient
        .getToolSearchStatus()
        .then((res) => {
          if (active && res) setDeferredStatus(res);
        })
        .catch(() => {});
    };
    loadDeferred();
    const onTsUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<typeof deferredStatus>).detail;
      if (detail && typeof detail === "object" && "savedTokensEst" in detail) {
        setDeferredStatus(detail);
      } else {
        loadDeferred();
      }
    };
    window.addEventListener("freecode.tool_search.updated", onTsUpdate);
    return () => {
      active = false;
      window.removeEventListener("freecode.tool_search.updated", onTsUpdate);
    };
  }, [open]);

  const handleSetDeferred = async (name: string, deferred: boolean) => {
    setDeferredBusy(true);
    try {
      const res = await opencodeClient.setMcpServerDeferred(name, deferred);
      const warning = typeof res?.warning === "string" ? res.warning : undefined;
      onToast?.(
        warning
          ? `${name}: ${warning}`
          : deferred
            ? `Deferred ${name} (loaded on demand via tool_search)`
            : `Restored ${name} to active eager tools`,
        warning ? "caution" : "success",
      );
      const next = await opencodeClient.getToolSearchStatus().catch(() => null);
      if (next) setDeferredStatus(next);
      onRefresh();
    } catch (err) {
      onToast?.((err as Error).message || "Failed to update deferred mode", "danger");
    } finally {
      setDeferredBusy(false);
    }
  };

  const handleRefreshDeferred = async (name?: string) => {
    setDeferredBusy(true);
    try {
      await opencodeClient.refreshDeferredToolIndex(name);
      const next = await opencodeClient.getToolSearchStatus().catch(() => null);
      if (next) setDeferredStatus(next);
      onToast?.("Re-indexed deferred MCP tools", "success");
    } catch (err) {
      onToast?.((err as Error).message || "Re-index failed", "danger");
    } finally {
      setDeferredBusy(false);
    }
  };

  const handleQueryDeferred = async (q: string) => {
    try {
      const hits = await opencodeClient.queryDeferredTools(q);
      setDeferredSearchResults(hits);
    } catch {
      setDeferredSearchResults([]);
    }
  };

  const handleUnloadDeferred = async () => {
    setDeferredBusy(true);
    try {
      await opencodeClient.unloadDeferredTools();
      const next = await opencodeClient.getToolSearchStatus().catch(() => null);
      if (next) setDeferredStatus(next);
      onToast?.("Unloaded cached deferred tool schemas", "info");
    } catch (err) {
      onToast?.((err as Error).message || "Unload failed", "danger");
    } finally {
      setDeferredBusy(false);
    }
  };

  const [agentFormOpen, setAgentFormOpen] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [agentIdInput, setAgentIdInput] = useState("");
  const [agentNameInput, setAgentNameInput] = useState("");
  const [agentDescInput, setAgentDescInput] = useState("");
  const [agentModeInput, setAgentModeInput] = useState<"primary" | "subagent" | "all">("primary");
  const [agentModelInput, setAgentModelInput] = useState("");
  const [agentPromptInput, setAgentPromptInput] = useState("");
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [repairingMcp, setRepairingMcp] = useState<string | null>(null);
  const [secretsModalServer, setSecretsModalServer] = useState<string | null>(null);
  const [secretCounts, setSecretCounts] = useState<Record<string, { envCount: number; headerCount: number; total: number }>>({});
  const [authOpen, setAuthOpen] = useState(false);
  const [mcpBearerToken, setMcpBearerToken] = useState("");
  const [mcpEnvRows, setMcpEnvRows] = useState<Array<{ key: string; value: string }>>([]);
  const [revealAddSecret, setRevealAddSecret] = useState(false);
  const [oauthBusyServer, setOauthBusyServer] = useState<string | null>(null);

  const refreshSecretCounts = async () => {
    const map = await opencodeClient.listMcpSecretsSummary().catch(() => ({}));
    setSecretCounts(map);
  };

  useEffect(() => {
    if (!open || tab !== "mcp") return;
    void refreshSecretCounts();
  }, [open, tab, mcpServers.length]);

  const handleStartOAuth = async (name: string) => {
    setOauthBusyServer(name);
    try {
      const res = await opencodeClient.startMcpOAuth(name);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
        onToast?.(`Complete sign-in for ${name} in your browser`, "info");
      } else {
        onToast?.(`OAuth status for ${name}: ${res.status}`, res.ok ? "info" : "caution");
      }
      onRefresh();
    } catch (err) {
      onToast?.((err as Error).message || `Could not start OAuth for ${name}`, "danger");
    } finally {
      setOauthBusyServer(null);
    }
  };

  const handleRepairMcp = async (name?: string) => {
    setRepairingMcp(name || "__all__");
    setMcpError(null);
    try {
      const res = await opencodeClient.repairMcpServers(name);
      if (res.failed.length > 0) {
        onToast?.(
          `Repaired ${res.repaired.length}; failed: ${res.failed.map((f) => f.name).join(", ")}`,
          "caution",
        );
      } else if (res.repaired.length > 0) {
        onToast?.(
          `Switched ${res.repaired.map((r) => r.name).join(", ")} to direct Node launch`,
          "success",
        );
      } else {
        onToast?.("No broken npx MCP servers needed repair", "info");
      }
      onRefresh();
    } catch (err) {
      const msg = (err as Error).message || "MCP repair failed";
      setMcpError(msg);
      onToast?.(msg, "danger");
    } finally {
      setRepairingMcp(null);
    }
  };

  const repairableMcpCount = mcpServers.filter((s) => {
    const err = "error" in s.status ? s.status.error : "";
    return diagnoseMcpUiError(err).isEnvShebangError;
  }).length;
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 900 : true,
  );

  // Add MCP form
  const [mcpName, setMcpName] = useState("");
  const [mcpMode, setMcpMode] = useState<"local" | "remote">("local");
  const [mcpTarget, setMcpTarget] = useState("");

  // Skill preview
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);
  const [toolFilter, setToolFilter] = useState("");
  const [expandedToolName, setExpandedToolName] = useState<string | null>(null);

  // Add Plugin form
  const [pluginSpec, setPluginSpec] = useState("");

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleAddMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = mcpName.trim().replace(/[^a-zA-Z0-9_-]/g, "-");
    const target = mcpTarget.trim();
    if (!cleanName || !target) return;
    setMcpError(null);
    setBusy(true);
    try {
      const envEntries = mcpEnvRows
        .map((r) => [r.key.trim(), r.value.trim()] as const)
        .filter(([k, v]) => k && v);
      const envMap = envEntries.length > 0 ? Object.fromEntries(envEntries) : undefined;
      const bearer = mcpBearerToken.trim();
      const headersMap =
        mcpMode === "remote" && bearer
          ? { Authorization: bearer.toLowerCase().startsWith("bearer ") ? bearer : `Bearer ${bearer}` }
          : undefined;
      const hasSecrets = Boolean(envMap || headersMap);

      const cfg: McpServerConfigInput =
        mcpMode === "local"
          ? { type: "local", command: target.split(/\s+/).filter(Boolean) }
          : { type: "remote", url: target };

      if (hasSecrets) {
        await opencodeClient.addMcpServer(cleanName, cfg, {
          ...(envMap ? { env: envMap } : {}),
          ...(headersMap ? { headers: headersMap } : {}),
        });
        onRefresh();
        onToast?.(`Added ${cleanName} with private 0600 credentials`, "success");
      } else {
        await onAddMcp(cleanName, cfg);
      }
      setMcpName("");
      setMcpTarget("");
      setMcpBearerToken("");
      setMcpEnvRows([]);
      setRevealAddSecret(false);
      setAuthOpen(false);
    } catch (err) {
      setMcpError((err as Error).message || "Failed to add MCP server");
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

  const headerActions = (
    <>
      {tab === "mcp" && onSyncMcpJson && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onSyncMcpJson();
            } finally {
              setBusy(false);
            }
          }}
          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[11.5px] font-medium text-[var(--fc-accent)]"
        >
          <FileJson className="w-3.5 h-3.5 shrink-0" />
          <span className="whitespace-nowrap">Scan mcp.json</span>
        </button>
      )}
      <button
        type="button"
        aria-label="Refresh capabilities"
        disabled={busy}
        onClick={onRefresh}
        className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] shrink-0"
      >
        <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} />
      </button>
    </>
  );

  const body = (
    <div className="space-y-4">
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] p-1 border border-[var(--fc-border)]">
        {[
          { value: "tools" as const, label: "Tools", count: tools.length, Icon: Wrench },
          { value: "mcp" as const, label: "MCP", count: mcpServers.length, Icon: Server },
          { value: "skills" as const, label: "Skills", count: skills.length, Icon: BookOpen },
          { value: "plugins" as const, label: "Plugins", count: plugins.length, Icon: Plug },
          { value: "agents" as const, label: "Agents", count: agents.length, Icon: Bot },
          { value: "marketplace" as const, label: "Library", count: undefined, Icon: Store },
        ].map(({ value, label, count, Icon }) => {
          const active = tab === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`fc-tap-target fc-focus-ring flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 rounded-[var(--fc-radius-sm)] text-[11px] font-medium transition-colors ${
                active
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border border-[var(--fc-accent)]/35"
                  : "text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] border border-transparent"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-full">
                {label}
              </span>
              {typeof count === "number" ? (
                <span className="text-[10px] opacity-75 fc-mono">{count}</span>
              ) : (
                <span className="text-[10px] opacity-75 fc-mono">live</span>
              )}
            </button>
          );
        })}
      </div>

      {/* TOOLS TAB — full live FREE-CODE tool registry */}
      {tab === "tools" && (
        <div className="space-y-3">
          <input
            type="text"
            value={toolFilter}
            onChange={(e) => {
              setToolFilter(e.target.value);
              if (deferredStatus && deferredStatus.indexedToolCount > 0) {
                void handleQueryDeferred(e.target.value);
              }
            }}
            placeholder="Filter registered & deferred tools..."
            aria-label="Filter registered tools"
            className="fc-focus-ring w-full min-h-[42px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
          />
          {deferredStatus && (deferredStatus.indexedToolCount > 0 || deferredStatus.loadedTools.length > 0) && (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-semibold text-[var(--fc-accent)]">
                  tool_search Index · {deferredStatus.indexedToolCount} deferred · ~{deferredStatus.savedTokensEst.toLocaleString()} tok saved/turn
                </span>
                {deferredStatus.loadedTools.length > 0 && (
                  <button
                    type="button"
                    disabled={deferredBusy}
                    onClick={() => void handleUnloadDeferred()}
                    className="fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11px] font-semibold text-[var(--fc-text-primary)]"
                  >
                    Unload ({deferredStatus.loadedTools.length})
                  </button>
                )}
              </div>
              {deferredSearchResults.length > 0 && (
                <div className="space-y-1 max-h-40 overflow-y-auto fc-scroll">
                  {deferredSearchResults.map((hit) => (
                    <div
                      key={`${hit.server}:${hit.tool}`}
                      className="px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] text-[11.5px] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="fc-mono font-semibold text-[var(--fc-text-primary)]">
                          {hit.server}:{hit.tool}
                        </span>
                        {hit.summary && (
                          <div className="text-[11px] text-[var(--fc-text-secondary)] truncate">
                            {hit.summary}
                          </div>
                        )}
                      </div>
                      <span className="fc-mono text-[10px] text-[var(--fc-text-muted)] shrink-0">
                        ~{hit.estTokens}t
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {tools.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center space-y-1.5">
              <div className="text-[13.5px] font-medium text-[var(--fc-text-primary)]">
                No tool snapshot yet for this session
              </div>
              <div className="text-[12px] text-[var(--fc-text-secondary)]">
                Send one message or tap Refresh so FREE-CODE reports every active built-in, plugin, and MCP tool.
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {tools
                .filter((t) => {
                  const q = toolFilter.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    t.name.toLowerCase().includes(q) ||
                    (t.description ?? "").toLowerCase().includes(q)
                  );
                })
                .map((tool) => {
                  const isOpen = expandedToolName === tool.name;
                  const sourceLabel = tool.name.includes(":") || tool.name.startsWith("mcp_")
                    ? "MCP"
                    : ["read", "write", "edit", "patch", "shell", "glob", "grep", "webfetch", "websearch", "question", "skill", "subagent", "todowrite", "artifact"].includes(tool.name.toLowerCase())
                      ? "Built-in"
                      : "Plugin / Tool";
                  return (
                    <div
                      key={tool.name}
                      className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] overflow-hidden"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedToolName(isOpen ? null : tool.name)}
                        className="fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-[var(--fc-bg-hover)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="fc-mono text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                              {tool.name}
                            </span>
                            <span className="shrink-0 px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[10px] font-medium text-[var(--fc-accent)]">
                              {sourceLabel}
                            </span>
                          </div>
                          {tool.description && (
                            <div className="text-[12px] text-[var(--fc-text-secondary)] line-clamp-2 mt-0.5">
                              {tool.description}
                            </div>
                          )}
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 text-[var(--fc-text-muted)] shrink-0 transition-transform ${
                            isOpen ? "rotate-90" : ""
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="border-t border-[var(--fc-border-subtle)] bg-[var(--fc-bg-tool)] px-3.5 py-2.5 space-y-2">
                          {tool.description && (
                            <div className="fc-selectable text-[12px] text-[var(--fc-text-primary)] whitespace-pre-wrap leading-relaxed">
                              {tool.description}
                            </div>
                          )}
                          {tool.parameters !== undefined && (
                            <pre className="fc-selectable fc-mono fc-scroll-x text-[11px] p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words max-h-56 overflow-y-auto">
                              {JSON.stringify(tool.parameters, null, 2)}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* MCP TAB */}
      {tab === "mcp" && (
        <div className="space-y-4">
          <form
            noValidate
            onSubmit={handleAddMcp}
            className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                Add & Persist MCP Server
              </div>
              <span className="text-[11px] text-[var(--fc-text-muted)]">Saved to config</span>
            </div>
            <SegmentedControl
              ariaLabel="MCP transport"
              value={mcpMode}
              onChange={(v) => setMcpMode(v as typeof mcpMode)}
              options={[
                { value: "local", label: "Local stdio (npx / node)" },
                { value: "remote", label: "Remote URL (HTTP / SSE)" },
              ]}
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={mcpName}
                onChange={(e) => setMcpName(e.target.value)}
                placeholder="Name (e.g. sequential-thinking)"
                className="fc-focus-ring sm:w-44 min-h-[44px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
              />
              <input
                type="text"
                value={mcpTarget}
                onChange={(e) => setMcpTarget(e.target.value)}
                placeholder={
                  mcpMode === "local"
                    ? "npx -y @modelcontextprotocol/server-sequential-thinking"
                    : "Endpoint URL (https://...)"
                }
                className="fc-focus-ring flex-1 min-h-[44px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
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
            {mcpMode === "local" && (
              <div className="text-[11px] text-[var(--fc-text-muted)]">
                Tip: <code className="fc-mono">npx -y ...</code> auto-converts to direct <code className="fc-mono">node</code> launch on Android.
              </div>
            )}
            <div className="space-y-2">
              <button
                type="button"
                aria-expanded={authOpen}
                onClick={() => setAuthOpen((v) => !v)}
                className="fc-focus-ring inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--fc-accent)]"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Auth / API Key / Env Vars (optional)
                {authOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {authOpen && (
                <div className="space-y-2 p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)]">
                  {mcpMode === "remote" && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type={revealAddSecret ? "text" : "password"}
                        autoComplete="off"
                        value={mcpBearerToken}
                        onChange={(e) => setMcpBearerToken(e.target.value)}
                        placeholder="Bearer token / API key (auto-sets Authorization)"
                        aria-label="MCP Bearer token"
                        className="fc-focus-ring flex-1 min-h-[38px] px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                      />
                      <button
                        type="button"
                        aria-label={revealAddSecret ? "Hide token" : "Show token"}
                        onClick={() => setRevealAddSecret((v) => !v)}
                        className="fc-tap-target fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)]"
                      >
                        {revealAddSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {mcpEnvRows.map((row, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={row.key}
                          onChange={(e) =>
                            setMcpEnvRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)),
                            )
                          }
                          placeholder="ENV_KEY"
                          className="fc-focus-ring w-32 min-h-[36px] px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11.5px] fc-mono text-[var(--fc-text-primary)]"
                        />
                        <input
                          type={revealAddSecret ? "text" : "password"}
                          autoComplete="off"
                          value={row.value}
                          onChange={(e) =>
                            setMcpEnvRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)),
                            )
                          }
                          placeholder="Secret value"
                          className="fc-focus-ring flex-1 min-h-[36px] px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11.5px] fc-mono text-[var(--fc-text-primary)]"
                        />
                        <button
                          type="button"
                          aria-label="Remove env row"
                          onClick={() => setMcpEnvRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="fc-focus-ring p-1.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setMcpEnvRows((prev) => [...prev, { key: "", value: "" }])}
                      className="fc-focus-ring inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)]"
                    >
                      <Plus className="w-3 h-3" />
                      Add Env Var
                    </button>
                  </div>
                </div>
              )}
            </div>
            {mcpError && (
              <div className="text-[12px] text-[var(--fc-danger)] bg-[var(--fc-danger-soft)] px-3 py-2 rounded-[var(--fc-radius-sm)]">
                {mcpError}
              </div>
            )}
          </form>

          {repairableMcpCount >= 2 && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/35">
              <span className="text-[12px] text-[var(--fc-text-primary)]">
                {repairableMcpCount} MCP servers hit Android <code className="fc-mono">/usr/bin/env</code> exit 127.
              </span>
              <button
                type="button"
                disabled={repairingMcp !== null}
                onClick={() => void handleRepairMcp()}
                className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-50 shrink-0"
              >
                <Wrench className={`w-3.5 h-3.5 ${repairingMcp === "__all__" ? "animate-spin" : ""}`} />
                Repair All
              </button>
            </div>
          )}

          <div className="space-y-2">
            {mcpServers.length === 0 ? (
              <div className="py-6 text-center text-[13px] text-[var(--fc-text-muted)] space-y-1.5">
                <div>No MCP servers registered yet.</div>
                <div className="text-[12px]">
                  Add a server above, or tap <span className="text-[var(--fc-accent)] font-medium">Scan mcp.json</span> if an AI wrote <code className="fc-mono">mcp.json</code> in your workspace.
                </div>
              </div>
            ) : (
              mcpServers.map((s) => {
                const connected = s.status.status === "connected";
                const needsAuth = s.status.status === "needs_auth";
                const failed = s.status.status === "failed";
                const rawErr = "error" in s.status ? s.status.error : "";
                const diag = diagnoseMcpUiError(rawErr, s.status.status);
                const hasSavedSecrets = (secretCounts[s.name]?.total ?? 0) > 0;
                const showKeysBtn = (diag.isAuthError && !diag.isNeedsAuth) || hasSavedSecrets;
                return (
                  <div
                    key={s.name}
                    className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] px-3.5 py-3 space-y-2.5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[var(--fc-text-primary)] break-words min-w-0 flex-1 leading-snug">
                          {s.title || s.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] font-medium shrink-0 ${
                            connected
                              ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                              : needsAuth
                                ? "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border border-[var(--fc-caution)]/35"
                                : failed
                                  ? "bg-[var(--fc-danger-soft)] text-[var(--fc-danger)]"
                                  : "bg-[var(--fc-bg-tool)] text-[var(--fc-text-muted)] border border-[var(--fc-border)]"
                          }`}
                        >
                          {s.status.status}
                        </span>
                      </div>
                      {rawErr && (
                        <div className="text-[11.5px] text-[var(--fc-danger)] break-words">
                          {diag.cleanedError}
                        </div>
                      )}
                      {diag.hint && (
                        <div className="text-[11px] text-[var(--fc-caution)] break-words">
                          {diag.hint}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-[var(--fc-border-subtle)]">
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
                        title={connected ? "Disconnect" : "Connect"}
                        className={`fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border transition-colors ${
                          connected
                            ? "border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                            : "border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-primary)]"
                        }`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      {showKeysBtn && (
                        <button
                          type="button"
                          onClick={() => setSecretsModalServer(s.name)}
                          aria-label={`Keys for ${s.name}`}
                          title="API keys & headers"
                          className={`fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border transition-colors ${
                            diag.isAuthError && !diag.isNeedsAuth
                              ? "border-[var(--fc-caution)] bg-[var(--fc-caution-soft)] text-[var(--fc-caution)]"
                              : "border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
                          }`}
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                      )}
                      {diag.isNeedsAuth && (
                        <button
                          type="button"
                          disabled={oauthBusyServer === s.name}
                          onClick={() => void handleStartOAuth(s.name)}
                          aria-label={`Authenticate ${s.name}`}
                          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-50"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Authenticate</span>
                        </button>
                      )}
                      {diag.isEnvShebangError && (
                        <button
                          type="button"
                          disabled={repairingMcp !== null}
                          onClick={() => void handleRepairMcp(s.name)}
                          aria-label={`Repair ${s.name}`}
                          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-50"
                        >
                          <Wrench className={`w-3.5 h-3.5 ${repairingMcp === s.name ? "animate-spin" : ""}`} />
                          <span>Repair</span>
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${s.name}`}
                        title="Remove server"
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await onRemoveMcp(s.name);
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)] ml-auto"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Phase 2 (next7.md): Deferred MCP Servers (On-demand via tool_search) */}
          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                  Deferred MCP Servers (tool_search)
                </div>
                <div className="text-[11px] text-[var(--fc-text-muted)]">
                  Load large MCP schemas only when needed (~80–90% fewer tokens per turn)
                </div>
              </div>
              {deferredStatus && deferredStatus.deferredServers.length > 0 && (
                <button
                  type="button"
                  disabled={deferredBusy}
                  onClick={() => void handleRefreshDeferred()}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[11px] font-semibold text-[var(--fc-text-primary)]"
                >
                  <RefreshCw className={`w-3 h-3 ${deferredBusy ? "animate-spin" : ""}`} />
                  Re-index
                </button>
              )}
            </div>

            {mcpServers
              .filter((s) => s.name !== "freecode-core")
              .map((s) => (
                <div
                  key={`defer-${s.name}`}
                  className="pt-2 border-t border-[var(--fc-border-subtle)]"
                >
                  <CustomSwitch
                    label={`Defer ${s.title || s.name}`}
                    description="Move to tool_search index to avoid sending all schemas every turn"
                    checked={false}
                    onChange={(v) => {
                      if (v) void handleSetDeferred(s.name, true);
                    }}
                  />
                </div>
              ))}

            {deferredStatus && deferredStatus.deferredServers.length > 0 ? (
              <div className="space-y-2 pt-1">
                {deferredStatus.deferredServers.map((ds) => (
                  <div
                    key={ds.name}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30"
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                        {ds.name}
                      </div>
                      <div className="fc-mono text-[10.5px] text-[var(--fc-accent)]">
                        {ds.toolCount} tools · ~{ds.estTotalTokens.toLocaleString()} tok saved
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deferredBusy}
                      onClick={() => void handleSetDeferred(ds.name, false)}
                      className="fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11px] font-semibold text-[var(--fc-text-primary)] shrink-0"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11.5px] text-[var(--fc-text-muted)]">
                No deferred MCP servers yet. Toggle any server above to save tokens.
              </div>
            )}
          </div>

          {(mcpResources?.resources?.length ?? 0) > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-[var(--fc-border-subtle)]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                MCP Resources ({mcpResources.resources.length})
              </div>
              <div className="space-y-1">
                {mcpResources.resources.map((r) => (
                  <div
                    key={`${r.server}-${r.uri}`}
                    className="px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] text-[12px]"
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
              <div>No skills found in workspace or ~/.config skills directory.</div>
              <div className="text-[12px]">
                Add any SKILL.md folder to discover and activate skills here.
              </div>
            </div>
          ) : (
            skills.map((sk) => {
              const openSk = expandedSkillId === sk.id;
              return (
                <div
                  key={sk.id}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] overflow-hidden"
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
                    <div className="border-t border-[var(--fc-border-subtle)] px-3.5 py-2.5 bg-[var(--fc-bg-tool)]">
                      <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] mb-1.5 truncate">
                        {sk.path}
                      </div>
                      <pre className="fc-selectable fc-mono text-[12px] max-h-56 overflow-auto whitespace-pre-wrap break-words text-[var(--fc-text-secondary)]">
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
          <form noValidate onSubmit={handleAddPlugin} className="flex gap-2">
            <input
              type="text"
              value={pluginSpec}
              onChange={(e) => setPluginSpec(e.target.value)}
              placeholder="npm package or plugin path..."
              className="fc-focus-ring flex-1 min-h-[44px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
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
                className="fc-focus-ring px-2.5 py-1 rounded bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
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

          <div className="space-y-2">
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
                    className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] px-3.5 py-2.5 flex items-center justify-between gap-2"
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
                        {pl.source.type === "package" && pl.source.outdated
                          ? " · update available"
                          : ""}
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
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--fc-text-secondary)]">
              Create, edit, or delete custom agents synced with backend config.
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingAgentId(null);
                setAgentIdInput("");
                setAgentNameInput("");
                setAgentDescInput("");
                setAgentModeInput("primary");
                setAgentModelInput("");
                setAgentPromptInput("");
                setAgentError(null);
                setAgentFormOpen((v) => !v);
              }}
              className="fc-tap-target fc-focus-ring shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{agentFormOpen && !editingAgentId ? "Close" : "New agent"}</span>
            </button>
          </div>

          {agentFormOpen && (
            <form
              noValidate
              onSubmit={async (e) => {
                e.preventDefault();
                setAgentError(null);
                const rawId = (editingAgentId || agentIdInput)
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9_-]/g, "-");
                if (!rawId) {
                  setAgentError("Enter a valid agent ID (e.g. reviewer, architect).");
                  return;
                }
                setAgentBusy(true);
                try {
                  if (editingAgentId) {
                    await opencodeClient.updateAgent(editingAgentId, {
                      name: agentNameInput.trim() || undefined,
                      description: agentDescInput.trim(),
                      mode: agentModeInput,
                      model: agentModelInput.trim(),
                      prompt: agentPromptInput,
                    });
                  } else {
                    await opencodeClient.createAgent({
                      id: rawId,
                      name: agentNameInput.trim() || undefined,
                      description: agentDescInput.trim(),
                      mode: agentModeInput,
                      model: agentModelInput.trim() || undefined,
                      prompt: agentPromptInput.trim() || undefined,
                    });
                  }
                  setAgentFormOpen(false);
                  setEditingAgentId(null);
                  onAgentsChanged?.();
                  onRefresh();
                } catch (err) {
                  setAgentError((err as Error).message || "Failed to save agent");
                } finally {
                  setAgentBusy(false);
                }
              }}
              className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2.5"
            >
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                {editingAgentId ? `Edit agent: ${editingAgentId}` : "Create custom agent"}
              </div>
              {!editingAgentId && (
                <input
                  type="text"
                  value={agentIdInput}
                  onChange={(e) => setAgentIdInput(e.target.value)}
                  placeholder="Agent ID (e.g. code-reviewer)"
                  aria-label="Agent ID"
                  className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
                />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={agentNameInput}
                  onChange={(e) => setAgentNameInput(e.target.value)}
                  placeholder="Display name (optional)"
                  aria-label="Agent name"
                  className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
                />
                <input
                  type="text"
                  value={agentModelInput}
                  onChange={(e) => setAgentModelInput(e.target.value)}
                  placeholder="provider/model (optional)"
                  aria-label="Agent model"
                  className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
                />
              </div>
              <input
                type="text"
                value={agentDescInput}
                onChange={(e) => setAgentDescInput(e.target.value)}
                placeholder="Short description..."
                aria-label="Agent description"
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
              />
              <SegmentedControl
                value={agentModeInput}
                onChange={(v) => setAgentModeInput(v as "primary" | "subagent" | "all")}
                ariaLabel="Agent mode"
                options={[
                  { value: "primary", label: "Primary" },
                  { value: "subagent", label: "Subagent" },
                  { value: "all", label: "All" },
                ]}
              />
              <textarea
                rows={3}
                value={agentPromptInput}
                onChange={(e) => setAgentPromptInput(e.target.value)}
                placeholder="System prompt / instructions for this agent..."
                aria-label="Agent system prompt"
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
              />
              {agentError && (
                <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] text-[12px] text-[var(--fc-danger)]">
                  {agentError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAgentFormOpen(false);
                    setEditingAgentId(null);
                  }}
                  className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[12px] text-[var(--fc-text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={agentBusy}
                  className="fc-focus-ring px-3.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-50"
                >
                  {agentBusy ? "Saving..." : editingAgentId ? "Update agent" : "Create agent"}
                </button>
              </div>
            </form>
          )}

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
                const isBuiltin = ["build", "plan", "general", "explore"].includes(ag.id);
                return (
                  <div
                    key={ag.id}
                    className={`rounded-[var(--fc-radius-md)] border px-3.5 py-3 flex flex-col gap-2 ${
                      isActive
                        ? "bg-[var(--fc-accent-soft)]/50 border-[var(--fc-accent)]/45"
                        : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold text-[var(--fc-text-primary)] truncate">
                          {ag.name || ag.id}
                        </span>
                        <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[10.5px] text-[var(--fc-text-secondary)]">
                          {ag.mode}
                        </span>
                      </div>
                      {ag.description && (
                        <div className="text-[12px] text-[var(--fc-text-secondary)] mt-0.5">
                          {ag.description}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        aria-label={`Edit agent ${ag.id}`}
                        onClick={() => {
                          setEditingAgentId(ag.id);
                          setAgentIdInput(ag.id);
                          setAgentNameInput(ag.name || "");
                          setAgentDescInput(ag.description || "");
                          setAgentModeInput(
                            ag.mode === "subagent" || ag.mode === "all" ? ag.mode : "primary",
                          );
                          setAgentModelInput("");
                          setAgentPromptInput("");
                          setAgentError(null);
                          setAgentFormOpen(true);
                        }}
                        className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      {!isBuiltin && (
                        <button
                          type="button"
                          aria-label={`Delete agent ${ag.id}`}
                          onClick={async () => {
                            try {
                              await opencodeClient.deleteAgent(ag.id);
                              onAgentsChanged?.();
                              onRefresh();
                            } catch (err) {
                              setAgentError((err as Error).message || "Could not delete agent");
                            }
                          }}
                          className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-danger)]/35 text-[12px] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onMentionAgent(ag.name || ag.id);
                          onClose();
                        }}
                        className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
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
                          className={`fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] font-semibold ${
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

      {tab === "marketplace" && (
        <ErrorBoundary
          fallbackTitle="Marketplace could not render"
          onBack={() => setTab("mcp")}
          onReset={() => void onRefresh()}
        >
          <React.Suspense
            fallback={
              <div className="py-8 text-center text-[12px] text-[var(--fc-text-muted)]">
                Loading Marketplace...
              </div>
            }
          >
            <MarketplaceView
              mcpServers={Array.isArray(mcpServers) ? mcpServers : []}
              onRefreshHub={onRefresh}
              onToast={onToast ?? (() => {})}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}
      <McpSecretsModal
        open={Boolean(secretsModalServer)}
        serverName={secretsModalServer}
        onClose={() => setSecretsModalServer(null)}
        onSaved={() => {
          void refreshSecretCounts();
          onRefresh();
        }}
        onToast={onToast}
      />
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="FREE-CODE Capabilities Hub"
        subtitle="Tools, MCP servers, Skills, Plugins & Agents"
        headerActions={headerActions}
      >
        {body}
      </FullScreenView>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="FREE-CODE Capabilities Hub"
      subtitle="Tools, MCP servers, Skills, Plugins & Agents"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-end gap-2">{headerActions}</div>
        {body}
      </div>
    </Modal>
  );
};
