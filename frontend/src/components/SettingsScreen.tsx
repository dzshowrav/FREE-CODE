import React, { useMemo, useState } from "react";
import { KeyRound, RefreshCw, Server, Sun, Moon, Trash2, Activity } from "lucide-react";
import type {
  IntegrationInfo,
  ModelInfo,
  ProviderInfo,
  SavedProviderSummary,
  ServiceStatusInfo,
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
  onRestartServer: () => void;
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
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  theme,
  onChangeTheme,
  motionPref,
  onChangeMotionPref,
  serviceStatus,
  onRestartServer,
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
}) => {
  const [selectedProviderId, setSelectedProviderId] = useState(
    integrations[0]?.id || providers[0]?.id || "anthropic",
  );
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [savingKey, setSavingKey] = useState(false);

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
    const ids = new Map<string, string>();
    integrations.forEach((i) => ids.set(i.id, i.name || i.id));
    providers.forEach((p) => {
      if (!ids.has(p.id)) ids.set(p.id, p.name || p.id);
    });
    if (ids.size === 0) {
      ["anthropic", "openai", "google", "openrouter", "mistral"].forEach((id) =>
        ids.set(id, id.charAt(0).toUpperCase() + id.slice(1)),
      );
    }
    return Array.from(ids.entries()).map(([value, label]) => ({ value, label }));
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
            onClick={onRefreshData}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] px-3 text-[13px] font-medium text-[var(--fc-text-primary)] gap-1.5 hover:bg-[var(--fc-bg-hover)]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Sync</span>
          </button>
        </div>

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
            Live snapshot from opencode <code className="fc-mono">/api/provider</code> and{" "}
            <code className="fc-mono">/api/model</code> ({providers.length} providers, {modelOptions.length} chat models).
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

          <button
            type="button"
            onClick={onRestartServer}
            className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] font-medium text-[14px] hover:bg-[var(--fc-bg-hover)]"
          >
            <RefreshCw className="w-4 h-4" />
            Restart opencode server
          </button>

          {logs.length > 0 && (
            <div x-data="{ open: false }" className="pt-1">
              <button
                type="button"
                x-on:click="open = !open"
                className="fc-focus-ring text-[12px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] py-1"
              >
                Toggle daemon diagnostics ({logs.length} lines)
              </button>
              <pre
                x-show="open"
                className="fc-selectable fc-mono mt-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[11px] text-[var(--fc-text-secondary)] max-h-44 overflow-auto"
              >
                {logs.join("\n")}
              </pre>
            </div>
          )}
        </section>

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
