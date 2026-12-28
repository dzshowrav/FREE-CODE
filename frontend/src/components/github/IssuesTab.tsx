import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  CircleDot,
  ExternalLink,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type { GithubIssueItem } from "../../types/opencode";
import { opencodeClient } from "../../api/opencodeClient";
import { triggerHaptic } from "../../utils/haptics";

interface IssuesTabProps {
  ownerRepo: string;
  connected: boolean;
  refreshSignal?: number;
  onAskAi?: (prompt: string) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const IssuesTab: React.FC<IssuesTabProps> = ({
  ownerRepo,
  connected,
  refreshSignal = 0,
  onAskAi,
  onToast,
}) => {
  const [stateFilter, setStateFilter] = useState<"open" | "closed">("open");
  const [search, setSearch] = useState("");
  const [issues, setIssues] = useState<GithubIssueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!connected || !ownerRepo) return;
    setLoading(true);
    setError(null);
    try {
      const list = await opencodeClient.listGithubIssues(stateFilter, ownerRepo);
      setIssues(list);
    } catch (err) {
      setError((err as Error).message || "Failed to load issues");
    } finally {
      setLoading(false);
    }
  }, [connected, ownerRepo, stateFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  if (!connected) {
    return (
      <div className="px-2.5 pb-3 text-[11.5px] text-[var(--fc-text-muted)]">
        Connect GitHub above to browse and solve Issues.
      </div>
    );
  }
  if (!ownerRepo) {
    return (
      <div className="px-2.5 pb-3 text-[11.5px] text-[var(--fc-text-muted)]">
        No GitHub origin repo detected in this workspace.
      </div>
    );
  }

  const filtered = issues.filter(
    (i) =>
      !search.trim() ||
      i.title.toLowerCase().includes(search.toLowerCase()) ||
      String(i.number).includes(search.trim()),
  );

  return (
    <div className="px-2.5 pb-3 space-y-2">
      <div className="flex items-center gap-1">
        {(["open", "closed"] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStateFilter(st)}
            className={`fc-focus-ring px-2 py-1 rounded-[var(--fc-radius-pill)] text-[10.5px] font-semibold capitalize border ${
              stateFilter === st
                ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40 text-[var(--fc-accent)]"
                : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
            }`}
          >
            {st}
          </button>
        ))}
        <div className="flex-1" />
        <button
          type="button"
          aria-label="New issue"
          onClick={() => setCreateOpen((v) => !v)}
          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10.5px] font-semibold"
        >
          <Plus className="w-3 h-3" />
          New
        </button>
        <button
          type="button"
          aria-label="Refresh issues"
          onClick={() => void load()}
          className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter issues…"
        aria-label="Filter issues"
        className="fc-focus-ring w-full h-[30px] px-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-primary)]"
      />

      {createOpen && (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newTitle.trim()) return;
            setBusy(true);
            setError(null);
            try {
              const created = await opencodeClient.createGithubIssue({
                title: newTitle.trim(),
                body: newBody,
                repo: ownerRepo,
              });
              setNewTitle("");
              setNewBody("");
              setCreateOpen(false);
              triggerHaptic("confirm");
              onToast?.(`Created Issue #${created.number}`, "success");
              await load();
            } catch (err) {
              setError((err as Error).message || "Failed to create issue");
            } finally {
              setBusy(false);
            }
          }}
          className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] space-y-1.5"
        >
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Issue title"
            aria-label="Issue title"
            className="fc-focus-ring w-full h-[30px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-primary)]"
          />
          <textarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={2}
            placeholder="Details…"
            aria-label="Issue body"
            className="fc-focus-ring w-full px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] text-[var(--fc-text-primary)] resize-none"
          />
          <button
            type="submit"
            disabled={!newTitle.trim() || busy}
            className="fc-focus-ring w-full py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create Issue"}
          </button>
        </form>
      )}

      {error && (
        <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[10.5px] text-[var(--fc-danger)] break-words">
          {error}
        </div>
      )}

      {filtered.length === 0 && !loading ? (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] px-3 py-4 text-center text-[11.5px] text-[var(--fc-text-muted)]">
          No {stateFilter} issues.
        </div>
      ) : (
        <div className="space-y-1.5">
          {filtered.map((issue) => (
            <div
              key={issue.number}
              className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-2.5 space-y-1.5"
            >
              <div className="flex items-start gap-1.5">
                {issue.state === "open" ? (
                  <CircleDot className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-semibold text-[var(--fc-text-primary)] leading-snug break-words">
                    #{issue.number} {issue.title}
                  </div>
                  <div className="text-[10px] text-[var(--fc-text-muted)]">@{issue.author}</div>
                </div>
              </div>
              {issue.labels.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {issue.labels.slice(0, 4).map((l) => (
                    <span
                      key={l}
                      className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[9.5px] text-[var(--fc-text-secondary)]"
                    >
                      {l}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                {onAskAi && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAi(
                        `Help solve GitHub Issue #${issue.number} in ${ownerRepo}: "${issue.title}".\n${issue.body ? `\nDescription:\n${issue.body.slice(0, 1500)}\n` : ""}\nInspect the relevant code, propose the smallest fix, and verify with tests.`,
                      )
                    }
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10.5px] font-semibold"
                  >
                    <Sparkles className="w-3 h-3" />
                    Ask AI to solve
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const nextState = issue.state === "open" ? "closed" : "open";
                      await opencodeClient.updateGithubIssue(issue.number, {
                        state: nextState,
                        repo: ownerRepo,
                      });
                      triggerHaptic("tick");
                      onToast?.(`Issue #${issue.number} ${nextState}`, "info");
                      await load();
                    } catch (err) {
                      setError((err as Error).message || "Failed to update issue");
                    }
                  }}
                  className="fc-focus-ring px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] text-[var(--fc-text-secondary)]"
                >
                  {issue.state === "open" ? "Close" : "Reopen"}
                </button>
                {issue.htmlUrl && (
                  <a
                    href={issue.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="fc-focus-ring ml-auto p-1 text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
