import { useCallback, useEffect, useState } from "react";
import { opencodeClient } from "../../api/opencodeClient";
import { nativeBridge } from "../../bridge/nativeBridge";
import type {
  DevServerInstallState,
  DevServerLogService,
  DevServerServiceAction,
  DevServerServiceTarget,
  DevServerStatusSnapshot,
} from "../../types/opencode";
import { triggerHaptic } from "../../utils/haptics";

export function isAnyDevServerRunning(snap: DevServerStatusSnapshot | null): boolean {
  if (!snap) return false;
  return Boolean(
    snap.services.apache.running ||
      snap.services.nginx?.running ||
      snap.services.lighttpd?.running ||
      snap.services.lite.running ||
      snap.services["php-fpm"].running ||
      snap.services.mariadb.running,
  );
}

export interface UseDevServerOptions {
  active: boolean;
  onStatusSummaryChange?: (anyRunning: boolean) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export function useDevServer({ active, onStatusSummaryChange, onToast }: UseDevServerOptions) {
  const [status, setStatus] = useState<DevServerStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [installState, setInstallState] = useState<DevServerInstallState | null>(null);
  const [installOutput, setInstallOutput] = useState("");
  const [showInstallBox, setShowInstallBox] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [databases, setDatabases] = useState<string[]>([]);
  const [dbError, setDbError] = useState<string | null>(null);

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

  const loadLogs = useCallback(async (svc: DevServerLogService, host?: string) => {
    try {
      const res = await opencodeClient.getDevServerLogs(svc, host, 120);
      setLogFileName(res.path);
      setLogLines(res.lines);
    } catch {
      setLogLines([]);
    }
  }, []);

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
        onStatusSummaryChange?.(isAnyDevServerRunning(snap));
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
    if (!active) return;
    void refreshStatus();
    void loadLogs(logService, logHost || undefined);
  }, [active, refreshStatus, loadLogs, logService, logHost]);

  useEffect(() => {
    if (!active) return;
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ action?: string; lastInstall?: DevServerInstallState }>).detail;
      if (detail?.lastInstall) {
        setInstallState(detail.lastInstall);
        setShowInstallBox(true);
      }
      if (detail?.action === "install.progress") {
        return;
      }
      void refreshStatus(true);
      void loadLogs(logService, logHost || undefined);
    };
    window.addEventListener("freecode:devserver-updated", handler);
    return () => window.removeEventListener("freecode:devserver-updated", handler);
  }, [active, refreshStatus, loadLogs, logService, logHost]);

  const runAction = useCallback(
    async (action: DevServerServiceAction, target: DevServerServiceTarget = "all") => {
      setBusy(true);
      triggerHaptic("tap");
      try {
        const res = await opencodeClient.controlDevServerService(action, target);
        setStatus(res.status);
        onStatusSummaryChange?.(isAnyDevServerRunning(res.status));
        notify(res.message, res.ok ? "success" : "caution");
        if (res.status.services.mariadb.running) void loadDatabases();
      } catch (err) {
        notify(err instanceof Error ? err.message : "Service action failed", "danger");
      } finally {
        setBusy(false);
      }
    },
    [loadDatabases, notify, onStatusSummaryChange],
  );

  const handleSettingsPatch = useCallback(
    async (patch: Parameters<typeof opencodeClient.updateDevServerSettings>[0], msg: string) => {
      setBusy(true);
      triggerHaptic("tick");
      try {
        const res = await opencodeClient.updateDevServerSettings(patch);
        setStatus(res.data);
        onStatusSummaryChange?.(isAnyDevServerRunning(res.data));
        notify(msg, "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "Settings update failed", "danger");
      } finally {
        setBusy(false);
      }
    },
    [notify, onStatusSummaryChange],
  );

  const handleExtractOfflinePack = useCallback(async () => {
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
  }, [notify, refreshStatus]);

  const handleInstallMissing = useCallback(async () => {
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
      onStatusSummaryChange?.(isAnyDevServerRunning(res.status));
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
  }, [notify, onStatusSummaryChange, status]);

  const openPreview = useCallback((url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  }, []);

  const dismissInstallBox = useCallback(() => {
    setShowInstallBox(false);
    setInstallOutput("");
  }, []);

  const editionInfo = nativeBridge.getEditionInfo();
  const displayEdition = (editionInfo.currentEdition || status?.pack.edition || "lite").toUpperCase();
  const isInstallRunning = installing || Boolean(installState?.running);
  const canExtractOfflinePack =
    (displayEdition === "HYBRID" || displayEdition === "FULL") &&
    Boolean(status && status.pack.missingPackages.length > 0) &&
    nativeBridge.isAndroidHost();
  const anyRunning = isAnyDevServerRunning(status);

  return {
    status,
    setStatus,
    loading,
    busy,
    installing,
    extracting,
    isInstallRunning,
    installState,
    installOutput,
    showInstallBox,
    dismissInstallBox,
    error,
    databases,
    dbError,
    logService,
    setLogService,
    logHost,
    setLogHost,
    logLines,
    logFileName,
    displayEdition,
    canExtractOfflinePack,
    anyRunning,
    notify,
    refreshStatus,
    loadDatabases,
    loadLogs,
    runAction,
    handleSettingsPatch,
    handleExtractOfflinePack,
    handleInstallMissing,
    openPreview,
  };
}
