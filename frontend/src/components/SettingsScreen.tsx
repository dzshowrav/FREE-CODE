import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  BookOpen,
  Bot,
  ChevronRight,
  Download,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Moon,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { TerminalLogo } from "./ui/TerminalLogo";
import type {
  AppEdition,
  AppUpdateState,
  EditionAssetInfo,
  CustomProviderConfig,
  IntegrationInfo,
  ModelInfo,
  ProviderInfo,
  SavedProviderSummary,
  ServiceStatusInfo,
  StorageStatusInfo,
} from "../types/opencode";
import { nativeBridge } from "../bridge/nativeBridge";
import { SelectCombobox } from "./ui/SelectCombobox";
import { CustomSwitch } from "./ui/CustomSwitch";
import { ConfirmActionModal } from "./ui/ConfirmActionModal";
import { SegmentedControl } from "./ui/SegmentedControl";
import { CustomProviderDrawer } from "./CustomProviderDrawer";
import { opencodeClient } from "../api/opencodeClient";
import { formatModelPrice } from "../utils/modelPricing";
import {
  getHapticIntensity,
  setHapticIntensity,
  subscribeHaptics,
  triggerHaptic,
  type HapticIntensity,
} from "../utils/haptics";

interface SettingsScreenProps {
  theme: "dark" | "light";
  onChangeTheme: (theme: "dark" | "light") => void;
  motionPref: "system" | "full" | "reduced";
  onChangeMotionPref: (pref: "system" | "full" | "reduced") => void;
  serviceStatus: ServiceStatusInfo;
  storageStatus: StorageStatusInfo;
  syncing: boolean;
  onRestartServer: () => void;
  onRepairRuntime?: () => void;
  onRebootstrap: () => void;
  onRequestStorageAccess: () => void;
  activeWorkspaceName?: string;
  activeWorkspacePath?: string;
  onOpenWelcomeScreen?: () => void;
  onToggleWakeLock: (enabled: boolean) => void;
  providers: ProviderInfo[];
  models: ModelInfo[];
  integrations: IntegrationInfo[];
  activeModelRef: string;
  onSelectModel: (modelRef: string) => void;
  savedProviders: SavedProviderSummary[];
  onSaveProviderKey: (providerId: string, apiKey: string) => Promise<void>;
  onDeleteProviderKey: (providerId: string) => void;
  logs: string[];
  onRefreshData: () => void;
  onOpenInstructions?: () => void;
  activeInstructionTitle?: string;
  onOpenHub?: (tab: "tools" | "mcp" | "skills" | "plugins" | "agents") => void;
  mcpCount?: number;
  skillCount?: number;
  pluginCount?: number;
  agentCount?: number;
  customProviders?: CustomProviderConfig[];
  onCustomProvidersChanged?: () => void;
  appUpdateState?: AppUpdateState | null;
  onOpenUpdateModal?: () => void;
  onCheckAppUpdate?: () => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  theme,
  onChangeTheme,
  motionPref,
  onChangeMotionPref,
  serviceStatus,
  storageStatus,
  syncing,
  onRestartServer,
  onRepairRuntime,
  onRebootstrap,
  onRequestStorageAccess,
  activeWorkspaceName,
  activeWorkspacePath,
  onOpenWelcomeScreen,
  onToggleWakeLock,
  providers,
  models,
  integrations,
  activeModelRef,
  onSelectModel,
  savedProviders,
  onSaveProviderKey,
  onDeleteProviderKey,
  logs,
  onRefreshData,
  onOpenInstructions,
  activeInstructionTitle,
  onOpenHub,
  mcpCount = 0,
  skillCount = 0,
  pluginCount = 0,
  agentCount = 0,
  customProviders = [],
  onCustomProvidersChanged,
  appUpdateState = null,
  onOpenUpdateModal,
  onCheckAppUpdate,
  onToast,
}) => {
  const [selectedProviderId, setSelectedProviderId] = useState("anthropic");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [logsOpen, setLogsOpen] = useState(serviceStatus.status === "error");
  const [confirmCleanReset, setConfirmCleanReset] = useState(false);
  const [crashOpen, setCrashOpen] = useState(false);
  const [pmStatus, setPmStatus] = useState(() => nativeBridge.getPackageManagerStatus());
  const [pmRepairing, setPmRepairing] = useState(false);
  const [runtimeState, setRuntimeState] = useState<{
    mode: "virtual-termux" | "native-fast";
    noSeccomp: boolean;
    prootAvailable: boolean;
    vtermAvailable: boolean;
    probeOk: boolean;
    innerPrefix: string;
    error?: string;
  } | null>(null);
  const [runtimeBusy, setRuntimeBusy] = useState(false);
  const [termStyle, setTermStyle] = useState<{
    promptStyle: "powerline" | "classic";
    nerdFontIcons: boolean;
    cleanLs: boolean;
  }>(() => {
    const p = nativeBridge.getTerminalPreferences();
    return {
      promptStyle: p.promptStyle === "classic" ? "classic" : "powerline",
      nerdFontIcons: p.nerdFontIcons !== false,
      cleanLs: p.cleanLs !== false,
    };
  });
  const [termStyleBusy, setTermStyleBusy] = useState(false);

  useEffect(() => {
    void opencodeClient
      .getTerminalStyle()
      .then((st) => {
        if (st) {
          setTermStyle({
            promptStyle: st.promptStyle,
            nerdFontIcons: st.nerdFontIcons,
            cleanLs: st.cleanLs,
          });
        }
      })
      .catch(() => {});
    const onTs = (e: Event) => {
      const detail = (e as CustomEvent<Partial<typeof termStyle>>).detail;
      if (!detail || typeof detail !== "object") return;
      setTermStyle((prev) => ({
        promptStyle:
          detail.promptStyle === "classic" || detail.promptStyle === "powerline"
            ? detail.promptStyle
            : prev.promptStyle,
        nerdFontIcons:
          typeof detail.nerdFontIcons === "boolean" ? detail.nerdFontIcons : prev.nerdFontIcons,
        cleanLs: typeof detail.cleanLs === "boolean" ? detail.cleanLs : prev.cleanLs,
      }));
    };
    window.addEventListener("freecode.terminal.style.updated", onTs);
    return () => window.removeEventListener("freecode.terminal.style.updated", onTs);
  }, []);

  const updateTermStyle = async (
    patch: Partial<{ promptStyle: "powerline" | "classic"; nerdFontIcons: boolean; cleanLs: boolean }>,
  ) => {
    const prev = termStyle;
    const optimistic = { ...prev, ...patch };
    setTermStyle(optimistic);
    setTermStyleBusy(true);
    try {
      const prefs = nativeBridge.getTerminalPreferences();
      nativeBridge.saveTerminalPreferences({ ...prefs, ...patch });
      const next = await opencodeClient.setTerminalStyle(patch);
      setTermStyle({
        promptStyle: next.promptStyle,
        nerdFontIcons: next.nerdFontIcons,
        cleanLs: next.cleanLs,
      });
    } catch (err) {
      setTermStyle(prev);
      const prefs = nativeBridge.getTerminalPreferences();
      nativeBridge.saveTerminalPreferences({ ...prefs, ...prev });
      notify((err as Error).message || "Could not update terminal style", "danger");
    } finally {
      setTermStyleBusy(false);
    }
  };

  useEffect(() => {
    void opencodeClient
      .getRuntimeMode()
      .then((st) => {
        if (st) setRuntimeState(st);
      })
      .catch(() => {});
    const onRt = (e: Event) => {
      const detail = (e as CustomEvent<typeof runtimeState>).detail;
      if (detail && (detail.mode === "virtual-termux" || detail.mode === "native-fast")) {
        setRuntimeState(detail);
      }
    };
    window.addEventListener("freecode.runtime.updated", onRt);
    return () => window.removeEventListener("freecode.runtime.updated", onRt);
  }, []);

  useEffect(() => {
    const onPm = (e: Event) => {
      const detail = (e as CustomEvent<ReturnType<typeof nativeBridge.getPackageManagerStatus>>).detail;
      if (detail) {
        setPmStatus(detail);
        setPmRepairing((was) => {
          if (was) {
            notify(
              detail.ready ? "Package manager repaired & ready" : detail.detail,
              detail.ready ? "success" : "caution",
            );
          }
          return false;
        });
      }
    };
    window.addEventListener("freecode:pm-status", onPm);
    return () => window.removeEventListener("freecode:pm-status", onPm);
  }, []);
  const [naraKeyInput, setNaraKeyInput] = useState("");
  const [naraBusy, setNaraBusy] = useState(false);
  const [gatewayDrawerOpen, setGatewayDrawerOpen] = useState(false);
  const [editingGateway, setEditingGateway] = useState<CustomProviderConfig | null>(null);
  const [hapticLevel, setHapticLevel] = useState<HapticIntensity>(() => getHapticIntensity());

  useEffect(() => {
    const unsub = subscribeHaptics(setHapticLevel);
    const onSse = (e: Event) => {
      const detail = (e as CustomEvent<{ intensity?: HapticIntensity }>).detail;
      if (
        detail?.intensity === "off" ||
        detail?.intensity === "light" ||
        detail?.intensity === "medium" ||
        detail?.intensity === "strong"
      ) {
        setHapticIntensity(detail.intensity);
      }
    };
    window.addEventListener("freecode.haptics.updated", onSse);
    void opencodeClient
      .getHaptics()
      .then((res) => {
        if (res?.intensity) setHapticIntensity(res.intensity);
      })
      .catch(() => {});
    return () => {
      unsub();
      window.removeEventListener("freecode.haptics.updated", onSse);
    };
  }, []);

  const handleChangeHaptics = (next: HapticIntensity) => {
    const prev = hapticLevel;
    setHapticIntensity(next);
    if (next !== "off") triggerHaptic("tap");
    void opencodeClient.setHaptics(next).catch((err) => {
      setHapticIntensity(prev);
      onToast?.(`Haptics update failed: ${(err as Error).message}`, "danger");
    });
  };
  const [testingGatewayId, setTestingGatewayId] = useState<string | null>(null);

  const naraConfig = useMemo(
    () => customProviders.find((p) => p.id === "nararouter") ?? null,
    [customProviders],
  );
  const naraSavedKey = useMemo(
    () => savedProviders.find((p) => p.providerId === "nararouter") ?? null,
    [savedProviders],
  );
  const notify = (msg: string, tone: "info" | "success" | "caution" | "danger" = "info") => {
    onToast?.(msg, tone);
  };

  useEffect(() => {
    if (serviceStatus.status === "error") {
      setLogsOpen(true);
    }
  }, [serviceStatus.status]);

  const modelOptions = useMemo(() => {
    const providerMap = new Map(providers.map((p) => [p.id, p.name]));
    return models
      .filter((m) => m.enabled && (!m.type || m.type === "chat"))
      .map((m) => {
        const price = formatModelPrice(m);
        const ctx = `${Math.round(m.limit.context / 1000)}k ctx`;
        return {
          value: `${m.providerID}/${m.id}`,
          label: m.name || m.id,
          group: providerMap.get(m.providerID) || m.providerID,
          meta: price ? `${price} · ${ctx}` : ctx,
        };
      });
  }, [models, providers]);

  const providerOptions = useMemo(() => {
    const popularOrder = [
      "nararouter",
      "anthropic",
      "openai",
      "google",
      "openrouter",
      "deepseek",
      "groq",
      "mistral",
      "xai",
    ];
    const ids = new Map<string, string>();
    integrations.forEach((i) => ids.set(i.id, i.name || i.id));
    providers.forEach((p) => {
      if (!ids.has(p.id)) ids.set(p.id, p.name || p.id);
    });
    if (ids.size === 0) {
      popularOrder.slice(0, 6).forEach((id) =>
        ids.set(id, id.charAt(0).toUpperCase() + id.slice(1)),
      );
    }
    const entries = Array.from(ids.entries()).map(([value, label]) => ({
      value,
      label,
      group: popularOrder.includes(value) ? "Popular Providers" : "All Integrations",
    }));
    entries.sort((a, b) => {
      const ia = popularOrder.indexOf(a.value);
      const ib = popularOrder.indexOf(b.value);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.label.localeCompare(b.label);
    });
    return entries;
  }, [integrations, providers]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) return;
    setSavingKey(true);
    try {
      await onSaveProviderKey(selectedProviderId, apiKeyInput.trim());
      setApiKeyInput("");
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <div className="fc-scroll h-full px-4 py-5">
      <div className="max-w-2xl mx-auto space-y-5 pb-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[20px] font-semibold text-[var(--fc-text-primary)]">Settings</h1>
            <p className="text-[13px] text-[var(--fc-text-secondary)]">
              Providers, Keystore credentials, and local daemon supervision
            </p>
          </div>
          <button
            type="button"
            aria-label="Refresh provider and daemon state"
            disabled={syncing}
            onClick={onRefreshData}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] px-3 text-[13px] font-medium text-[var(--fc-text-primary)] gap-1.5 hover:bg-[var(--fc-bg-hover)] disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
            <span>{syncing ? "Syncing" : "Sync"}</span>
          </button>
        </div>

        {(serviceStatus.status === "error" || serviceStatus.status === "stopped") && (
          <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/40 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[var(--fc-danger)] shrink-0 mt-0.5" />
              <div className="text-[13px] text-[var(--fc-text-primary)]">
                <div className="font-semibold">Agent daemon is {serviceStatus.label.toLowerCase()}</div>
                <div className="text-[var(--fc-text-secondary)] mt-0.5">{serviceStatus.detail}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onRestartServer}
                className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-primary)]"
              >
                Start / Restart Agent
              </button>
              <button
                type="button"
                onClick={onRepairRuntime ?? onRebootstrap}
                className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/40 text-[12px] font-semibold text-[var(--fc-accent)]"
              >
                Repair / Sync Runtime
              </button>
              <button
                type="button"
                onClick={() => setConfirmCleanReset(true)}
                className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-primary)]"
              >
                Full Clean Reset
              </button>
            </div>
            {logs.length > 0 && (
              <pre className="fc-selectable fc-mono p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] text-[11px] text-[var(--fc-text-secondary)] max-h-36 overflow-auto whitespace-pre-wrap break-all">
                {logs.slice(-10).join("\n")}
              </pre>
            )}
          </div>
        )}

        {/* Global System Instructions Card */}
        {onOpenInstructions && (
          <button
            type="button"
            onClick={onOpenInstructions}
            className="fc-focus-ring w-full rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 flex items-center justify-between gap-3 text-left hover:border-[var(--fc-accent)]/40 hover:bg-[var(--fc-bg-hover)]"
          >
            <div className="min-w-0 flex items-start gap-3">
              <span className="w-8 h-8 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] flex items-center justify-center shrink-0 mt-0.5">
                <ScrollText className="w-4 h-4 text-[var(--fc-accent)]" />
              </span>
              <div className="min-w-0">
                <div className="text-[14.5px] font-semibold text-[var(--fc-text-primary)]">
                  System instructions
                </div>
                <div className="text-[12.5px] text-[var(--fc-text-muted)] truncate">
                  {activeInstructionTitle
                    ? `Active: ${activeInstructionTitle}`
                    : "Optional tone and style instructions for the model"}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--fc-text-muted)] shrink-0" />
          </button>
        )}

        {/* Active Model Selection */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="text-[14px] font-semibold text-[var(--fc-text-primary)]">Active Model</div>
          <SelectCombobox
            label="Select model"
            value={activeModelRef}
            options={modelOptions}
            onChange={onSelectModel}
            placeholder={
              modelOptions.length === 0
                ? "Connect a provider below to load models"
                : "Choose model..."
            }
            emptyMessage="No models returned by FREE-CODE local engine yet."
          />
          <p className="text-[12px] text-[var(--fc-text-muted)]">
            {integrations.length === 0 && serviceStatus.status !== "running" && serviceStatus.status !== "idle"
              ? "Waiting for local FREE-CODE engine. Start/Restart agent below, then tap Sync."
              : modelOptions.length === 0
                ? `${integrations.length} integrations available. Save an API key below and tap Sync to enable chat models.`
                : `Live snapshot from FREE-CODE local engine (${providers.length} providers, ${modelOptions.length} chat models).`}
          </p>
        </section>

        {/* Provider Credentials (Android Keystore) */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[var(--fc-accent)]" />
            <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
              Provider API Keys (Encrypted Keystore)
            </h2>
          </div>

          <form noValidate onSubmit={handleSave} className="space-y-3">
            <SelectCombobox
              label="Provider"
              value={selectedProviderId}
              options={providerOptions}
              onChange={setSelectedProviderId}
            />
            <div className="flex gap-2">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste provider API key..."
                aria-label="Provider API key"
                autoComplete="off"
                className="fc-focus-ring flex-1 min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
              />
              <button
                type="submit"
                disabled={savingKey || !apiKeyInput.trim()}
                className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] font-semibold text-[14px] disabled:opacity-40"
              >
                {savingKey ? "Saving" : "Save"}
              </button>
            </div>
          </form>

          {savedProviders.length > 0 && (
            <div className="space-y-2 pt-1">
              {savedProviders.map((item) => (
                <div
                  key={item.providerId}
                  className="flex items-center justify-between px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)]"
                >
                  <div>
                    <div className="text-[13px] font-medium text-[var(--fc-text-primary)]">
                      {item.providerId}
                    </div>
                    <div className="fc-mono text-[12px] text-[var(--fc-text-muted)]">
                      {item.maskedHint}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove key for ${item.providerId}`}
                    onClick={() => onDeleteProviderKey(item.providerId)}
                    className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* NaraRouter (router.bynara.id) Preset */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)] truncate">
                  NaraRouter (router.bynara.id)
                </h2>
                <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate">
                  https://router.bynara.id/v1 · live /v1/models discovery
                </div>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[11px] font-semibold border shrink-0 ${
                naraConfig || naraSavedKey
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/35"
                  : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-muted)] border-[var(--fc-border)]"
              }`}
            >
              {naraConfig ? "Enabled" : naraSavedKey ? "Key Saved" : "Preset"}
            </span>
          </div>

          <p className="text-[12px] text-[var(--fc-text-secondary)]">
            Supports OpenAI Chat (<code className="fc-mono">/v1/chat/completions</code>), Responses (
            <code className="fc-mono">/v1/responses</code>), Anthropic (<code className="fc-mono">/v1/messages</code>),
            Embeddings, Audio models, <code className="fc-mono">:online</code> web search &amp; 7 reasoning efforts.
          </p>

          <form
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              setNaraBusy(true);
              try {
                await opencodeClient.setupNaraRouter({ enableMcp: Boolean(naraConfig?.mcpEnabled) });
                if (naraKeyInput.trim()) {
                  await onSaveProviderKey("nararouter", naraKeyInput.trim());
                  setNaraKeyInput("");
                }
                onCustomProvidersChanged?.();
                notify("NaraRouter enabled & synced", "success");
              } catch (err) {
                notify((err as Error).message || "NaraRouter setup failed", "danger");
              } finally {
                setNaraBusy(false);
              }
            }}
            className="flex gap-2"
          >
            <input
              type="password"
              value={naraKeyInput}
              onChange={(e) => setNaraKeyInput(e.target.value)}
              placeholder={naraSavedKey ? `Saved (${naraSavedKey.maskedHint})` : "sk-nry-..."}
              aria-label="NaraRouter API key"
              autoComplete="off"
              className="fc-focus-ring flex-1 min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono placeholder:text-[var(--fc-text-muted)]"
            />
            <button
              type="submit"
              disabled={naraBusy}
              className="fc-tap-target fc-focus-ring px-3.5 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-50 shrink-0"
            >
              {naraBusy ? "Syncing..." : naraConfig ? "Sync" : "Enable"}
            </button>
          </form>

          <CustomSwitch
            label="NaraRouter MCP Server"
            description="Connect https://router.bynara.id/mcp directly in the MCP Hub"
            checked={Boolean(naraConfig?.mcpEnabled)}
            onChange={async (checked) => {
              setNaraBusy(true);
              try {
                await opencodeClient.setupNaraRouter({ enableMcp: checked });
                onCustomProvidersChanged?.();
                notify(checked ? "NaraRouter MCP enabled" : "NaraRouter MCP disabled", "success");
              } catch (err) {
                notify((err as Error).message || "Failed to toggle NaraRouter MCP", "danger");
              } finally {
                setNaraBusy(false);
              }
            }}
          />
        </section>

        {/* Custom Provider Gateways */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Custom Providers &amp; Gateways ({customProviders.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingGateway(null);
                setGatewayDrawerOpen(true);
              }}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[12px] font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Gateway</span>
            </button>
          </div>

          {customProviders.length === 0 ? (
            <p className="text-[12px] text-[var(--fc-text-muted)]">
              Add Ollama, LiteLLM, vLLM, OpenRouter, NaraRouter, or any OpenAI / Anthropic-compatible endpoint.
            </p>
          ) : (
            <div className="space-y-2">
              {customProviders.map((gw) => (
                <div
                  key={gw.id}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                        {gw.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10px] fc-mono text-[var(--fc-text-muted)] shrink-0">
                        {gw.protocol}
                      </span>
                    </div>
                    <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate">
                      {gw.baseURL} · {gw.modelIds.length} pinned model(s)
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Test gateway ${gw.name}`}
                      disabled={testingGatewayId === gw.id}
                      onClick={async () => {
                        setTestingGatewayId(gw.id);
                        try {
                          const res = await opencodeClient.testCustomProvider({ id: gw.id });
                          if (res.ok) {
                            notify(`${gw.name}: OK (${res.latencyMs}ms, ${res.modelCount} models)`, "success");
                          } else {
                            notify(`${gw.name}: ${res.error || `HTTP ${res.status}`}`, "danger");
                          }
                        } catch (err) {
                          notify((err as Error).message || "Test failed", "danger");
                        } finally {
                          setTestingGatewayId(null);
                        }
                      }}
                      className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
                    >
                      <Activity className={`w-3.5 h-3.5 ${testingGatewayId === gw.id ? "animate-pulse text-[var(--fc-accent)]" : ""}`} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit gateway ${gw.name}`}
                      onClick={() => {
                        setEditingGateway(gw);
                        setGatewayDrawerOpen(true);
                      }}
                      className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete gateway ${gw.name}`}
                      onClick={async () => {
                        try {
                          await opencodeClient.deleteCustomProvider(gw.id);
                          onCustomProvidersChanged?.();
                          notify(`Deleted gateway "${gw.name}"`, "caution");
                        } catch (err) {
                          notify((err as Error).message || "Delete failed", "danger");
                        }
                      }}
                      className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* App Updates (next18.md) */}
        <section
          aria-label="App Updates"
          className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ArrowUpCircle className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)] truncate">
                App Updates
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                aria-label="Current app edition"
                className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fc-accent)]"
              >
                {(() => {
                  const ed = appUpdateState?.currentEdition || nativeBridge.getEditionInfo().currentEdition || "lite";
                  return ed.charAt(0).toUpperCase() + ed.slice(1);
                })()}
              </span>
              <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] fc-mono text-[var(--fc-text-secondary)]">
                v{appUpdateState?.currentVersion || (typeof __APP_VERSION__ === "string" && __APP_VERSION__ ? __APP_VERSION__ : "1.0.0")}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap text-[12.5px]">
            <span className="text-[var(--fc-text-secondary)]">
              {appUpdateState?.status === "checking"
                ? "Checking GitHub Releases…"
                : appUpdateState?.status === "downloading"
                  ? `Downloading v${appUpdateState.latestVersion}…`
                  : appUpdateState?.status === "verifying"
                    ? "Verifying APK integrity…"
                    : appUpdateState?.status === "ready_to_install"
                      ? `v${appUpdateState.latestVersion} ready to install`
                      : appUpdateState?.status === "permission_needed"
                        ? "Grant install permission to finish update"
                        : appUpdateState?.status === "available"
                          ? `Update available: v${appUpdateState.latestVersion}${appUpdateState.isPreRelease ? " (Pre-release)" : ""}`
                          : appUpdateState?.status === "up_to_date"
                            ? "You're on the latest version"
                            : appUpdateState?.status === "error"
                              ? appUpdateState.error || "Update check failed"
                              : "Checks all GitHub releases on launch"}
            </span>
            {appUpdateState?.lastCheckedAt ? (
              <span className="text-[11px] text-[var(--fc-text-muted)] fc-mono">
                {new Date(appUpdateState.lastCheckedAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            ) : null}
          </div>

          <CustomSwitch
            label="Auto-check on app launch"
            description="Uses ETag caching (zero rate-limit on 304) and includes pre-releases"
            checked={appUpdateState?.autoCheck ?? true}
            onChange={(enabled) => {
              triggerHaptic("tick");
              nativeBridge.setAutoCheckAppUpdates(enabled);
              notify(enabled ? "Auto update check enabled" : "Auto update check paused", "info");
            }}
          />

          <div className="flex items-center gap-2 flex-wrap">
            {appUpdateState &&
            ["available", "downloading", "verifying", "permission_needed", "ready_to_install"].includes(
              appUpdateState.status,
            ) &&
            onOpenUpdateModal ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("confirm");
                  onOpenUpdateModal();
                }}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold hover:bg-[var(--fc-accent-hover)]"
              >
                <Download className="w-3.5 h-3.5" />
                {appUpdateState.status === "ready_to_install"
                  ? `Install v${appUpdateState.latestVersion}`
                  : appUpdateState.status === "downloading"
                    ? "View Download"
                    : `Update to v${appUpdateState.latestVersion}`}
              </button>
            ) : (
              <button
                type="button"
                disabled={appUpdateState?.status === "checking"}
                onClick={() => {
                  triggerHaptic("tap");
                  if (onCheckAppUpdate) {
                    onCheckAppUpdate();
                  } else {
                    nativeBridge.checkForAppUpdate(true);
                  }
                }}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[12px] font-medium hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${appUpdateState?.status === "checking" ? "animate-spin" : ""}`}
                />
                {appUpdateState?.status === "checking" ? "Checking…" : "Check for updates"}
              </button>
            )}

            {appUpdateState?.skippedVersion ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("tap");
                  nativeBridge.clearSkippedAppUpdateVersion();
                  notify(`Un-skipped v${appUpdateState.skippedVersion}`, "info");
                }}
                className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] text-[11.5px] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] border border-[var(--fc-border)]"
              >
                Reset skipped (v{appUpdateState.skippedVersion})
              </button>
            ) : null}

            {appUpdateState && appUpdateState.cachedApkSize > 0 ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("tap");
                  nativeBridge.clearAppUpdateCache();
                  notify("Cleared cached update APK", "caution");
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] text-[11.5px] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35"
              >
                <Trash2 className="w-3 h-3" />
                Clear APK cache
              </button>
            ) : null}
          </div>

          {/* Switch Edition (next21.md Phase 2) */}
          {(() => {
            const editionSnap = nativeBridge.getEditionInfo();
            const activeEdition: AppEdition = appUpdateState?.currentEdition || editionSnap.currentEdition || "lite";
            const items: EditionAssetInfo[] =
              appUpdateState?.availableEditions && appUpdateState.availableEditions.length > 0
                ? appUpdateState.availableEditions
                : editionSnap.availableEditions;
            const formatMb = (bytes: number) =>
              bytes > 0 ? `${Math.round(bytes / (1024 * 1024))} MB` : "";
            return (
              <div className="pt-2.5 border-t border-[var(--fc-border)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--fc-text-primary)]">
                    Switch Edition
                  </span>
                  <span className="text-[10.5px] text-[var(--fc-text-muted)]">
                    Same app ID &middot; zero data loss
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {items.map((item) => {
                    const isCurrent = item.edition === activeEdition;
                    const sizeLabel = formatMb(item.assetSize);
                    const canSwitch = !isCurrent && item.available;
                    return (
                      <button
                        key={item.edition}
                        type="button"
                        disabled={!canSwitch}
                        onClick={() => {
                          if (!canSwitch) return;
                          triggerHaptic("confirm");
                          const ok = nativeBridge.switchAppEdition(item.edition);
                          if (ok) {
                            notify(`Downloading ${item.label} edition…`, "info");
                            onOpenUpdateModal?.();
                          } else {
                            notify(`${item.label} edition APK is not available in the latest release yet.`, "caution");
                          }
                        }}
                        className={`fc-focus-ring text-left rounded-[var(--fc-radius-md)] border p-2.5 space-y-1 transition-colors ${
                          isCurrent
                            ? "border-[var(--fc-accent)]/60 bg-[var(--fc-accent-soft)]/50"
                            : canSwitch
                              ? "border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] hover:bg-[var(--fc-bg-hover)] cursor-pointer"
                              : "border-[var(--fc-border)] bg-[var(--fc-bg-elevated)]/60 opacity-70 cursor-not-allowed"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[12px] font-semibold text-[var(--fc-text-primary)]">
                            {item.label}
                          </span>
                          {isCurrent ? (
                            <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[9.5px] font-semibold">
                              Current
                            </span>
                          ) : sizeLabel ? (
                            <span className="text-[10px] fc-mono text-[var(--fc-text-muted)]">
                              {sizeLabel}
                            </span>
                          ) : (
                            <span className="text-[9.5px] text-[var(--fc-text-muted)]">
                              Pending
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] leading-snug text-[var(--fc-text-secondary)]">
                          {item.summary}
                        </p>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10.5px] text-[var(--fc-text-muted)]">
                  Your chats, workspaces, API keys &amp; installed packages stay intact.
                </p>
              </div>
            );
          })()}
        </section>

        {/* Agent Process Supervision */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Foreground Agent Daemon
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-primary)]">
              <Activity className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
              {serviceStatus.label}
            </span>
          </div>

          <p className="text-[13px] text-[var(--fc-text-secondary)]">{serviceStatus.detail}</p>

          <CustomSwitch
            label="Keep CPU & Wi-Fi awake"
            description="Holds Android WakeLock while backgrounded during long agent builds"
            checked={serviceStatus.wakeLockHeld}
            onChange={onToggleWakeLock}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={serviceStatus.status === "restarting"}
              onClick={onRestartServer}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] font-medium text-[14px] hover:bg-[var(--fc-bg-hover)] disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${serviceStatus.status === "restarting" ? "animate-spin" : ""}`} />
              {serviceStatus.status === "restarting" ? "Restarting engine..." : "Restart FREE-CODE engine"}
            </button>
            <button
              type="button"
              onClick={onRepairRuntime ?? onRebootstrap}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] font-semibold text-[14px] hover:bg-[var(--fc-accent)]/15"
            >
              <RefreshCw className="w-4 h-4" />
              Repair / Sync Runtime
            </button>
            <button
              type="button"
              onClick={() => setConfirmCleanReset(true)}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] font-medium text-[14px] hover:bg-[var(--fc-bg-hover)]"
            >
              <RotateCcw className="w-4 h-4" />
              Full Clean Reset
            </button>
          </div>

          {logs.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setLogsOpen((v) => !v)}
                className="fc-focus-ring text-[12px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] py-1"
              >
                {logsOpen ? "Hide" : "Show"} daemon diagnostics ({logs.length} lines)
              </button>
              {logsOpen && (
                <pre className="fc-selectable fc-mono mt-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[11px] text-[var(--fc-text-secondary)] max-h-44 overflow-auto">
                  {logs.join("\n")}
                </pre>
              )}
            </div>
          )}
          {(() => {
            const crash = nativeBridge.getLastCrashReport();
            if (!crash) return null;
            return (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setCrashOpen((v) => !v)}
                  className="fc-focus-ring text-[12px] font-medium text-[var(--fc-danger)] py-1"
                >
                  {crashOpen ? "Hide" : "Show"} last crash trace (sanitized)
                </button>
                {crashOpen && (
                  <pre className="fc-selectable fc-mono mt-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/30 text-[11px] text-[var(--fc-text-primary)] max-h-44 overflow-auto whitespace-pre-wrap break-all">
                    {crash}
                  </pre>
                )}
              </div>
            );
          })()}
        </section>

        {/* Runtime Mode (next11.md: Standalone proot Virtual-Termux vs Native Fast) */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TerminalLogo size={16} animated={false} />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Shell Runtime Mode
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                runtimeState?.mode === "virtual-termux"
                  ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40 text-[var(--fc-accent)]"
                  : "bg-[var(--fc-bg-tool)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
              }`}
            >
              {runtimeState?.mode === "virtual-termux" ? "vTerm (proot)" : "Native Fast"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Shell runtime mode">
            {(
              [
                { id: "virtual-termux", title: "Virtual Termux", sub: "Zero path bugs" },
                { id: "native-fast", title: "Native Fast", sub: "Max I/O speed" },
              ] as const
            ).map((opt) => {
              const active = (runtimeState?.mode ?? "virtual-termux") === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={runtimeBusy}
                  aria-pressed={active}
                  onClick={async () => {
                    setRuntimeBusy(true);
                    try {
                      const next = await opencodeClient.setRuntimeMode({ mode: opt.id });
                      setRuntimeState(next);
                      notify(
                        next.mode === "virtual-termux"
                          ? "Switched to Virtual Termux (proot) — zero path bugs"
                          : next.error
                            ? `Fell back to Native Fast: ${next.error}`
                            : "Switched to Native Fast mode",
                        next.error ? "caution" : "success",
                      );
                    } catch (err) {
                      notify((err as Error).message || "Runtime mode switch failed", "danger");
                    } finally {
                      setRuntimeBusy(false);
                    }
                  }}
                  className={`fc-tap-target fc-focus-ring rounded-[var(--fc-radius-md)] border px-3 py-2 text-left transition-colors disabled:opacity-60 ${
                    active
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-text-primary)]"
                      : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  <div className="text-[12.5px] font-semibold">{opt.title}</div>
                  <div className="text-[10.5px] text-[var(--fc-text-muted)]">{opt.sub}</div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1.5 text-[10.5px] fc-mono">
            <span className={`px-2 py-0.5 rounded border ${runtimeState?.prootAvailable ? "border-[#39845B]/40 text-[#39845B] bg-[#39845B]/10" : "border-[var(--fc-border)] text-[var(--fc-text-muted)] bg-[var(--fc-bg-tool)]"}`}>
              {runtimeState?.prootAvailable ? "proot ready" : "proot missing"}
            </span>
            <span className="px-2 py-0.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]">
              {runtimeState?.noSeccomp ? "no-seccomp" : "seccomp on"}
            </span>
            {runtimeState?.innerPrefix && (
              <span className="px-2 py-0.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-muted)] truncate max-w-full">
                {runtimeState.innerPrefix}
              </span>
            )}
          </div>

          {runtimeState?.error && (
            <div className="px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[11.5px] text-[var(--fc-caution)]">
              {runtimeState.error}
            </div>
          )}

          <p className="text-[11px] text-[var(--fc-text-muted)] leading-relaxed">
            Zero <span className="fc-mono">apt/dpkg/php</span> path bugs · ~1.5×–3× slower on heavy disk I/O · 0% conflict with real Termux. OpenCode server stays native for fast AI streaming.
          </p>

          <button
            type="button"
            disabled={runtimeBusy || !runtimeState?.prootAvailable}
            onClick={async () => {
              setRuntimeBusy(true);
              try {
                const next = await opencodeClient.setRuntimeMode({
                  mode: "virtual-termux",
                  noSeccomp: true,
                });
                setRuntimeState(next);
                notify(
                  next.probeOk ? "Virtual Termux verified (no-seccomp)" : next.error || "Probe failed",
                  next.probeOk ? "success" : "caution",
                );
              } catch (err) {
                notify((err as Error).message || "Re-check failed", "danger");
              } finally {
                setRuntimeBusy(false);
              }
            }}
            className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)] font-semibold text-[12.5px] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runtimeBusy ? "animate-spin" : ""}`} />
            Re-check Virtual Termux (no-seccomp)
          </button>
        </section>

        {/* next12.md Phase 5: Screenshot-3 bash Prompt & Clean ls Sync Card */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TerminalLogo size={16} animated={false} />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Terminal Prompt &amp; Listing
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/30">
              bash
            </span>
          </div>
          <p className="text-[12px] text-[var(--fc-text-secondary)]">
            Live-synced across native-fast, Virtual Termux, and open shells on next Enter.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "powerline", label: "Powerline" },
                { id: "classic", label: "Classic" },
              ] as const
            ).map((opt) => {
              const active = termStyle.promptStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={termStyleBusy}
                  aria-pressed={active}
                  onClick={() => void updateTermStyle({ promptStyle: opt.id })}
                  className={`fc-tap-target fc-focus-ring rounded-[var(--fc-radius-md)] border px-3 py-2 text-[12.5px] font-semibold transition-colors ${
                    active
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                      : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <CustomSwitch
            label="Nerd Font Icons"
            description="JetBrainsMono Nerd Font Mono glyphs for prompt & file icons"
            checked={termStyle.nerdFontIcons}
            onChange={(v) => void updateTermStyle({ nerdFontIcons: v })}
          />
          <CustomSwitch
            label="Clean ls (hide drwx & owner)"
            description="Show Name -> Size -> Date without permissions or u0_a*"
            checked={termStyle.cleanLs}
            onChange={(v) => void updateTermStyle({ cleanLs: v })}
          />
        </section>

        {/* Package Manager Health & Repair (apt / dpkg / pkg) */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Package Manager (pkg / apt / dpkg)
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                pmStatus?.ready
                  ? "bg-[#39845B]/15 text-[#39845B] border-[#39845B]/35"
                  : pmStatus
                    ? "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35"
                    : "bg-[var(--fc-bg-tool)] text-[var(--fc-text-muted)] border-[var(--fc-border)]"
              }`}
            >
              {pmStatus?.ready ? "Ready" : pmStatus ? "Needs repair" : "Browser mode"}
            </span>
          </div>
          <p className="text-[12px] text-[var(--fc-text-secondary)] break-words">
            {pmStatus?.detail ||
              "Isolated relocating installer for Termux packages (php, composer, git, unzip, python, gh, etc.)."}
          </p>
          {pmStatus && (
            <div className="flex flex-wrap gap-1.5 text-[10px] font-medium">
              {[
                { label: "apt.conf", ok: pmStatus.aptConfOk },
                { label: "apt-key", ok: pmStatus.aptKeyOk !== false },
                { label: "sources", ok: pmStatus.sourcesListOk },
                { label: "bash rc", ok: pmStatus.bashPatched !== false },
                { label: `dpkg ${pmStatus.dpkgPatchedCount}/${pmStatus.dpkgTotalCount}`, ok: pmStatus.dpkgTotalCount === 0 || pmStatus.dpkgPatchedCount === pmStatus.dpkgTotalCount },
                { label: "pkg", ok: pmStatus.pkgWrapperOk },
              ].map((chip) => (
                <span
                  key={chip.label}
                  className={`px-2 py-0.5 rounded-full border ${
                    chip.ok
                      ? "bg-[#39845B]/12 text-[#39845B] border-[#39845B]/30"
                      : "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/30"
                  }`}
                >
                  {chip.label}: {chip.ok ? "ok" : "fix"}
                </span>
              ))}
            </div>
          )}
          <button
            type="button"
            disabled={pmRepairing}
            onClick={() => {
              setPmRepairing(true);
              const updated = nativeBridge.repairPackageManager();
              if (!updated) {
                setPmRepairing(false);
                notify("Package manager repair requires the Android runtime", "info");
              } else if (!updated.started) {
                setPmRepairing(false);
                setPmStatus((prev) => ({
                  ready: updated.ready,
                  arch: updated.arch || prev?.arch || "aarch64",
                  aptConfOk: updated.ready,
                  sourcesListOk: updated.ready,
                  statusDbOk: updated.ready,
                  pkgWrapperOk: updated.ready,
                  dpkgPatchedCount: updated.dpkgPatchedCount ?? prev?.dpkgPatchedCount ?? 0,
                  dpkgTotalCount: updated.dpkgTotalCount ?? prev?.dpkgTotalCount ?? 0,
                  trustedKeyring: prev?.trustedKeyring ?? false,
                  aptKeyOk: updated.ready,
                  bashPatched: updated.ready,
                  detail: updated.detail,
                }));
                notify(
                  updated.ready ? "Package manager repaired & ready" : updated.detail,
                  updated.ready ? "success" : "caution",
                );
              }
            }}
            className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)] font-semibold text-[13px] disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${pmRepairing ? "animate-spin" : ""}`} />
            {pmRepairing ? "Repairing..." : "Repair Package Manager"}
          </button>
        </section>

        {/* Full File Access (Device Storage) */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                Storage & Full File Access
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                storageStatus.granted
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/35"
                  : "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35"
              }`}
            >
              {storageStatus.granted && <ShieldCheck className="w-3.5 h-3.5" />}
              {storageStatus.granted ? "All-Files Granted" : "Permission Needed"}
            </span>
          </div>
          <p className="text-[12px] text-[var(--fc-text-secondary)]">
            Shared storage at <code className="fc-mono">{storageStatus.sharedPath}</code> and workspace symlinks at{" "}
            <code className="fc-mono">{storageStatus.homeStoragePath}</code>.
          </p>
          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                  Active Root Directory
                </div>
                <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                  {activeWorkspaceName || storageStatus.workspaceName || "workspace"}
                </div>
                <div className="text-[11px] fc-mono text-[var(--fc-text-secondary)] truncate">
                  {activeWorkspacePath || storageStatus.workspaceDir}
                </div>
              </div>
              {onOpenWelcomeScreen && (
                <button
                  type="button"
                  onClick={onOpenWelcomeScreen}
                  className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/45 bg-[var(--fc-accent-soft)] text-[11.5px] font-semibold text-[var(--fc-accent)] shrink-0"
                >
                  Change Root
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 text-[10.5px] fc-mono">
              <span className="px-2 py-0.5 rounded-full bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]">
                API {storageStatus.apiLevel || "—"}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]">
                readable={String(storageStatus.readable ?? storageStatus.granted)}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]">
                writable={String(storageStatus.writable ?? storageStatus.granted)}
              </span>
              {(storageStatus.sdCards || []).map((sd) => (
                <span key={sd} className="px-2 py-0.5 rounded-full bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)]">
                  {sd}
                </span>
              ))}
            </div>
          </div>
          {!storageStatus.granted && (
            <button
              type="button"
              onClick={onRequestStorageAccess}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] font-semibold text-[14px]"
            >
              Grant Full File Access
            </button>
          )}
        </section>

        {/* Capabilities Hub (MCP, Skills, Plugins, Agents) */}
        {onOpenHub && (
          <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--fc-accent)]" />
              <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                FREE-CODE Capabilities Hub
              </h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { tab: "mcp" as const, label: "MCP Servers", count: mcpCount, Icon: Server },
                { tab: "skills" as const, label: "Skills", count: skillCount, Icon: BookOpen },
                { tab: "plugins" as const, label: "Plugins", count: pluginCount, Icon: Plug },
                { tab: "agents" as const, label: "Agents", count: agentCount, Icon: Bot },
              ].map(({ tab, label, count, Icon }) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onOpenHub(tab)}
                  className="fc-tap-target fc-focus-ring flex flex-col items-start gap-1 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] hover:border-[var(--fc-accent)]/45 text-left"
                >
                  <Icon className="w-4 h-4 text-[var(--fc-accent)]" />
                  <div className="text-[13px] font-medium text-[var(--fc-text-primary)]">{label}</div>
                  <div className="text-[11px] fc-mono text-[var(--fc-text-muted)]">{count} loaded</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Appearance & Motion */}
        <section className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 space-y-4">
          <h2 className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
            Appearance & Accessibility
          </h2>
          <div className="space-y-1.5">
            <div className="text-[12px] text-[var(--fc-text-secondary)]">Theme</div>
            <SegmentedControl
              ariaLabel="Color theme"
              value={theme}
              onChange={onChangeTheme}
              options={[
                { value: "light", label: "DZ Ember", icon: <Sun className="w-3.5 h-3.5" /> },
                { value: "dark", label: "Charcoal", icon: <Moon className="w-3.5 h-3.5" /> },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <div className="text-[12px] text-[var(--fc-text-secondary)]">Animations</div>
            <SegmentedControl
              ariaLabel="Motion preference"
              value={motionPref}
              onChange={onChangeMotionPref}
              options={[
                { value: "system", label: "System" },
                { value: "full", label: "Full" },
                { value: "reduced", label: "Reduced" },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <div className="text-[12px] text-[var(--fc-text-secondary)]">Haptic feedback</div>
            <SegmentedControl
              ariaLabel="Haptic feedback intensity"
              value={hapticLevel}
              onChange={handleChangeHaptics}
              options={[
                { value: "off", label: "Off" },
                { value: "light", label: "Light" },
                { value: "medium", label: "Medium" },
                { value: "strong", label: "Strong" },
              ]}
            />
          </div>
        </section>
      </div>

      <CustomProviderDrawer
        open={gatewayDrawerOpen}
        editing={editingGateway}
        onClose={() => {
          setGatewayDrawerOpen(false);
          setEditingGateway(null);
        }}
        onSaveKey={onSaveProviderKey}
        onSaved={() => {
          onCustomProvidersChanged?.();
        }}
        onToast={notify}
      />

      <ConfirmActionModal
        open={confirmCleanReset}
        title="Full clean runtime reset?"
        description="This deletes .freecode-runtime-v4, bin/node, and bin/proot and re-downloads Node.js & proot. Your workspace files and $PREFIX/opt/ caches stay intact. Use Repair / Sync Runtime first for 0 MB fixes."
        tone="caution"
        primaryLabel="Clean Reset & Re-download"
        primaryTone="caution"
        onPrimary={() => {
          setConfirmCleanReset(false);
          onRebootstrap();
        }}
        secondaryLabel="Repair (0 MB)"
        onSecondary={() => {
          setConfirmCleanReset(false);
          (onRepairRuntime ?? onRebootstrap)();
        }}
        onCancel={() => setConfirmCleanReset(false)}
      />
    </div>
  );
};
