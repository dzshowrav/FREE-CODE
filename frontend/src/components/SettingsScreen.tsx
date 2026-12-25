import React, { useEffect, useMemo, useState } from "react";
import { KeyRound, RefreshCw, Server, Sun, Moon, Trash2, Activity, RotateCcw, AlertTriangle, HardDrive, ShieldCheck, Layers, BookOpen, Plug, Bot, ScrollText, ChevronRight } from "lucide-react";
import type {
  IntegrationInfo,
  ModelInfo,
  ProviderInfo,
  SavedProviderSummary,
  ServiceStatusInfo,
  StorageStatusInfo,
} from "../types/opencode";
import { SelectCombobox } from "./ui/SelectCombobox";
import { CustomSwitch } from "./ui/CustomSwitch";
import { SegmentedControl } from "./ui/SegmentedControl";

interface SettingsScreenProps {
  theme: "dark" | "light";
  onChangeTheme: (theme: "dark" | "light") => void;
  motionPref: "system" | "full" | "reduced";
  onChangeMotionPref: (pref: "system" | "full" | "reduced") => void;
  serviceStatus: ServiceStatusInfo;
  storageStatus: StorageStatusInfo;
  syncing: boolean;
  onRestartServer: () => void;
  onRebootstrap: () => void;
  onRequestStorageAccess: () => void;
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
  onRebootstrap,
  onRequestStorageAccess,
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
}) => {
  const [selectedProviderId, setSelectedProviderId] = useState("anthropic");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [logsOpen, setLogsOpen] = useState(serviceStatus.status === "error");

  useEffect(() => {
    if (serviceStatus.status === "error") {
      setLogsOpen(true);
    }
  }, [serviceStatus.status]);

  const modelOptions = useMemo(() => {
    const providerMap = new Map(providers.map((p) => [p.id, p.name]));
    return models
      .filter((m) => m.enabled && (!m.type || m.type === "chat"))
      .map((m) => ({
        value: `${m.providerID}/${m.id}`,
        label: m.name || m.id,
        group: providerMap.get(m.providerID) || m.providerID,
        meta: `${Math.round(m.limit.context / 1000)}k ctx`,
      }));
  }, [models, providers]);

  const providerOptions = useMemo(() => {
    const popularOrder = [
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
                onClick={onRebootstrap}
                className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-primary)]"
              >
                Re-run Bootstrap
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
            emptyMessage="No models returned by opencode /api/model yet."
          />
          <p className="text-[12px] text-[var(--fc-text-muted)]">
            {integrations.length === 0 && serviceStatus.status !== "running" && serviceStatus.status !== "idle"
              ? "Waiting for local opencode server. Start/Restart agent below, then tap Sync."
              : modelOptions.length === 0
                ? `${integrations.length} integrations available. Save an API key below and tap Sync to enable chat models.`
                : `Live snapshot from opencode /api/provider and /api/model (${providers.length} providers, ${modelOptions.length} chat models).`}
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

          <form onSubmit={handleSave} className="space-y-3">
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
              onClick={onRestartServer}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] font-medium text-[14px] hover:bg-[var(--fc-bg-hover)]"
            >
              <RefreshCw className="w-4 h-4" />
              Restart opencode server
            </button>
            <button
              type="button"
              onClick={onRebootstrap}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] font-medium text-[14px] hover:bg-[var(--fc-bg-hover)]"
            >
              <RotateCcw className="w-4 h-4" />
              Re-run bootstrap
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
        </section>

        {/* Full File Access (Termux-equivalent Storage) */}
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
            Shared storage at <code className="fc-mono">{storageStatus.sharedPath}</code> and Termux symlinks at{" "}
            <code className="fc-mono">{storageStatus.homeStoragePath}</code>.
          </p>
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
                OpenCode Capabilities Hub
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
                { value: "dark", label: "Obsidian", icon: <Moon className="w-3.5 h-3.5" /> },
                { value: "light", label: "Alabaster", icon: <Sun className="w-3.5 h-3.5" /> },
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
        </section>
      </div>
    </div>
  );
};
