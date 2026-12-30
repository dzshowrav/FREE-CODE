import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Database,
  ExternalLink,
  Globe,
  HardDrive,
  Loader2,
  Lock,
  Maximize2,
  Play,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { opencodeClient } from "../../api/opencodeClient";
import { nativeBridge, type OfflineComponentsSnapshot } from "../../bridge/nativeBridge";
import {
  formatBytesCompact,
  loadOfflineComponentsSnapshot,
  OfflineComponentsSection,
} from "./OfflineComponentsSection";
import type {
  DevServerInstallState,
  DevServerLogService,
  DevServerStatusSnapshot,
} from "../../types/opencode";
import { triggerHaptic } from "../../utils/haptics";

export type DevServerSidebarTab = "status" | "sites" | "db" | "logs";

interface StackV2Overview {
  config: {
    activeWebServer: "apache2" | "nginx" | "lighttpd" | "caddy";
    bindMode: "localhost" | "lan";
    defaultPhpVersion: string;
    defaultPort: number;
    sites: Array<{
      name: string;
      kind: "php" | "proxy" | "static";
      port: number;
      ssl: boolean;
      framework: string;
      phpVersion: string;
      upstreamUrl: string;
    }>;
  };
  phpVersions: Array<{
    minor: string;
    installed: boolean;
    native: boolean;
    fullVersion: string;
    running: boolean;
    isDefault: boolean;
  }>;
  databases: Array<{
    id: string;
    label: string;
    repo: string;
    installed: boolean;
    running: boolean;
    port: number | null;
    version: string;
    lastError: string | null;
  }>;
  dbUis: Array<{
    id: string;
    label: string;
    installed: boolean;
    running: boolean;
    url: string;
  }>;
}

