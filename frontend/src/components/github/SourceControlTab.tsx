import React, { useMemo, useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FolderGit2,
  GitBranch,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { GitDiffResult, GitFileEntry, GitStashEntry, GitStatusSnapshot } from "../../types/opencode";
import { opencodeClient } from "../../api/opencodeClient";
import { ConfirmActionModal } from "../ui/ConfirmActionModal";
import { triggerHaptic } from "../../utils/haptics";

interface SourceControlTabProps {
  status: GitStatusSnapshot | null;
  stashes: GitStashEntry[];
  loading?: boolean;
  onStatusChange: (next: GitStatusSnapshot) => void;
  onRefresh: () => void;
  onStashesChange?: (next: GitStashEntry[]) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

const CODE_TONE: Record<string, string> = {
  A: "text-[var(--fc-accent)]",
  M: "text-[var(--fc-caution)]",
  D: "text-[var(--fc-danger)]",
  R: "text-[var(--fc-accent)]",
  "?": "text-[var(--fc-accent)]",
};

/**
 * next19.md Phase 3: Local Source Control panel built for the narrow double-layer sidebar.
 * Zero stock chrome, zero shell injection (all ops go through safe execFile git routes).
 */
export const SourceControlTab: React.FC<SourceControlTabProps> = ({
  status,
  stashes,
  loading = false,
  onStatusChange,
  onRefresh,
  onStashesChange,
  onToast,
}) => {
  const [commitMsg, setCommitMsg] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState({
    conflicts: true,
    staged: true,
    unstaged: true,
    untracked: true,
    branches: false,
    stash: false,
  });
  const [newBranchName, setNewBranchName] = useState("");
  const [diffPreview, setDiffPreview] = useState<GitDiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<GitFileEntry | null>(null);
  const [pendingDeleteBranch, setPendingDeleteBranch] = useState<string | null>(null);

  const unstagedCount = status?.unstaged.length ?? 0;
  const untrackedCount = status?.untracked.length ?? 0;
  const stagedCount = status?.staged.length ?? 0;
  const conflictCount = status?.conflicts.length ?? 0;

  const canCommit = Boolean(status?.isRepo && stagedCount > 0 && commitMsg.trim().length > 0 && !busyAction);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    setError(null);
    try {
      await fn();
    } catch (err) {
      const msg = (err as Error).message || "Git operation failed";
      setError(msg);
      onToast?.(msg, "danger");
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenDiff = async (entry: GitFileEntry) => {
    setDiffLoading(true);
    setError(null);
    try {
      const res = await opencodeClient.getGitDiff(entry.path, entry.group === "staged");
      setDiffPreview(res);
      triggerHaptic("tick");
    } catch (err) {
      setError((err as Error).message || "Could not load diff");
    } finally {
      setDiffLoading(false);
    }
  };

  const diffLines = useMemo(() => {
    if (!diffPreview?.diff) return [];
    return diffPreview.diff.split(/\r?\n/).slice(0, 600);
  }, [diffPreview]);

  if (!status || !status.isRepo) {
    return (
      <div className="p-2.5">
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-3 space-y-2.5">
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
            <FolderGit2 className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
            <span>Not a Git repository</span>
          </div>
          <p className="text-[11px] text-[var(--fc-text-secondary)] leading-snug">
            Initialize Git in this workspace to track changes, commit, and sync with GitHub.
          </p>
          {error && (
            <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[11px] text-[var(--fc-danger)] break-words">
              {error}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busyAction === "init"}
              onClick={() =>
                void runAction("init", async () => {
                  const next = await opencodeClient.initGitRepo();
                  onStatusChange(next);
                  triggerHaptic("confirm");
                  onToast?.("Git repository initialized", "success");
                })
              }
              className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-50"
            >
              {busyAction === "init" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitBranch className="w-3.5 h-3.5" />
              )}
              Initialize Git Repository
            </button>
            <button
              type="button"
              aria-label="Refresh git status"
              onClick={onRefresh}
              className="fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderGroup = (
    key: "conflicts" | "staged" | "unstaged" | "untracked",
    label: string,
    entries: GitFileEntry[],
    groupAction?: React.ReactNode,
  ) => {
    if (entries.length === 0) return null;
    const isOpen = openGroups[key];
    return (
      <div className="border-t border-[var(--fc-border-subtle)] first:border-t-0">
        <div className="flex items-center gap-1 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }))}
            className="fc-focus-ring flex-1 min-w-0 flex items-center gap-1 text-left text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fc-text-secondary)]"
          >
            {isOpen ? <ChevronDown className="w-3 h-3 shrink-0" /> : <ChevronRight className="w-3 h-3 shrink-0" />}
            <span className="truncate">{label}</span>
            <span className="px-1.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] text-[10px] text-[var(--fc-text-muted)] fc-mono">
              {entries.length}
            </span>
          </button>
          {groupAction}
        </div>
        {isOpen && (
          <div className="px-1.5 pb-1.5 space-y-0.5">
            {entries.map((entry) => {
              const fileName = entry.path.split("/").pop() || entry.path;
              const isStaged = entry.group === "staged";
              return (
                <div
                  key={`${entry.group}:${entry.path}`}
                  className="group flex items-center gap-1 px-1.5 py-1 rounded-[var(--fc-radius-sm)] hover:bg-[var(--fc-bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenDiff(entry)}
                    className="fc-focus-ring flex-1 min-w-0 flex items-center gap-1.5 text-left"
                    title={entry.path}
                  >
                    <span
                      className={`w-3 text-[10.5px] font-bold fc-mono shrink-0 ${CODE_TONE[entry.code] || "text-[var(--fc-text-muted)]"}`}
                    >
                      {entry.code}
                    </span>
                    <span className="truncate text-[11.5px] text-[var(--fc-text-primary)]">{fileName}</span>
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {!isStaged && entry.group !== "conflict" && (
                      <button
                        type="button"
                        aria-label={`Discard ${fileName}`}
                        onClick={() => setPendingDiscard(entry)}
                        className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                        title="Discard changes"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                    {isStaged ? (
                      <button
                        type="button"
                        aria-label={`Unstage ${fileName}`}
                        onClick={() =>
                          void runAction(`unstage:${entry.path}`, async () => {
                            const next = await opencodeClient.unstageGitPaths([entry.path]);
                            onStatusChange(next);
                            triggerHaptic("tick");
                          })
                        }
                        className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-elevated)]"
                        title="Unstage file"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Stage ${fileName}`}
                        onClick={() =>
                          void runAction(`stage:${entry.path}`, async () => {
                            const next = await opencodeClient.stageGitPaths([entry.path]);
                            onStatusChange(next);
                            triggerHaptic("tick");
                          })
                        }
                        className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)]"
                        title="Stage file"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="px-2.5 pb-3 space-y-2">
      {/* Branch + sync row */}
      <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-2 space-y-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOpenGroups((p) => ({ ...p, branches: !p.branches }))}
            className="fc-focus-ring flex-1 min-w-0 inline-flex items-center gap-1.5 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] font-semibold text-[var(--fc-text-primary)]"
          >
            <GitBranch className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
            <span className="truncate fc-mono">{status.branch}</span>
            <ChevronDown className="w-3 h-3 text-[var(--fc-text-muted)] shrink-0 ml-auto" />
          </button>
          <button
            type="button"
            aria-label="Refresh git status"
            onClick={onRefresh}
            className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {/* Inline Branch switcher / create / delete */}
        {openGroups.branches && (
          <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] space-y-1.5">
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!newBranchName.trim()) return;
                void runAction("branch:create", async () => {
                  const next = await opencodeClient.createGitBranch(newBranchName.trim(), true);
                  setNewBranchName("");
                  onStatusChange(next);
                  triggerHaptic("confirm");
                  onToast?.(`Switched to ${next.branch}`, "success");
                });
              }}
              className="flex items-center gap-1"
            >
              <input
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="new-branch"
                aria-label="New branch name"
                className="fc-focus-ring flex-1 min-w-0 h-[28px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[11px] fc-mono text-[var(--fc-text-primary)]"
              />
              <button
                type="submit"
                disabled={!newBranchName.trim() || Boolean(busyAction)}
                className="fc-focus-ring h-[28px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
              >
                Create
              </button>
            </form>
            <div className="max-h-32 overflow-y-auto fc-scroll space-y-0.5">
              {status.branches.map((br) => (
                <div key={br} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (br === status.branch) return;
                      void runAction(`checkout:${br}`, async () => {
                        await opencodeClient.checkoutGitBranch(br, false);
                        onRefresh();
                        triggerHaptic("tick");
                      });
                    }}
                    className={`fc-focus-ring flex-1 min-w-0 text-left px-2 py-1 rounded-[var(--fc-radius-sm)] text-[11px] fc-mono truncate ${
                      br === status.branch
                        ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] font-semibold"
                        : "text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    }`}
                  >
                    {br}
                  </button>
                  {br !== status.branch && (
                    <button
                      type="button"
                      aria-label={`Delete branch ${br}`}
                      onClick={() => setPendingDeleteBranch(br)}
                      className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Commit message box + AI Write */}
        <textarea
          value={commitMsg}
          onChange={(e) => setCommitMsg(e.target.value)}
          rows={2}
          placeholder="Commit message…"
          aria-label="Commit message"
          className="fc-focus-ring w-full px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-primary)] resize-none placeholder:text-[var(--fc-text-muted)]"
        />

        {error && (
          <div className="p-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[10.5px] text-[var(--fc-danger)] break-words">
            {error}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              void runAction("ai-msg", async () => {
                const res = await opencodeClient.generateGitCommitMessage();
                setCommitMsg(res.message);
                triggerHaptic("tick");
              })
            }
            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] disabled:opacity-50"
          >
            {busyAction === "ai-msg" ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3 text-[var(--fc-accent)]" />
            )}
            AI Write
          </button>
          <button
            type="button"
            disabled={!canCommit}
            onClick={() =>
              void runAction("commit", async () => {
                const res = await opencodeClient.commitGitChanges(commitMsg.trim());
                setCommitMsg("");
                onStatusChange(res.status);
                triggerHaptic("confirm");
                onToast?.(`Committed ${res.hash || ""}`.trim(), "success");
              })
            }
            className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-45"
          >
            {busyAction === "commit" && <Loader2 className="w-3 h-3 animate-spin" />}
            Commit
          </button>
        </div>

        {/* Pull / Push */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              void runAction("pull", async () => {
                const res = await opencodeClient.pullGit();
                onStatusChange(res.status);
                triggerHaptic("confirm");
                onToast?.(res.output || "Pulled latest changes", "success");
              })
            }
            className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] font-medium text-[var(--fc-text-primary)] disabled:opacity-50"
          >
            {busyAction === "pull" ? <Loader2 className="w-3 h-3 animate-spin" /> : <ArrowDown className="w-3 h-3" />}
            Pull{status.behind > 0 ? ` (${status.behind})` : ""}
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              void runAction("push", async () => {
                const res = await opencodeClient.pushGit(false, false);
                onStatusChange(res.status);
                triggerHaptic("confirm");
                onToast?.(res.output || "Pushed to remote", "success");
              })
            }
            className="fc-focus-ring flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] font-medium text-[var(--fc-text-primary)] disabled:opacity-50"
          >
            {busyAction === "push" ? <Loader2 className="w-3 h-3 animate-spin" /> : <ArrowUp className="w-3 h-3" />}
            Push{status.ahead > 0 ? ` (${status.ahead})` : ""}
          </button>
        </div>
      </div>

      {/* File groups */}
      <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-hidden">
        {conflictCount === 0 && stagedCount === 0 && unstagedCount === 0 && untrackedCount === 0 ? (
          <div className="px-3 py-4 text-center text-[11.5px] text-[var(--fc-text-muted)]">
            Working tree clean
          </div>
        ) : (
          <>
            {renderGroup("conflicts", "Conflicts", status.conflicts)}
            {renderGroup(
              "staged",
              "Staged",
              status.staged,
              <button
                type="button"
                aria-label="Unstage all"
                onClick={() =>
                  void runAction("unstage:all", async () => {
                    const next = await opencodeClient.unstageGitPaths("all");
                    onStatusChange(next);
                  })
                }
                className="fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] text-[10px] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
              >
                Unstage all
              </button>,
            )}
            {renderGroup(
              "unstaged",
              "Changes",
              status.unstaged,
              <button
                type="button"
                aria-label="Stage all"
                onClick={() =>
                  void runAction("stage:all", async () => {
                    const next = await opencodeClient.stageGitPaths("all");
                    onStatusChange(next);
                  })
                }
                className="fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] text-[10px] text-[var(--fc-text-muted)] hover:text-[var(--fc-accent)]"
              >
                Stage all
              </button>,
            )}
            {renderGroup(
              "untracked",
              "Untracked",
              status.untracked,
              unstagedCount === 0 ? (
                <button
                  type="button"
                  aria-label="Stage all"
                  onClick={() =>
                    void runAction("stage:all", async () => {
                      const next = await opencodeClient.stageGitPaths("all");
                      onStatusChange(next);
                    })
                  }
                  className="fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] text-[10px] text-[var(--fc-text-muted)] hover:text-[var(--fc-accent)]"
                >
                  Stage all
                </button>
              ) : undefined,
            )}
          </>
        )}
      </div>

      {/* Compact Stash controls */}
      <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-hidden">
        <div className="flex items-center gap-1 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setOpenGroups((p) => ({ ...p, stash: !p.stash }))}
            className="fc-focus-ring flex-1 min-w-0 flex items-center gap-1 text-left text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fc-text-secondary)]"
          >
            <Archive className="w-3 h-3 shrink-0" />
            <span>Stash</span>
            <span className="px-1.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] text-[10px] text-[var(--fc-text-muted)] fc-mono">
              {stashes.length}
            </span>
          </button>
          <button
            type="button"
            disabled={!status.dirty || Boolean(busyAction)}
            onClick={() =>
              void runAction("stash:save", async () => {
                const next = await opencodeClient.saveGitStash("FREE-CODE WIP", true);
                onStatusChange(next);
                onStashesChange?.(await opencodeClient.listGitStashes());
                triggerHaptic("confirm");
              })
            }
            className="fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] text-[10px] text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] disabled:opacity-40"
          >
            Save
          </button>
        </div>
        {openGroups.stash && stashes.length > 0 && (
          <div className="px-2 pb-2 space-y-1">
            {stashes.map((st) => (
              <div
                key={st.ref}
                className="flex items-center gap-1 px-1.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border-subtle)]"
              >
                <span className="flex-1 min-w-0 truncate text-[10.5px] text-[var(--fc-text-primary)]" title={st.message}>
                  {st.message || st.ref}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void runAction(`stash:pop:${st.index}`, async () => {
                      const next = await opencodeClient.popGitStash(st.index);
                      onStatusChange(next);
                      onStashesChange?.(await opencodeClient.listGitStashes());
                      triggerHaptic("confirm");
                    })
                  }
                  className="fc-focus-ring px-1.5 py-0.5 rounded-[var(--fc-radius-sm)] text-[10px] text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)]"
                >
                  Pop
                </button>
                <button
                  type="button"
                  aria-label={`Drop ${st.ref}`}
                  onClick={() =>
                    void runAction(`stash:drop:${st.index}`, async () => {
                      const next = await opencodeClient.dropGitStash(st.index);
                      onStashesChange?.(next);
                      triggerHaptic("reject");
                    })
                  }
                  className="fc-focus-ring p-0.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inline Diff Preview Modal */}
      {(diffPreview || diffLoading) && (
        <div
          className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-sm flex items-center justify-center p-3"
          role="presentation"
          onClick={() => {
            if (!diffLoading) setDiffPreview(null);
          }}
        >
          <div
            className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 px-3 py-2 border-b border-[var(--fc-border)] bg-[var(--fc-bg-elevated)]">
              <span className="flex-1 min-w-0 truncate text-[12px] font-semibold fc-mono text-[var(--fc-text-primary)]">
                {diffLoading ? "Loading diff…" : `${diffPreview?.path} (${diffPreview?.staged ? "staged" : "working"})`}
              </span>
              <button
                type="button"
                aria-label="Close diff preview"
                onClick={() => setDiffPreview(null)}
                className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto fc-scroll p-2 bg-[var(--fc-bg-surface)]">
              {diffLoading ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--fc-accent)]" />
                </div>
              ) : diffLines.length === 0 ? (
                <div className="py-6 text-center text-[12px] text-[var(--fc-text-muted)]">No textual diff available.</div>
              ) : (
                <pre className="text-[11px] fc-mono leading-[1.45] whitespace-pre overflow-x-auto">
                  {diffLines.map((line, idx) => {
                    const cls = line.startsWith("@@")
                      ? "text-[var(--fc-accent)]"
                      : line.startsWith("+") && !line.startsWith("+++")
                        ? "bg-[var(--fc-accent-soft)] text-[var(--fc-text-primary)]"
                        : line.startsWith("-") && !line.startsWith("---")
                          ? "bg-[var(--fc-danger-soft)] text-[var(--fc-danger)]"
                          : "text-[var(--fc-text-secondary)]";
                    return (
                      <div key={idx} className={`px-1.5 ${cls}`}>
                        {line || " "}
                      </div>
                    );
                  })}
                </pre>
              )}
              {diffPreview?.truncated && (
                <div className="mt-2 text-[10.5px] text-[var(--fc-caution)]">Diff truncated for display.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Custom confirm guard for Discard (zero window.confirm) */}
      <ConfirmActionModal
        open={Boolean(pendingDiscard)}
        title="Discard changes?"
        description={
          pendingDiscard
            ? `Permanently discard local changes in ${pendingDiscard.path}?`
            : ""
        }
        tone="danger"
        primaryLabel="Discard"
        primaryTone="danger"
        onCancel={() => setPendingDiscard(null)}
        onPrimary={() => {
          const target = pendingDiscard;
          setPendingDiscard(null);
          if (!target) return;
          void runAction(`discard:${target.path}`, async () => {
            const next = await opencodeClient.discardGitPaths([target.path]);
            onStatusChange(next);
            triggerHaptic("reject");
            onToast?.(`Discarded ${target.path}`, "caution");
          });
        }}
      />

      {/* Custom confirm guard for Delete Branch */}
      <ConfirmActionModal
        open={Boolean(pendingDeleteBranch)}
        title="Delete branch?"
        description={pendingDeleteBranch ? `Delete local branch "${pendingDeleteBranch}"?` : ""}
        tone="danger"
        primaryLabel="Delete"
        primaryTone="danger"
        onCancel={() => setPendingDeleteBranch(null)}
        onPrimary={() => {
          const target = pendingDeleteBranch;
          setPendingDeleteBranch(null);
          if (!target) return;
          void runAction(`branch:del:${target}`, async () => {
            const next = await opencodeClient.deleteGitBranch(target, false);
            onStatusChange(next);
            triggerHaptic("reject");
            onToast?.(`Deleted branch ${target}`, "caution");
          });
        }}
      />
    </div>
  );
};
