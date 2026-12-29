import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Bot,
  Database,
  Plug,
  RefreshCw,
  Server,
  Wrench,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { McpServerInfo, PluginInfo, SkillInfo } from "../types/opencode";
import type { InstallByAiEntry } from "../utils/installByAiPrompt";
import { ErrorBoundary } from "./ui/ErrorBoundary";

const MarketplaceView = React.lazy(() =>
  import("./MarketplaceView").then((m) => ({ default: m.MarketplaceView })),
);
const SkillsLibraryView = React.lazy(() =>
  import("./SkillsLibraryView").then((m) => ({ default: m.SkillsLibraryView })),
);
const PluginsLibraryView = React.lazy(() =>
  import("./PluginsLibraryView").then((m) => ({ default: m.PluginsLibraryView })),
);
const AgentsLibraryView = React.lazy(() =>
  import("./AgentsLibraryView").then((m) => ({ default: m.AgentsLibraryView })),
);
const ToolsLibraryView = React.lazy(() =>
  import("./ToolsLibraryView").then((m) => ({ default: m.ToolsLibraryView })),
);

export type LibrarySubTab = "mcp" | "skills" | "plugins" | "agents" | "tools";

interface LibraryIndexStatusState {
  ecosystems: Record<
    LibrarySubTab,
    {
      ecosystem: LibrarySubTab;
      count: number;
      lastSyncAt: number;
      syncing: boolean;
      lastError?: string;
    }
  >;
  totalCount: number;
  anySyncing: boolean;
  lastSyncAt: number;
}

function formatSyncAge(ts: number): string {
  if (!ts || ts <= 0) return "not synced yet";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

const SUB_LIBRARY_TABS: Array<{
  id: LibrarySubTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "mcp", label: "MCP", Icon: Server },
  { id: "skills", label: "Skills", Icon: BookOpen },
  { id: "plugins", label: "Plugins", Icon: Plug },
  { id: "agents", label: "Agents", Icon: Bot },
  { id: "tools", label: "Tools", Icon: Wrench },
];

export interface LibraryHubViewProps {
  initialSubTab?: LibrarySubTab;
  mcpServers: McpServerInfo[];
  skills: SkillInfo[];
  plugins: PluginInfo[];
  onRunSkill: (skill: SkillInfo) => Promise<void>;
  onCheckPluginUpdates: () => Promise<void>;
  onUpdatePlugins: (targets: string[]) => Promise<void>;
  onAddPluginPackage: (pkg: string) => Promise<void>;
  onCloseHub: () => void;
  onRefreshHub: () => Promise<void> | void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
  onInstallByAi?: (entry: InstallByAiEntry) => void;
}

