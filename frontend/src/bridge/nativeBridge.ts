import type {
  AppEdition,
  AppUpdateState,
  EditionInfoSnapshot,
  BootstrapState,
  LocalDirListing,
  PickedAttachment,
  SavedProviderSummary,
  ServerConnectionInfo,
  ServiceStatusInfo,
  StorageStatusInfo,
} from "../types/opencode";

export interface OfflineComponentItem {
  id: string;
  label: string;
  category: string;
  archive: string;
  compressedBytes: number;
  uncompressedBytes: number;
  dependsOn: string[];
  requiredBinaries: string[];
  hidden: boolean;
  installed: boolean;
  managed: boolean;
  bundledInApk: boolean;
  installedFiles: number;
  installedBytes: number;
  installedAt: number;
  blockedBy: string[];
}

export interface OfflineComponentsSnapshot {
  ok: boolean;
  edition: string;
  schemaVersion: number;
  format: string;
  totalInstalledBytes: number;
  components: OfflineComponentItem[];
  error?: string;
}

export interface OfflineComponentActionResult {
  ok: boolean;
  id: string;
  alreadyInstalled?: boolean;
  extracted?: string[];
  extractedBytes?: number;
  removed?: boolean;
  removedFiles?: number;
  freedBytes?: number;
  skippedProtected?: number;
  blockedBy?: string[];
  totalInstalledBytes?: number;
  error?: string;
}

interface NativeInterface {
  getBootstrapState(): string;
  startBootstrap(): void;
  rebootstrap?(): void;
  repairRuntime?(): string;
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
  openSystemFolderPicker?(): void;
  openWorkspaceFolderPicker?(): void;
  getActiveWorkspace?(): string;
  setActiveWorkspace?(path: string, name?: string): string;
  createWorkspaceDirectory?(parentPath: string, name: string): string;
  getFullStorageReport?(): string;
  requestStorageAccess?(): void;
  getStorageStatus?(): string;
  listLocalDirectory?(dirPath: string): string;
  resolveLocalPathAttachment?(inputPath: string): string;
  readLocalFileText?(filePath: string): string;
  copyIntoWorkspace?(sourcePath: string): string;
  saveGlobalInstructions?(content: string): string;
  setSystemBarTheme?(theme: string): void;
  triggerHaptic?(kind: string): void;
  installCppToolchain?(): void;
  shareLocalFile?(path: string, mime: string): boolean;
  openLocalFile?(path: string, mime: string): boolean;
  saveFileToDownloads?(path: string): string;
  readClipboard?(): string;
  writeClipboard?(text: string): boolean;
  saveTerminalPreferences?(json: string): boolean;
  getTerminalPreferences?(): string;
  getRuntimeDiagnostics?(): string;
  getLastCrashReport?(): string;
  getPackageManagerStatus?(): string;
  repairPackageManager?(): string;
  getAppUpdateState?(): string;
  checkForAppUpdate?(manual: boolean): string;
  downloadAppUpdate?(): boolean;
  cancelAppUpdateDownload?(): boolean;
  installAppUpdate?(): string;
  openInstallPermissionSettings?(): boolean;
  setAutoCheckAppUpdates?(enabled: boolean): boolean;
  skipAppUpdateVersion?(version: string): boolean;
  clearSkippedAppUpdateVersion?(): boolean;
  clearAppUpdateCache?(): boolean;
  getEditionInfo?(): string;
  switchAppEdition?(targetEdition: string): boolean;
  extractDevServerPack?(): string;
  listOfflineComponents?(): string;
  extractOfflineComponent?(componentId: string): string;
  removeOfflineComponent?(componentId: string): string;
  syncGithubAuthMeta?(json: string): boolean;
  getGithubAuthMeta?(): string;
  clearGithubAuthMeta?(): boolean;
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