interface DevServerSidebarPanelProps {
  onExpandFull?: () => void;
  onAskAi?: (prompt: string) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

const WEB_SERVERS: Array<{ id: "apache2" | "nginx" | "lighttpd" | "caddy"; label: string }> = [
  { id: "apache2", label: "Apache" },
  { id: "nginx", label: "Nginx" },
  { id: "lighttpd", label: "Lighttpd" },
  { id: "caddy", label: "Caddy" },
];

/**
 * GitHub-panel-style inline Dev Server sidebar (`next24.md` Phase 8).
 * Matches `GitHubPanel.tsx` layout: compact header strip + swipe-safe `Status | Sites | DB | Logs`.
 */
export const DevServerSidebarPanel: React.FC<DevServerSidebarPanelProps> = ({
  onExpandFull,
  onAskAi,
  onToast,
}) => {
  const [tab, setTab] = useState<DevServerSidebarTab>("status");
  const [status, setStatus] = useState<DevServerStatusSnapshot | null>(null);
  const [v2, setV2] = useState<StackV2Overview | null>(null);
  const [offlineSnap, setOfflineSnap] = useState<OfflineComponentsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [installState, setInstallState] = useState<DevServerInstallState | null>(null);
  const [logService, setLogService] = useState<DevServerLogService>("apache");
  const [logLines, setLogLines] = useState<string[]>([]);
  const [explorerEngine, setExplorerEngine] = useState<"redis" | "valkey" | "memcached" | "postgresql" | "surreal">("redis");
  const [explorerQuery, setExplorerQuery] = useState("PING");
  const [explorerOutput, setExplorerOutput] = useState("");

  const notify = (msg: string, tone: "info" | "success" | "caution" | "danger" = "info") =>
    onToast?.(msg, tone);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const snap = await opencodeClient.getDevServerStatus();
      setStatus(snap);
      if (snap.lastInstall) setInstallState(snap.lastInstall);
      setActionError(snap.lastActionError || null);
    } catch {
      // Keep UI usable even while backend initializes
    }
    try {
      const ov = await opencodeClient.getStackV2Overview();
      setV2(ov.data);
    } catch {
      // Fallback cleanly to v1 status
    }
    try {
      const compSnap = await loadOfflineComponentsSnapshot();
      setOfflineSnap(compSnap);
    } catch {
      // Keep UI usable when manifest is absent
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async (svc: DevServerLogService) => {
    try {
      const res = await opencodeClient.getDevServerLogs(svc, undefined, 80);
      setLogLines(res.lines);
    } catch {
      setLogLines([]);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (tab === "logs") void loadLogs(logService);
  }, [tab, logService, loadLogs]);

  // 100% live bidirectional sync via freecode:devserver-updated SSE
  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ action?: string; lastInstall?: DevServerInstallState }>).detail;
      if (detail?.lastInstall) setInstallState(detail.lastInstall);
      if (detail?.action === "install.progress") return;
      void loadAll(true);
      if (tab === "logs") void loadLogs(logService);
    };
    window.addEventListener("freecode:devserver-updated", handler);
    return () => window.removeEventListener("freecode:devserver-updated", handler);
  }, [loadAll, loadLogs, tab, logService]);

  const runService = async (action: "start" | "start-ssl" | "stop" | "restart") => {
    setBusyKey(action);
    if (action !== "stop") setActionError(null);
    triggerHaptic("tap");
    try {
      const res = await opencodeClient.controlDevServerService(action, "all");
      setStatus(res.status);
      if (!res.ok) {
        setActionError(res.errorDetail || res.message);
        notify(res.message, "danger");
      } else {
        notify(res.message, "success");
      }
      void loadAll(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Action failed";
      setActionError(msg);
      notify(msg, "danger");
    } finally {
      setBusyKey(null);
    }
  };

  const edition = (nativeBridge.getEditionInfo().currentEdition || status?.pack.edition || "lite").toUpperCase();
  const activeEngine = v2?.config.activeWebServer ?? "apache2";
  const activeHttp = status?.services.apache.running
    ? status.services.apache
    : status?.services.lite.running
      ? status.services.lite
      : null;
  const activeUrl = activeHttp
    ? `http://${status?.config.bindMode === "lan" ? "localhost" : "127.0.0.1"}:${activeHttp.port ?? status?.config.defaultPort ?? 8080}/`
    : "";
  const anyRunning = Boolean(
    status &&
      (status.services.apache.running ||
        status.services["php-fpm"].running ||
        status.services.mariadb.running ||
        status.services.lite.running),
  );

  const tabs: Array<{ id: DevServerSidebarTab; label: string }> = [
    { id: "status", label: "Status" },
    { id: "sites", label: `Sites (${v2?.config.sites.length ?? status?.effectiveHosts.length ?? 0})` },
    { id: "db", label: "DB" },
    { id: "logs", label: "Logs" },
  ];

  return (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Compact Header Strip (mirrors GitHubPanel.tsx) */}
      <div className="px-2.5 pt-2 pb-1.5 flex items-center gap-1.5 shrink-0">
        <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[9.5px] font-bold text-[var(--fc-accent)] shrink-0">
          {edition}
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[9.5px] font-medium text-[var(--fc-text-secondary)] truncate">
          {status?.config.bindMode === "lan" ? <Globe className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
          {status?.config.bindMode === "lan" ? "LAN" : "Local"}
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[9.5px] font-medium text-[var(--fc-text-secondary)] shrink-0">
          <HardDrive className="w-2.5 h-2.5" />
          Disk: {formatBytesCompact(offlineSnap?.totalInstalledBytes ?? 0)}
        </span>
        <div className="ml-auto flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            aria-label="Refresh Dev Server sidebar"
            onClick={() => {
              triggerHaptic("tick");
              void loadAll();
            }}
            className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          {onExpandFull && (
            <button
              type="button"
              aria-label="Expand full Dev Server view"
              title="Expand full view"
              onClick={() => {
                triggerHaptic("tick");
                onExpandFull();
              }}
              className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Swipe-safe horizontal sub-tabs */}
      <div className="px-2.5 pb-2 shrink-0">
        <div
          role="tablist"
          aria-label="Dev Server sections"
          className="flex items-center gap-0.5 p-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-x-auto fc-scroll-x"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                triggerHaptic("tick");
              }}
              className={`fc-focus-ring px-2 py-1 rounded-[var(--fc-radius-sm)] text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                  : "text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto fc-scroll px-2.5 pb-3 space-y-2.5">
        {tab === "status" && (
          <>
            {/* Live Running URL Strip */}
            {activeHttp && (
              <div className="rounded-[var(--fc-radius-md)] border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <span className="text-[10px] font-bold uppercase text-emerald-500">Running</span>
                  <span className="text-[10.5px] fc-mono text-[var(--fc-text-primary)] truncate">{activeUrl}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => window.open(activeUrl, "_blank", "noopener,noreferrer")}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] bg-emerald-500 text-white text-[10px] font-semibold"
                  >
                    <ExternalLink className="w-2.5 h-2.5" />
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void nativeBridge.writeClipboard(activeUrl);
                      notify("URL copied", "success");
                    }}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] font-medium text-[var(--fc-text-primary)]"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    Copy
                  </button>
                </div>
              </div>
            )}

            {/* Persistent Error Card */}
            {actionError && (
              <div role="alert" className="rounded-[var(--fc-radius-md)] border border-[var(--fc-danger)]/45 bg-[var(--fc-danger-soft)] p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-1 text-[10.5px] font-semibold text-[var(--fc-danger)]">
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    Start failed
                  </span>
                  {onAskAi && (
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi(`Dev Server failed to start:\n\`\`\`\n${actionError.slice(0, 1200)}\n\`\`\`\nPlease fix it.`)
                      }
                      className="fc-focus-ring inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[9.5px] font-semibold"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      Ask AI
                    </button>
                  )}
                </div>
                <pre className="max-h-20 overflow-y-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] p-1.5 text-[9.5px] fc-mono text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
                  {actionError}
                </pre>
              </div>
            )}

            {/* Quick action row */}
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void runService("start")}
                className="fc-focus-ring inline-flex items-center justify-center gap-1 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10.5px] font-semibold disabled:opacity-50"
              >
                {busyKey === "start" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                Start
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void runService("start-ssl")}
                className="fc-focus-ring inline-flex items-center justify-center gap-1 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)] text-[10.5px] font-medium disabled:opacity-50"
              >
                <ShieldCheck className="w-3 h-3" />
                SSL
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void runService("restart")}
                className="fc-focus-ring inline-flex items-center justify-center py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)] text-[10.5px]"
                aria-label="Restart server"
              >
                <RotateCw className={`w-3 h-3 ${busyKey === "restart" ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                disabled={busyKey !== null || !anyRunning}
                onClick={() => void runService("stop")}
                className="fc-focus-ring inline-flex items-center justify-center py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-danger)]/35 bg-[var(--fc-danger-soft)] text-[var(--fc-danger)] text-[10.5px] disabled:opacity-40"
                aria-label="Stop server"
              >
                <Square className="w-3 h-3" />
              </button>
            </div>

            {/* Web Server Engine Picker (4 pluggable engines) */}
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                Web Server
              </div>
              <div className="grid grid-cols-2 gap-1">
                {WEB_SERVERS.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    disabled={busyKey !== null}
                    onClick={async () => {
                      setBusyKey(`ws-${ws.id}`);
                      try {
                        const res = await opencodeClient.switchWebServerEngine(ws.id);
                        notify(res.ok ? `Switched to ${ws.label}` : res.output || "Switch failed", res.ok ? "success" : "danger");
                        void loadAll(true);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : "Switch failed", "danger");
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className={`fc-focus-ring px-2 py-1 rounded-[var(--fc-radius-sm)] border text-[10.5px] font-semibold text-left truncate ${
                      activeEngine === ws.id
                        ? "border-[var(--fc-accent)]/50 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                        : "border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-secondary)]"
                    }`}
                  >
                    {ws.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 5x Isolated PHP Version Picker */}
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                PHP Version
              </div>
              <div className="grid grid-cols-5 gap-1">
                {(v2?.phpVersions ?? ["8.5", "8.4", "8.3", "8.2", "8.1"].map((m) => ({
                  minor: m,
                  installed: m === "8.5" && Boolean(status?.services["php-fpm"].installed),
                  isDefault: m === "8.5",
                }))).map((pv) => (
                  <button
                    key={pv.minor}
                    type="button"
                    disabled={busyKey !== null}
                    title={pv.installed ? `Use PHP ${pv.minor}` : `Install PHP ${pv.minor}`}
                    onClick={async () => {
                      setBusyKey(`php-${pv.minor}`);
                      try {
                        if (pv.installed) {
                          await opencodeClient.setDefaultPhpVersion(pv.minor);
                          notify(`Default PHP set to ${pv.minor}`, "success");
                        } else {
                          const res = await opencodeClient.installPhpVersion(pv.minor);
                          notify(res.ok ? `Installed PHP ${res.fullVersion}` : res.error || "PHP install failed", res.ok ? "success" : "danger");
                        }
                        void loadAll(true);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : "PHP action failed", "danger");
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className={`fc-focus-ring py-1 rounded-[var(--fc-radius-sm)] border text-[10px] font-semibold flex flex-col items-center gap-0.5 ${
                      pv.isDefault
                        ? "border-[var(--fc-accent)]/50 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                        : "border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-secondary)]"
                    }`}
                  >
                    <span>{pv.minor}</span>
                    <span className={`w-1.5 h-1.5 rounded-full ${pv.installed ? "bg-emerald-500" : "bg-[var(--fc-text-muted)]/40"}`} />
                  </button>
                ))}
              </div>
            </div>

            {/* Modular Per-Component Offline Pack Controls (next25.md Phase 4) */}
            <OfflineComponentsSection
              snapshot={offlineSnap}
              compact
              onRefresh={() => loadAll(true)}
              onDownloadFallback={async (cid) => {
                const res = await opencodeClient.installDevServerStack([cid]);
                notify(res.ok ? `Installed ${cid}` : res.error || "Download failed", res.ok ? "success" : "danger");
                void loadAll(true);
              }}
              onToast={onToast}
            />

            {/* Missing Pack / Offline Extract Controls */}
            {status && status.pack.missingPackages.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {nativeBridge.isAndroidHost() &&
                  (edition === "HYBRID" || edition === "FULL") &&
                  (offlineSnap?.schemaVersion ?? 0) < 3 && (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => {
                      setBusyKey("extract");
                      try {
                        const res = nativeBridge.extractDevServerPack();
                        notify(res.message, res.ok ? "success" : "danger");
                        void loadAll(true);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className="fc-focus-ring flex-1 py-1 px-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10px] font-semibold"
                  >
                    Extract Offline Pack
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={async () => {
                    setBusyKey("install-stack");
                    try {
                      const res = await opencodeClient.installDevServerStack(status.pack.missingPackages);
                      notify(res.ok ? "Stack installed!" : res.error || "Install failed", res.ok ? "success" : "danger");
                      void loadAll(true);
                    } finally {
                      setBusyKey(null);
                    }
                  }}
                  className="fc-focus-ring flex-1 py-1 px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10px] font-semibold"
                >
                  Install ({status.pack.missingPackages.length})
                </button>
              </div>
            )}

            {/* Compact Security / Profile / SSL Row */}
            {status && (
              <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[var(--fc-border)]">
                <button
                  type="button"
                  onClick={() =>
                    void opencodeClient
                      .updateDevServerSettings({
                        bindMode: status.config.bindMode === "lan" ? "localhost" : "lan",
                      })
                      .then(() => loadAll(true))
                  }
                  className="fc-focus-ring py-1 px-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[9.5px] font-medium text-[var(--fc-text-secondary)] truncate"
                >
                  {status.config.bindMode === "lan" ? "LAN: ON" : "Allow LAN"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void opencodeClient
                      .updateDevServerSettings({
                        phpProfile: status.config.phpProfile === "hardened" ? "laravel-dev" : "hardened",
                      })
                      .then(() => loadAll(true))
                  }
                  className="fc-focus-ring py-1 px-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[9.5px] font-medium text-[var(--fc-text-secondary)] truncate"
                >
                  {status.config.phpProfile === "hardened" ? "Hardened" : "Laravel Dev"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void opencodeClient
                      .updateDevServerSettings({ renewSsl: true })
                      .then(() => {
                        notify("SSL renewed", "success");
                        void loadAll(true);
                      })
                  }
                  className="fc-focus-ring py-1 px-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[9.5px] font-medium text-[var(--fc-text-secondary)] truncate"
                >
                  Renew SSL
                </button>
              </div>
            )}

            {/* Live Install Progress */}
            {installState && (installState.running || installState.error) && (
              <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-medium text-[var(--fc-text-primary)]">
                  <span className="truncate">{installState.step || "Installing..."}</span>
                  <span className="fc-mono">{installState.percent}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--fc-bg-hover)] overflow-hidden">
                  <div
                    className={`h-full ${installState.error ? "bg-[var(--fc-danger)]" : "bg-[var(--fc-accent)]"}`}
                    style={{ width: `${Math.max(0, Math.min(100, installState.percent))}%` }}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {tab === "sites" && (
          <div className="space-y-2">
            {(v2?.config.sites ?? status?.effectiveHosts.map((h) => ({
              name: h.name,
              kind: "php" as const,
              port: h.port,
              ssl: h.ssl,
              framework: h.resolvedFramework,
              phpVersion: "8.5",
              upstreamUrl: "",
            })) ?? []).map((s) => (
              <div
                key={s.name}
                className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] p-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-semibold text-[var(--fc-text-primary)] truncate">{s.name}</span>
                    <span className="text-[10px] fc-mono text-[var(--fc-text-muted)]">:{s.port}</span>
                    {s.ssl && (
                      <span className="px-1 py-0.5 rounded-[var(--fc-radius-pill)] bg-emerald-500/15 text-emerald-500 text-[9px] font-semibold">
                        SSL
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] fc-mono text-[var(--fc-text-muted)] truncate">
                    {s.kind === "proxy" ? `proxy -> ${s.upstreamUrl}` : s.kind === "static" ? "static" : `${s.framework} · PHP ${s.phpVersion}`}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Open ${s.name}`}
                  onClick={() => window.open(`http://127.0.0.1:${s.port}/`, "_blank", "noopener,noreferrer")}
                  className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {onExpandFull && (
              <button
                type="button"
                onClick={onExpandFull}
                className="fc-focus-ring w-full py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[11px] font-semibold"
              >
                Manage / Add Sites
              </button>
            )}
          </div>
        )}

        {tab === "db" && (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                Databases (8)
              </div>
              {(v2?.databases ?? []).map((db) => (
                <div
                  key={db.id}
                  className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] px-2 py-1.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        db.running ? "bg-emerald-500 animate-pulse" : db.installed ? "bg-[var(--fc-text-muted)]" : "bg-[var(--fc-danger)]/50"
                      }`}
                    />
                    <span className="text-[11.5px] font-medium text-[var(--fc-text-primary)] truncate">{db.label}</span>
                    {db.port && <span className="text-[9.5px] fc-mono text-[var(--fc-text-muted)]">:{db.port}</span>}
                  </div>
                  {db.installed && db.id !== "sqlite" ? (
                    <button
                      type="button"
                      aria-label={db.running ? `Stop ${db.label}` : `Start ${db.label}`}
                      onClick={async () => {
                        const res = await opencodeClient.controlDatabaseEngine(db.id, db.running ? "stop" : "start");
                        notify(res.ok ? `${db.label} ${db.running ? "stopped" : "started"}` : res.error || "Failed", res.ok ? "success" : "danger");
                        void loadAll(true);
                      }}
                      className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    >
                      {db.running ? <Square className="w-3 h-3 text-[var(--fc-danger)]" /> : <Play className="w-3 h-3 text-emerald-500" />}
                    </button>
                  ) : !db.installed ? (
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={async () => {
                        setBusyKey(`db-inst-${db.id}`);
                        try {
                          const res = await opencodeClient.controlDatabaseEngine(db.id, "install");
                          notify(res.ok ? `Installed ${db.label}` : res.error || "Install failed", res.ok ? "success" : "danger");
                          void loadAll(true);
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[9.5px] font-semibold"
                    >
                      {busyKey === `db-inst-${db.id}` ? "..." : "Install"}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)] flex items-center gap-1">
                <Database className="w-3 h-3" />
                Web Controllers
              </div>
              <div className="flex flex-wrap gap-1">
                {(v2?.dbUis ?? []).map((ui) => (
                  <button
                    key={ui.id}
                    type="button"
                    disabled={!ui.installed}
                    onClick={async () => {
                      const res = await opencodeClient.controlDbUi(ui.id, "open");
                      if (res.ok && res.url) window.open(res.url, "_blank", "noopener,noreferrer");
                      else notify(res.error || "Unavailable", "danger");
                    }}
                    className={`fc-focus-ring px-2 py-1 rounded-[var(--fc-radius-pill)] border text-[10px] font-semibold ${
                      ui.installed
                        ? "border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                        : "border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-muted)] opacity-60"
                    }`}
                  >
                    {ui.label}
                  </button>
                ))}
              </div>
            </div>
            {/* Built-in Quick DB Explorer */}
            <div className="space-y-1.5 pt-1 border-t border-[var(--fc-border)]">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                Quick Explorer
              </div>
              <div className="flex flex-wrap gap-1">
                {(["redis", "valkey", "memcached", "postgresql", "surreal"] as const).map((eng) => (
                  <button
                    key={eng}
                    type="button"
                    onClick={() => {
                      setExplorerEngine(eng);
                      setExplorerQuery(eng === "memcached" ? "stats" : eng === "redis" || eng === "valkey" ? "PING" : "SELECT 1;");
                    }}
                    className={`fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] border text-[9.5px] font-semibold ${
                      explorerEngine === eng
                        ? "border-[var(--fc-accent)]/50 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                        : "border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-secondary)]"
                    }`}
                  >
                    {eng}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  aria-label="DB Explorer query"
                  value={explorerQuery}
                  onChange={(e) => setExplorerQuery(e.target.value)}
                  className="fc-focus-ring flex-1 min-w-0 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[10.5px] fc-mono text-[var(--fc-text-primary)]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const res = await opencodeClient.queryDatabaseExplorer(explorerEngine, { query: explorerQuery });
                    setExplorerOutput(res.ok ? res.reply || res.output || "OK" : res.error || "Query failed");
                  }}
                  className="fc-focus-ring px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10px] font-semibold shrink-0"
                >
                  Run
                </button>
              </div>
              {explorerOutput && (
                <pre className="max-h-24 overflow-y-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-1.5 text-[9.5px] fc-mono text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
                  {explorerOutput}
                </pre>
              )}
            </div>
          </div>
        )}

        {tab === "logs" && (
          <div className="space-y-2">
            <div className="flex items-center gap-1 flex-wrap">
              {(["apache", "php-fpm", "mariadb"] as const).map((svc) => (
                <button
                  key={svc}
                  type="button"
                  onClick={() => setLogService(svc)}
                  className={`fc-focus-ring px-2 py-0.5 rounded-[var(--fc-radius-pill)] border text-[10px] font-semibold ${
                    logService === svc
                      ? "border-[var(--fc-accent)]/50 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                      : "border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {svc}
                </button>
              ))}
              <button
                type="button"
                aria-label="Clear logs"
                onClick={async () => {
                  await opencodeClient.clearDevServerLogs(logService);
                  setLogLines([]);
                  notify("Logs cleared", "success");
                }}
                className="fc-focus-ring ml-auto p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <pre className="max-h-56 overflow-y-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-2 text-[10px] fc-mono text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
              {logLines.length > 0 ? logLines.join("\n") : "No log entries yet."}
            </pre>
            {onAskAi && (
              <button
                type="button"
                onClick={() =>
                  onAskAi(`Inspect these ${logService} logs and fix any issue:\n\`\`\`\n${logLines.slice(-40).join("\n")}\n\`\`\``)
                }
                className="fc-focus-ring w-full inline-flex items-center justify-center gap-1 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold"
              >
                <Sparkles className="w-3 h-3" />
                Send to AI to Debug
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
