import React, { useCallback, useEffect, useState } from "react";
import { Check, KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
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
  const [newRuleAction, setNewRuleAction] = useState("shell");
  const [newRuleResource, setNewRuleResource] = useState("");
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editRuleAction, setEditRuleAction] = useState("");
  const [editRuleResource, setEditRuleResource] = useState("");
  const [ruleBusy, setRuleBusy] = useState(false);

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
              No FREE-CODE credentials stored yet. Add keys in Settings.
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

          {/* Add new saved rule form */}
          <form
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newRuleAction.trim() || !newRuleResource.trim()) {
                onToast("Enter both action and resource pattern", "caution");
                return;
              }
              setRuleBusy(true);
              try {
                await opencodeClient.createSavedPermission({
                  action: newRuleAction.trim(),
                  resource: newRuleResource.trim(),
                });
                setNewRuleResource("");
                onToast("Saved rule added", "success");
                await refreshAll();
              } catch (err) {
                onToast((err as Error).message || "Failed to add rule", "danger");
              } finally {
                setRuleBusy(false);
              }
            }}
            className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2.5"
          >
            <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
              Add saved Always-Allow rule
            </div>
            <div className="flex flex-wrap gap-1.5">
              {["shell", "read", "write", "edit", "external_directory", "mcp"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNewRuleAction(preset)}
                  className={`fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[11px] fc-mono border ${
                    newRuleAction === preset
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/45 text-[var(--fc-accent)] font-semibold"
                      : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newRuleAction}
                onChange={(e) => setNewRuleAction(e.target.value)}
                placeholder="Action (e.g. shell)"
                aria-label="Rule action"
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
              />
              <input
                type="text"
                value={newRuleResource}
                onChange={(e) => setNewRuleResource(e.target.value)}
                placeholder="Resource pattern (e.g. git *)"
                aria-label="Rule resource pattern"
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
              />
            </div>
            <button
              type="submit"
              disabled={ruleBusy}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{ruleBusy ? "Saving..." : "Add rule"}</span>
            </button>
          </form>

          {savedRules.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No saved Always-Allow permission rules yet.
            </div>
          ) : (
            savedRules.map((rule) => {
              const isEditing = editingRuleId === rule.id;
              return (
                <div
                  key={rule.id}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2"
                >
                  {isEditing ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editRuleAction}
                          onChange={(e) => setEditRuleAction(e.target.value)}
                          aria-label="Edit rule action"
                          className="fc-focus-ring w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
                        />
                        <input
                          type="text"
                          value={editRuleResource}
                          onChange={(e) => setEditRuleResource(e.target.value)}
                          aria-label="Edit rule resource"
                          className="fc-focus-ring w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingRuleId(null)}
                          className="fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-secondary)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await opencodeClient.updateSavedPermission(rule.id, {
                                action: editRuleAction.trim(),
                                resource: editRuleResource.trim(),
                              });
                              setEditingRuleId(null);
                              onToast("Updated saved rule", "success");
                              await refreshAll();
                            } catch (err) {
                              onToast((err as Error).message || "Update failed", "danger");
                            }
                          }}
                          className="fc-focus-ring px-3 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
                        >
                          Save
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="fc-mono text-[12.5px] font-semibold text-[var(--fc-accent)]">
                          {rule.action}
                        </div>
                        <div className="fc-mono text-[11.5px] text-[var(--fc-text-secondary)] truncate">
                          {rule.resource}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit permission rule ${rule.id}`}
                          onClick={() => {
                            setEditingRuleId(rule.id);
                            setEditRuleAction(rule.action);
                            setEditRuleResource(rule.resource);
                          }}
                          className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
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
                    </div>
                  )}
                </div>
              );
            })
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