export const LibraryHubView: React.FC<LibraryHubViewProps> = ({
  initialSubTab = "mcp",
  mcpServers,
  skills,
  plugins,
  onRunSkill,
  onCheckPluginUpdates,
  onUpdatePlugins,
  onAddPluginPackage,
  onCloseHub,
  onRefreshHub,
  onToast,
  onInstallByAi,
}) => {
  const [subTab, setSubTab] = useState<LibrarySubTab>(initialSubTab);
  const [syncing, setSyncing] = useState(false);
  const [indexStatus, setIndexStatus] = useState<LibraryIndexStatusState | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Keep prop referenced for Phase 7 wiring without unused-var lint warnings
  void onInstallByAi;

  const loadIndexStatus = useCallback(async () => {
    try {
      const st = await opencodeClient.getLibraryIndexStatus();
      if (st && typeof st.totalCount === "number") {
        setIndexStatus(st);
      }
    } catch {
      // Keep UI crisp when running against older backend or offline
    }
  }, []);

  useEffect(() => {
    void loadIndexStatus();
  }, [loadIndexStatus]);

  useEffect(() => {
    const onIndexUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ status?: LibraryIndexStatusState }>).detail;
      if (detail?.status && typeof detail.status.totalCount === "number") {
        setIndexStatus(detail.status);
      } else {
        void loadIndexStatus();
      }
    };
    window.addEventListener("freecode:library-index-updated", onIndexUpdated);
    return () => window.removeEventListener("freecode:library-index-updated", onIndexUpdated);
  }, [loadIndexStatus]);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const [statusRes] = await Promise.allSettled([
        opencodeClient.triggerLibrarySync("all"),
        Promise.resolve(onRefreshHub()),
      ]);
      if (statusRes.status === "fulfilled" && statusRes.value) {
        setIndexStatus(statusRes.value);
      }
      onToast("Library synced with active workspace.", "success");
    } catch (err) {
      onToast((err as Error)?.message || "Library sync failed.", "danger");
    } finally {
      setSyncing(false);
    }
  };

  const activeError = indexStatus?.ecosystems?.[subTab]?.lastError;
  const isBusy = syncing || Boolean(indexStatus?.anySyncing);

  return (
    <div className="space-y-3.5" data-testid="library-hub-view">
      {/* Live Persistent Index Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border-subtle)] bg-[var(--fc-bg-surface)] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0 text-[11.5px] text-[var(--fc-text-secondary)]">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              activeError
                ? "bg-[var(--fc-caution)]"
                : isBusy
                  ? "bg-[var(--fc-accent)] animate-pulse"
                  : "bg-[var(--fc-accent)]"
            }`}
          />
          <Database className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
          <span className="font-medium text-[var(--fc-text-primary)] truncate">
            {indexStatus && indexStatus.totalCount > 0
              ? `Index: ${indexStatus.totalCount.toLocaleString()} items`
              : "Unified Library"}
          </span>
          <span className="text-[var(--fc-text-muted)] truncate">
            {indexStatus && indexStatus.lastSyncAt > 0
              ? `· Synced ${formatSyncAge(indexStatus.lastSyncAt)}`
              : "· 5 separate ecosystems"}
          </span>
          {activeError && (
            <span className="text-[var(--fc-caution)] truncate" title={activeError}>
              · cached
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleSyncNow()}
          aria-label="Sync library index"
          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[11.5px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? "animate-spin" : ""}`} />
          <span>{isBusy ? "Syncing..." : "Sync Now"}</span>
        </button>
      </div>

      {/* 5-Ecosystem Sub-Library Switcher */}
      <div
        role="tablist"
        aria-label="Library ecosystems"
        className="flex items-center gap-1.5 overflow-x-auto pb-0.5 fc-scroll-x"
      >
        {SUB_LIBRARY_TABS.map(({ id, label, Icon }) => {
          const active = subTab === id;
          const ecoCount = indexStatus?.ecosystems?.[id]?.count ?? 0;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(id)}
              className={`fc-tap-target fc-focus-ring shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[var(--fc-radius-pill)] border text-[12.5px] font-semibold transition-colors ${
                active
                  ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                  : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] hover:text-[var(--fc-text-primary)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
              {ecoCount > 0 && (
                <span className="text-[10px] fc-mono opacity-80">{ecoCount}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Sub-Library Panels (each independently lazy-loaded + ErrorBoundary isolated) */}
      {subTab === "mcp" && (
        <ErrorBoundary
          fallbackTitle="MCP Library could not render"
          onBack={() => setSubTab("skills")}
          onReset={() => void onRefreshHub()}
        >
          <React.Suspense
            fallback={
              <div className="py-10 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Loading MCP Library...
              </div>
            }
          >
            <MarketplaceView
              mcpServers={Array.isArray(mcpServers) ? mcpServers : []}
              onRefreshHub={onRefreshHub}
              onToast={onToast}
              onInstallByAi={onInstallByAi}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {subTab === "skills" && (
        <ErrorBoundary
          fallbackTitle="Skills Library could not render"
          onBack={() => setSubTab("mcp")}
          onReset={() => void onRefreshHub()}
        >
          <React.Suspense
            fallback={
              <div className="py-10 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Loading Skills Library...
              </div>
            }
          >
            <SkillsLibraryView
              mode="discover-only"
              skills={skills}
              onRunSkill={onRunSkill}
              onCloseHub={onCloseHub}
              onRefreshHub={onRefreshHub}
              onToast={onToast}
              onInstallByAi={onInstallByAi}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {subTab === "plugins" && (
        <ErrorBoundary
          fallbackTitle="Plugins Library could not render"
          onBack={() => setSubTab("mcp")}
          onReset={() => void onRefreshHub()}
        >
          <React.Suspense
            fallback={
              <div className="py-10 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Loading Plugins Library...
              </div>
            }
          >
            <PluginsLibraryView
              mode="discover-only"
              plugins={plugins}
              onCheckPluginUpdates={onCheckPluginUpdates}
              onUpdatePlugins={onUpdatePlugins}
              onAddPluginPackage={onAddPluginPackage}
              onRefreshHub={onRefreshHub}
              onToast={onToast}
              onInstallByAi={onInstallByAi}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {subTab === "agents" && (
        <ErrorBoundary
          fallbackTitle="Agents Library could not render"
          onBack={() => setSubTab("mcp")}
          onReset={() => void onRefreshHub()}
        >
          <React.Suspense
            fallback={
              <div className="py-10 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Loading Agents Library...
              </div>
            }
          >
            <AgentsLibraryView
              onRefreshHub={onRefreshHub}
              onToast={onToast}
              onInstallByAi={onInstallByAi}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {subTab === "tools" && (
        <ErrorBoundary
          fallbackTitle="Tools Library could not render"
          onBack={() => setSubTab("mcp")}
          onReset={() => void onRefreshHub()}
        >
          <React.Suspense
            fallback={
              <div className="py-10 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Loading Tools Library...
              </div>
            }
          >
            <ToolsLibraryView
              onRefreshHub={onRefreshHub}
              onToast={onToast}
              onInstallByAi={onInstallByAi}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
};