  repairRuntime(): { ok: boolean; updatedCount: number; message: string } {
    const raw = getNative()?.repairRuntime?.();
    if (!raw) {
      return { ok: false, updatedCount: 0, message: "Runtime repair is only available in the Android app." };
    }
    try {
      const parsed = JSON.parse(raw) as Partial<{ ok: boolean; updatedCount: number; message: string }>;
      return {
        ok: Boolean(parsed.ok),
        updatedCount: typeof parsed.updatedCount === "number" ? parsed.updatedCount : 0,
        message: typeof parsed.message === "string" ? parsed.message : "Runtime synced.",
      };
    } catch {
      return { ok: false, updatedCount: 0, message: "Invalid native response." };
    }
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

  async readClipboard(): Promise<string> {
    const native = getNative();
    if (native?.readClipboard) return native.readClipboard();
    try {
      return await navigator.clipboard.readText();
    } catch {
      return "";
    }
  },

  async writeClipboard(text: string): Promise<boolean> {
    const native = getNative();
    if (native?.writeClipboard) return native.writeClipboard(text);
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  },

  saveTerminalPreferences(prefs: {
    logLevel: "off" | "normal" | "debug" | "verbose";
    keyLogging: boolean;
    pluginErrorNotifications: boolean;
    crashReportNotifications: boolean;
    softKeyboardEnabled: boolean;
    softKeyboardOnlyIfNoHardware: boolean;
    marginAdjustment: boolean;
    fontSize: number;
    themePreset: "ember-dark" | "oled" | "ember-light" | "catppuccin";
    cursorStyle: "underline" | "block" | "bar";
    cursorBlink: boolean;
    promptStyle?: "powerline" | "classic";
    nerdFontIcons?: boolean;
    cleanLs?: boolean;
  }): boolean {
    const json = JSON.stringify(prefs);
    try {
      localStorage.setItem("freecode:terminalPrefs", json);
    } catch {
      // ignore storage errors
    }
    const native = getNative();
    if (native?.saveTerminalPreferences) {
      return native.saveTerminalPreferences(json);
    }
    return true;
  },

  getTerminalPreferences(): {
    logLevel: "off" | "normal" | "debug" | "verbose";
    keyLogging: boolean;
    pluginErrorNotifications: boolean;
    crashReportNotifications: boolean;
    softKeyboardEnabled: boolean;
    softKeyboardOnlyIfNoHardware: boolean;
    marginAdjustment: boolean;
    fontSize: number;
    themePreset: "ember-dark" | "oled" | "ember-light" | "catppuccin";
    cursorStyle: "underline" | "block" | "bar";
    cursorBlink: boolean;
    promptStyle?: "powerline" | "classic";
    nerdFontIcons?: boolean;
    cleanLs?: boolean;
  } {
    const fallback = {
      logLevel: "normal" as const,
      keyLogging: false,
      pluginErrorNotifications: true,
      crashReportNotifications: true,
      softKeyboardEnabled: true,
      softKeyboardOnlyIfNoHardware: false,
      marginAdjustment: true,
      fontSize: 7,
      themePreset: "ember-dark" as const,
      cursorStyle: "underline" as const,
      cursorBlink: true,
      promptStyle: "powerline" as const,
      nerdFontIcons: true,
      cleanLs: true,
    };
    const native = getNative();
    const raw = native?.getTerminalPreferences?.() ?? (() => {
      try {
        return localStorage.getItem("freecode:terminalPrefs");
      } catch {
        return null;
      }
    })();
    if (!raw) return fallback;
    try {
      return { ...fallback, ...(JSON.parse(raw) as Partial<typeof fallback>) };
    } catch {
      return fallback;
    }
  },

  openSystemFilePicker(): void {
    getNative()?.openSystemFilePicker();
  },

  openSystemFolderPicker(): void {
    getNative()?.openSystemFolderPicker?.();
  },

  openWorkspaceFolderPicker(): void {
    const native = getNative();
    if (native?.openWorkspaceFolderPicker) {
      native.openWorkspaceFolderPicker();
    } else {
      native?.openSystemFolderPicker?.();
    }
  },

  getActiveWorkspace(): { path: string; name: string; exists: boolean; writable: boolean; firstRunCompleted: boolean } {
    const raw = getNative()?.getActiveWorkspace?.();
    if (!raw) {
      return { path: "/workspace", name: "workspace", exists: true, writable: true, firstRunCompleted: false };
    }
    return JSON.parse(raw);
  },

  setActiveWorkspace(path: string, name?: string): { ok: boolean; path?: string; name?: string; error?: string } {
    const raw = getNative()?.setActiveWorkspace?.(path, name ?? "");
    if (!raw) {
      const clean = path.trim() || "/workspace";
      const label = (name || "").trim() || clean.split("/").filter(Boolean).pop() || "workspace";
      return { ok: true, path: clean, name: label };
    }
    return JSON.parse(raw);
  },

  createWorkspaceDirectory(parentPath: string, name: string): { ok: boolean; path?: string; name?: string; error?: string } {
    const raw = getNative()?.createWorkspaceDirectory?.(parentPath, name);
    if (!raw) {
      return { ok: false, error: "Native directory creation unavailable in browser mode" };
    }
    return JSON.parse(raw);
  },

  getFullStorageReport(): StorageStatusInfo & {
    readable?: boolean;
    writable?: boolean;
    error?: string;
    sdCards?: string[];
    osRestricted?: string[];
    workspaceName?: string;
  } {
    const raw = getNative()?.getFullStorageReport?.() ?? getNative()?.getStorageStatus?.();
    if (!raw) {
      return {
        granted: true,
        readable: true,
        writable: true,
        sharedPath: "/storage/emulated/0",
        homeStoragePath: "~/storage",
        homeDir: "/home",
        workspaceDir: "/workspace",
        workspaceName: "workspace",
        sdCards: [],
        osRestricted: [
          "/data/data/<other-app>",
          "/storage/emulated/0/Android/data/<other-app> (Android 11+)",
          "/storage/emulated/0/Android/obb/<other-app> (Android 11+)",
        ],
        apiLevel: 33,
      };
    }
    return JSON.parse(raw);
  },

  requestStorageAccess(): void {
    getNative()?.requestStorageAccess?.();
  },

  getStorageStatus(): StorageStatusInfo {
    const raw = getNative()?.getStorageStatus?.();
    if (!raw) {
      return {
        granted: true,
        sharedPath: "/storage/emulated/0",
        homeStoragePath: "~/storage",
        homeDir: "/home",
        workspaceDir: "/workspace",
        apiLevel: 33,
      };
    }
    return JSON.parse(raw) as StorageStatusInfo;
  },

  listLocalDirectory(dirPath: string): LocalDirListing {
    const raw = getNative()?.listLocalDirectory?.(dirPath);
    if (!raw) {
      return { path: dirPath || "/workspace", parent: "/", readable: false, entries: [] };
    }
    return JSON.parse(raw) as LocalDirListing;
  },

  resolveLocalPathAttachment(inputPath: string): { ok: boolean; attachment?: PickedAttachment; error?: string } {
    const raw = getNative()?.resolveLocalPathAttachment?.(inputPath);
    if (!raw) {
      const clean = inputPath.trim();
      if (!clean) return { ok: false, error: "Enter a file or folder path" };
      const name = clean.split("/").filter(Boolean).pop() || clean;
      return {
        ok: true,
        attachment: {
          name,
          mime: "application/octet-stream",
          uri: clean.startsWith("file://") ? clean : `file://${clean.startsWith("/") ? clean : `/workspace/${clean}`}`,
          path: clean,
          kind: "file",
          sourceMode: "path",
        },
      };
    }
    return JSON.parse(raw) as { ok: boolean; attachment?: PickedAttachment; error?: string };
  },

  getLastCrashReport(): string {
    return getNative()?.getLastCrashReport?.() ?? "";
  },

  isSystemReduceAnimationsEnabled(): boolean {
    return getNative()?.isSystemReduceAnimationsEnabled() ?? false;
  },

  readLocalFileText(filePath: string): string | null {
    const raw = getNative()?.readLocalFileText?.(filePath);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { ok?: boolean; content?: string };
      return parsed.ok && typeof parsed.content === "string" ? parsed.content : null;
    } catch {
      return null;
    }
  },

