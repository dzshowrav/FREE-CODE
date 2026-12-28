import React, { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, Plus, Trash2 } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { Modal } from "./ui/Modal";

interface MaskedField {
  key: string;
  masked: string;
  configured: boolean;
}

interface McpSecretsModalProps {
  open: boolean;
  serverName: string | null;
  onClose: () => void;
  onSaved: () => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const McpSecretsModal: React.FC<McpSecretsModalProps> = ({
  open,
  serverName,
  onClose,
  onSaved,
  onToast,
}) => {
  const [envFields, setEnvFields] = useState<MaskedField[]>([]);
  const [headerFields, setHeaderFields] = useState<MaskedField[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newKind, setNewKind] = useState<"env" | "header">("env");
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [revealNew, setRevealNew] = useState(false);
  const [bearerToken, setBearerToken] = useState("");
  const [revealBearer, setRevealBearer] = useState(false);

  const resetInputs = () => {
    setNewKey("");
    setNewValue("");
    setRevealNew(false);
    setBearerToken("");
    setRevealBearer(false);
    setError(null);
  };

  const loadSecrets = useCallback(async (srv: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await opencodeClient.getMcpSecrets(srv);
      setEnvFields(data.env || []);
      setHeaderFields(data.headers || []);
    } catch (err) {
      setError((err as Error).message || "Could not load MCP keys");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && serverName) {
      resetInputs();
      void loadSecrets(serverName);
    }
  }, [open, serverName, loadSecrets]);

