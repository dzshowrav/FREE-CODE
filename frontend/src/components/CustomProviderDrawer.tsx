import React, { useEffect, useState } from "react";
import {
  Activity,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { CustomProviderConfig, CustomProviderProtocol } from "../types/opencode";
import { SlideOverDrawer } from "./ui/SlideOverDrawer";

const PROTOCOL_OPTIONS: Array<{ value: CustomProviderProtocol; label: string; hint: string }> = [
  { value: "openai-chat", label: "OpenAI Chat", hint: "/v1/chat/completions" },
  { value: "openai-responses", label: "OpenAI Responses", hint: "/v1/responses" },
  { value: "anthropic-messages", label: "Anthropic Messages", hint: "/v1/messages" },
];

interface CustomProviderDrawerProps {
  open: boolean;
  editing?: CustomProviderConfig | null;
  onClose: () => void;
  onSaveKey?: (providerId: string, apiKey: string) => Promise<void>;
  onSaved: (config: CustomProviderConfig) => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const CustomProviderDrawer: React.FC<CustomProviderDrawerProps> = ({
  open,
  editing,
  onClose,
  onSaveKey,
  onSaved,
  onToast,
}) => {
  const [providerId, setProviderId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [protocol, setProtocol] = useState<CustomProviderProtocol>("openai-chat");
  const [baseURL, setBaseURL] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [headers, setHeaders] = useState<Array<{ key: string; value: string }>>([]);
  const [modelIds, setModelIds] = useState<string[]>([]);
  const [manualModel, setManualModel] = useState("");
  const [discovering, setDiscovering] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    detail: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setShowKey(false);
    setApiKey("");
    setManualModel("");
    if (editing) {
      setProviderId(editing.id);
      setDisplayName(editing.name);
      setProtocol(editing.protocol);
      setBaseURL(editing.baseURL);
      setHeaders(
        Object.entries(editing.headers || {}).map(([key, value]) => ({ key, value })),
      );
      setModelIds(editing.modelIds || []);
    } else {
      setProviderId("");
      setDisplayName("");
      setProtocol("openai-chat");
      setBaseURL("");
      setHeaders([]);
      setModelIds([]);
    }
  }, [open, editing]);

  const applyNaraPreset = () => {
    setProviderId("nararouter");
    setDisplayName("NaraRouter");
    setProtocol("openai-chat");
    setBaseURL("https://router.bynara.id/v1");
    setTestResult(null);
    onToast("Loaded NaraRouter preset (paste key & tap Discover Models)", "info");
  };

  const buildHeadersRecord = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const row of headers) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && v) out[k] = v;
    }
    return out;
  };

  const handleFetchModels = async () => {
    if (!baseURL.trim()) {
      onToast("Enter a Base URL first", "caution");
      return;
    }
    setDiscovering(true);
    setTestResult(null);
    try {
      const res = await opencodeClient.discoverCustomProviderModels({
        id: providerId.trim() || undefined,
        baseURL: baseURL.trim(),
        protocol,
        apiKey: apiKey.trim() || undefined,
        headers: buildHeadersRecord(),
      });
      if (res.ok) {
        const discovered = res.models.map((m) => m.id);
        setModelIds((prev) => Array.from(new Set([...prev, ...discovered])));
        const warn = (res as { warning?: string }).warning;
        setTestResult({
          ok: !warn,
          detail: warn
            ? `${warn} (${discovered.length} public model(s) loaded)`
            : `Found ${discovered.length} model(s) in ${res.latencyMs}ms`,
        });
        onToast(
          warn ? warn : `Fetched ${discovered.length} live model(s)`,
          warn ? "caution" : "success",
        );
      } else {
        setTestResult({ ok: false, detail: res.error || `HTTP ${res.status}` });
        onToast(res.error || "Could not fetch models", "danger");
      }
    } catch (err) {
      const msg = (err as Error).message || "Discovery failed";
      setTestResult({ ok: false, detail: msg });
      onToast(msg, "danger");
    } finally {
      setDiscovering(false);
    }
  };

  const handleTest = async () => {
    if (!baseURL.trim()) {
      onToast("Enter a Base URL first", "caution");
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await opencodeClient.testCustomProvider({
        id: providerId.trim() || undefined,
        baseURL: baseURL.trim(),
        protocol,
        apiKey: apiKey.trim() || undefined,
      });
      if (res.ok) {
        setTestResult({
          ok: true,
          detail: `Connected (${res.latencyMs}ms · ${res.modelCount} models)`,
        });
        onToast("Gateway connection OK", "success");
      } else {
        setTestResult({ ok: false, detail: res.error || `HTTP ${res.status}` });
        onToast(res.error || "Connection test failed", "danger");
      }
    } catch (err) {
      const msg = (err as Error).message || "Test failed";
      setTestResult({ ok: false, detail: msg });
      onToast(msg, "danger");
    } finally {
      setTesting(false);
    }
  };

  const handleAddManualModel = () => {
    const clean = manualModel.trim();
    if (!clean) return;
    if (!modelIds.includes(clean)) setModelIds((prev) => [...prev, clean]);
    setManualModel("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = providerId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
    if (!cleanId) {
      onToast("Provider ID is required (e.g. litellm, ollama)", "caution");
      return;
    }
    if (!/^https?:\/\//i.test(baseURL.trim())) {
      onToast("Base URL must start with http:// or https://", "caution");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        id: cleanId,
        name: displayName.trim() || cleanId,
        protocol,
        baseURL: baseURL.trim(),
        headers: buildHeadersRecord(),
        modelIds,
      };
      const saved = editing
        ? await opencodeClient.updateCustomProvider(editing.id, payload)
        : await opencodeClient.saveCustomProvider(payload);
      if (apiKey.trim() && onSaveKey) {
        await onSaveKey(saved.id, apiKey.trim());
      }
      onSaved(saved);
      onToast(`Saved gateway "${saved.name}"`, "success");
      onClose();
    } catch (err) {
      onToast((err as Error).message || "Failed to save provider", "danger");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      title={editing ? `Edit Gateway: ${editing.name}` : "Add Custom Provider / Gateway"}
      subtitle="API keys are stored securely in Android Keystore (never in config JSON)."
      onClose={onClose}
    >
      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4 pb-6">
        {!editing && (
          <button
            type="button"
            onClick={applyNaraPreset}
            className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[13px] font-semibold"
          >
            <Sparkles className="w-4 h-4" />
            <span>Load NaraRouter Preset (router.bynara.id)</span>
          </button>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-[12px] font-medium text-[var(--fc-text-secondary)]">
              Provider ID
            </label>
            <input
              type="text"
              value={providerId}
              disabled={Boolean(editing)}
              onChange={(e) => setProviderId(e.target.value)}
              placeholder="e.g. nararouter, litellm"
              aria-label="Custom provider ID"
              className="fc-focus-ring w-full min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono disabled:opacity-60"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[12px] font-medium text-[var(--fc-text-secondary)]">
              Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. My Gateway"
              aria-label="Custom provider display name"
              className="fc-focus-ring w-full min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[12px] font-medium text-[var(--fc-text-secondary)]">Protocol</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            {PROTOCOL_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setProtocol(opt.value)}
                className={`fc-tap-target fc-focus-ring px-3 py-2 rounded-[var(--fc-radius-md)] border text-left transition-colors ${
                  protocol === opt.value
                    ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                    : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                }`}
              >
                <div className="text-[12.5px] font-semibold">{opt.label}</div>
                <div className="text-[10.5px] fc-mono opacity-80 truncate">{opt.hint}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[12px] font-medium text-[var(--fc-text-secondary)]">
            Base URL
          </label>
          <input
            type="url"
            value={baseURL}
            onChange={(e) => setBaseURL(e.target.value)}
            placeholder="https://router.bynara.id/v1"
            aria-label="Custom provider base URL"
            autoComplete="off"
            className="fc-focus-ring w-full min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[12px] font-medium text-[var(--fc-text-secondary)]">
            API Key {editing ? "(leave blank to keep existing)" : "(Android Keystore)"}
          </label>
          <div className="flex gap-2">
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={providerId === "nararouter" ? "sk-nry-..." : "Paste API key..."}
              aria-label="Custom provider API key"
              autoComplete="off"
              className="fc-focus-ring flex-1 min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
            />
            <button
              type="button"
              aria-label={showKey ? "Hide API key" : "Show API key"}
              onClick={() => setShowKey((v) => !v)}
              className="fc-tap-target fc-focus-ring px-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Custom Headers */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--fc-text-secondary)]">
              Custom Headers (optional)
            </span>
            <button
              type="button"
              onClick={() => setHeaders((prev) => [...prev, { key: "", value: "" }])}
              className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11.5px] font-medium text-[var(--fc-text-primary)]"
            >
              <Plus className="w-3 h-3" />
              <span>Header</span>
            </button>
          </div>
          {headers.map((row, idx) => (
            <div key={idx} className="flex gap-1.5 items-center">
              <input
                type="text"
                value={row.key}
                onChange={(e) =>
                  setHeaders((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)),
                  )
                }
                placeholder="Header-Name"
                aria-label={`Header name ${idx + 1}`}
                className="fc-focus-ring w-[42%] px-2.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
              />
              <input
                type="text"
                value={row.value}
                onChange={(e) =>
                  setHeaders((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                  )
                }
                placeholder="Value"
                aria-label={`Header value ${idx + 1}`}
                className="fc-focus-ring flex-1 px-2.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
              />
              <button
                type="button"
                aria-label="Remove header"
                onClick={() => setHeaders((prev) => prev.filter((_, i) => i !== idx))}
                className="fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Discovery & Test Row */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={discovering}
            onClick={() => void handleFetchModels()}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[12.5px] font-semibold disabled:opacity-50"
          >
            {discovering ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            <span>Fetch Live Models</span>
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[12.5px] font-semibold disabled:opacity-50"
          >
            {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
            <span>Test Connection</span>
          </button>
        </div>

        {testResult && (
          <div
            className={`px-3 py-2 rounded-[var(--fc-radius-md)] border text-[12px] flex items-start gap-2 overflow-hidden ${
              testResult.ok
                ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40 text-[var(--fc-text-primary)]"
                : "bg-[var(--fc-danger-soft)] border-[var(--fc-danger)]/40 text-[var(--fc-danger)]"
            }`}
          >
            {testResult.ok ? (
              <Check className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0 mt-0.5" />
            ) : (
              <X className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            )}
            <span className="min-w-0 flex-1 break-words">{testResult.detail}</span>
          </div>
        )}

        {/* Models list + manual add */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-[var(--fc-text-secondary)]">
            Models ({modelIds.length})
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualModel}
              onChange={(e) => setManualModel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddManualModel();
                }
              }}
              placeholder="Add model ID (or tap Discover)"
              aria-label="Manual model ID"
              className="fc-focus-ring flex-1 min-h-[40px] px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
            />
            <button
              type="button"
              onClick={handleAddManualModel}
              className="fc-tap-target fc-focus-ring px-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[12px] font-semibold"
            >
              Add
            </button>
          </div>
          {modelIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
              {modelIds.map((mid) => (
                <span
                  key={mid}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11px] fc-mono text-[var(--fc-text-primary)]"
                >
                  <span className="truncate max-w-[200px]">{mid}</span>
                  <button
                    type="button"
                    aria-label={`Remove model ${mid}`}
                    onClick={() => setModelIds((prev) => prev.filter((m) => m !== mid))}
                    className="text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="fc-tap-target fc-focus-ring w-full py-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[14px] font-semibold disabled:opacity-50"
        >
          {saving ? "Saving gateway..." : editing ? "Save Changes" : "Save Custom Gateway"}
        </button>
      </form>
    </SlideOverDrawer>
  );
};
