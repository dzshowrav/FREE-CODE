import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
} from "lucide-react";
import { TerminalLogo } from "../ui/TerminalLogo";
import type { GithubAuthStatusSnapshot } from "../../types/opencode";
import { opencodeClient } from "../../api/opencodeClient";
import { triggerHaptic } from "../../utils/haptics";
import { nativeBridge } from "../../bridge/nativeBridge";

interface GitHubAuthCardProps {
  status: GithubAuthStatusSnapshot | null;
  onStatusChange: (next: GithubAuthStatusSnapshot) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

/**
 * Unified Login-with-GitHub card (next19.md Phase 2):
 * - Primary: OAuth Device Flow ("Continue with GitHub" — zero client_secret!)
 * - Secondary: Import from terminal `gh`, Fine-grained PAT (eye toggle), custom Client ID
 * - Connected: avatar, @username, scopes, account switcher, Sign out, needs_reauth reconnect
 */
export const GitHubAuthCard: React.FC<GitHubAuthCardProps> = ({
  status,
  onStatusChange,
  onToast,
}) => {
  const [mode, setMode] = useState<"main" | "pat" | "client_id">("main");
  const [patInput, setPatInput] = useState("");
  const [showPat, setShowPat] = useState(false);
  const [clientIdInput, setClientIdInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceFlow, setDeviceFlow] = useState<{
    flowId: string;
    userCode: string;
    verificationUri: string;
    interval: number;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => () => stopPolling(), []);

  const schedulePoll = (flowId: string, intervalSec: number) => {
    stopPolling();
    pollTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await opencodeClient.pollGithubDeviceFlow(flowId);
        if (res.status === "authorized" && res.authStatus) {
          setDeviceFlow(null);
          setError(null);
          triggerHaptic("confirm");
          onStatusChange(res.authStatus);
          onToast?.(`Connected as @${res.authStatus.activeAccount?.login}`, "success");
          return;
        }
        if (res.status === "pending" || res.status === "slow_down") {
          schedulePoll(flowId, Math.max(5, res.interval || intervalSec));
          return;
        }
        setDeviceFlow(null);
        setError(res.error || "GitHub login did not complete");
      } catch (err) {
        setDeviceFlow(null);
        setError((err as Error).message || "Device polling failed");
      }
    }, Math.max(5, intervalSec) * 1000);
  };

  const handleStartDeviceFlow = async () => {
    setError(null);
    setBusy(true);
    try {
      const flow = await opencodeClient.startGithubDeviceFlow(clientIdInput.trim() || undefined);
      setDeviceFlow({
        flowId: flow.flowId,
        userCode: flow.userCode,
        verificationUri: flow.verificationUri,
        interval: flow.interval,
      });
      setCopiedCode(false);
      triggerHaptic("tap");
      schedulePoll(flow.flowId, flow.interval);
    } catch (err) {
      const msg = (err as Error).message || "Could not start GitHub login";
      setError(msg);
      if (/client id/i.test(msg)) setMode("client_id");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyAndOpen = () => {
    if (!deviceFlow) return;
    if (nativeBridge.writeClipboard) {
      nativeBridge.writeClipboard(deviceFlow.userCode);
    } else if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(deviceFlow.userCode).catch(() => {});
    }
    setCopiedCode(true);
    triggerHaptic("confirm");
    window.open(deviceFlow.verificationUri, "_blank", "noopener,noreferrer");
  };

  const handleCancelDevice = async () => {
    stopPolling();
    const id = deviceFlow?.flowId;
    setDeviceFlow(null);
    if (id) {
      await opencodeClient.cancelGithubDeviceFlow(id).catch(() => {});
    }
  };

  const handlePatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const next = await opencodeClient.loginGithubWithPat(patInput.trim());
      setPatInput("");
      setMode("main");
      triggerHaptic("confirm");
      onStatusChange(next);
      onToast?.(`Connected as @${next.activeAccount?.login}`, "success");
    } catch (err) {
      setError((err as Error).message || "Invalid token");
    } finally {
      setBusy(false);
    }
  };

  const handleImportGh = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await opencodeClient.importGithubFromGhCli();
      triggerHaptic("confirm");
      onStatusChange(next);
      onToast?.(`Synced @${next.activeAccount?.login} from gh CLI`, "success");
    } catch (err) {
      setError((err as Error).message || "No terminal gh login found");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveClientId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientIdInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const next = await opencodeClient.setGithubOauthClientId(clientIdInput.trim());
      onStatusChange(next);
      setMode("main");
      onToast?.("Saved GitHub OAuth Client ID", "success");
    } catch (err) {
      setError((err as Error).message || "Failed to save Client ID");
    } finally {
      setBusy(false);
    }
  };

  // Connected view
  if (status?.activeAccount && status.status !== "disconnected") {
    const acc = status.activeAccount;
    const needsReauth = status.status === "needs_reauth";
    return (
      <div className="p-2.5 space-y-2.5 shrink-0">
        {needsReauth && (
          <div className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[11.5px] text-[var(--fc-text-primary)] space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--fc-caution)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Reconnect required</span>
            </div>
            <p className="text-[11px] text-[var(--fc-text-secondary)] leading-snug">
              Your GitHub token expired or was revoked. Reconnect to restore PR, CI & push access.
            </p>
            <button
              type="button"
              onClick={() => void handleStartDeviceFlow()}
              className="fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold"
            >
              Reconnect GitHub
            </button>
          </div>
        )}

        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-3 space-y-2.5">
          <div className="flex items-center gap-2.5">
            {acc.avatarUrl ? (
              <img
                src={acc.avatarUrl}
                alt={acc.login}
                className="w-8 h-8 rounded-full border border-[var(--fc-border)] shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] flex items-center justify-center text-[12px] font-bold shrink-0">
                {acc.login.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                @{acc.login}
              </div>
              <div className="text-[10.5px] text-[var(--fc-text-muted)] truncate">
                {acc.source === "device"
                  ? "OAuth Device Flow"
                  : acc.source === "gh-cli"
                    ? "Synced from terminal gh"
                    : "Personal Access Token"}
              </div>
            </div>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                needsReauth ? "bg-[var(--fc-caution)]" : "bg-[var(--fc-accent)]"
              }`}
              title={needsReauth ? "Needs reconnect" : "Connected"}
            />
          </div>

          {acc.scopes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {acc.scopes.slice(0, 6).map((sc) => (
                <span
                  key={sc}
                  className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10px] fc-mono text-[var(--fc-text-secondary)]"
                >
                  {sc}
                </span>
              ))}
            </div>
          )}

          {status.accounts.length > 1 && (
            <div className="flex flex-wrap gap-1 pt-1 border-t border-[var(--fc-border-subtle)]">
              {status.accounts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={async () => {
                    const next = await opencodeClient.switchGithubAccount(a.id);
                    onStatusChange(next);
                  }}
                  className={`fc-focus-ring px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] border ${
                    a.id === acc.id
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40 text-[var(--fc-accent)] font-semibold"
                      : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  @{a.login}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={async () => {
                setBusy(true);
                try {
                  const next = await opencodeClient.getGithubAuthStatus();
                  onStatusChange(next);
                } finally {
                  setBusy(false);
                }
              }}
              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? "animate-spin" : ""}`} />
              Sync
            </button>
            <div className="flex-1" />
            <button
              type="button"
              onClick={async () => {
                triggerHaptic("reject");
                const next = await opencodeClient.logoutGithub(false);
                onStatusChange(next);
                onToast?.("Signed out of GitHub", "caution");
              }}
              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] text-[11px] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
            >
              <LogOut className="w-3 h-3" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Active Device Flow code approval view
  if (deviceFlow) {
    return (
      <div className="p-2.5 shrink-0">
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-accent)]/40 p-3 space-y-2.5">
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
            <Loader2 className="w-4 h-4 text-[var(--fc-accent)] animate-spin shrink-0" />
            <span>Approve on GitHub</span>
          </div>
          <div className="py-2.5 px-3 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-center fc-mono text-[18px] font-bold tracking-[0.18em] text-[var(--fc-accent)] select-all">
            {deviceFlow.userCode}
          </div>
          <button
            type="button"
            onClick={handleCopyAndOpen}
            className="fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCode ? "Copied · Open GitHub" : "Copy & Open GitHub"}</span>
            <ExternalLink className="w-3 h-3" />
          </button>
          <div className="flex items-center justify-between text-[11px] text-[var(--fc-text-muted)]">
            <span>Waiting for approval…</span>
            <button
              type="button"
              onClick={() => void handleCancelDevice()}
              className="fc-focus-ring text-[var(--fc-danger)] hover:underline"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-2.5 space-y-2 shrink-0">
      <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-3 space-y-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--fc-text-primary)]">
          <GitBranch className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
          <span>Connect GitHub</span>
        </div>
        <p className="text-[11.5px] text-[var(--fc-text-secondary)] leading-snug">
          One login shared by Sidebar UI, AI tools, <span className="fc-mono">git push</span>, and{" "}
          <span className="fc-mono">gh</span> CLI.
        </p>

        {error && (
          <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[11px] text-[var(--fc-danger)] break-words">
            {error}
          </div>
        )}

        {mode === "main" && (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStartDeviceFlow()}
              className="fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitBranch className="w-3.5 h-3.5" />}
              <span>Continue with GitHub</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleImportGh()}
              className="fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[11.5px] font-medium hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
            >
              <TerminalLogo size={14} animated={false} />
              <span>Import from terminal gh</span>
            </button>

            <div className="flex items-center justify-between pt-1 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode("pat");
                }}
                className="fc-focus-ring inline-flex items-center gap-1 text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
              >
                <KeyRound className="w-3 h-3" />
                Use PAT
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode("client_id");
                }}
                className="fc-focus-ring text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
              >
                OAuth ID
              </button>
            </div>
          </div>
        )}

        {mode === "pat" && (
          <form onSubmit={handlePatSubmit} noValidate className="space-y-2">
            <div className="relative">
              <input
                type={showPat ? "text" : "password"}
                value={patInput}
                onChange={(e) => setPatInput(e.target.value)}
                placeholder="ghp_... or github_pat_..."
                aria-label="GitHub Personal Access Token"
                className="fc-focus-ring w-full h-[34px] pl-2.5 pr-12 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)]"
              />
              <button
                type="button"
                onClick={() => setShowPat((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[10.5px] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
              >
                {showPat ? "Hide" : "Show"}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={busy || !patInput.trim()}
                className="fc-focus-ring flex-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-50"
              >
                {busy ? "Verifying…" : "Save Token"}
              </button>
              <button
                type="button"
                onClick={() => setMode("main")}
                className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-secondary)]"
              >
                Back
              </button>
            </div>
          </form>
        )}

        {mode === "client_id" && (
          <form onSubmit={handleSaveClientId} noValidate className="space-y-2">
            <input
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder="Ov23li..."
              aria-label="GitHub OAuth Client ID"
              className="fc-focus-ring w-full h-[34px] px-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)]"
            />
            <p className="text-[10.5px] text-[var(--fc-text-muted)] leading-snug">
              Public OAuth App Client ID with Device Flow enabled (no client secret needed).
            </p>
            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="submit"
                disabled={busy || !clientIdInput.trim()}
                className="fc-focus-ring flex-1 min-h-[34px] px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-50"
              >
                Save ID
              </button>
              <button
                type="button"
                onClick={() => setMode("main")}
                className="fc-focus-ring min-h-[34px] px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-secondary)]"
              >
                Back
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