  const handleClose = () => {
    resetInputs();
    onClose();
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverName) return;
    const k = newKey.trim();
    const v = newValue.trim();
    if (!k || !v) return;
    setSaving(true);
    setError(null);
    try {
      const patch = newKind === "env" ? { env: { [k]: v } } : { headers: { [k]: v } };
      const next = await opencodeClient.setMcpSecrets(serverName, patch);
      setEnvFields(next.env || []);
      setHeaderFields(next.headers || []);
      setNewKey("");
      setNewValue("");
      setRevealNew(false);
      onToast?.(`Saved ${k} for ${serverName}`, "success");
      onSaved();
    } catch (err) {
      setError((err as Error).message || "Failed to save key");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBearer = async () => {
    if (!serverName) return;
    const tok = bearerToken.trim();
    if (!tok) return;
    setSaving(true);
    setError(null);
    try {
      const val = tok.toLowerCase().startsWith("bearer ") ? tok : `Bearer ${tok}`;
      const next = await opencodeClient.setMcpSecrets(serverName, { headers: { Authorization: val } });
      setEnvFields(next.env || []);
      setHeaderFields(next.headers || []);
      setBearerToken("");
      setRevealBearer(false);
      onToast?.(`Saved Bearer token for ${serverName}`, "success");
      onSaved();
    } catch (err) {
      setError((err as Error).message || "Failed to save Bearer token");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteField = async (kind: "env" | "header", key: string) => {
    if (!serverName) return;
    setSaving(true);
    setError(null);
    try {
      await opencodeClient.deleteMcpSecrets(
        serverName,
        kind === "env" ? { env: [key] } : { headers: [key] },
      );
      await loadSecrets(serverName);
      onToast?.(`Removed ${key}`, "info");
      onSaved();
    } catch (err) {
      setError((err as Error).message || "Failed to remove key");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(serverName)}
      onClose={handleClose}
      title="MCP API Keys & Headers"
      subtitle={serverName ? `${serverName} · stored privately (0600)` : undefined}
    >
      <div className="space-y-3.5 text-[12.5px]">
        <div className="flex items-start gap-2 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[11.5px] text-[var(--fc-text-secondary)]">
          <KeyRound className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0 mt-0.5" />
          <span>
            Saved values stay in app-private <code className="fc-mono">mcp-secrets.json</code> (mode <code className="fc-mono">0600</code>) and are always masked after saving.
          </span>
        </div>

        {error && (
          <div className="px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] text-[var(--fc-danger)] text-[12px]">
            {error}
          </div>
        )}

        {/* Saved masked keys */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            Saved Credentials
          </div>
          {loading ? (
            <div className="text-[12px] text-[var(--fc-text-muted)] py-2">Loading keys...</div>
          ) : envFields.length === 0 && headerFields.length === 0 ? (
            <div className="text-[12px] text-[var(--fc-text-muted)] py-2">
              No API keys or custom headers configured yet.
            </div>
          ) : (
            <div className="space-y-1.5">
              {envFields.map((f) => (
                <div
                  key={`env-${f.key}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="fc-mono font-semibold text-[12px] text-[var(--fc-text-primary)] truncate">
                        {f.key}
                      </span>
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-[var(--fc-bg-tool)] text-[var(--fc-text-muted)] border border-[var(--fc-border)]">
                        env
                      </span>
                    </div>
                    <div className="fc-mono text-[11px] text-[var(--fc-text-muted)]">{f.masked}</div>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    aria-label={`Remove env ${f.key}`}
                    onClick={() => void handleDeleteField("env", f.key)}
                    className="fc-tap-target fc-focus-ring p-2 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {headerFields.map((f) => (
                <div
                  key={`hdr-${f.key}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="fc-mono font-semibold text-[12px] text-[var(--fc-text-primary)] truncate">
                        {f.key}
                      </span>
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]">
                        header
                      </span>
                    </div>
                    <div className="fc-mono text-[11px] text-[var(--fc-text-muted)]">{f.masked}</div>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    aria-label={`Remove header ${f.key}`}
                    onClick={() => void handleDeleteField("header", f.key)}
                    className="fc-tap-target fc-focus-ring p-2 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Bearer Token helper for remote HTTP/SSE MCPs */}
        <div className="space-y-1.5 pt-2 border-t border-[var(--fc-border-subtle)]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            Quick Bearer Token (Remote)
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type={revealBearer ? "text" : "password"}
              autoComplete="off"
              value={bearerToken}
              onChange={(e) => setBearerToken(e.target.value)}
              placeholder="Paste API key / Bearer token"
              aria-label="Bearer token"
              className="fc-focus-ring flex-1 min-h-[40px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
            <button
              type="button"
              aria-label={revealBearer ? "Hide Bearer token" : "Show Bearer token"}
              onClick={() => setRevealBearer((v) => !v)}
              className="fc-tap-target fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]"
            >
              {revealBearer ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled={saving || !bearerToken.trim()}
              onClick={() => void handleSaveBearer()}
              className="fc-tap-target fc-focus-ring px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-50"
            >
              Set
            </button>
          </div>
        </div>

        {/* Add / rotate Env Var or Custom Header */}
        <form noValidate onSubmit={(e) => void handleSaveEntry(e)} className="space-y-2 pt-2 border-t border-[var(--fc-border-subtle)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
              Add / Rotate Key
            </span>
            <div className="inline-flex rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] p-0.5">
              {(["env", "header"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={newKind === k}
                  onClick={() => setNewKind(k)}
                  className={`px-2.5 py-1 rounded-[var(--fc-radius-xs)] text-[11px] font-semibold ${
                    newKind === k
                      ? "bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                      : "text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {k === "env" ? "Env Var" : "Header"}
                </button>
              ))}
            </div>
          </div>
          <input
            type="text"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder={newKind === "env" ? "Key name (e.g. GITHUB_TOKEN)" : "Header name (e.g. X-API-Key)"}
            aria-label="Credential key name"
            className="fc-focus-ring w-full min-h-[40px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
          />
          <div className="flex items-center gap-1.5">
            <input
              type={revealNew ? "text" : "password"}
              autoComplete="off"
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder="Secret value"
              aria-label="Credential secret value"
              className="fc-focus-ring flex-1 min-h-[40px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
            <button
              type="button"
              aria-label={revealNew ? "Hide secret value" : "Show secret value"}
              onClick={() => setRevealNew((v) => !v)}
              className="fc-tap-target fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]"
            >
              {revealNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
            <button
              type="submit"
              disabled={saving || !newKey.trim() || !newValue.trim()}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Save
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
