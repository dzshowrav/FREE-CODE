import React, { useCallback, useEffect, useState } from "react";
import { Check, KeyRound, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { PermissionRequest } from "../types/opencode";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

export type SecurityTab = "credentials" | "permissions";

interface SecurityCredentialsModalProps {
  open: boolean;
  initialTab?: SecurityTab;
  onClose: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
  onMetadataChanged?: () => void;
}

export const SecurityCredentialsModal: React.FC<SecurityCredentialsModalProps> = ({
  open,
  initialTab = "credentials",
  onClose,
  onToast,
  onMetadataChanged,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 900 : true,
  );
  const [tab, setTab] = useState<SecurityTab>(initialTab);
  const [loading, setLoading] = useState(false);

  const [credentials, setCredentials] = useState<
    Array<{ id: string; integrationID: string; label?: string; type?: string; active?: boolean }>
  >([]);
  const [savedRules, setSavedRules] = useState<
    Array<{ id: string; action: string; resource: string; projectID?: string }>
  >([]);
  const [globalPending, setGlobalPending] = useState<PermissionRequest[]>([]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [creds, rules, pending] = await Promise.all([
        opencodeClient.listCredentials().catch(() => []),
        opencodeClient.listSavedPermissions().catch(() => []),
        opencodeClient.listGlobalPendingPermissions().catch(() => []),
      ]);
      setCredentials(creds);
      setSavedRules(rules);
      setGlobalPending(pending);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void refreshAll();
  }, [open, refreshAll]);

  const headerActions = (
    <button
      type="button"
      aria-label="Refresh security data"
      onClick={() => void refreshAll()}
      className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]"
    >
      <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
    </button>
  );

  const body = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] p-1 border border-[var(--fc-border)]">
        {[
          { value: "credentials" as const, label: `Credentials (${credentials.length})`, Icon: KeyRound },
          { value: "permissions" as const, label: `Saved Rules (${savedRules.length})`, Icon: ShieldCheck },
        ].map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`fc-tap-target fc-focus-ring flex items-center justify-center gap-1.5 px-2 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium ${
              tab === value
                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border border-[var(--fc-accent)]/35"
                : "text-[var(--fc-text-secondary)] border border-transparent hover:bg-[var(--fc-bg-hover)]"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {tab === "credentials" && (
        <div className="space-y-2.5">
          {credentials.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No OpenCode credentials stored yet. Add keys in Settings.
            </div>
          ) : (
            credentials.map((cred) => (
              <div
                key={cred.id}
                className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {cred.label || cred.integrationID}
                    </span>
                    {cred.active && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10px] font-semibold">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="fc-mono text-[11px] text-[var(--fc-text-muted)] truncate">
                    {cred.integrationID} · {cred.type || "key"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!cred.active && (
                    <button
                      type="button"
                      onClick={async () => {
                        await opencodeClient.activateCredential(cred.id);
                        onToast(`Activated ${cred.integrationID}`, "success");
                        onMetadataChanged?.();
                        void refreshAll();
                      }}
                      className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[11.5px] font-semibold"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Use</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove credential ${cred.id}`}
                    onClick={async () => {
                      await opencodeClient.deleteCredential(cred.id);
                      onToast(`Removed credential for ${cred.integrationID}`, "caution");
                      onMetadataChanged?.();
                      void refreshAll();
                    }}
                    className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "permissions" && (
        <div className="space-y-3">
          {globalPending.length > 0 && (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/35 p-3 text-[12px] text-[var(--fc-text-primary)]">
              {globalPending.length} pending permission request(s) across sessions.
            </div>
          )}

          {savedRules.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No saved Always-Allow permission rules yet.
            </div>
          ) : (
            savedRules.map((rule) => (
              <div
                key={rule.id}
                className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="fc-mono text-[12.5px] font-semibold text-[var(--fc-accent)]">
                    {rule.action}
                  </div>
                  <div className="fc-mono text-[11.5px] text-[var(--fc-text-secondary)] truncate">
                    {rule.resource}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete permission rule ${rule.id}`}
                  onClick={async () => {
                    await opencodeClient.deleteSavedPermission(rule.id);
                    onToast("Deleted saved permission rule", "caution");
                    void refreshAll();
                  }}
                  className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="Credentials & Permissions"
        subtitle="Account switcher & saved Always-Allow rules"
        headerActions={headerActions}
      >
        {body}
      </FullScreenView>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Credentials & Permissions"
      subtitle="Account switcher & saved Always-Allow rules"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3">
        <div className="flex justify-end">{headerActions}</div>
        {body}
      </div>
    </Modal>
  );
};
