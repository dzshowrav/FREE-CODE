import React, { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { GithubPrFileItem, GithubPrItem } from "../../types/opencode";
import { opencodeClient } from "../../api/opencodeClient";
import { ConfirmActionModal } from "../ui/ConfirmActionModal";
import { triggerHaptic } from "../../utils/haptics";

interface PullRequestsTabProps {
  ownerRepo: string;
  currentBranch?: string;
  connected: boolean;
  refreshSignal?: number;
  onAskAi?: (prompt: string) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const PullRequestsTab: React.FC<PullRequestsTabProps> = ({
  ownerRepo,
  currentBranch = "",
  connected,
  refreshSignal = 0,
  onAskAi,
  onToast,
}) => {
  const [stateFilter, setStateFilter] = useState<"open" | "closed">("open");
  const [prs, setPrs] = useState<GithubPrItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedPr, setExpandedPr] = useState<number | null>(null);
  const [prFiles, setPrFiles] = useState<Record<number, GithubPrFileItem[]>>({});
  const [commentText, setCommentText] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBase, setNewBase] = useState("main");
  const [newBody, setNewBody] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: "merge" | "close";
    pr: GithubPrItem;
  } | null>(null);

  const load = useCallback(async () => {
    if (!connected || !ownerRepo) return;
    setLoading(true);
    setError(null);
    try {
      const list = await opencodeClient.listGithubPrs(stateFilter, ownerRepo);
      setPrs(list);
    } catch (err) {
      setError((err as Error).message || "Failed to load pull requests");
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
        Connect GitHub above to view and manage Pull Requests.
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

  const toggleExpand = async (num: number) => {
    if (expandedPr === num) {
      setExpandedPr(null);
      return;
    }
    setExpandedPr(num);
    if (!prFiles[num]) {
      try {
        const files = await opencodeClient.getGithubPrFiles(num, ownerRepo);
        setPrFiles((prev) => ({ ...prev, [num]: files }));
      } catch {
        // Non-fatal preview
      }
    }
  };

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
          aria-label="New pull request"
          onClick={() => setCreateOpen((v) => !v)}
          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10.5px] font-semibold"
        >
          <Plus className="w-3 h-3" />
          New
        </button>
        <button
          type="button"
          aria-label="Refresh pull requests"
          onClick={() => void load()}
          className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {createOpen && (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newTitle.trim()) return;
            setBusy("create");
            setError(null);
            try {
              const pr = await opencodeClient.createGithubPr({
                title: newTitle.trim(),
                body: newBody,
                head: currentBranch || "HEAD",
                base: newBase.trim() || "main",
                repo: ownerRepo,
              });
              setCreateOpen(false);
              setNewTitle("");
              setNewBody("");
              triggerHaptic("confirm");
              onToast?.(`Created PR #${pr.number}`, "success");
              await load();
            } catch (err) {
              setError((err as Error).message || "Failed to create PR");
            } finally {
              setBusy(null);
            }
          }}
          className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] space-y-1.5"
        >
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="PR title"
            aria-label="PR title"
            className="fc-focus-ring w-full h-[30px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-primary)]"
          />
          <input
            type="text"
            value={newBase}
            onChange={(e) => setNewBase(e.target.value)}
            placeholder="Base branch (e.g. main)"
            aria-label="PR base branch"
            className="fc-focus-ring w-full h-[28px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] fc-mono text-[var(--fc-text-primary)]"
          />
          <textarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={2}
            placeholder="Summary…"
            aria-label="PR description"
            className="fc-focus-ring w-full px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] text-[var(--fc-text-primary)] resize-none"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="submit"
              disabled={!newTitle.trim() || busy === "create"}
              className="fc-focus-ring flex-1 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
            >
              {busy === "create" ? "Creating…" : `Open PR (${currentBranch || "head"} → ${newBase || "main"})`}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[10.5px] text-[var(--fc-danger)] break-words">
          {error}
        </div>
      )}

      {prs.length === 0 && !loading ? (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] px-3 py-4 text-center text-[11.5px] text-[var(--fc-text-muted)]">
          No {stateFilter} pull requests.
        </div>
      ) : (
        <div className="space-y-1.5">
          {prs.map((pr) => {
            const isOpen = expandedPr === pr.number;
            const files = prFiles[pr.number] || [];
            return (
              <div
                key={pr.number}
                className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => void toggleExpand(pr.number)}
                  className="fc-focus-ring w-full px-2.5 py-2 text-left flex items-start gap-1.5 hover:bg-[var(--fc-bg-hover)]"
                >
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
                  )}
                  <GitPullRequest className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[11.5px] font-semibold text-[var(--fc-text-primary)] leading-snug break-words">
                      #{pr.number} {pr.title}
                    </div>
                    <div className="text-[10px] text-[var(--fc-text-muted)] truncate fc-mono">
                      {pr.headRef} → {pr.baseRef} · @{pr.author}
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--fc-border-subtle)] space-y-2">
                    <div className="flex flex-wrap gap-1">
                      {onAskAi && (
                        <button
                          type="button"
                          onClick={() => {
                            const fileList = files.map((f) => `- ${f.filename} (+${f.additions}/-${f.deletions})`).join("\n");
                            onAskAi(
                              `Review GitHub PR #${pr.number} in ${ownerRepo}: "${pr.title}" (${pr.headRef} -> ${pr.baseRef}).\n${fileList ? `Changed files:\n${fileList}\n` : ""}Look for bugs, security risks, and missing tests.`,
                            );
                          }}
                          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10.5px] font-semibold"
                        >
                          <Sparkles className="w-3 h-3" />
                          Ask AI to review
                        </button>
                      )}
                      {pr.state === "open" && (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ kind: "merge", pr })}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] text-[var(--fc-text-primary)]"
                          >
                            <GitMerge className="w-3 h-3 text-[var(--fc-accent)]" />
                            Merge
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ kind: "close", pr })}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] text-[10.5px] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                          >
                            <XCircle className="w-3 h-3" />
                            Close
                          </button>
                        </>
                      )}
                      {pr.htmlUrl && (
                        <a
                          href={pr.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="fc-focus-ring inline-flex items-center gap-1 px-1.5 py-1 text-[10.5px] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {files.length > 0 && (
                      <div className="space-y-0.5 max-h-24 overflow-y-auto fc-scroll">
                        {files.slice(0, 10).map((f) => (
                          <div key={f.filename} className="flex items-center gap-1 text-[10px] fc-mono">
                            <span className="flex-1 truncate text-[var(--fc-text-secondary)]">{f.filename}</span>
                            <span className="text-[var(--fc-accent)]">+{f.additions}</span>
                            <span className="text-[var(--fc-danger)]">-{f.deletions}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      noValidate
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!commentText.trim()) return;
                        setBusy(`comment:${pr.number}`);
                        try {
                          await opencodeClient.commentGithubPr(pr.number, commentText.trim(), ownerRepo);
                          setCommentText("");
                          triggerHaptic("confirm");
                          onToast?.(`Commented on PR #${pr.number}`, "success");
                        } catch (err) {
                          setError((err as Error).message || "Comment failed");
                        } finally {
                          setBusy(null);
                        }
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Add comment…"
                        aria-label={`Comment on PR #${pr.number}`}
                        className="fc-focus-ring flex-1 min-w-0 h-[28px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] text-[var(--fc-text-primary)]"
                      />
                      <button
                        type="submit"
                        disabled={!commentText.trim() || busy === `comment:${pr.number}`}
                        className="fc-focus-ring h-[28px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] font-semibold text-[var(--fc-text-primary)] disabled:opacity-45"
                      >
                        {busy === `comment:${pr.number}` ? <Loader2 className="w-3 h-3 animate-spin" /> : "Post"}
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(confirmAction)}
        title={confirmAction?.kind === "merge" ? "Squash & merge PR?" : "Close pull request?"}
        description={
          confirmAction
            ? confirmAction.kind === "merge"
              ? `Merge PR #${confirmAction.pr.number} ("${confirmAction.pr.title}") into ${confirmAction.pr.baseRef}?`
              : `Close PR #${confirmAction.pr.number} without merging?`
            : ""
        }
        tone={confirmAction?.kind === "close" ? "danger" : "caution"}
        primaryLabel={confirmAction?.kind === "merge" ? "Merge PR" : "Close PR"}
        primaryTone={confirmAction?.kind === "close" ? "danger" : "accent"}
        onCancel={() => setConfirmAction(null)}
        onPrimary={() => {
          const target = confirmAction;
          setConfirmAction(null);
          if (!target) return;
          void (async () => {
            try {
              if (target.kind === "merge") {
                await opencodeClient.mergeGithubPr(target.pr.number, "squash", ownerRepo);
                onToast?.(`Merged PR #${target.pr.number}`, "success");
              } else {
                await opencodeClient.closeGithubPr(target.pr.number, ownerRepo);
                onToast?.(`Closed PR #${target.pr.number}`, "caution");
              }
              triggerHaptic("confirm");
              await load();
            } catch (err) {
              setError((err as Error).message || "PR action failed");
            }
          })();
        }}
      />
    </div>
  );
};
