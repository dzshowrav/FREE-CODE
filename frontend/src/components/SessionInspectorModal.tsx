import React, { useCallback, useEffect, useRef, useState } from "react";
import { Archive, BarChart3, CheckCircle2, Image as ImageIcon, Inbox, Plus, RefreshCw, ScrollText, Trash2 } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

export type SessionInspectorTab = "queue" | "assets" | "rules" | "stats";

interface SessionInspectorModalProps {
  open: boolean;
  initialTab?: SessionInspectorTab;
  activeSessionId: string | null;
  onClose: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const SessionInspectorModal: React.FC<SessionInspectorModalProps> = ({
  open,
  initialTab = "queue",
  activeSessionId,
  onClose,
  onToast,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 900 : true,
  );
  const [tab, setTab] = useState<SessionInspectorTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [inbox, setInbox] = useState<Array<Record<string, unknown>>>([]);
  const [assets, setAssets] = useState<Array<Record<string, unknown>>>([]);
  const [rules, setRules] = useState<Array<{ key: string; value: unknown }>>([]);
  const [ruleKey, setRuleKey] = useState("");
  const [ruleVal, setRuleVal] = useState("");
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [activeMap, setActiveMap] = useState<Record<string, unknown>>({});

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
      const [statsRes, activeRes] = await Promise.all([
        opencodeClient.getSessionStats().catch(() => null),
        opencodeClient.getActiveSessions().catch(() => ({})),
      ]);
      if (!mountedRef.current) return;
      setStats(statsRes);
      setActiveMap(activeRes);

      if (activeSessionId) {
        const [inboxRes, assetRes, ruleRes] = await Promise.all([
          opencodeClient.listSessionInbox(activeSessionId).catch(() => []),
          opencodeClient.listSessionAssets(activeSessionId).catch(() => []),
          opencodeClient.listSessionInstructionEntries(activeSessionId).catch(() => []),
        ]);
        if (!mountedRef.current) return;
        setInbox(inboxRes);
        setAssets(assetRes);
        setRules(ruleRes);
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [activeSessionId]);

  useEffect(() => {
    if (open) void refreshAll();
  }, [open, refreshAll]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSessionId || !ruleKey.trim()) return;
    try {
      let parsed: unknown = ruleVal;
      try {
        parsed = JSON.parse(ruleVal);
      } catch {
        parsed = ruleVal;
      }
      await opencodeClient.putSessionInstructionEntry(activeSessionId, ruleKey.trim(), parsed);
      setRuleKey("");
      setRuleVal("");
      await refreshAll();
      onToast("Saved session instruction entry", "success");
    } catch (err) {
      onToast(`Rule save failed: ${(err as Error).message}`, "danger");
    }
  };

