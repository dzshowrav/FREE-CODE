import React, { useState } from "react";
import { RefreshCw, UserCheck } from "lucide-react";
import type {
  GitCommitEntry,
  GithubAuthStatusSnapshot,
  GitStashEntry,
  GitStatusSnapshot,
} from "../../types/opencode";
import { GitHubAuthCard } from "./GitHubAuthCard";
import { SourceControlTab } from "./SourceControlTab";
import { HistoryTab } from "./HistoryTab";
import { PullRequestsTab } from "./PullRequestsTab";
import { IssuesTab } from "./IssuesTab";
import { ActionsCiTab } from "./ActionsCiTab";
import { ReposTab } from "./ReposTab";
import { triggerHaptic } from "../../utils/haptics";

export type GithubPanelTab = "changes" | "history" | "prs" | "issues" | "ci" | "repos";

interface GitHubPanelProps {
  auth: GithubAuthStatusSnapshot | null;
  onAuthChange: (next: GithubAuthStatusSnapshot) => void;
  gitStatus: GitStatusSnapshot | null;
  gitCommits: GitCommitEntry[];
  gitStashes: GitStashEntry[];
  gitLoading?: boolean;
  remoteRefreshSignal?: number;
  onGitStatusChange: (next: GitStatusSnapshot) => void;
  onGitStashesChange?: (next: GitStashEntry[]) => void;
  onRefreshGit: () => void;
  onCiFailureChange?: (failed: boolean) => void;
  onAskAi?: (prompt: string) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

/**
 * next19.md Phase 5: Unified GitHub Panel for the double-layer sidebar.
 * Header shows @username chip + detected owner/repo pill + refresh + auth toggle.
 * Sub-tabs: Changes | History | PRs | Issues | CI | Repos (swipe-safe fc-scroll-x).
 */
export const GitHubPanel: React.FC<GitHubPanelProps> = ({
  auth,
  onAuthChange,
  gitStatus,
  gitCommits,
  gitStashes,
  gitLoading = false,
  remoteRefreshSignal = 0,
  onGitStatusChange,
  onGitStashesChange,
  onRefreshGit,
  onCiFailureChange,
  onAskAi,
  onToast,
}) => {
  const [tab, setTab] = useState<GithubPanelTab>("changes");
  const [authExpanded, setAuthExpanded] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);

  const connected = Boolean(auth?.connected);
  const needsReauth = auth?.status === "needs_reauth";
  const ownerRepo = gitStatus?.ownerRepo || "";
  const combinedRefresh = remoteRefreshSignal + localRefresh;
  const showAuthCard = !connected || needsReauth || authExpanded;

  const tabs: Array<{ id: GithubPanelTab; label: string }> = [
    { id: "changes", label: gitStatus?.totalChanges ? `Changes (${gitStatus.totalChanges})` : "Changes" },
    { id: "history", label: "History" },
    { id: "prs", label: "PRs" },
    { id: "issues", label: "Issues" },
    { id: "ci", label: "CI" },
    { id: "repos", label: "Repos" },
  ];

  return (
    <div className="flex flex-col min-h-0">
      {/* Compact connected header */}
      {connected && (
        <div className="px-2.5 pt-2 pb-1.5 flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAuthExpanded((v) => !v)}
            className="fc-focus-ring inline-flex items-center gap-1.5 px-2 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[10.5px] font-semibold text-[var(--fc-text-primary)] min-w-0"
            title="Manage GitHub account"
          >
            {auth?.activeAccount?.avatarUrl ? (
              <img
                src={auth.activeAccount.avatarUrl}
                alt={auth.activeAccount.login}
                className="w-4 h-4 rounded-full shrink-0"
              />
            ) : (
              <UserCheck className="w-3 h-3 text-[var(--fc-accent)] shrink-0" />
            )}
            <span className="truncate">@{auth?.activeAccount?.login}</span>
          </button>
          {ownerRepo && (
            <span
              className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[9.5px] fc-mono text-[var(--fc-text-secondary)] truncate min-w-0 flex-1"
              title={ownerRepo}
            >
              {ownerRepo}
            </span>
          )}
          <button
            type="button"
            aria-label="Refresh GitHub panel"
            onClick={() => {
              onRefreshGit();
              setLocalRefresh((n) => n + 1);
              triggerHaptic("tick");
            }}
            className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] shrink-0 ml-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${gitLoading ? "animate-spin" : ""}`} />
          </button>
        </div>
      )}

      {showAuthCard && (
        <GitHubAuthCard status={auth} onStatusChange={onAuthChange} onToast={onToast} />
      )}

      {/* Swipe-safe horizontal sub-tabs */}
      <div className="px-2.5 pb-2 shrink-0">
        <div
          role="tablist"
          aria-label="GitHub sections"
          className="flex items-center gap-0.5 p-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-x-auto fc-scroll-x"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                triggerHaptic("tick");
              }}
              className={`fc-focus-ring px-1.5 py-1 rounded-[var(--fc-radius-sm)] text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                  : "text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === "changes" && (
        <SourceControlTab
          status={gitStatus}
          stashes={gitStashes}
          loading={gitLoading}
          onStatusChange={(next) => {
            onGitStatusChange(next);
            onRefreshGit();
          }}
          onStashesChange={onGitStashesChange}
          onRefresh={onRefreshGit}
          onToast={onToast}
        />
      )}
      {tab === "history" && (
        <HistoryTab commits={gitCommits} loading={gitLoading} onRefresh={onRefreshGit} />
      )}
      {tab === "prs" && (
        <PullRequestsTab
          ownerRepo={ownerRepo}
          currentBranch={gitStatus?.branch}
          connected={connected}
          refreshSignal={combinedRefresh}
          onAskAi={onAskAi}
          onToast={onToast}
        />
      )}
      {tab === "issues" && (
        <IssuesTab
          ownerRepo={ownerRepo}
          connected={connected}
          refreshSignal={combinedRefresh}
          onAskAi={onAskAi}
          onToast={onToast}
        />
      )}
      {tab === "ci" && (
        <ActionsCiTab
          ownerRepo={ownerRepo}
          connected={connected}
          refreshSignal={combinedRefresh}
          onCiFailureChange={onCiFailureChange}
          onAskAi={onAskAi}
          onToast={onToast}
        />
      )}
      {tab === "repos" && (
        <ReposTab
          connected={connected}
          refreshSignal={combinedRefresh}
          onToast={onToast}
        />
      )}
    </div>
  );
};
