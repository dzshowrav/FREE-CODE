import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Loader2,
  Lock,
  Maximize2,
  Package,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { opencodeClient } from "../../api/opencodeClient";
import type {
  DevServerEffectiveHost,
  DevServerFramework,
  DevServerLogService,
  DevServerPhpProfile,
  DevServerServiceStatus,
  DevServerWebEngine,
} from "../../types/opencode";
import { triggerHaptic } from "../../utils/haptics";
import { DirectoryBrowserModal } from "../DirectoryBrowserModal";
import { ConfirmActionModal } from "../ui/ConfirmActionModal";
import { CustomSwitch } from "../ui/CustomSwitch";
import { Modal } from "../ui/Modal";
import { SegmentedControl } from "../ui/SegmentedControl";
import { useDevServer } from "./useDevServer";

export type DevServerSidebarTab = "status" | "hosts" | "db" | "logs";

interface DevServerSidebarPanelProps {
  active: boolean;
  onExpandFullView: () => void;
  onOpenSwitchEdition?: () => void;
  onAskAi?: (prompt: string) => void;
  onStatusSummaryChange?: (anyRunning: boolean) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

const ENGINE_LABELS: Record<DevServerWebEngine, string> = {
  apache: "Apache2",
  nginx: "Nginx",
  lighttpd: "Lighttpd",
  lite: "Lite (php -S)",
};

/**
 * GitHub-style inline Dev Server sidebar panel (next24.md + next26.md).
 * Full DZDEV-SERVER-dds parity: auto-start MariaDB, native Android browser launch,
 * Create/Edit/Delete Virtual Hosts + Folder Picker, Change Root, and on-demand trycloudflare.com tunnel.
 */
export const DevServerSidebarPanel: React.FC<DevServerSidebarPanelProps> = ({
  active,
  onExpandFullView,
  onAskAi,
  onStatusSummaryChange,
  onToast,
}) => {
  const ds = useDevServer({ active, onStatusSummaryChange, onToast });
  const { status } = ds;

  const [tab, setTab] = useState<DevServerSidebarTab>("status");
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [editingHost, setEditingHost] = useState<DevServerEffectiveHost | null>(null);
  const [hostName, setHostName] = useState("");
  const [hostEngine, setHostEngine] = useState<DevServerWebEngine>("apache");
  const [hostPort, setHostPort] = useState("");
  const [hostSslPort, setHostSslPort] = useState("");
  const [hostRoot, setHostRoot] = useState("");
  const [hostFramework, setHostFramework] = useState<DevServerFramework>("auto");
  const [hostSsl, setHostSsl] = useState(false);
  const [deleteHostTarget, setDeleteHostTarget] = useState<string | null>(null);
  const [folderPickerTarget, setFolderPickerTarget] = useState<"default" | "host" | null>(null);

  const [newDbOpen, setNewDbOpen] = useState(false);
  const [newDbName, setNewDbName] = useState("");
  const [dropDbTarget, setDropDbTarget] = useState<string | null>(null);

  const tabs: Array<{ id: DevServerSidebarTab; label: string }> = [
    { id: "status", label: "Status" },
    { id: "hosts", label: status?.effectiveHosts.length ? `Hosts (${status.effectiveHosts.length})` : "Hosts" },
    { id: "db", label: ds.databases.length ? `DB (${ds.databases.length})` : "DB" },
    { id: "logs", label: "Logs" },
  ];

  const webEngines: Array<{ key: DevServerWebEngine; label: string; svc?: DevServerServiceStatus }> = status
    ? [
        { key: "apache", label: ENGINE_LABELS.apache, svc: status.services.apache },
        { key: "nginx", label: ENGINE_LABELS.nginx, svc: status.services.nginx },
        { key: "lighttpd", label: ENGINE_LABELS.lighttpd, svc: status.services.lighttpd },
        { key: "lite", label: ENGINE_LABELS.lite, svc: status.services.lite },
      ]
    : [];

  const backends: Array<{ key: "php-fpm" | "mariadb"; label: string; svc?: DevServerServiceStatus }> = status
    ? [
        { key: "php-fpm", label: "PHP-FPM", svc: status.services["php-fpm"] },
        { key: "mariadb", label: "MariaDB", svc: status.services.mariadb },
      ]
    : [];

  const openNewHostModal = () => {
    setEditingHost(null);
    setHostName("");
    setHostEngine(status?.config.defaultEngine ?? "apache");
    setHostPort("");
    setHostSslPort("");
    setHostRoot(status?.config.defaultRoot || "");
    setHostFramework("auto");
    setHostSsl(false);
    setHostModalOpen(true);
  };

  const openEditHostModal = (h: DevServerEffectiveHost) => {
    setEditingHost(h);
    setHostName(h.name);
    setHostEngine(h.engine || "apache");
    setHostPort(String(h.port));
    setHostSslPort(String(h.sslPort));
    setHostRoot(h.root);
    setHostFramework(h.framework);
    setHostSsl(Boolean(h.ssl));
    setHostModalOpen(true);
  };

  const submitHost = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingHost) {
        const res = await opencodeClient.updateDevServerHost(editingHost.name, {
          engine: hostEngine,
          port: hostPort.trim() ? Number(hostPort) : undefined,
          sslPort: hostSslPort.trim() ? Number(hostSslPort) : undefined,
          root: hostRoot.trim() || editingHost.root,
          ssl: hostSsl,
          framework: hostFramework,
        });
        ds.setStatus(res.status);
        setHostModalOpen(false);
        ds.notify(`Updated host ${editingHost.name}`, "success");
      } else {
        const res = await opencodeClient.createDevServerHost({
          name: hostName.trim(),
          engine: hostEngine,
          port: hostPort.trim() ? Number(hostPort) : undefined,
          sslPort: hostSslPort.trim() ? Number(hostSslPort) : undefined,
          root: hostRoot.trim() || status?.config.defaultRoot || "",
          ssl: hostSsl,
          framework: hostFramework,
        });
        ds.setStatus(res.status);
        setHostModalOpen(false);
        ds.notify(`Created host ${hostName.trim()} (${hostEngine})`, "success");
      }
    } catch (err) {
      ds.notify(err instanceof Error ? err.message : "Host save failed", "danger");
    }
  };

  const handleCreateDb = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await opencodeClient.createDevServerDatabase(newDbName.trim());
      if (res.ok) {
        ds.notify(`Created database ${newDbName.trim()}`, "success");
        setNewDbOpen(false);
        setNewDbName("");
        void ds.loadDatabases();
      } else {
        ds.notify(res.error || "Database creation failed", "danger");
      }
    } catch (err) {
      ds.notify(err instanceof Error ? err.message : "Database creation failed", "danger");
    }
  };

  const logChips: Array<{ id: DevServerLogService; label: string }> = [
    { id: "apache", label: "Apache" },
    { id: "nginx", label: "Nginx" },
    { id: "lighttpd", label: "Lighttpd" },
    { id: "lite", label: "Lite" },
    { id: "php-fpm", label: "FPM" },
    { id: "mariadb", label: "DB" },
    { id: "cloudflared", label: "Tunnel" },
    { id: "host", label: "Host" },
  ];

  const tunnels = status?.tunnels ?? [];
  const cloudflaredInstalled = Boolean(status?.cloudflared?.installed);

  const renderInstallBox = () =>
    ds.showInstallBox &&
    (ds.isInstallRunning || ds.installState?.error || ds.installOutput || (ds.installState && ds.installState.lines.length > 0)) ? (
      <div
        role="status"
        aria-live="polite"
        className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] p-2 space-y-1.5"
      >
        <div className="flex items-center justify-between text-[10px] text-[var(--fc-text-secondary)]">
          <span className="truncate font-medium">{ds.installState?.step || "Installing..."}</span>
          <div className="flex items-center gap-1.5 shrink-0 ml-1">
            <span className="fc-mono">{ds.installState?.percent ?? 0}%</span>
            {!ds.isInstallRunning && !ds.extracting && (
              <button
                type="button"
                onClick={ds.dismissInstallBox}
                className="fc-focus-ring text-[9.5px] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[var(--fc-bg-hover)] overflow-hidden">
          <div
            className={`h-full transition-all duration-200 ${
              ds.installState?.error
                ? "bg-[var(--fc-danger)]"
                : ds.installState?.ok
                  ? "bg-emerald-500"
                  : "bg-[var(--fc-accent)]"
            }`}
            style={{ width: `${Math.max(0, Math.min(100, ds.installState?.percent ?? 0))}%` }}
          />
        </div>
        {ds.installState?.error && (
          <div className="text-[10px] text-[var(--fc-danger)] break-words">
            {ds.installState.error}
          </div>
        )}
        <pre className="max-h-24 overflow-y-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-1.5 text-[9.5px] fc-mono text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
          {(ds.installState?.lines?.length ? ds.installState.lines.join("\n") : ds.installOutput) || "Waiting..."}
        </pre>
      </div>
    ) : null;

  const renderEngineRow = (
    label: string,
    key: "apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb",
    svc?: DevServerServiceStatus,
  ) => {
    const installed = Boolean(svc?.installed);
    const running = Boolean(svc?.running);
    const activePort = svc?.activePort ?? svc?.port;
    const isWeb = key === "apache" || key === "nginx" || key === "lighttpd" || key === "lite";
    return (
      <div
        key={key}
        className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] px-2.5 py-2 flex items-center gap-2"
      >
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            running
              ? "bg-emerald-500 animate-pulse"
              : installed
                ? "bg-[var(--fc-text-muted)]"
                : "bg-[var(--fc-danger)]/70"
          }`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[12px] font-semibold text-[var(--fc-text-primary)] truncate">
              {label}
            </span>
            {svc?.version && (
              <span className="text-[9.5px] fc-mono text-[var(--fc-text-muted)] shrink-0">
                v{svc.version}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-[var(--fc-text-muted)] min-w-0">
            {isWeb && activePort ? (
              running && svc?.url ? (
                <button
                  type="button"
                  onClick={() => ds.openPreview(svc.url!)}
                  className="fc-focus-ring inline-flex items-center gap-0.5 text-emerald-500 font-semibold fc-mono hover:underline"
                >
                  :{activePort}
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              ) : (
                <span className="fc-mono">:{activePort}</span>
              )
            ) : (
              <span>{running ? "running" : installed ? "ready" : "missing"}</span>
            )}
            {svc?.autoFallback && svc.preferredPort && (
              <span
                title={svc.reason || "Port auto-switched"}
                className="px-1 rounded bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] font-semibold fc-mono"
              >
                {svc.preferredPort}→{activePort}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {running && isWeb && activePort && cloudflaredInstalled && (
            <button
              type="button"
              disabled={ds.tunnelBusy}
              aria-label={`Share ${label} publicly`}
              title="Share via trycloudflare.com"
              onClick={() => void ds.handleStartTunnel({ id: key, port: activePort })}
              className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)] disabled:opacity-50"
            >
              <Globe className="w-3 h-3" />
            </button>
          )}
          {running ? (
            <>
              <button
                type="button"
                disabled={ds.busy}
                aria-label={`Restart ${label}`}
                title={`Restart ${label}`}
                onClick={() => void ds.runAction("restart", key)}
                className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
              >
                <RotateCw className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={ds.busy}
                aria-label={`Stop ${label}`}
                title={`Stop ${label}`}
                onClick={() => void ds.runAction("stop", key)}
                className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)] disabled:opacity-50"
              >
                <Square className="w-3 h-3" />
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={ds.busy || !installed}
              aria-label={`Start ${label}`}
              title={installed ? `Start ${label}` : `${label} not installed`}
              onClick={() => void ds.runAction("start", key)}
              className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)] disabled:opacity-40"
            >
              <Play className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col min-h-0">
      {/* Compact GitHub-style header strip */}
      <div className="px-2.5 pt-2 pb-1.5 flex items-center gap-1.5 shrink-0">
        <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[9.5px] font-bold text-[var(--fc-accent)] shrink-0">
          {ds.displayEdition}
        </span>
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] border text-[9.5px] font-semibold truncate ${
            tunnels.length > 0 || status?.config.bindMode === "lan"
              ? "border-[var(--fc-caution)]/45 bg-[var(--fc-caution-soft)] text-[var(--fc-caution)]"
              : "border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-secondary)]"
          }`}
        >
          {tunnels.length > 0 || status?.config.bindMode === "lan" ? (
            <Globe className="w-2.5 h-2.5" />
          ) : (
            <Lock className="w-2.5 h-2.5" />
          )}
          {tunnels.length > 0 ? "Public" : status?.config.bindMode === "lan" ? "LAN" : "Localhost"}
        </span>
        <div className="ml-auto flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            aria-label="Refresh Dev Server sidebar"
            onClick={() => {
              void ds.refreshStatus();
              triggerHaptic("tick");
            }}
            className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${ds.loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            aria-label="Expand full Dev Server view"
            title="Expand full view"
            onClick={() => {
              triggerHaptic("tick");
              onExpandFullView();
            }}
            className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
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

      <div className="px-2.5 pb-3 space-y-2.5">
        {ds.error && (
          <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-danger)]/40 bg-[var(--fc-danger-soft)] px-2 py-1.5 text-[11px] text-[var(--fc-danger)] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="break-words">{ds.error}</span>
          </div>
        )}

        {/* TAB 1: STATUS */}
        {tab === "status" && (
          <>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={ds.busy}
                onClick={() => void ds.runAction("start", "all")}
                className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                Start
              </button>
              <button
                type="button"
                disabled={ds.busy}
                onClick={() => void ds.runAction("start-ssl", "all")}
                className="fc-focus-ring inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)] text-[11px] font-medium disabled:opacity-50"
              >
                <ShieldCheck className="w-3 h-3" />
                SSL
              </button>
              <button
                type="button"
                disabled={ds.busy || !ds.anyRunning}
                onClick={() => void ds.runAction("stop", "all")}
                className="fc-focus-ring inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-danger)]/35 bg-[var(--fc-danger-soft)] text-[var(--fc-danger)] text-[11px] font-medium disabled:opacity-50"
              >
                <Square className="w-3 h-3" />
                Stop All
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)] px-0.5">
                Web Engines (Parallel)
              </div>
              {webEngines.map((item) => renderEngineRow(item.label, item.key, item.svc))}
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)] px-0.5">
                Shared Backends
              </div>
              {backends.map((item) => renderEngineRow(item.label, item.key, item.svc))}
            </div>

            {/* Public Tunnel (trycloudflare.com — on-demand ~6.5 MB) */}
            <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Globe className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
                  <span className="text-[11px] font-semibold text-[var(--fc-text-primary)] truncate">
                    Public Tunnel
                  </span>
                </div>
                {cloudflaredInstalled ? (
                  <button
                    type="button"
                    disabled={ds.tunnelBusy}
                    onClick={() => void ds.handleStartTunnel({})}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10px] font-semibold disabled:opacity-60 shrink-0"
                  >
                    {ds.tunnelBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Globe className="w-2.5 h-2.5" />}
                    Share Public
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={ds.busy || ds.isInstallRunning}
                    onClick={() => void ds.handleInstallCloudflared()}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10px] font-semibold disabled:opacity-60 shrink-0"
                  >
                    {ds.isInstallRunning ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Download className="w-2.5 h-2.5" />}
                    Install (~6.5 MB)
                  </button>
                )}
              </div>

              {tunnels.length === 0 ? (
                <p className="text-[10px] leading-snug text-[var(--fc-text-muted)]">
                  {cloudflaredInstalled
                    ? "Create a free instant https://*.trycloudflare.com link (zero account needed)."
                    : "Optional on-demand cloudflared installer for public HTTPS preview links."}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {tunnels.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] p-1.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[9.5px] font-semibold text-[var(--fc-caution)] truncate">
                          Public · {t.id} (:{t.targetPort})
                        </span>
                        <button
                          type="button"
                          onClick={() => void ds.handleStopTunnel(t.id)}
                          className="fc-focus-ring text-[9.5px] font-semibold text-[var(--fc-danger)] hover:underline shrink-0"
                        >
                          Stop
                        </button>
                      </div>
                      {t.publicUrl && (
                        <div className="flex items-center gap-1">
                          <span className="text-[9.5px] fc-mono text-[var(--fc-text-primary)] truncate flex-1">
                            {t.publicUrl}
                          </span>
                          <button
                            type="button"
                            aria-label="Copy tunnel URL"
                            onClick={() => void ds.copyText(t.publicUrl!, "Tunnel URL copied")}
                            className="fc-focus-ring p-0.5 text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label="Open tunnel URL"
                            onClick={() => ds.openPreview(t.publicUrl!)}
                            className="fc-focus-ring p-0.5 text-[var(--fc-accent)]"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {!status?.config.mariadbRootPasswordSet && (
                    <p className="text-[9.5px] text-[var(--fc-caution)] leading-snug">
                      Set a MariaDB root password before sharing DB UI tools.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Missing Pack / Live Streaming Installer */}
            {status && status.pack.missingPackages.length > 0 && (
              <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] p-2 space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {ds.canExtractOfflinePack && (
                    <button
                      type="button"
                      disabled={ds.busy || ds.extracting || ds.isInstallRunning}
                      onClick={() => void ds.handleExtractOfflinePack()}
                      className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10.5px] font-semibold disabled:opacity-60"
                    >
                      {ds.extracting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Package className="w-3 h-3" />}
                      {ds.extracting ? "Extracting..." : "Extract Pack"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={ds.busy || ds.extracting || ds.isInstallRunning}
                    onClick={() => void ds.handleInstallMissing()}
                    className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10.5px] font-semibold disabled:opacity-70"
                  >
                    {ds.isInstallRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                    {ds.isInstallRunning
                      ? `${ds.installState?.percent ?? 0}%`
                      : `Install (${status.pack.missingPackages.length})`}
                  </button>
                </div>
              </div>
            )}

            {renderInstallBox()}

            {/* Quick Settings & 1-Tap Change Root */}
            <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] p-2.5 space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10.5px] font-medium text-[var(--fc-text-secondary)]">Document Root</span>
                  <button
                    type="button"
                    onClick={() => setFolderPickerTarget("default")}
                    className="fc-focus-ring inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--fc-accent)] hover:underline"
                  >
                    <FolderOpen className="w-3 h-3" />
                    Change Root
                  </button>
                </div>
                <div className="text-[9.5px] fc-mono text-[var(--fc-text-muted)] truncate">
                  {status?.config.defaultRoot || "~/workspace/htdocs"}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[10.5px] font-medium text-[var(--fc-text-secondary)]">Default Engine</div>
                <SegmentedControl<DevServerWebEngine>
                  ariaLabel="Default web engine"
                  value={status?.config.defaultEngine ?? "apache"}
                  options={[
                    { value: "apache", label: "Apache" },
                    { value: "nginx", label: "Nginx" },
                    { value: "lighttpd", label: "Lighttpd" },
                  ]}
                  onChange={(defaultEngine) =>
                    void ds.handleSettingsPatch({ defaultEngine }, `Default engine: ${ENGINE_LABELS[defaultEngine]}`)
                  }
                />
              </div>

              <CustomSwitch
                label="Auto-open browser"
                description="Launch default browser on Start"
                checked={status?.config.autoOpenBrowser !== false}
                onChange={(autoOpenBrowser) =>
                  void ds.handleSettingsPatch(
                    { autoOpenBrowser },
                    autoOpenBrowser ? "Auto-open browser enabled" : "Auto-open browser disabled",
                  )
                }
              />

              <CustomSwitch
                label="Auto Free Port"
                description="Shift automatically if port is busy"
                checked={status?.config.autoPort !== false}
                onChange={(autoPort) =>
                  void ds.handleSettingsPatch({ autoPort }, autoPort ? "Auto free port enabled" : "Strict port mode")
                }
              />

              <CustomSwitch
                label="Allow LAN (0.0.0.0)"
                description="Off = localhost loopback only"
                checked={status?.config.bindMode === "lan"}
                onChange={(lan) =>
                  void ds.handleSettingsPatch(
                    { bindMode: lan ? "lan" : "localhost" },
                    lan ? "LAN sharing enabled" : "Locked to localhost",
                  )
                }
              />

              <div className="space-y-1">
                <div className="text-[10.5px] font-medium text-[var(--fc-text-secondary)]">PHP Profile</div>
                <SegmentedControl<DevServerPhpProfile>
                  ariaLabel="PHP profile"
                  value={status?.config.phpProfile ?? "laravel-dev"}
                  options={[
                    { value: "laravel-dev", label: "Laravel Dev" },
                    { value: "hardened", label: "Hardened" },
                  ]}
                  onChange={(phpProfile) =>
                    void ds.handleSettingsPatch({ phpProfile }, `PHP profile: ${phpProfile}`)
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--fc-border)] text-[10.5px]">
                <button
                  type="button"
                  disabled={ds.busy}
                  onClick={() => void ds.handleSettingsPatch({ renewSsl: true }, "SSL cert renewed")}
                  className="fc-focus-ring text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] font-medium"
                >
                  Renew SSL
                </button>
                <span className="text-[10px] text-[var(--fc-text-muted)] fc-mono">
                  {status?.ssl.exists ? (status.ssl.expiresSoon ? "SSL expiring" : "SSL valid") : "No SSL"}
                </span>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: HOSTS */}
        {tab === "hosts" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                Virtual Hosts
              </span>
              <button
                type="button"
                onClick={openNewHostModal}
                className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10.5px] font-semibold"
              >
                <Plus className="w-3 h-3" />
                New Host
              </button>
            </div>
            {(status?.effectiveHosts ?? []).map((h) => (
              <div
                key={h.name}
                className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] p-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[12px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {h.name}
                    </span>
                    <span className="px-1 py-0.5 rounded bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[9px] fc-mono text-[var(--fc-text-secondary)] uppercase">
                      {h.engine || "apache"}
                    </span>
                    <span className="text-[10.5px] fc-mono text-[var(--fc-text-muted)]">
                      :{h.activePort ?? h.port}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Open ${h.name}`}
                      onClick={() => ds.openPreview(h.ssl ? h.sslUrl : h.url)}
                      className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)]"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                    {cloudflaredInstalled && (
                      <button
                        type="button"
                        disabled={ds.tunnelBusy}
                        aria-label={`Share ${h.name}`}
                        title="Share via trycloudflare.com"
                        onClick={() => void ds.handleStartTunnel({ id: h.name, port: h.activePort ?? h.port })}
                        className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
                      >
                        <Globe className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Edit ${h.name}`}
                      onClick={() => openEditHostModal(h)}
                      className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    {h.name !== "default" && (
                      <button
                        type="button"
                        aria-label={`Delete ${h.name}`}
                        onClick={() => setDeleteHostTarget(h.name)}
                        className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-[10px] fc-mono text-[var(--fc-text-muted)] truncate">
                  {h.resolvedFramework} · {h.docRoot}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: DB */}
        {tab === "db" && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {status?.dbUi.adminerInstalled && (
                <button
                  type="button"
                  onClick={() => ds.openPreview(status.dbUi.adminerUrl)}
                  className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[10.5px] font-semibold"
                >
                  <Database className="w-3 h-3" />
                  Adminer
                </button>
              )}
              {status?.dbUi.phpmyadminInstalled && (
                <button
                  type="button"
                  onClick={() => ds.openPreview(status.dbUi.phpmyadminUrl)}
                  className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)] text-[10.5px] font-semibold"
                >
                  <Database className="w-3 h-3" />
                  phpMyAdmin
                </button>
              )}
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                MariaDB Schemas
              </span>
              <button
                type="button"
                disabled={!status?.services.mariadb.running}
                onClick={() => setNewDbOpen(true)}
                className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10.5px] font-semibold disabled:opacity-40"
              >
                <Plus className="w-3 h-3" />
                New DB
              </button>
            </div>

            {ds.dbError ? (
              <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] px-2 py-2 text-[11px] text-[var(--fc-text-muted)]">
                {ds.dbError}
              </div>
            ) : ds.databases.length === 0 ? (
              <div className="text-[11px] text-[var(--fc-text-muted)] px-1">No databases yet.</div>
            ) : (
              <div className="space-y-1">
                {ds.databases.map((db) => (
                  <div
                    key={db}
                    className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] px-2 py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="text-[11.5px] fc-mono text-[var(--fc-text-primary)] truncate">{db}</span>
                    {!["mysql", "information_schema", "performance_schema", "sys"].includes(db) && (
                      <button
                        type="button"
                        aria-label={`Drop ${db}`}
                        onClick={() => setDropDbTarget(db)}
                        className="fc-focus-ring p-0.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: LOGS */}
        {tab === "logs" && (
          <div className="space-y-2">
            <div className="flex items-center gap-1 overflow-x-auto fc-scroll-x pb-0.5">
              {logChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    ds.setLogService(chip.id);
                    if (chip.id === "host" && !ds.logHost && status?.effectiveHosts[0]) {
                      ds.setLogHost(status.effectiveHosts[0].name);
                    }
                  }}
                  className={`fc-focus-ring px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10px] font-semibold whitespace-nowrap shrink-0 border ${
                    ds.logService === chip.id
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40 text-[var(--fc-accent)]"
                      : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <pre className="max-h-56 overflow-y-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-2 text-[10px] fc-mono text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
              {ds.logLines.length > 0 ? ds.logLines.join("\n") : `No entries in ${ds.logFileName || `${ds.logService}.log`}.`}
            </pre>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await opencodeClient.clearDevServerLogs(ds.logService, ds.logHost || undefined);
                    ds.notify("Logs cleared", "success");
                    void ds.loadLogs(ds.logService, ds.logHost || undefined);
                  } catch (err) {
                    ds.notify(err instanceof Error ? err.message : "Clear failed", "danger");
                  }
                }}
                className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[10.5px] font-medium text-[var(--fc-text-primary)]"
              >
                Clear
              </button>
              {onAskAi && (
                <button
                  type="button"
                  onClick={() => {
                    const tail = ds.logLines.slice(-30).join("\n") || "(empty log)";
                    onAskAi(
                      `Analyze my FREE-CODE Dev Server (${ds.logService}) error log and suggest/apply the exact fix:\n\`\`\`\n${tail}\n\`\`\``,
                    );
                  }}
                  className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10.5px] font-semibold"
                >
                  <Sparkles className="w-3 h-3" />
                  Debug with AI
                </button>
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onExpandFullView}
          className="fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
        >
          <CheckCircle2 className="w-3 h-3" />
          Open Full Dev Server
        </button>
      </div>

      {/* Create / Edit Host Modal */}
      <Modal
        open={hostModalOpen}
        title={editingHost ? `Edit Host: ${editingHost.name}` : "New Virtual Host"}
        onClose={() => setHostModalOpen(false)}
      >
        <form noValidate onSubmit={(e) => void submitHost(e)} className="space-y-3">
          {!editingHost && (
            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">Host Slug</label>
              <input
                type="text"
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                placeholder="my-app"
                className="w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[12.5px] text-[var(--fc-text-primary)]"
              />
            </div>
          )}
          <div className="space-y-1">
            <div className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">Web Engine</div>
            <SegmentedControl<DevServerWebEngine>
              ariaLabel="Host web engine"
              value={hostEngine}
              options={[
                { value: "apache", label: "Apache" },
                { value: "nginx", label: "Nginx" },
                { value: "lighttpd", label: "Lighttpd" },
              ]}
              onChange={setHostEngine}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">
                Port (blank = auto)
              </label>
              <input
                type="number"
                value={hostPort}
                onChange={(e) => setHostPort(e.target.value)}
                placeholder="auto (8090+)"
                className="w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[12.5px] fc-mono text-[var(--fc-text-primary)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">SSL Port</label>
              <input
                type="number"
                value={hostSslPort}
                onChange={(e) => setHostSslPort(e.target.value)}
                placeholder="auto"
                className="w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[12.5px] fc-mono text-[var(--fc-text-primary)]"
              />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">Document Root</label>
              <button
                type="button"
                onClick={() => setFolderPickerTarget("host")}
                className="fc-focus-ring inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--fc-accent)] hover:underline"
              >
                <FolderOpen className="w-3 h-3" />
                Browse
              </button>
            </div>
            <input
              type="text"
              value={hostRoot}
              onChange={(e) => setHostRoot(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[12px] fc-mono text-[var(--fc-text-primary)]"
            />
          </div>
          <div className="space-y-1">
            <div className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">Framework</div>
            <SegmentedControl<DevServerFramework>
              ariaLabel="Host framework"
              value={hostFramework}
              options={[
                { value: "auto", label: "Auto" },
                { value: "laravel", label: "Laravel" },
                { value: "php", label: "PHP" },
              ]}
              onChange={setHostFramework}
            />
          </div>
          <CustomSwitch label="Enable SSL (HTTPS)" checked={hostSsl} onChange={setHostSsl} />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setHostModalOpen(false)}
              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
            >
              {editingHost ? "Save Changes" : "Create Host"}
            </button>
          </div>
        </form>
      </Modal>

      <DirectoryBrowserModal
        open={folderPickerTarget !== null}
        initialPath={
          folderPickerTarget === "host"
            ? hostRoot || status?.config.defaultRoot || "/storage/emulated/0"
            : status?.config.defaultRoot || "/storage/emulated/0"
        }
        onClose={() => setFolderPickerTarget(null)}
        onSelect={(selectedPath) => {
          const target = folderPickerTarget;
          setFolderPickerTarget(null);
          if (target === "host") {
            setHostRoot(selectedPath);
          } else if (target === "default") {
            void ds.handleSettingsPatch({ defaultRoot: selectedPath }, `Root changed to ${selectedPath}`);
          }
        }}
        onToast={onToast}
      />

      <Modal open={newDbOpen} title="Create Database" onClose={() => setNewDbOpen(false)}>
        <form noValidate onSubmit={(e) => void handleCreateDb(e)} className="space-y-3">
          <input
            type="text"
            value={newDbName}
            onChange={(e) => setNewDbName(e.target.value)}
            placeholder="my_app_db"
            className="w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[12.5px] fc-mono text-[var(--fc-text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewDbOpen(false)}
              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmActionModal
        open={Boolean(deleteHostTarget)}
        title="Delete Virtual Host"
        description={`Remove host "${deleteHostTarget}" from Dev Server config? Project files are NOT deleted.`}
        primaryLabel="Delete Host"
        tone="danger"
        onCancel={() => setDeleteHostTarget(null)}
        onPrimary={async () => {
          if (!deleteHostTarget) return;
          try {
            const res = await opencodeClient.deleteDevServerHost(deleteHostTarget);
            ds.setStatus(res.status);
            ds.notify(`Deleted host ${deleteHostTarget}`, "success");
          } catch (err) {
            ds.notify(err instanceof Error ? err.message : "Delete failed", "danger");
          } finally {
            setDeleteHostTarget(null);
          }
        }}
      />

      <ConfirmActionModal
        open={Boolean(dropDbTarget)}
        title="Drop Database"
        description={`Permanently drop MariaDB schema "${dropDbTarget}"? This cannot be undone.`}
        primaryLabel="Drop Database"
        tone="danger"
        onCancel={() => setDropDbTarget(null)}
        onPrimary={async () => {
          if (!dropDbTarget) return;
          try {
            const res = await opencodeClient.dropDevServerDatabase(dropDbTarget, true);
            if (res.ok) {
              ds.notify(`Dropped ${dropDbTarget}`, "success");
              void ds.loadDatabases();
            } else {
              ds.notify(res.error || "Drop failed", "danger");
            }
          } catch (err) {
            ds.notify(err instanceof Error ? err.message : "Drop failed", "danger");
          } finally {
            setDropDbTarget(null);
          }
        }}
      />
    </div>
  );
};
