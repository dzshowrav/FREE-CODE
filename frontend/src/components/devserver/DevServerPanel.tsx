import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Package,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { opencodeClient } from "../../api/opencodeClient";
import { nativeBridge } from "../../bridge/nativeBridge";
import type {
  DevServerEffectiveHost,
  DevServerFramework,
  DevServerInstallState,
  DevServerLogService,
  DevServerMode,
  DevServerPhpProfile,
  DevServerStatusSnapshot,
} from "../../types/opencode";
import { triggerHaptic } from "../../utils/haptics";
import { DirectoryBrowserModal } from "../DirectoryBrowserModal";
import { ConfirmActionModal } from "../ui/ConfirmActionModal";
import { CustomSwitch } from "../ui/CustomSwitch";
import { FullScreenView } from "../ui/FullScreenView";
import { Modal } from "../ui/Modal";
import { SegmentedControl } from "../ui/SegmentedControl";

interface DevServerPanelProps {
  open: boolean;
  onClose: () => void;
  onOpenSwitchEdition?: () => void;
  onSendDebugToAi?: (prompt: string) => void;
  onStatusSummaryChange?: (anyRunning: boolean) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

function baseName(p: string): string {
  const clean = p.replace(/[/\\]+$/, "");
  const parts = clean.split(/[/\\]/);
  return parts[parts.length - 1] || p;
}

export const DevServerPanel: React.FC<DevServerPanelProps> = ({
  open,
  onClose,
  onOpenSwitchEdition,
  onSendDebugToAi,
  onStatusSummaryChange,
  onToast,
}) => {
  const [status, setStatus] = useState<DevServerStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [installState, setInstallState] = useState<DevServerInstallState | null>(null);
  const [installOutput, setInstallOutput] = useState("");
  const [showInstallBox, setShowInstallBox] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Databases
  const [databases, setDatabases] = useState<string[]>([]);
  const [dbError, setDbError] = useState<string | null>(null);
  const [newDbOpen, setNewDbOpen] = useState(false);
  const [newDbName, setNewDbName] = useState("");
  const [sqlOpen, setSqlOpen] = useState(false);
  const [sqlDb, setSqlDb] = useState("");
  const [sqlQuery, setSqlQuery] = useState("SHOW TABLES;");
  const [sqlOutput, setSqlOutput] = useState("");
  const [pwOpen, setPwOpen] = useState(false);
  const [pwInput, setPwInput] = useState("");
  const [dropDbTarget, setDropDbTarget] = useState<string | null>(null);

  // Virtual hosts
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [editingHost, setEditingHost] = useState<DevServerEffectiveHost | null>(null);
  const [hostName, setHostName] = useState("");
  const [hostPort, setHostPort] = useState("8081");
  const [hostRoot, setHostRoot] = useState("");
  const [hostSsl, setHostSsl] = useState(false);
  const [hostFramework, setHostFramework] = useState<DevServerFramework>("auto");
  const [deleteHostTarget, setDeleteHostTarget] = useState<string | null>(null);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [tunnelBusy, setTunnelBusy] = useState(false);

  // Logs
  const [logService, setLogService] = useState<DevServerLogService>("apache");
  const [logHost, setLogHost] = useState("");
  const [logLines, setLogLines] = useState<string[]>([]);
  const [logFileName, setLogFileName] = useState("");

  const notify = useCallback(
    (msg: string, tone: "info" | "success" | "caution" | "danger" = "info") => {
      onToast?.(msg, tone);
    },
    [onToast],
  );

  const loadDatabases = useCallback(async () => {
    try {
      const res = await opencodeClient.listDevServerDatabases();
      if (res.ok) {
        setDatabases(res.databases);
        setDbError(null);
      } else {
        setDbError(res.error || "MariaDB not running");
      }
    } catch {
      setDbError("MariaDB unavailable");
    }
  }, []);

  const loadLogs = useCallback(
    async (svc: DevServerLogService, host?: string) => {
      try {
        const res = await opencodeClient.getDevServerLogs(svc, host, 120);
        setLogFileName(res.path);
        setLogLines(res.lines);
      } catch {
        setLogLines([]);
      }
    },
    [],
  );

  const refreshStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const snap = await opencodeClient.getDevServerStatus();
        setStatus(snap);
        if (snap.lastInstall) {
          setInstallState(snap.lastInstall);
          if (snap.lastInstall.running || snap.lastInstall.error) {
            setShowInstallBox(true);
          }
        }
        setError(null);
        const anyRunning =
          snap.services.apache.running ||
          snap.services["php-fpm"].running ||
          snap.services.mariadb.running ||
          snap.services.lite.running;
        onStatusSummaryChange?.(anyRunning);
        if (snap.services.mariadb.running) {
          void loadDatabases();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load Dev Server status");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [loadDatabases, onStatusSummaryChange],
  );

  useEffect(() => {
    if (!open) return;
    void refreshStatus();
    void loadLogs(logService, logHost || undefined);
  }, [open, refreshStatus, loadLogs, logService, logHost]);

  // 100% live bidirectional sync from UI, AI MCP tools, or Terminal `dds` CLI
  useEffect(() => {
    if (!open) return;
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ action?: string; lastInstall?: DevServerInstallState }>).detail;
      if (detail?.lastInstall) {
        setInstallState(detail.lastInstall);
        setShowInstallBox(true);
      }
      if (detail?.action === "install.progress") {
        // Stream directly from SSE payload without hammering /status on every line
        return;
      }
      void refreshStatus(true);
      void loadLogs(logService, logHost || undefined);
    };
    window.addEventListener("freecode:devserver-updated", handler);
    return () => window.removeEventListener("freecode:devserver-updated", handler);
  }, [open, refreshStatus, loadLogs, logService, logHost]);

  const runAction = async (
    action: "start" | "start-ssl" | "stop" | "restart" | "reload",
    target: "all" | "apache" | "php-fpm" | "mariadb" | "lite" = "all",
  ) => {
    setBusy(true);
    triggerHaptic("tap");
    try {
      const res = await opencodeClient.controlDevServerService(action, target);
      setStatus(res.status);
      notify(res.message, res.ok ? "success" : "caution");
      if (res.status.services.mariadb.running) void loadDatabases();
      if (
        res.ok &&
        res.openUrl &&
        (action === "start" || action === "start-ssl") &&
        res.status.config.autoOpenBrowser !== false
      ) {
        nativeBridge.openExternalUrl(res.openUrl);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Service action failed", "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleExtractOfflinePack = async () => {
    setExtracting(true);
    setInstallOutput("");
    setShowInstallBox(true);
    setInstallState({
      running: true,
      percent: 15,
      step: "Extracting bundled offline pack...",
      total: 1,
      lines: ["Reading offline Dev Server assets from APK..."],
      error: null,
      ok: null,
      updatedAt: Date.now(),
    });
    triggerHaptic("confirm");
    try {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
      const res = nativeBridge.extractDevServerPack();
      if (res.ok) {
        setInstallState({
          running: false,
          percent: 100,
          step: res.extracted ? "Offline pack extracted" : "Offline pack already up to date",
          total: 1,
          lines: [res.message],
          error: null,
          ok: true,
          updatedAt: Date.now(),
        });
        notify(res.message, "success");
        await refreshStatus(false);
      } else {
        setInstallOutput(res.message);
        setInstallState({
          running: false,
          percent: 0,
          step: "Offline extraction failed",
          total: 1,
          lines: [res.message],
          error: res.message,
          ok: false,
          updatedAt: Date.now(),
        });
        notify(res.message, "danger");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Offline extraction failed";
      setInstallOutput(msg);
      setInstallState({
        running: false,
        percent: 0,
        step: "Offline extraction failed",
        total: 1,
        lines: [msg],
        error: msg,
        ok: false,
        updatedAt: Date.now(),
      });
      notify(msg, "danger");
    } finally {
      setExtracting(false);
    }
  };

  const handleInstallMissing = async () => {
    if (!status) return;
    const pkgs = status.pack.missingPackages;
    if (pkgs.length === 0) {
      notify("All Dev Server packages & DB UI tools are already installed.", "info");
      return;
    }
    setBusy(true);
    setInstalling(true);
    setInstallOutput("");
    setShowInstallBox(true);
    setInstallState({
      running: true,
      percent: 5,
      step: `Installing ${pkgs.join(", ")}`,
      total: pkgs.length,
      lines: [`Starting installer for: ${pkgs.join(", ")}`],
      error: null,
      ok: null,
      updatedAt: Date.now(),
    });
    triggerHaptic("confirm");
    try {
      const res = await opencodeClient.installDevServerStack(pkgs);
      setStatus(res.status);
      if (res.status.lastInstall) {
        setInstallState(res.status.lastInstall);
      }
      if (res.ok) {
        setInstallOutput(res.output || "");
        notify(`Installed: ${res.installed.join(", ")}`, "success");
      } else {
        const errText = (res.error || res.output || "Install failed — check output below").trim();
        setInstallOutput(res.output || errText);
        setInstallState((prev) => ({
          running: false,
          percent: prev?.percent ?? 5,
          step: "Install failed",
          total: prev?.total ?? pkgs.length,
          lines: prev?.lines?.length ? prev.lines : errText.split(/\r?\n/).slice(-40),
          error: errText.split(/\r?\n/).filter(Boolean).pop() || "Install failed",
          ok: false,
          updatedAt: Date.now(),
        }));
        const shortErr = errText.split(/\r?\n/).filter(Boolean).pop() || "Install failed";
        notify(`Install failed: ${shortErr.slice(0, 120)}`, "danger");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Install failed";
      setInstallOutput(msg);
      setInstallState((prev) => ({
        running: false,
        percent: prev?.percent ?? 0,
        step: "Install failed",
        total: prev?.total ?? pkgs.length,
        lines: [...(prev?.lines ?? []), msg],
        error: msg,
        ok: false,
        updatedAt: Date.now(),
      }));
      notify(msg, "danger");
    } finally {
      setInstalling(false);
      setBusy(false);
    }
  };

  const handleSettingsPatch = async (
    patch: Parameters<typeof opencodeClient.updateDevServerSettings>[0],
    msg: string,
  ) => {
    setBusy(true);
    triggerHaptic("tick");
    try {
      const res = await opencodeClient.updateDevServerSettings(patch);
      setStatus(res.data);
      notify(msg, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Settings update failed", "danger");
    } finally {
      setBusy(false);
    }
  };

  const openPreview = (url: string) => {
    nativeBridge.openExternalUrl(url);
  };

  const openNewHost = () => {
    setEditingHost(null);
    const nextPort = status ? Math.max(...status.effectiveHosts.map((h) => h.port), 8080) + 1 : 8081;
    setHostName("");
    setHostPort(String(nextPort));
    setHostRoot(status?.config.defaultRoot || "");
    setHostSsl(false);
    setHostFramework("auto");
    setHostModalOpen(true);
  };

  const openEditHost = (h: DevServerEffectiveHost) => {
    setEditingHost(h);
    setHostName(h.name);
    setHostPort(String(h.port));
    setHostRoot(h.root);
    setHostSsl(h.ssl);
    setHostFramework(h.framework);
    setHostModalOpen(true);
  };

  const submitHost = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingHost) {
        const res = await opencodeClient.updateDevServerHost(editingHost.name, {
          port: Number(hostPort),
          root: hostRoot,
          ssl: hostSsl,
          framework: hostFramework,
        });
        setStatus(res.status);
        notify(`Updated host ${editingHost.name}`, "success");
      } else {
        const res = await opencodeClient.createDevServerHost({
          name: hostName,
          port: Number(hostPort),
          root: hostRoot,
          ssl: hostSsl,
          framework: hostFramework,
        });
        setStatus(res.status);
        notify(`Created host ${hostName}`, "success");
      }
      setHostModalOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Host save failed", "danger");
    }
  };

  const displayEdition = "ALL-IN-ONE";
  const isInstallRunning = installing || Boolean(installState?.running);
  const canExtractOfflinePack =
    Boolean(status && status.pack.missingPackages.length > 0) && nativeBridge.isAndroidHost();
  const anyRunning = Boolean(
    status &&
      (status.services.apache.running ||
        status.services.nginx?.running ||
        status.services.lighttpd?.running ||
        status.services["php-fpm"].running ||
        status.services.mariadb.running ||
        status.services.lite.running),
  );

  const serviceList = status
    ? [
        { label: "Apache", svc: status.services.apache },
        ...(status.services.nginx ? [{ label: "Nginx", svc: status.services.nginx }] : []),
        ...(status.services.lighttpd ? [{ label: "Lighttpd", svc: status.services.lighttpd }] : []),
        { label: "PHP-FPM", svc: status.services["php-fpm"] },
        { label: "MariaDB", svc: status.services.mariadb },
      ]
    : [];

  return (
    <FullScreenView
      open={open}
      title="Dev Server"
      subtitle="Apache2 · Nginx · Lighttpd · PHP-FPM · MariaDB · SSL"
      onClose={onClose}
      headerActions={
        <button
          type="button"
          aria-label="Refresh Dev Server status"
          onClick={() => void refreshStatus()}
          className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      }
    >
      <div className="max-w-3xl mx-auto p-3 sm:p-4 space-y-4">
        {error && (
          <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-danger)]/40 bg-[var(--fc-danger-soft)] px-3 py-2 text-[12px] text-[var(--fc-danger)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 1. Hero Control Card */}
        <div
          className="relative"
          style={{
            ["--fc-work-radius" as string]: "16px",
            ["--fc-work-inner-bg" as string]: "var(--fc-bg-surface)",
          }}
        >
          {busy && <span className="fc-work-ring is-working" aria-hidden="true" />}
          <section
            aria-label="Dev Server controls"
            className={`relative z-[2] rounded-[16px] border p-4 space-y-3.5 ${
              busy
                ? "bg-transparent border-transparent"
                : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <Server className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                  Local Stack Status
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] border text-[10.5px] font-semibold ${
                  status?.config.bindMode === "lan"
                    ? "border-[var(--fc-caution)]/45 bg-[var(--fc-caution-soft)] text-[var(--fc-caution)]"
                    : "border-[var(--fc-accent)]/35 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                }`}
              >
                {status?.config.bindMode === "lan" ? (
                  <>
                    <Globe className="w-3 h-3" />
                    <span>LAN Share</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3" />
                    <span>Localhost Only</span>
                  </>
                )}
              </span>
            </div>

            {status?.config.bindMode === "lan" && (
              <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] px-2.5 py-2 text-[11.5px] text-[var(--fc-caution)] flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>
                  Exposed on <code>0.0.0.0</code>. Keep a strong MariaDB root password on shared Wi-Fi networks.
                </span>
              </div>
            )}

            {/* 3 crisp status dots */}
            <div className="grid grid-cols-3 gap-2">
              {serviceList.map(({ label, svc }) => (
                <div
                  key={svc.id}
                  title={svc.pid ? `PID ${svc.pid}` : svc.installed ? "Stopped" : "Not installed"}
                  className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] px-2.5 py-2 space-y-0.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        svc.running
                          ? "bg-emerald-500 animate-pulse"
                          : svc.installed
                            ? "bg-[var(--fc-text-muted)]"
                            : "bg-[var(--fc-danger)]/70"
                      }`}
                    />
                    <span className="text-[12px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {label}
                    </span>
                  </div>
                  <div className="text-[10.5px] fc-mono text-[var(--fc-text-muted)] truncate">
                    {svc.version ? `v${svc.version}` : svc.installed ? "installed" : "missing"}
                  </div>
                </div>
              ))}
            </div>

            {/* Mode toggle */}
            <SegmentedControl<DevServerMode>
              ariaLabel="Execution mode"
              value={status?.config.mode ?? "lamp"}
              options={[
                { value: "lamp", label: "Full LAMP" },
                { value: "lite", label: "Lite (php -S)" },
              ]}
              onChange={(mode) => void handleSettingsPatch({ mode }, `Switched mode to ${mode}`)}
            />

            {/* Quick action buttons */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction("start")}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                Start
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction("start-ssl")}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[12px] font-medium hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                SSL
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction("restart")}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[12px] font-medium hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Restart
              </button>
              <button
                type="button"
                disabled={busy || !anyRunning}
                onClick={() => void runAction("stop")}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[var(--fc-danger)] text-[12px] font-medium disabled:opacity-50"
              >
                <Square className="w-3.5 h-3.5" />
                Stop
              </button>
            </div>
          </section>
        </div>

        {/* 2. Edition & Stack Health Card */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Stack Health &amp; Controls
              </h2>
              <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[10px] font-semibold text-[var(--fc-accent)]">
                {displayEdition}
              </span>
            </div>
          </div>

          <CustomSwitch
            label="Auto-open browser on Start"
            description="Opens active URL in your default Android browser"
            checked={status?.config.autoOpenBrowser !== false}
            onChange={(autoOpenBrowser) =>
              void handleSettingsPatch(
                { autoOpenBrowser },
                autoOpenBrowser ? "Auto-open browser enabled" : "Auto-open browser disabled",
              )
            }
          />

          <CustomSwitch
            label="Allow LAN sharing (0.0.0.0)"
            description="Off = safe 127.0.0.1 loopback only"
            checked={status?.config.bindMode === "lan"}
            onChange={(lan) =>
              void handleSettingsPatch(
                { bindMode: lan ? "lan" : "localhost" },
                lan ? "LAN sharing enabled" : "Locked to localhost only",
              )
            }
          />

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[12px] text-[var(--fc-text-secondary)]">PHP Profile</span>
            <SegmentedControl<DevServerPhpProfile>
              ariaLabel="PHP profile"
              value={status?.config.phpProfile ?? "laravel-dev"}
              options={[
                { value: "laravel-dev", label: "Laravel Dev" },
                { value: "hardened", label: "Hardened" },
              ]}
              onChange={(phpProfile) =>
                void handleSettingsPatch({ phpProfile }, `PHP profile set to ${phpProfile}`)
              }
            />
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-[var(--fc-border)]">
            <span className="text-[11.5px] text-[var(--fc-text-muted)]">
              SSL cert: {status?.ssl.exists ? (status.ssl.expiresSoon ? "Expiring soon" : "Valid") : "Not generated"}
              {status?.composerVersion ? ` · Composer v${status.composerVersion}` : ""}
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={busy || extracting || isInstallRunning}
                onClick={() => void handleSettingsPatch({ renewSsl: true }, "SSL certificate renewed")}
                className="fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11.5px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
              >
                Renew SSL
              </button>
              {canExtractOfflinePack && (
                <button
                  type="button"
                  disabled={busy || extracting || isInstallRunning}
                  onClick={() => void handleExtractOfflinePack()}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[11.5px] font-semibold disabled:opacity-60"
                >
                  {extracting ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Package className="w-3 h-3" />
                  )}
                  {extracting ? "Extracting..." : "Extract Offline Pack"}
                </button>
              )}
              {status && status.pack.missingPackages.length > 0 && (
                <button
                  type="button"
                  disabled={busy || extracting || isInstallRunning}
                  onClick={() => void handleInstallMissing()}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-70"
                >
                  {isInstallRunning ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Download className="w-3 h-3" />
                  )}
                  {isInstallRunning
                    ? `Installing... ${installState?.percent ?? 0}%`
                    : `Install Stack (${status.pack.missingPackages.length})`}
                </button>
              )}
            </div>
          </div>

          {showInstallBox && (isInstallRunning || installState?.error || installOutput || (installState && installState.lines.length > 0)) && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <div className="flex items-center gap-1.5 min-w-0 font-medium text-[var(--fc-text-primary)]">
                  {isInstallRunning || extracting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--fc-accent)] shrink-0" />
                  ) : installState?.error ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--fc-danger)] shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  )}
                  <span className="truncate">{installState?.step || "Stack progress"}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="fc-mono text-[10.5px] text-[var(--fc-text-muted)]">
                    {installState?.percent ?? 0}%
                  </span>
                  {!isInstallRunning && !extracting && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowInstallBox(false);
                        setInstallOutput("");
                      }}
                      className="fc-focus-ring text-[10.5px] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--fc-bg-hover)] overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    installState?.error
                      ? "bg-[var(--fc-danger)]"
                      : installState?.ok
                        ? "bg-emerald-500"
                        : "bg-[var(--fc-accent)]"
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, installState?.percent ?? 0))}%` }}
                />
              </div>
              {installState?.error && (
                <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-danger)]/35 bg-[var(--fc-danger-soft)] px-2 py-1.5 text-[11px] text-[var(--fc-danger)] break-words">
                  {installState.error}
                </div>
              )}
              <pre className="max-h-36 overflow-y-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-2 text-[10.5px] fc-mono text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
                {(installState?.lines?.length ? installState.lines.join("\n") : installOutput) || "Waiting for installer output..."}
              </pre>
            </div>
          )}

          {/* Public Tunnel (trycloudflare.com — on-demand ~6.5 MB) */}
          <div className="pt-2 border-t border-[var(--fc-border)] space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <Globe className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                <span className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
                  Public Tunnel (trycloudflare.com)
                </span>
              </div>
              {status?.cloudflared?.installed ? (
                <button
                  type="button"
                  disabled={tunnelBusy}
                  onClick={() => {
                    void (async () => {
                      setTunnelBusy(true);
                      try {
                        const res = await opencodeClient.startDevServerTunnel({});
                        setStatus(res.status);
                        notify(res.ok && res.tunnel?.publicUrl ? `Tunnel live: ${res.tunnel.publicUrl}` : res.error || "Tunnel failed", res.ok ? "success" : "danger");
                        if (res.warning) notify(res.warning, "caution");
                      } catch (err) {
                        notify(err instanceof Error ? err.message : "Tunnel failed", "danger");
                      } finally {
                        setTunnelBusy(false);
                      }
                    })();
                  }}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-60"
                >
                  {tunnelBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
                  Share Public
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || isInstallRunning}
                  onClick={() => {
                    void (async () => {
                      setBusy(true);
                      setInstalling(true);
                      setShowInstallBox(true);
                      try {
                        const res = await opencodeClient.installDevServerStack(["cloudflared"]);
                        setStatus(res.status);
                        if (res.status.lastInstall) setInstallState(res.status.lastInstall);
                        notify(res.ok ? "Installed cloudflared" : res.error || "Install failed", res.ok ? "success" : "danger");
                      } catch (err) {
                        notify(err instanceof Error ? err.message : "Install failed", "danger");
                      } finally {
                        setInstalling(false);
                        setBusy(false);
                      }
                    })();
                  }}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[11.5px] font-semibold disabled:opacity-60"
                >
                  <Download className="w-3 h-3" />
                  Install cloudflared (~6.5 MB)
                </button>
              )}
            </div>
            {(status?.tunnels ?? []).length > 0 && (
              <div className="space-y-1.5">
                {(status?.tunnels ?? []).map((t) => (
                  <div
                    key={t.id}
                    className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[10.5px] font-semibold text-[var(--fc-caution)]">
                        Public · {t.id} (:{t.targetPort})
                      </div>
                      {t.publicUrl && (
                        <div className="text-[11px] fc-mono text-[var(--fc-text-primary)] truncate">
                          {t.publicUrl}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {t.publicUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() => void nativeBridge.writeClipboard(t.publicUrl!).then((ok) => notify(ok ? "Copied URL" : "Copy failed", ok ? "success" : "danger"))}
                            className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
                            aria-label={`Copy ${t.id} tunnel URL`}
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openPreview(t.publicUrl!)}
                            className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)]"
                            aria-label={`Open ${t.id} tunnel URL`}
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void opencodeClient.stopDevServerTunnel(t.id).then((res) => {
                            setStatus(res.status);
                            notify(`Tunnel ${t.id} stopped`, "info");
                          });
                        }}
                        className="fc-focus-ring px-2 py-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[var(--fc-danger)] text-[10.5px] font-semibold"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 3. Virtual Hosts Section */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Virtual Hosts
              </h2>
            </div>
            <button
              type="button"
              onClick={openNewHost}
              className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[11.5px] font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              New Host
            </button>
          </div>

          <div className="space-y-2">
            {(status?.effectiveHosts ?? []).map((h) => (
              <div
                key={h.name}
                className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[12.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {h.name}
                    </span>
                    <span className="text-[11px] fc-mono text-[var(--fc-text-muted)]">:{h.port}</span>
                    {h.ssl && (
                      <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-emerald-500/15 text-emerald-500 text-[9.5px] font-semibold">
                        SSL
                      </span>
                    )}
                    {h.resolvedFramework === "laravel" && (
                      <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[9.5px] font-semibold">
                        Laravel
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Preview ${h.name}`}
                      onClick={() => openPreview(h.ssl ? h.sslUrl : h.url)}
                      className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${h.name}`}
                      onClick={() => openEditHost(h)}
                      className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {h.name !== "default" && (
                      <button
                        type="button"
                        aria-label={`Delete ${h.name}`}
                        onClick={() => setDeleteHostTarget(h.name)}
                        className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate" title={h.docRoot}>
                  {baseName(h.docRoot)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Databases Card */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Databases
              </h2>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {status?.dbUi.adminerInstalled && (
                <button
                  type="button"
                  onClick={() => openPreview(status.dbUi.adminerUrl)}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11px] font-medium text-[var(--fc-text-primary)]"
                >
                  <ExternalLink className="w-3 h-3" />
                  Open Adminer
                </button>
              )}
              {status?.dbUi.phpmyadminInstalled && (
                <button
                  type="button"
                  onClick={() => openPreview(status.dbUi.phpmyadminUrl)}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11px] font-medium text-[var(--fc-text-primary)]"
                >
                  <ExternalLink className="w-3 h-3" />
                  Open phpMyAdmin
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setNewDbName("");
                setNewDbOpen(true);
              }}
              className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[11.5px] font-semibold"
            >
              <Plus className="w-3 h-3" />
              Create DB
            </button>
            <button
              type="button"
              onClick={() => {
                setSqlOutput("");
                setSqlOpen(true);
              }}
              className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11.5px] font-medium text-[var(--fc-text-primary)]"
            >
              <Terminal className="w-3 h-3" />
              SQL Runner
            </button>
            <button
              type="button"
              onClick={() => {
                setPwInput("");
                setPwOpen(true);
              }}
              className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11.5px] font-medium text-[var(--fc-text-primary)]"
            >
              <KeyRound className="w-3 h-3" />
              {status?.config.mariadbRootPasswordSet ? "Change Root Password" : "Set Root Password"}
            </button>
          </div>

          {dbError ? (
            <p className="text-[11.5px] text-[var(--fc-text-muted)]">{dbError}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {databases.map((db) => (
                <span
                  key={db}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11.5px] fc-mono text-[var(--fc-text-primary)]"
                >
                  <span>{db}</span>
                  {!["mysql", "information_schema", "performance_schema", "sys"].includes(db) && (
                    <button
                      type="button"
                      aria-label={`Drop ${db}`}
                      onClick={() => setDropDbTarget(db)}
                      className="text-[var(--fc-danger)] hover:opacity-80"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* 5. Live Log Viewer */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
              Live Logs {logFileName ? `· ${logFileName}` : ""}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(logLines.join("\n"));
                  notify("Logs copied", "success");
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11px] font-medium text-[var(--fc-text-primary)]"
              >
                <Copy className="w-3 h-3" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    try {
                      await opencodeClient.clearDevServerLogs(logService, logHost || undefined);
                      setLogLines([]);
                      notify("Logs cleared", "info");
                    } catch (err) {
                      notify(err instanceof Error ? err.message : "Failed to clear logs", "danger");
                    }
                  })();
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-danger)]"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
              {onSendDebugToAi && (
                <button
                  type="button"
                  onClick={() => {
                    const tail = logLines.slice(-60).join("\n") || "(empty log)";
                    onClose();
                    onSendDebugToAi(`Please debug these FREE-CODE Dev Server (${logService}) logs:\n\n\`\`\`\n${tail}\n\`\`\``);
                  }}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold"
                >
                  <Sparkles className="w-3 h-3" />
                  Send to AI to Debug
                </button>
              )}
            </div>
          </div>

          <SegmentedControl<DevServerLogService>
            ariaLabel="Log source"
            value={logService}
            options={[
              { value: "apache", label: "Apache" },
              { value: "nginx", label: "Nginx" },
              { value: "lighttpd", label: "Lighttpd" },
              { value: "php-fpm", label: "PHP-FPM" },
              { value: "mariadb", label: "MariaDB" },
              { value: "cloudflared", label: "Tunnel" },
              { value: "host", label: "Host" },
            ]}
            onChange={(svc) => {
              setLogService(svc);
              if (svc === "host") {
                const firstHost = status?.effectiveHosts[0]?.name || "default";
                setLogHost(firstHost);
              } else {
                setLogHost("");
              }
            }}
          />

          {logService === "host" && (status?.effectiveHosts.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Select virtual host log">
              {status!.effectiveHosts.map((h) => (
                <button
                  key={h.name}
                  type="button"
                  onClick={() => setLogHost(h.name)}
                  className={`fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] border text-[11px] fc-mono ${
                    (logHost || status!.effectiveHosts[0].name) === h.name
                      ? "border-[var(--fc-accent)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] font-semibold"
                      : "border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {h.name}
                </button>
              ))}
            </div>
          )}

          <pre className="fc-mono fc-selectable text-[11px] leading-relaxed p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] max-h-[220px] overflow-auto whitespace-pre-wrap">
            {logLines.length > 0 ? logLines.join("\n") : "No log entries yet."}
          </pre>
        </section>
      </div>

      {/* Host Create / Edit Modal */}
      <Modal
        open={hostModalOpen}
        title={editingHost ? `Edit Host: ${editingHost.name}` : "New Virtual Host"}
        onClose={() => setHostModalOpen(false)}
      >
        <form noValidate onSubmit={(e) => void submitHost(e)} className="space-y-3">
          {!editingHost && (
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[var(--fc-text-secondary)]">Slug name</span>
              <input
                required
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                placeholder="shop"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)]"
              />
            </label>
          )}
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[var(--fc-text-secondary)]">Port (1024-65535)</span>
            <input
              required
              type="number"
              min={1024}
              max={65535}
              value={hostPort}
              onChange={(e) => setHostPort(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)]"
            />
          </label>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-[var(--fc-text-secondary)]">Document root (absolute path)</span>
              <button
                type="button"
                onClick={() => setFolderPickerOpen(true)}
                className="fc-focus-ring inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--fc-accent)] hover:underline"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Browse Folder
              </button>
            </div>
            <input
              required
              value={hostRoot}
              onChange={(e) => setHostRoot(e.target.value)}
              placeholder="/storage/emulated/0/my-laravel"
              className="w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[13px] fc-mono text-[var(--fc-text-primary)]"
            />
            <span className="block text-[10.5px] text-[var(--fc-text-muted)]">
              Auto mode serves <code>&lt;root&gt;/public/</code> automatically when Laravel <code>artisan</code> + <code>public/index.php</code> exist.
            </span>
            {status?.config.defaultRoot && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setHostRoot(status.config.defaultRoot)}
                  className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[10.5px] fc-mono text-[var(--fc-text-secondary)]"
                >
                  Use default htdocs
                </button>
                <button
                  type="button"
                  onClick={() => setHostRoot(`${status.config.defaultRoot}/${hostName || "app"}`)}
                  className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[10.5px] fc-mono text-[var(--fc-text-secondary)]"
                >
                  Use htdocs/{hostName || "app"}
                </button>
              </div>
            )}
          </div>
          <div className="space-y-1">
            <span className="text-[12px] font-medium text-[var(--fc-text-secondary)]">Framework</span>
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
          <CustomSwitch
            label="Enable HTTPS (SSL)"
            description="Uses local TLS 1.2/1.3 localhost certificate"
            checked={hostSsl}
            onChange={setHostSsl}
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setHostModalOpen(false)}
              className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-secondary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
            >
              Save Host
            </button>
          </div>
        </form>
      </Modal>

      {/* Create DB Modal */}
      <Modal open={newDbOpen} title="Create Database" onClose={() => setNewDbOpen(false)}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void (async () => {
              try {
                const res = await opencodeClient.createDevServerDatabase(newDbName);
                notify(res.ok ? `Created DB ${res.name}` : res.error || "DB create failed", res.ok ? "success" : "danger");
                if (res.ok) {
                  setNewDbOpen(false);
                  void loadDatabases();
                }
              } catch (err) {
                notify(err instanceof Error ? err.message : "DB create failed", "danger");
              }
            })();
          }}
          className="space-y-3"
        >
          <input
            required
            value={newDbName}
            onChange={(e) => setNewDbName(e.target.value)}
            placeholder="my_app_db"
            className="w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[13px] fc-mono text-[var(--fc-text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setNewDbOpen(false)} className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px]">
              Cancel
            </button>
            <button type="submit" className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold">
              Create
            </button>
          </div>
        </form>
      </Modal>

      {/* SQL Runner Modal */}
      <Modal open={sqlOpen} title="Quick SQL Runner" onClose={() => setSqlOpen(false)}>
        <div className="space-y-3">
          <input
            value={sqlDb}
            onChange={(e) => setSqlDb(e.target.value)}
            placeholder="Database (optional)"
            className="w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[12.5px] fc-mono text-[var(--fc-text-primary)]"
          />
          <textarea
            rows={4}
            value={sqlQuery}
            onChange={(e) => setSqlQuery(e.target.value)}
            className="w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[12.5px] fc-mono text-[var(--fc-text-primary)]"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  try {
                    const res = await opencodeClient.runDevServerSql(sqlQuery, sqlDb || undefined);
                    setSqlOutput(res.ok ? res.output || "(0 rows)" : res.error || "Query failed");
                  } catch (err) {
                    setSqlOutput(err instanceof Error ? err.message : "Query failed");
                  }
                })();
              }}
              className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
            >
              Run SQL
            </button>
          </div>
          {sqlOutput && (
            <pre className="fc-mono text-[11px] p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] max-h-[180px] overflow-auto">
              {sqlOutput}
            </pre>
          )}
        </div>
      </Modal>

      {/* MariaDB Root Password Modal */}
      <Modal open={pwOpen} title="MariaDB Root Password" onClose={() => setPwOpen(false)}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void (async () => {
              try {
                const res = await opencodeClient.setMariaDbRootPassword(pwInput);
                notify(res.ok ? "Root password updated" : res.error || "Failed", res.ok ? "success" : "danger");
                if (res.ok) {
                  setPwOpen(false);
                  void refreshStatus(true);
                }
              } catch (err) {
                notify(err instanceof Error ? err.message : "Failed", "danger");
              }
            })();
          }}
          className="space-y-3"
        >
          {status?.config.bindMode === "lan" && !status.config.mariadbRootPasswordSet && (
            <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/45 bg-[var(--fc-caution-soft)] px-2.5 py-2 text-[11.5px] text-[var(--fc-caution)] flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>
                <strong>LAN Share is enabled</strong> without a root password. Set a strong password before exposing services on shared Wi-Fi.
              </span>
            </div>
          )}
          <input
            type="password"
            value={pwInput}
            onChange={(e) => setPwInput(e.target.value)}
            placeholder="New root password"
            className="w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPwOpen(false)} className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px]">
              Cancel
            </button>
            <button type="submit" className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold">
              Update Password
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmActionModal
        open={Boolean(deleteHostTarget)}
        title={`Delete host "${deleteHostTarget}"?`}
        description="Apache config will reload. Your project files on disk are NOT deleted."
        tone="danger"
        primaryLabel="Delete Host"
        primaryTone="danger"
        onCancel={() => setDeleteHostTarget(null)}
        onPrimary={() => {
          const target = deleteHostTarget;
          setDeleteHostTarget(null);
          if (!target) return;
          void (async () => {
            try {
              const res = await opencodeClient.deleteDevServerHost(target);
              setStatus(res.status);
              notify(`Deleted host ${target}`, "success");
            } catch (err) {
              notify(err instanceof Error ? err.message : "Delete failed", "danger");
            }
          })();
        }}
      />

      <ConfirmActionModal
        open={Boolean(dropDbTarget)}
        title={`Drop database "${dropDbTarget}"?`}
        description="This permanently deletes all tables and data inside this database."
        tone="danger"
        primaryLabel="Drop Database"
        primaryTone="danger"
        onCancel={() => setDropDbTarget(null)}
        onPrimary={() => {
          const target = dropDbTarget;
          setDropDbTarget(null);
          if (!target) return;
          void (async () => {
            try {
              const res = await opencodeClient.dropDevServerDatabase(target, true);
              notify(res.ok ? `Dropped ${res.name}` : res.error || "Drop failed", res.ok ? "success" : "danger");
              void loadDatabases();
            } catch (err) {
              notify(err instanceof Error ? err.message : "Drop failed", "danger");
            }
          })();
        }}
      />
      <DirectoryBrowserModal
        open={folderPickerOpen}
        initialPath={hostRoot || status?.config.defaultRoot || "/storage/emulated/0"}
        onClose={() => setFolderPickerOpen(false)}
        onSelect={(selectedPath) => {
          setFolderPickerOpen(false);
          setHostRoot(selectedPath);
        }}
        onToast={onToast}
      />
    </FullScreenView>
  );
};