  copyIntoWorkspace(sourcePath: string): { ok: boolean; path?: string; attachment?: PickedAttachment; error?: string } {
    const raw = getNative()?.copyIntoWorkspace?.(sourcePath);
    if (!raw) {
      return { ok: false, error: "Workspace copy requires the Android native bridge" };
    }
    try {
      return JSON.parse(raw) as { ok: boolean; path?: string; attachment?: PickedAttachment; error?: string };
    } catch {
      return { ok: false, error: "Invalid bridge response" };
    }
  },

  saveGlobalInstructions(content: string): { ok: boolean; path?: string; active?: boolean; error?: string } {
    const raw = getNative()?.saveGlobalInstructions?.(content);
    if (!raw) {
      return { ok: true, active: content.trim().length > 0 };
    }
    try {
      return JSON.parse(raw) as { ok: boolean; path?: string; active?: boolean; error?: string };
    } catch {
      return { ok: false, error: "Invalid bridge response" };
    }
  },

  setSystemBarTheme(theme: "dark" | "light"): void {
    getNative()?.setSystemBarTheme?.(theme);
  },

  triggerHaptic(kind: string): void {
    getNative()?.triggerHaptic?.(kind);
  },

  getRuntimeDiagnostics(): Record<string, unknown> | null {
    const raw = getNative()?.getRuntimeDiagnostics?.();
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  },

