import React from "react";
import { GitCommitHorizontal, RefreshCw } from "lucide-react";
import type { GitCommitEntry } from "../../types/opencode";

interface HistoryTabProps {
  commits: GitCommitEntry[];
  loading?: boolean;
  onRefresh: () => void;
}

/**
 * next19.md Phase 3: Compact Git commit history list for the double-layer sidebar.
 */
export const HistoryTab: React.FC<HistoryTabProps> = ({ commits, loading = false, onRefresh }) => {
  return (
    <div className="px-2.5 pb-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fc-text-secondary)]">
          Recent commits
        </span>
        <button
          type="button"
          aria-label="Refresh history"
          onClick={onRefresh}
          className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {commits.length === 0 ? (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] px-3 py-4 text-center text-[11.5px] text-[var(--fc-text-muted)]">
          No commits yet.
        </div>
      ) : (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] divide-y divide-[var(--fc-border-subtle)] overflow-hidden">
          {commits.map((c) => (
            <div key={c.hash} className="px-2.5 py-2 space-y-0.5 hover:bg-[var(--fc-bg-hover)]">
              <div className="flex items-start gap-1.5">
                <GitCommitHorizontal className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 text-[11.5px] font-medium text-[var(--fc-text-primary)] leading-snug break-words">
                  {c.subject}
                </div>
              </div>
              <div className="flex items-center gap-1.5 pl-5 text-[10px] text-[var(--fc-text-muted)] min-w-0">
                <span className="fc-mono text-[var(--fc-accent)] shrink-0">{c.shortHash}</span>
                <span className="truncate">{c.author}</span>
                <span className="ml-auto shrink-0">{c.relativeTime}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
