import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
  Square,
  XCircle,
} from "lucide-react";
import type { GithubCiJobItem, GithubCiRunItem } from "../../types/opencode";
import { opencodeClient } from "../../api/opencodeClient";
import { triggerHaptic } from "../../utils/haptics";

interface ActionsCiTabProps {
  ownerRepo: string;
  connected: boolean;
  refreshSignal?: number;
  onCiFailureChange?: (failed: boolean) => void;
  onAskAi?: (prompt: string) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const ActionsCiTab: React.FC<ActionsCiTabProps> = ({
  ownerRepo,
  connected,
  refreshSignal = 0,
  onCiFailureChange,
  onAskAi,
  onToast,
}) => {
  const [runs, setRuns] = useState<GithubCiRunItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedRun, setExpandedRun] = useState<number | null>(null);
  const [jobsByRun, setJobsByRun] = useState<Record<number, GithubCiJobItem[]>>({});
  const [logsByJob, setLogsByJob] = useState<Record<number, string>>({});
  const [loadingJobId, setLoadingJobId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!connected || !ownerRepo) return;
    setLoading(true);
    setError(null);
    try {
      const list = await opencodeClient.listGithubCiRuns(ownerRepo, 20);
      setRuns(list);
      const latest = list[0];
      onCiFailureChange?.(Boolean(latest && latest.conclusion === "failure"));
    } catch (err) {
      setError((err as Error).message || "Failed to load Actions runs");
    } finally {
      setLoading(false);
    }
  }, [connected, ownerRepo, onCiFailureChange]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  if (!connected) {
    return (
      <div className="px-2.5 pb-3 text-[11.5px] text-[var(--fc-text-muted)]">
        Connect GitHub above to inspect Actions CI runs & logs.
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

  const toggleRun = async (runId: number) => {
    if (expandedRun === runId) {
      setExpandedRun(null);
      return;
    }
    setExpandedRun(runId);
    if (!jobsByRun[runId]) {
      try {
        const jobs = await opencodeClient.listGithubCiJobs(runId, ownerRepo);
        setJobsByRun((prev) => ({ ...prev, [runId]: jobs }));
      } catch (err) {
        setError((err as Error).message || "Failed to load jobs");
      }
    }
  };

  const loadJobLog = async (jobId: number): Promise<string> => {
    if (logsByJob[jobId]) return logsByJob[jobId];
    setLoadingJobId(jobId);
    try {
      const res = await opencodeClient.getGithubCiJobLogs(jobId, ownerRepo);
      setLogsByJob((prev) => ({ ...prev, [jobId]: res.log }));
      return res.log;
    } catch (err) {
      setError((err as Error).message || "Failed to load job log");
      return "";
    } finally {
      setLoadingJobId(null);
    }
  };

  const statusIcon = (run: { status: string; conclusion: string | null }) => {
    if (run.status !== "completed") {
      return <Loader2 className="w-3.5 h-3.5 text-[var(--fc-caution)] animate-spin shrink-0 mt-0.5" />;
    }
    if (run.conclusion === "success") {
      return <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0 mt-0.5" />;
    }
    return <XCircle className="w-3.5 h-3.5 text-[var(--fc-danger)] shrink-0 mt-0.5" />;
  };

  return (
    <div className="px-2.5 pb-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fc-text-secondary)]">
          Actions CI Runs
        </span>
        <button
          type="button"
          aria-label="Refresh CI runs"
          onClick={() => void load()}
          className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {error && (
        <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[10.5px] text-[var(--fc-danger)] break-words">
          {error}
        </div>
      )}

      {runs.length === 0 && !loading ? (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] px-3 py-4 text-center text-[11.5px] text-[var(--fc-text-muted)]">
          No workflow runs yet.
        </div>
      ) : (
        <div className="space-y-1.5">
          {runs.map((run) => {
            const isOpen = expandedRun === run.id;
            const jobs = jobsByRun[run.id] || [];
            const isRunning = run.status !== "completed";
            return (
              <div
                key={run.id}
                className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => void toggleRun(run.id)}
                  className="fc-focus-ring w-full px-2.5 py-2 text-left flex items-start gap-1.5 hover:bg-[var(--fc-bg-hover)]"
                >
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
                  )}
                  {statusIcon(run)}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[11.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {run.name} #{run.runNumber}
                    </div>
                    <div className="text-[10px] text-[var(--fc-text-muted)] fc-mono truncate">
                      {run.headBranch} · {run.headSha} · {run.conclusion || run.status}
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="px-2.5 pb-2.5 pt-1.5 border-t border-[var(--fc-border-subtle)] space-y-2">
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await opencodeClient.rerunGithubCiRun(run.id, ownerRepo);
                            triggerHaptic("confirm");
                            onToast?.(`Triggered re-run for #${run.runNumber}`, "success");
                            await load();
                          } catch (err) {
                            setError((err as Error).message || "Re-run failed");
                          }
                        }}
                        className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] text-[var(--fc-text-primary)]"
                      >
                        <RotateCw className="w-3 h-3" />
                        Re-run
                      </button>
                      {isRunning && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await opencodeClient.cancelGithubCiRun(run.id, ownerRepo);
                              triggerHaptic("reject");
                              onToast?.(`Cancelled run #${run.runNumber}`, "caution");
                              await load();
                            } catch (err) {
                              setError((err as Error).message || "Cancel failed");
                            }
                          }}
                          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] text-[10.5px] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                        >
                          <Square className="w-3 h-3" />
                          Cancel
                        </button>
                      )}
                    </div>

                    {jobs.map((job) => {
                      const jobLog = logsByJob[job.id];
                      const failed = job.conclusion === "failure";
                      return (
                        <div
                          key={job.id}
                          className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border-subtle)] space-y-1.5"
                        >
                          <div className="flex items-center gap-1.5">
                            {statusIcon(job)}
                            <span className="flex-1 min-w-0 truncate text-[11px] font-medium text-[var(--fc-text-primary)]">
                              {job.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => void loadJobLog(job.id)}
                              className="fc-focus-ring text-[10px] text-[var(--fc-accent)] hover:underline shrink-0"
                            >
                              {loadingJobId === job.id ? "Loading…" : "Logs"}
                            </button>
                          </div>

                          {failed && onAskAi && (
                            <button
                              type="button"
                              onClick={async () => {
                                const logTail = await loadJobLog(job.id);
                                const trimmed = logTail.slice(-4000);
                                onAskAi(
                                  `Fix the failing GitHub Actions CI job "${job.name}" in ${ownerRepo} (run #${run.runNumber}, branch ${run.headBranch}, commit ${run.headSha}).\n\nLog tail:\n\`\`\`\n${trimmed || "Log unavailable — inspect workflow & recent commits."}\n\`\`\``,
                                );
                              }}
                              className="fc-focus-ring w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10.5px] font-semibold"
                            >
                              <Sparkles className="w-3 h-3" />
                              Ask AI to fix failure
                            </button>
                          )}

                          {jobLog && (
                            <pre className="max-h-40 overflow-auto fc-scroll p-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] text-[9.5px] fc-mono text-[var(--fc-text-secondary)] whitespace-pre-wrap break-all">
                              {jobLog.slice(-3000)}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