  installCppToolchain(): void {
    getNative()?.installCppToolchain?.();
  },

  shareLocalFile(path: string, mime: string): boolean {
    return getNative()?.shareLocalFile?.(path, mime) ?? false;
  },

  openLocalFile(path: string, mime: string): boolean {
    return getNative()?.openLocalFile?.(path, mime) ?? false;
  },

  saveFileToDownloads(path: string): { ok: boolean; location?: string; error?: string } {
    const raw = getNative()?.saveFileToDownloads?.(path);
    if (!raw) return { ok: false, error: "Downloads save requires the Android runtime" };
    try {
      return JSON.parse(raw) as { ok: boolean; location?: string; error?: string };
    } catch {
      return { ok: false, error: "Invalid bridge response" };
    }
  },

  getPackageManagerStatus(): {
    ready: boolean;
    arch: string;
    aptConfOk: boolean;
    sourcesListOk: boolean;
    statusDbOk: boolean;
    pkgWrapperOk: boolean;
    dpkgPatchedCount: number;
    dpkgTotalCount: number;
    trustedKeyring: boolean;
    aptKeyOk?: boolean;
    bashPatched?: boolean;
    detail: string;
  } | null {
    const raw = getNative()?.getPackageManagerStatus?.();
    if (!raw) return null;
    try {
      return JSON.parse(raw) as {
        ready: boolean;
        arch: string;
        aptConfOk: boolean;
        sourcesListOk: boolean;
        statusDbOk: boolean;
        pkgWrapperOk: boolean;
        dpkgPatchedCount: number;
        dpkgTotalCount: number;
        trustedKeyring: boolean;
        aptKeyOk?: boolean;
        bashPatched?: boolean;
        detail: string;
      };
    } catch {
      return null;
    }
  },

  repairPackageManager(): {
    started?: boolean;
    ready: boolean;
    arch?: string;
    dpkgPatchedCount?: number;
    dpkgTotalCount?: number;
    detail: string;
  } | null {
    const raw = getNative()?.repairPackageManager?.();
    if (!raw) return null;
    try {
      return JSON.parse(raw) as {
        started?: boolean;
        ready: boolean;
        arch?: string;
        dpkgPatchedCount?: number;
        dpkgTotalCount?: number;
        detail: string;
      };
    } catch {
      return null;
    }
  },

