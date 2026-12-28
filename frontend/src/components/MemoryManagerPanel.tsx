import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BookMarked, Check, Copy, Cpu, Download, History, Plus, RotateCcw, Save, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { nativeBridge } from "../bridge/nativeBridge";
import { ConfirmActionModal } from "./ui/ConfirmActionModal";

interface MemoryEntry {
  name: string;
  title: string;
  sizeBytes: number;
  estTokens: number;
  updatedAt: number;
}

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export const MemoryManagerPanel: React.FC = () => {
  const [files, setFiles] = useState<MemoryEntry[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [maxTotalBytes, setMaxTotalBytes] = useState(2 * 1024 * 1024);
  const [totalTokens, setTotalTokens] = useState(0);
  const [search, setSearch] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [appendText, setAppendText] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [dbStatus, setDbStatus] = useState<{
    journalMode: string;
    synchronous: number;
    fts5Ready: boolean;
    promptCharCap: number;
    counts: { sessions: number; events: number; pendingProposals: number; entries: number };
  } | null>(null);
  const [proposals, setProposals] = useState<
    Array<{
      id: number;
      sessionId: number | null;
      target: "memory" | "user" | "skill";
      scope: string;
      scopeKey: string;
      content: string;
      status: "pending" | "approved" | "rejected";
      createdAt: number;
    }>
  >([]);
  const [proposalFilter, setProposalFilter] = useState<"pending" | "all">("pending");
  const [proposalBusyId, setProposalBusyId] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyCommits, setHistoryCommits] = useState<
    Array<{ hash: string; shortHash: string; message: string; timestamp: number }>
  >([]);
  const [gitAvailable, setGitAvailable] = useState<boolean>(true);
  const [undoBusy, setUndoBusy] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{
    defaultBackupDir: string;
    lastBackupAt: number | null;
    lastBackupPath: string | null;
    dueForDailyBackup: boolean;
  } | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupPathInput, setBackupPathInput] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewEndpoint, setReviewEndpoint] = useState("http://127.0.0.1:11434/api/chat");
  const [reviewModel, setReviewModel] = useState("qwen2.5:0.5b");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [mcpCfg, setMcpCfg] = useState<{
    enabled: boolean;
    server: string;
    allowedScopes: string[];
    isRemote: boolean;
  } | null>(null);
  const [mcpServerInput, setMcpServerInput] = useState("");
  const [mcpOutboxCount, setMcpOutboxCount] = useState(0);
  const [mcpStatus, setMcpStatus] = useState<{
    status: "connected" | "missing" | "offline" | "unsupported";
    saveTool: string | null;
    isRemote: boolean;
    error?: string;
  } | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const [res, db, props, hist, bkp, lr, mcp, outbox, mcpProbe] = await Promise.all([
        opencodeClient.listMemoryFiles(),
        opencodeClient.getMemoryDbStatus().catch(() => null),
        opencodeClient.listMemoryProposals("all", 50).catch(() => []),
        opencodeClient.getMemoryHistory(12).catch(() => null),
        opencodeClient.getMemoryBackupStatus().catch(() => null),
        opencodeClient.getLocalReviewSettings().catch(() => null),
        opencodeClient.getMemoryMcpConfig().catch(() => null),
        opencodeClient.listMcpOutbox().catch(() => []),
        opencodeClient.getMemoryMcpStatus().catch(() => null),
      ]);
      setFiles(res.files || []);
      setTotalBytes(res.totalBytes || 0);
      setMaxTotalBytes(res.maxTotalBytes || 2 * 1024 * 1024);
      setTotalTokens(res.totalEstTokens || 0);
      if (db) setDbStatus(db);
      setProposals(props);
      if (hist) {
        setGitAvailable(hist.gitAvailable);
        setHistoryCommits(hist.commits || []);
      }
      if (bkp) {
        setBackupStatus(bkp);
        setBackupPathInput((prev) => prev || bkp.lastBackupPath || bkp.defaultBackupDir);
      }
      if (lr) {
        setReviewEndpoint((prev) => (prev === "http://127.0.0.1:11434/api/chat" ? lr.endpoint : prev));
        setReviewModel((prev) => (prev === "qwen2.5:0.5b" ? lr.model : prev));
      }
      if (mcp) {
        setMcpCfg(mcp);
        setMcpServerInput((prev) => prev || mcp.server || "");
      }
      if (mcpProbe) setMcpStatus(mcpProbe);
      setMcpOutboxCount(outbox.length);
    } catch {
      // Offline preview keeps empty state silently
    }
  }, []);

  const pendingProposals = useMemo(
    () => proposals.filter((p) => p.status === "pending"),
    [proposals],
  );
  const visibleProposals = useMemo(
    () => (proposalFilter === "pending" ? pendingProposals : proposals),
    [proposalFilter, pendingProposals, proposals],
  );

  const handleProposalDecision = async (id: number, decision: "approve" | "reject") => {
    setProposalBusyId(id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res =
        decision === "approve"
          ? await opencodeClient.approveMemoryProposal(id)
          : await opencodeClient.rejectMemoryProposal(id);
      if (!res.ok) {
        setErrorMsg(res.error || `Could not ${decision} proposal #${id}`);
      } else {
        setStatusMsg(
          decision === "approve"
            ? "savedSkillPath" in res && res.savedSkillPath
              ? `Approved proposal #${id} (saved skill)`
              : `Approved proposal #${id}`
            : `Rejected proposal #${id}`,
        );
      }
      await loadList();
    } catch (err) {
      setErrorMsg((err as Error).message || `Proposal ${decision} failed`);
    } finally {
      setProposalBusyId(null);
    }
  };

  useEffect(() => {
    void loadList();
    const onEv = (ev: Event) => {
      const detail = (ev as CustomEvent<{ name?: string; action?: string }>).detail;
      void loadList();
      if (detail?.name && detail.name === selectedName) {
        if (detail.action === "delete") {
          setSelectedName(null);
          setDraftContent("");
        } else {
          void opencodeClient
            .readMemoryFile(detail.name)
            .then((f) => setDraftContent(f.content))
            .catch(() => {});
        }
      }
    };
    window.addEventListener("freecode.memory.updated", onEv);
    return () => window.removeEventListener("freecode.memory.updated", onEv);
  }, [loadList, selectedName]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) => f.name.toLowerCase().includes(q) || f.title.toLowerCase().includes(q),
    );
  }, [files, search]);

  const openFile = async (name: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setCreating(false);
    setBusy(true);
    try {
      const res = await opencodeClient.readMemoryFile(name);
      setSelectedName(res.name);
      setDraftName(res.name);
      setDraftContent(res.content);
    } catch (err) {
      setErrorMsg((err as Error).message || "Could not read memory file");
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const raw = (creating ? draftName : selectedName || draftName).trim().toLowerCase();
    const normalized = raw.endsWith(".md") ? raw : `${raw}.md`;
    if (!raw) {
      setErrorMsg("Enter a memory filename (e.g. project-notes.md)");
      return;
    }
    setBusy(true);
    try {
      const saved = await opencodeClient.writeMemoryFile(normalized, draftContent);
      setCreating(false);
      setSelectedName(saved.name);
      setDraftName(saved.name);
      setStatusMsg(`Saved ${saved.name}`);
      await loadList();
    } catch (err) {
      setErrorMsg((err as Error).message || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  const handleAppend = async () => {
    if (!selectedName || !appendText.trim()) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      await opencodeClient.appendMemoryFile(selectedName, appendText.trim());
      setAppendText("");
      const updated = await opencodeClient.readMemoryFile(selectedName);
      setDraftContent(updated.content);
      setStatusMsg(`Appended note to ${selectedName}`);
      await loadList();
    } catch (err) {
      setErrorMsg((err as Error).message || "Append failed");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await opencodeClient.deleteMemoryFile(deleteTarget);
      if (selectedName === deleteTarget) {
        setSelectedName(null);
        setDraftName("");
        setDraftContent("");
      }
      setStatusMsg(`Deleted ${deleteTarget}`);
      setDeleteTarget(null);
      await loadList();
    } catch (err) {
      setErrorMsg((err as Error).message || "Delete failed");
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const pct = maxTotalBytes > 0 ? Math.min(100, Math.round((totalBytes / maxTotalBytes) * 100)) : 0;

  return (
    <div className="space-y-3">
      {/* Storage & Token Meter */}
      <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fc-text-primary)]">
            <BookMarked className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
            Cross-Session Memory
          </span>
          <span className="fc-mono text-[11px] text-[var(--fc-text-muted)]">
            {formatBytes(totalBytes)} / {formatBytes(maxTotalBytes)} · ~{totalTokens} tok
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[var(--fc-bg-tool)] overflow-hidden">
          <div className="h-full bg-[var(--fc-accent)] transition-all" style={{ width: `${Math.max(1, pct)}%` }} />
        </div>
        <div className="text-[11px] text-[var(--fc-text-muted)]">
          Stored on-device in <span className="fc-mono">~/.config/opencode/memory/</span> — loaded on demand via <span className="fc-mono">memory_*</span> tools.
        </div>
        {dbStatus && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-[var(--fc-border-subtle)] text-[10.5px] fc-mono text-[var(--fc-text-secondary)]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[var(--fc-text-primary)]">memory.db</span>
              <span>· {dbStatus.journalMode.toUpperCase()}</span>
              <span>· {dbStatus.synchronous === 2 ? "FULL" : `SYNC=${dbStatus.synchronous}`}</span>
              <span className={dbStatus.fts5Ready ? "text-[#39845B]" : "text-[var(--fc-caution)]"}>
                · {dbStatus.fts5Ready ? "FTS5 Ready" : "No FTS5"}
              </span>
              <span>· {dbStatus.counts.entries} entries</span>
              <span>· {dbStatus.counts.events} events</span>
              {dbStatus.counts.pendingProposals > 0 && (
                <span className="text-[var(--fc-accent)]">
                  · {dbStatus.counts.pendingProposals} pending
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <span>cap:</span>
              {[0, 1000, 2000].map((cap) => (
                <button
                  key={cap}
                  type="button"
                  onClick={() => {
                    void opencodeClient
                      .updateMemoryDbSettings({ promptCharCap: cap })
                      .then((updated) => {
                        setDbStatus(updated as typeof dbStatus);
                        setStatusMsg(`Prompt cap set to ${cap} chars`);
                      })
                      .catch((e) => setErrorMsg((e as Error).message));
                  }}
                  className={`fc-focus-ring px-1.5 py-0.5 rounded border text-[10px] ${
                    dbStatus.promptCharCap === cap
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)] font-semibold"
                      : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {cap}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1 pt-1 w-full justify-end">
              <button
                type="button"
                onClick={() => setMcpOpen((v) => !v)}
                className="fc-focus-ring inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] text-[var(--fc-text-secondary)]"
              >
                MCP Sync{mcpOutboxCount > 0 ? ` (${mcpOutboxCount})` : ""}
              </button>
              <button
                type="button"
                onClick={() => setReviewOpen((v) => !v)}
                className="fc-focus-ring inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] text-[var(--fc-text-secondary)]"
              >
                <Cpu className="w-3 h-3" />
                Local Review
              </button>
              <button
                type="button"
                onClick={() => setBackupOpen((v) => !v)}
                className="fc-focus-ring inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] text-[var(--fc-text-secondary)]"
              >
                <Download className="w-3 h-3" />
                Backup
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                className="fc-focus-ring inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] text-[var(--fc-text-secondary)]"
              >
                <History className="w-3 h-3" />
                History ({historyCommits.length})
              </button>
              <button
                type="button"
                disabled={undoBusy || !gitAvailable || historyCommits.length < 2}
                aria-label="Undo last memory change"
                onClick={async () => {
                  setUndoBusy(true);
                  setErrorMsg(null);
                  setStatusMsg(null);
                  try {
                    const out = await opencodeClient.undoMemoryChange();
                    if (!out.ok) {
                      setErrorMsg(out.error || "Nothing to undo");
                    } else {
                      setStatusMsg(`Undid ${out.revertedHash || "last"}: ${out.revertedMessage || ""}`.trim());
                      await loadList();
                    }
                  } catch (err) {
                    setErrorMsg((err as Error).message || "Undo failed");
                  } finally {
                    setUndoBusy(false);
                  }
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] text-[var(--fc-text-primary)] disabled:opacity-45"
              >
                <RotateCcw className="w-3 h-3" />
                {undoBusy ? "Undoing..." : "Undo"}
              </button>
            </div>
            {mcpOpen && (
              <div className="w-full pt-1.5 border-t border-[var(--fc-border-subtle)] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                  <span className="text-[var(--fc-text-muted)]">
                    Optional Memory MCP mirror (off by default; remote redacts secrets). Outbox: {mcpOutboxCount}.
                  </span>
                  {mcpStatus && (
                    <span
                      className={`fc-mono px-1.5 py-0.5 rounded border font-semibold ${
                        mcpStatus.status === "connected"
                          ? "bg-[#39845B]/12 border-[#39845B]/40 text-[#39845B]"
                          : mcpStatus.status === "offline"
                            ? "bg-[var(--fc-caution)]/12 border-[var(--fc-caution)]/40 text-[var(--fc-caution)]"
                            : "bg-[var(--fc-bg-tool)] border-[var(--fc-border)] text-[var(--fc-text-muted)]"
                      }`}
                    >
                      {mcpStatus.status}
                      {mcpStatus.saveTool ? ` · ${mcpStatus.saveTool}` : ""}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={mcpServerInput}
                  onChange={(e) => setMcpServerInput(e.target.value)}
                  placeholder="Configured MCP server name..."
                  aria-label="Memory MCP server name"
                  className="fc-focus-ring fc-mono w-full px-2 py-1 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[10.5px] text-[var(--fc-text-primary)]"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={mcpBusy}
                    onClick={async () => {
                      setMcpBusy(true);
                      setErrorMsg(null);
                      try {
                        const next = await opencodeClient.updateMemoryMcpConfig({
                          enabled: !(mcpCfg?.enabled ?? false),
                          server: mcpServerInput.trim(),
                        });
                        setMcpCfg(next);
                        setStatusMsg(`Memory MCP sync ${next.enabled ? "enabled" : "disabled"}`);
                      } catch (err) {
                        setErrorMsg((err as Error).message || "MCP config failed");
                      } finally {
                        setMcpBusy(false);
                      }
                    }}
                    className={`fc-focus-ring px-2 py-1 rounded border text-[10px] font-semibold disabled:opacity-50 ${
                      mcpCfg?.enabled
                        ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                        : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-primary)]"
                    }`}
                  >
                    {mcpCfg?.enabled ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    disabled={mcpBusy || mcpOutboxCount === 0}
                    onClick={async () => {
                      setMcpBusy(true);
                      setErrorMsg(null);
                      try {
                        const out = await opencodeClient.flushMcpOutbox(mcpServerInput.trim() || undefined);
                        setMcpOutboxCount(out.remaining);
                        setMcpStatus((prev) =>
                          prev
                            ? { ...prev, status: out.serverStatus }
                            : { status: out.serverStatus, saveTool: null, isRemote: false },
                        );
                        setStatusMsg(
                          `Outbox flushed (${out.serverStatus}): ${out.sent} sent, ${out.failed} failed, ${out.remaining} remaining${out.deadLetter ? `, ${out.deadLetter} retry-capped` : ""}`,
                        );
                      } catch (err) {
                        setErrorMsg((err as Error).message || "Flush failed");
                      } finally {
                        setMcpBusy(false);
                      }
                    }}
                    className="fc-focus-ring px-2 py-1 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] font-medium text-[var(--fc-text-primary)] disabled:opacity-50"
                  >
                    Flush Outbox
                  </button>
                </div>
              </div>
            )}
            {reviewOpen && (
              <div className="w-full pt-1.5 border-t border-[var(--fc-border-subtle)] space-y-1.5">
                <div className="text-[10px] text-[var(--fc-text-muted)]">
                  Optional offline loopback-only model review (<span className="fc-mono">127.0.0.1</span> / <span className="fc-mono">localhost</span>). Only creates pending proposals.
                </div>
                <div className="grid grid-cols-1 gap-1">
                  <input
                    type="text"
                    value={reviewEndpoint}
                    onChange={(e) => setReviewEndpoint(e.target.value)}
                    placeholder="http://127.0.0.1:11434/api/chat"
                    aria-label="Local review endpoint"
                    className="fc-focus-ring fc-mono w-full px-2 py-1 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[10.5px] text-[var(--fc-text-primary)]"
                  />
                  <input
                    type="text"
                    value={reviewModel}
                    onChange={(e) => setReviewModel(e.target.value)}
                    placeholder="qwen2.5:0.5b"
                    aria-label="Local review model"
                    className="fc-focus-ring fc-mono w-full px-2 py-1 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[10.5px] text-[var(--fc-text-primary)]"
                  />
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={reviewBusy}
                    onClick={async () => {
                      setReviewBusy(true);
                      setErrorMsg(null);
                      setStatusMsg(null);
                      try {
                        await opencodeClient.updateLocalReviewSettings({
                          enabled: true,
                          endpoint: reviewEndpoint.trim(),
                          model: reviewModel.trim(),
                        });
                        setStatusMsg("Saved local review settings");
                      } catch (err) {
                        setErrorMsg((err as Error).message || "Invalid loopback endpoint");
                      } finally {
                        setReviewBusy(false);
                      }
                    }}
                    className="fc-focus-ring px-2 py-1 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] font-medium text-[var(--fc-text-primary)] disabled:opacity-50"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusy}
                    aria-label="Run local model review"
                    onClick={async () => {
                      setReviewBusy(true);
                      setErrorMsg(null);
                      setStatusMsg(null);
                      try {
                        const out = await opencodeClient.runLocalSessionReview({
                          endpoint: reviewEndpoint.trim(),
                          model: reviewModel.trim(),
                        });
                        if (!out.ok) setErrorMsg(out.error || "Local review failed");
                        else {
                          setStatusMsg(
                            out.createdProposals.length > 0
                              ? `Added ${out.createdProposals.length} pending proposal(s) from local review`
                              : "Local review complete — no new proposals",
                          );
                          await loadList();
                        }
                      } catch (err) {
                        setErrorMsg((err as Error).message || "Local review failed");
                      } finally {
                        setReviewBusy(false);
                      }
                    }}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10px] font-semibold disabled:opacity-50"
                  >
                    <Cpu className="w-3 h-3" />
                    {reviewBusy ? "Reviewing..." : "Review Session"}
                  </button>
                </div>
              </div>
            )}
            {backupOpen && (
              <div className="w-full pt-1.5 border-t border-[var(--fc-border-subtle)] space-y-1.5">
                <div className="text-[10px] text-[var(--fc-text-muted)]">
                  {backupStatus?.lastBackupAt
                    ? `Last backup: ${new Date(backupStatus.lastBackupAt).toLocaleString()}`
                    : "No backup created yet (WAL-checkpointed + SHA-256 manifest)"}
                </div>
                <input
                  type="text"
                  value={backupPathInput}
                  onChange={(e) => setBackupPathInput(e.target.value)}
                  placeholder="Backup directory path..."
                  aria-label="Memory backup directory"
                  className="fc-focus-ring fc-mono w-full px-2 py-1 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[10.5px] text-[var(--fc-text-primary)]"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={backupBusy}
                    aria-label="Backup memory now"
                    onClick={async () => {
                      setBackupBusy(true);
                      setErrorMsg(null);
                      setStatusMsg(null);
                      try {
                        const out = await opencodeClient.exportMemoryBackup(backupPathInput.trim() || undefined);
                        if (!out.ok) setErrorMsg(out.error || "Backup failed");
                        else {
                          setStatusMsg(`Backed up ${out.fileCount ?? 0} files to ${out.backupDir}`);
                          await loadList();
                        }
                      } catch (err) {
                        setErrorMsg((err as Error).message || "Backup failed");
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10px] font-semibold disabled:opacity-50"
                  >
                    <Download className="w-3 h-3" />
                    {backupBusy ? "Working..." : "Backup Now"}
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy || !backupPathInput.trim()}
                    aria-label="Restore memory from backup"
                    onClick={async () => {
                      setBackupBusy(true);
                      setErrorMsg(null);
                      setStatusMsg(null);
                      try {
                        const out = await opencodeClient.restoreMemoryBackup(backupPathInput.trim());
                        if (!out.ok) setErrorMsg(out.error || "Restore failed");
                        else {
                          setStatusMsg(`Restored ${out.restoredFiles ?? 0} files (${out.counts?.events ?? 0} events)`);
                          await loadList();
                        }
                      } catch (err) {
                        setErrorMsg((err as Error).message || "Restore failed");
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                    className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[10px] font-medium text-[var(--fc-text-primary)] disabled:opacity-50"
                  >
                    <Upload className="w-3 h-3" />
                    Restore
                  </button>
                </div>
              </div>
            )}
            {historyOpen && (
              <div className="w-full pt-1.5 space-y-1 max-h-28 overflow-y-auto fc-scroll">
                {!gitAvailable ? (
                  <div className="text-[10px] text-[var(--fc-caution)]">
                    git is not installed on this device — snapshots paused.
                  </div>
                ) : historyCommits.length === 0 ? (
                  <div className="text-[10px] text-[var(--fc-text-muted)]">
                    No git snapshots recorded yet.
                  </div>
                ) : (
                  historyCommits.map((c) => (
                    <div
                      key={c.hash}
                      className="flex items-center justify-between gap-2 text-[10px] text-[var(--fc-text-secondary)]"
                    >
                      <span className="truncate">
                        <span className="text-[var(--fc-accent)] font-semibold">{c.shortHash}</span>{" "}
                        {c.message}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Proposals Approval Queue (next9.md Step 7) */}
      {(pendingProposals.length > 0 || proposals.length > 0) && (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fc-text-primary)]">
              <Sparkles className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
              Proposals
              {pendingProposals.length > 0 && (
                <span className="fc-mono px-1.5 py-0.5 rounded-full bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[10px]">
                  {pendingProposals.length} pending
                </span>
              )}
            </span>
            <div className="flex items-center gap-1 text-[10px] fc-mono">
              {(["pending", "all"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setProposalFilter(mode)}
                  className={`fc-focus-ring px-1.5 py-0.5 rounded border ${
                    proposalFilter === mode
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)] font-semibold"
                      : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {mode === "pending" ? "Pending" : "All"}
                </button>
              ))}
            </div>
          </div>

          {visibleProposals.length === 0 ? (
            <div className="text-[11px] text-[var(--fc-text-muted)] py-1">
              No pending proposals right now.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto fc-scroll">
              {visibleProposals.map((p) => (
                <div
                  key={p.id}
                  className="rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] fc-mono">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-tool)] text-[var(--fc-text-primary)] font-semibold uppercase">
                        {p.target}
                      </span>
                      <span className="text-[var(--fc-text-muted)] truncate">
                        {p.scopeKey ? `${p.scope}:${p.scopeKey}` : p.scope}
                      </span>
                    </div>
                    <span
                      className={
                        p.status === "pending"
                          ? "text-[var(--fc-accent)] font-semibold"
                          : p.status === "approved"
                            ? "text-[#39845B]"
                            : "text-[var(--fc-text-muted)]"
                      }
                    >
                      {p.status}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[var(--fc-text-primary)] fc-selectable leading-snug break-words">
                    {p.content}
                  </div>
                  {p.status === "pending" && (
                    <div className="flex items-center justify-end gap-1.5 pt-0.5">
                      <button
                        type="button"
                        disabled={proposalBusyId === p.id}
                        aria-label={`Reject proposal ${p.id}`}
                        onClick={() => void handleProposalDecision(p.id, "reject")}
                        className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[11px] font-medium text-[var(--fc-text-secondary)] disabled:opacity-50"
                      >
                        <X className="w-3 h-3" />
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={proposalBusyId === p.id}
                        aria-label={`Approve proposal ${p.id}`}
                        onClick={() => void handleProposalDecision(p.id, "approve")}
                        className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                        Approve
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search + New */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[var(--fc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search memory files..."
            aria-label="Search memory files"
            className="fc-focus-ring w-full min-h-[38px] pl-8 pr-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setCreating(true);
            setSelectedName(null);
            setDraftName("");
            setDraftContent("# Notes\n\n");
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New
        </button>
      </div>

      {errorMsg && (
        <div className="px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[12px] text-[var(--fc-danger)]">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[12px] text-[var(--fc-accent)] font-medium">
          {statusMsg}
        </div>
      )}

      {/* List */}
      {filtered.length === 0 ? (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 text-center text-[12px] text-[var(--fc-text-muted)]">
          No memory files yet. Tap <strong>New</strong> or ask AI to save durable notes with <span className="fc-mono">memory_write</span>.
        </div>
      ) : (
        <div className="space-y-1.5 max-h-44 overflow-y-auto fc-scroll">
          {filtered.map((f) => (
            <div
              key={f.name}
              className={`rounded-[var(--fc-radius-md)] border px-3 py-2 flex items-center justify-between gap-2 ${
                selectedName === f.name
                  ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/45"
                  : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)]"
              }`}
            >
              <button
                type="button"
                onClick={() => void openFile(f.name)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="text-[12.5px] font-semibold fc-mono text-[var(--fc-text-primary)] truncate">
                  {f.name}
                </div>
                <div className="text-[10.5px] text-[var(--fc-text-muted)] truncate">
                  {f.title} · {formatBytes(f.sizeBytes)} · ~{f.estTokens} tok
                </div>
              </button>
              <button
                type="button"
                aria-label={`Delete memory ${f.name}`}
                onClick={() => setDeleteTarget(f.name)}
                className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Editor */}
      {(creating || selectedName) && (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2.5">
          {creating ? (
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="filename.md (e.g. architecture.md)"
              aria-label="New memory filename"
              className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[12.5px] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="fc-mono text-[12.5px] font-semibold text-[var(--fc-accent)] truncate">
                {selectedName}
              </span>
              <button
                type="button"
                aria-label="Copy memory reference"
                onClick={async () => {
                  await nativeBridge.writeClipboard(`Read memory ${selectedName}`);
                  setStatusMsg("Copied reference prompt");
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[11px] font-medium text-[var(--fc-text-secondary)]"
              >
                <Copy className="w-3 h-3" />
                Copy Ref
              </button>
            </div>
          )}

          <textarea
            value={draftContent}
            onChange={(e) => setDraftContent(e.target.value)}
            rows={7}
            aria-label="Memory file content"
            className="fc-selectable fc-focus-ring fc-mono w-full p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)] leading-relaxed"
          />

          {!creating && selectedName && (
            <div className="flex gap-2">
              <input
                type="text"
                value={appendText}
                onChange={(e) => setAppendText(e.target.value)}
                placeholder="Quick append note..."
                aria-label="Append note to memory"
                className="fc-focus-ring flex-1 min-w-0 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
              />
              <button
                type="button"
                disabled={busy || !appendText.trim()}
                onClick={() => void handleAppend()}
                className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[12px] font-semibold text-[var(--fc-text-primary)] disabled:opacity-50"
              >
                Append
              </button>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave()}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {busy ? "Saving..." : "Save Memory"}
            </button>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title="Delete memory file?"
        description={`This will permanently remove "${deleteTarget}" from cross-session memory.`}
        tone="danger"
        primaryLabel="Delete"
        primaryTone="danger"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onPrimary={() => void handleConfirmDelete()}
      />
    </div>
  );
};
