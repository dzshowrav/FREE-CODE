import type {
  BootstrapState,
  SavedProviderSummary,
  ServerConnectionInfo,
  ServiceStatusInfo,
} from "../types/opencode";

interface NativeInterface {
  getBootstrapState(): string;
  startBootstrap(): void;
  rebootstrap?(): void;
  ensureAgentStarted?(): void;
  getServerConnectionInfo(): string;
  getServiceStatus(): string;
  restartAgentServer(): void;
  setWakeLockEnabled(enabled: boolean): void;
  saveProviderKey(providerId: string, apiKey: string): string;
  deleteProviderKey(providerId: string): string;
  listSavedProviders(): string;
  getRecentLogs(): string;
  openSystemFilePicker(): void;
  isSystemReduceAnimationsEnabled(): boolean;
}

declare global {
  interface Window {
    FreeCodeNative?: NativeInterface;
    __freeCodeHandleBack?: () => boolean;
  }
}

function getNative(): NativeInterface | undefined {
  return typeof window !== "undefined" ? window.FreeCodeNative : undefined;
}

export const nativeBridge = {
  isAndroidHost(): boolean {
    return Boolean(getNative());
  },

  getBootstrapState(): BootstrapState {
    const raw = getNative()?.getBootstrapState();
    if (!raw) {
      return {
        step: "ready",
        stepLabel: "Ready",
        message: "Browser preview mode",
        progress: 100,
        ready: true,
        error: null,
      };
    }
    return JSON.parse(raw) as BootstrapState;
  },

  startBootstrap(): void {
    getNative()?.startBootstrap();
  },

  rebootstrap(): void {
    getNative()?.rebootstrap?.() ?? getNative()?.startBootstrap();
  },

  ensureAgentStarted(): void {
    getNative()?.ensureAgentStarted?.();
  },

  getServerConnectionInfo(): ServerConnectionInfo {
    const raw = getNative()?.getServerConnectionInfo();
    if (!raw) {
      return {
        url: "http://127.0.0.1:4096",
        authHeader: "",
        workspaceDir: "/workspace",
        status: "running",
        detail: "Loopback dev server",
        wakeLockHeld: false,
      };
    }
    return JSON.parse(raw) as ServerConnectionInfo;
  },

  getServiceStatus(): ServiceStatusInfo {
    const raw = getNative()?.getServiceStatus();
    if (!raw) {
      return {
        status: "running",
        label: "Running",
        detail: "Local preview",
        port: 4096,
        wakeLockHeld: false,
      };
    }
    return JSON.parse(raw) as ServiceStatusInfo;
  },

  restartAgentServer(): void {
    getNative()?.restartAgentServer();
  },

  setWakeLockEnabled(enabled: boolean): void {
    getNative()?.setWakeLockEnabled(enabled);
  },

  saveProviderKey(providerId: string, apiKey: string): { ok: boolean; syncedLive: boolean; maskedHint: string } {
    const raw = getNative()?.saveProviderKey(providerId, apiKey);
    if (!raw) {
      return { ok: true, syncedLive: false, maskedHint: "••••" };
    }
    return JSON.parse(raw);
  },

  deleteProviderKey(providerId: string): void {
    getNative()?.deleteProviderKey(providerId);
  },

  listSavedProviders(): SavedProviderSummary[] {
    const raw = getNative()?.listSavedProviders();
    if (!raw) return [];
    return JSON.parse(raw) as SavedProviderSummary[];
  },

  getRecentLogs(): string[] {
    const raw = getNative()?.getRecentLogs();
    if (!raw) return [];
    return JSON.parse(raw) as string[];
  },

  openSystemFilePicker(): void {
    getNative()?.openSystemFilePicker();
  },

  isSystemReduceAnimationsEnabled(): boolean {
    return getNative()?.isSystemReduceAnimationsEnabled() ?? false;
  },
};