  getAppUpdateState(): AppUpdateState | null {
    const raw = getNative()?.getAppUpdateState?.();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as AppUpdateState;
      return parsed && typeof parsed.status === "string" ? parsed : null;
    } catch {
      return null;
    }
  },

  checkForAppUpdate(manual = true): AppUpdateState | null {
    const raw = getNative()?.checkForAppUpdate?.(manual);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as AppUpdateState;
      return parsed && typeof parsed.status === "string" ? parsed : null;
    } catch {
      return null;
    }
  },

  downloadAppUpdate(): boolean {
    return Boolean(getNative()?.downloadAppUpdate?.());
  },

  cancelAppUpdateDownload(): boolean {
    return Boolean(getNative()?.cancelAppUpdateDownload?.());
  },

  installAppUpdate(): string {
    return getNative()?.installAppUpdate?.() ?? "error:unavailable";
  },

  openInstallPermissionSettings(): boolean {
    return Boolean(getNative()?.openInstallPermissionSettings?.());
  },

  setAutoCheckAppUpdates(enabled: boolean): boolean {
    return Boolean(getNative()?.setAutoCheckAppUpdates?.(enabled));
  },

  skipAppUpdateVersion(version: string): boolean {
    return Boolean(getNative()?.skipAppUpdateVersion?.(version));
  },

  clearSkippedAppUpdateVersion(): boolean {
    return Boolean(getNative()?.clearSkippedAppUpdateVersion?.());
  },

  clearAppUpdateCache(): boolean {
    return Boolean(getNative()?.clearAppUpdateCache?.());
  },

  getEditionInfo(): EditionInfoSnapshot {
    const fallback: EditionInfoSnapshot = {
      currentEdition: "lite",
      currentVersion: "",
      latestVersion: "",
      bundled: [],
      dbUi: [],
      availableEditions: [
        {
          edition: "lite",
          label: "Lite",
          summary: "Core AI IDE + Node + Python + Git",
          available: false,
          assetName: "FREE-CODE-LITE.apk",
          assetSize: 0,
          assetSha256: "",
          downloadUrl: "",
          releaseUrl: "",
        },
        {
          edition: "hybrid",
          label: "Hybrid",
          summary: "Core + Apache2, PHP-FPM, Composer, Adminer",
          available: false,
          assetName: "FREE-CODE-HYBRID.apk",
          assetSize: 0,
          assetSha256: "",
          downloadUrl: "",
          releaseUrl: "",
        },
        {
          edition: "full",
          label: "Full",
          summary: "Offline LAMP + MariaDB & phpMyAdmin",
          available: false,
          assetName: "FREE-CODE.apk",
          assetSize: 0,
          assetSha256: "",
          downloadUrl: "",
          releaseUrl: "",
        },
      ],
    };
    const raw = getNative()?.getEditionInfo?.();
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw) as Partial<EditionInfoSnapshot>;
      const cur =
        parsed.currentEdition === "hybrid" || parsed.currentEdition === "full"
          ? parsed.currentEdition
          : "lite";
      return {
        currentEdition: cur,
        currentVersion: typeof parsed.currentVersion === "string" ? parsed.currentVersion : "",
        latestVersion: typeof parsed.latestVersion === "string" ? parsed.latestVersion : "",
        bundled: Array.isArray(parsed.bundled) ? parsed.bundled : [],
        dbUi: Array.isArray(parsed.dbUi) ? parsed.dbUi : [],
        availableEditions:
          Array.isArray(parsed.availableEditions) && parsed.availableEditions.length > 0
            ? parsed.availableEditions
            : fallback.availableEditions,
      };
    } catch {
      return fallback;
    }
  },

  switchAppEdition(targetEdition: AppEdition): boolean {
    return Boolean(getNative()?.switchAppEdition?.(targetEdition));
  },

  extractDevServerPack(): { ok: boolean; extracted: boolean; message: string } {
    const raw = getNative()?.extractDevServerPack?.();
    if (!raw) {
      return { ok: false, extracted: false, message: "Offline pack extraction is only available in the Android app." };
    }
    try {
      const parsed = JSON.parse(raw) as Partial<{ ok: boolean; extracted: boolean; message: string }>;
      return {
        ok: Boolean(parsed.ok),
        extracted: Boolean(parsed.extracted),
        message: typeof parsed.message === "string" ? parsed.message : parsed.ok ? "Extracted." : "Extraction failed.",
      };
    } catch {
      return { ok: false, extracted: false, message: "Invalid native response." };
    }
  },

  listOfflineComponents(): OfflineComponentsSnapshot | null {
    const raw = getNative()?.listOfflineComponents?.();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<OfflineComponentsSnapshot>;
      return {
        ok: Boolean(parsed.ok),
        edition: typeof parsed.edition === "string" ? parsed.edition : "lite",
        schemaVersion: Number(parsed.schemaVersion ?? 0),
        format: typeof parsed.format === "string" ? parsed.format : "tar.zst",
        totalInstalledBytes: Number(parsed.totalInstalledBytes ?? 0),
        components: Array.isArray(parsed.components) ? parsed.components : [],
        error: typeof parsed.error === "string" ? parsed.error : undefined,
      };
    } catch {
      return null;
    }
  },

  extractOfflineComponent(componentId: string): OfflineComponentActionResult {
    const raw = getNative()?.extractOfflineComponent?.(componentId);
    if (!raw) {
      return { ok: false, id: componentId, error: "Offline component extraction is only available in the Android app." };
    }
    try {
      return JSON.parse(raw) as OfflineComponentActionResult;
    } catch {
      return { ok: false, id: componentId, error: "Invalid native response." };
    }
  },

  removeOfflineComponent(componentId: string): OfflineComponentActionResult {
    const raw = getNative()?.removeOfflineComponent?.(componentId);
    if (!raw) {
      return { ok: false, id: componentId, removed: false, error: "Offline component removal is only available in the Android app." };
    }
    try {
      return JSON.parse(raw) as OfflineComponentActionResult;
    } catch {
      return { ok: false, id: componentId, removed: false, error: "Invalid native response." };
    }
  },

  syncGithubAuthMeta(metaJson: string): boolean {
    return Boolean(getNative()?.syncGithubAuthMeta?.(metaJson));
  },

  getGithubAuthMeta(): string {
    return getNative()?.getGithubAuthMeta?.() ?? "";
  },

  clearGithubAuthMeta(): boolean {
    return Boolean(getNative()?.clearGithubAuthMeta?.());
  },
};
