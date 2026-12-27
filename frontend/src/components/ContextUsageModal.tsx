import React, { useEffect, useState } from "react";
import { AlertCircle, Gauge, Layers, Loader2, Minimize2, RefreshCw, Sparkles } from "lucide-react";
import type { ContextUsageInfo, TokenUsageInfo, UsageLimitsInfo } from "../types/opencode";
import { opencodeClient } from "../api/opencodeClient";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

interface ContextUsageModalProps {
  open: boolean;
  onClose: () => void;
  contextLimit: number;
  sessionTokens: TokenUsageInfo;
  sessionCost: number;
  contextUsage: ContextUsageInfo | null;
  usageLimits: UsageLimitsInfo | null;
  running: boolean;
  compacting: boolean;
  compactionDelta?: string;
  compactionError: string | null;
  onCompact: () => void;
  onRefresh: () => void;
}

export function formatTokenCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export const ContextUsageModal: React.FC<ContextUsageModalProps> = ({
  open,
  onClose,
  contextLimit,
  sessionTokens,
  sessionCost,
  contextUsage,
  usageLimits,
  running,
  compacting,
  compactionDelta,
  compactionError,
  onCompact,
  onRefresh,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : true,
  );
  const [deferredInfo, setDeferredInfo] = useState<{
    indexedToolCount: number;
    savedTokensEst: number;
    loadedCount: number;
  } | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = () => {
      void opencodeClient
        .getToolSearchStatus()
        .then((res) => {
          if (active && res) {
            setDeferredInfo({
              indexedToolCount: res.indexedToolCount ?? 0,
              savedTokensEst: res.savedTokensEst ?? 0,
              loadedCount: res.loadedTools?.length ?? 0,
            });
          }
        })
        .catch(() => {});
    };
    load();
    const onEv = () => load();
    window.addEventListener("freecode.tool_search.updated", onEv);
    return () => {
      active = false;
      window.removeEventListener("freecode.tool_search.updated", onEv);
    };
  }, [open]);

  const measured = contextUsage?.window.measured ?? sessionTokens.input + sessionTokens.cache.read;
  const limit = contextUsage?.window.limit ?? contextLimit;
  const pct = limit > 0 ? Math.min(100, Math.round((measured / limit) * 100)) : 0;

  const body = (
    <div className="space-y-4">
      {/* Context Meter */}
      <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--fc-text-primary)]">
            <Gauge className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
            Active Context Window
          </span>
          <span className="fc-mono text-[12px] text-[var(--fc-text-secondary)] shrink-0">
            {formatTokenCount(measured)} / {formatTokenCount(limit)} ({pct}%)
          </span>
        </div>

        <div className="h-2.5 w-full rounded-full bg-[var(--fc-bg-tool)] overflow-hidden border border-[var(--fc-border-subtle)]">
          <div
            className={`h-full transition-all duration-300 ${
              pct >= 85
                ? "bg-[var(--fc-danger)]"
                : pct >= 65
                  ? "bg-[var(--fc-caution)]"
                  : "bg-[var(--fc-accent)]"
            }`}
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--fc-text-muted)]">
          <span>
            {compacting
              ? "Compacting conversation summary..."
              : contextUsage?.compactionCount
                ? `Compacted ${contextUsage.compactionCount}x`
                : "Not compacted yet"}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={running || compacting}
              onClick={onCompact}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/40 text-[var(--fc-accent)] font-medium disabled:opacity-50 whitespace-nowrap"
            >
              {compacting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Minimize2 className="w-3.5 h-3.5" />
              )}
              <span>{compacting ? "Compacting..." : "Compact"}</span>
            </button>
          </div>
        </div>

        {compacting && compactionDelta && (
          <pre className="fc-selectable fc-mono max-h-32 overflow-y-auto whitespace-pre-wrap break-words px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[11px] text-[var(--fc-text-secondary)]">
            {compactionDelta}
          </pre>
        )}

        {compactionError && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[12px] text-[var(--fc-danger)]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{compactionError}</span>
          </div>
        )}
      </div>

      {/* Cumulative Session Tokens */}
      {deferredInfo && (deferredInfo.indexedToolCount > 0 || deferredInfo.savedTokensEst > 0) && (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fc-accent)]">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            Deferred MCP Savings
          </span>
          <span className="fc-mono text-[11.5px] font-semibold text-[var(--fc-text-primary)]">
            ~{formatTokenCount(deferredInfo.savedTokensEst)} saved/turn ({deferredInfo.indexedToolCount} deferred · {deferredInfo.loadedCount} loaded)
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {[
          { label: "Input", value: formatTokenCount(sessionTokens.input) },
          { label: "Output", value: formatTokenCount(sessionTokens.output) },
          { label: "Reasoning", value: formatTokenCount(sessionTokens.reasoning) },
          { label: "Cache Read", value: formatTokenCount(sessionTokens.cache.read) },
          { label: "Cache Write", value: formatTokenCount(sessionTokens.cache.write) },
          { label: "Session Cost", value: `$${sessionCost.toFixed(4)}` },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] px-3 py-2.5"
          >
            <div className="text-[11px] text-[var(--fc-text-muted)]">{stat.label}</div>
            <div className="text-[14px] font-semibold fc-mono text-[var(--fc-text-primary)]">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Context Buckets */}
      {contextUsage && contextUsage.buckets.length > 0 && (
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            <Layers className="w-3.5 h-3.5" />
            Context Breakdown
          </div>
          <div className="space-y-1.5">
            {contextUsage.buckets
              .filter((b) => b.tokens > 0)
              .sort((a, b) => b.tokens - a.tokens)
              .map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] text-[12px]"
                >
                  <span className="font-medium text-[var(--fc-text-primary)]">{b.id}</span>
                  <span className="fc-mono text-[var(--fc-text-secondary)]">
                    {formatTokenCount(b.tokens)} tok ({b.count})
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Usage Limits (FREE-CODE / provider budgets if connected) */}
      {usageLimits && (usageLimits.go || usageLimits.budgets.length > 0) && (
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            <Sparkles className="w-3.5 h-3.5" />
            Account Usage Limits
          </div>
          {usageLimits.go && (
            <div className="grid grid-cols-3 gap-2">
              {(["rolling", "weekly", "monthly"] as const).map((k) => (
                <div
                  key={k}
                  className="rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] p-2.5"
                >
                  <div className="text-[11px] capitalize text-[var(--fc-text-muted)]">{k}</div>
                  <div className="text-[13px] font-semibold fc-mono text-[var(--fc-text-primary)]">
                    {Math.round(usageLimits.go![k].percent)}%
                  </div>
                </div>
              ))}
            </div>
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
        title="Token & Context Usage"
        subtitle="Live model context occupancy, cache hits & compaction"
      >
        {body}
      </FullScreenView>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Token & Context Usage"
      subtitle="Live model context occupancy, cache hits, and cost"
      maxWidthClass="max-w-lg"
    >
      {body}
    </Modal>
  );
};