  const headerActions = (
    <button
      type="button"
      aria-label="Refresh session inspector"
      onClick={() => void refreshAll()}
      className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]"
    >
      <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
    </button>
  );

  const body = (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] p-1 border border-[var(--fc-border)]">
        {[
          { value: "queue" as const, label: "Queue", count: inbox.length, Icon: Inbox },
          { value: "assets" as const, label: "Assets", count: assets.length, Icon: ImageIcon },
          { value: "rules" as const, label: "Rules", count: rules.length, Icon: ScrollText },
          { value: "stats" as const, label: "Stats", count: Object.keys(activeMap).length, Icon: BarChart3 },
        ].map(({ value, label, count, Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`fc-tap-target fc-focus-ring flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 rounded-[var(--fc-radius-sm)] text-[11px] font-medium ${
              tab === value
                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border border-[var(--fc-accent)]/35"
                : "text-[var(--fc-text-secondary)] border border-transparent hover:bg-[var(--fc-bg-hover)]"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
            <span className="text-[10px] fc-mono opacity-75">{count}</span>
          </button>
        ))}
      </div>

      {/* QUEUE / INBOX */}
      {tab === "queue" && (
        <div className="space-y-2.5">
          {inbox.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              Inbox queue is empty.
            </div>
          ) : (
            inbox.map((item, idx) => {
              const id = String(item.id || idx);
              const delivery = item.delivery === "queue" ? "queue" : "steer";
              const payload = (item.payload ?? {}) as Record<string, unknown>;
              const preview = typeof payload.text === "string" ? payload.text : String(item.type || "queued item");
              return (
                <div
                  key={id}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] text-[var(--fc-text-primary)] truncate">{preview}</div>
                    <div className="text-[11px] fc-mono text-[var(--fc-text-muted)]">
                      {String(item.type || "input")} · {delivery}
                    </div>
                  </div>
                  {activeSessionId && typeof item.id === "string" && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await opencodeClient.updateSessionInbox(
                            activeSessionId,
                            item.id as string,
                            delivery === "steer" ? "queue" : "steer",
                          );
                          void refreshAll();
                        }}
                        className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[11px] font-medium text-[var(--fc-text-primary)]"
                      >
                        {delivery === "steer" ? "To Queue" : "Steer"}
                      </button>
                      <button
                        type="button"
                        aria-label="Cancel queued item"
                        onClick={async () => {
                          await opencodeClient.cancelSessionInbox(activeSessionId, item.id as string);
                          void refreshAll();
                        }}
                        className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SESSION ASSETS */}
      {tab === "assets" && (
        <div className="space-y-2.5">
          {assets.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No session media or document assets indexed yet.
            </div>
          ) : (
            assets.map((asset, i) => (
              <div
                key={String(asset.id || i)}
                className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--fc-text-primary)] truncate">
                    {String(asset.name || asset.path || asset.id || "Asset")}
                  </div>
                  <div className="text-[11px] fc-mono text-[var(--fc-text-muted)]">
                    {String(asset.type || "file")} · {String(asset.source || "")}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* PER-SESSION INSTRUCTION ENTRIES */}
      {tab === "rules" && (
        <div className="space-y-3">
          <form
            noValidate
            onSubmit={handleAddRule}
            className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2"
          >
            <input
              type="text"
              value={ruleKey}
              onChange={(e) => setRuleKey(e.target.value)}
              placeholder="Entry key (e.g. target-stack)"
              aria-label="Session instruction key"
              className="fc-focus-ring w-full min-h-[42px] px-3 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
            <textarea
              rows={2}
              value={ruleVal}
              onChange={(e) => setRuleVal(e.target.value)}
              placeholder="Instruction value (string or JSON)..."
              aria-label="Session instruction value"
              className="fc-focus-ring w-full p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] resize-none"
            />
            <button
              type="submit"
              disabled={!activeSessionId || !ruleKey.trim()}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              <span>Save Entry</span>
            </button>
          </form>

          {rules.map((r) => (
            <div
              key={r.key}
              className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-start justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="fc-mono text-[12.5px] font-semibold text-[var(--fc-accent)]">{r.key}</div>
                <pre className="fc-selectable fc-mono text-[11.5px] text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words mt-0.5">
                  {typeof r.value === "string" ? r.value : JSON.stringify(r.value, null, 2)}
                </pre>
              </div>
              {activeSessionId && (
                <button
                  type="button"
                  aria-label={`Remove entry ${r.key}`}
                  onClick={async () => {
                    await opencodeClient.deleteSessionInstructionEntry(activeSessionId, r.key);
                    void refreshAll();
                  }}
                  className="p-1.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* LIFECYCLE & STATS */}
      {tab === "stats" && (
        <div className="space-y-3">
          {activeSessionId && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  await opencodeClient.markSessionViewed(activeSessionId).catch(() => {});
                  onToast("Marked session as viewed", "success");
                }}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] font-medium text-[var(--fc-text-primary)]"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                <span>Mark viewed</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await opencodeClient.backgroundSessionTools(activeSessionId).catch(() => {});
                  onToast("Moved active tools to background", "info");
                }}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] font-medium text-[var(--fc-text-primary)]"
              >
                <Archive className="w-3.5 h-3.5 text-[var(--fc-caution)]" />
                <span>Background tools</span>
              </button>
            </div>
          )}

          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2">
            <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
              Active sessions: {Object.keys(activeMap).length}
            </div>
            {stats ? (
              <pre className="fc-selectable fc-mono text-[11.5px] text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words max-h-60 overflow-y-auto">
                {JSON.stringify(stats, null, 2)}
              </pre>
            ) : (
              <div className="text-[12px] text-[var(--fc-text-muted)]">No stats available yet.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="Session Inspector"
        subtitle="Queue, assets, instruction entries & stats"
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
      title="Session Inspector"
      subtitle="Queue, assets, instruction entries & stats"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3">
        <div className="flex justify-end">{headerActions}</div>
        {body}
      </div>
    </Modal>
  );
};
