import React, { useCallback, useEffect, useState } from "react";
import {
  Download,
  ExternalLink,
  Lock,
  Plus,
  RefreshCw,
} from "lucide-react";
import type { GithubRepoItem } from "../../types/opencode";
import { opencodeClient } from "../../api/opencodeClient";
import { triggerHaptic } from "../../utils/haptics";
import { CustomSwitch } from "../ui/CustomSwitch";

interface ReposTabProps {
  connected: boolean;
  refreshSignal?: number;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const ReposTab: React.FC<ReposTabProps> = ({
  connected,
  refreshSignal = 0,
  onToast,
}) => {
  const [search, setSearch] = useState("");
  const [repos, setRepos] = useState<GithubRepoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPrivate, setNewPrivate] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const list = await opencodeClient.listGithubRepos(search);
      setRepos(list);
    } catch (err) {
      setError((err as Error).message || "Failed to load repositories");
    } finally {
      setLoading(false);
    }
  }, [connected, search]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  if (!connected) {
    return (
      <div className="px-2.5 pb-3 text-[11.5px] text-[var(--fc-text-muted)]">
        Connect GitHub above to browse, clone & create repositories.
      </div>
    );
  }

  return (
    <div className="px-2.5 pb-3 space-y-2">
      <div className="flex items-center gap-1">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search repos…"
          aria-label="Search GitHub repos"
          className="fc-focus-ring flex-1 min-w-0 h-[30px] px-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-primary)]"
        />
        <button
          type="button"
          aria-label="Create repo"
          onClick={() => setCreateOpen((v) => !v)}
          className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Refresh repos"
          onClick={() => void load()}
          className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {createOpen && (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            setBusy("create");
            setError(null);
            try {
              const repo = await opencodeClient.createGithubRepo({
                name: newName.trim(),
                private: newPrivate,
                autoInit: true,
              });
              setNewName("");
              setCreateOpen(false);
              triggerHaptic("confirm");
              onToast?.(`Created ${repo.fullName}`, "success");
              await load();
            } catch (err) {
              setError((err as Error).message || "Create repo failed");
            } finally {
              setBusy(null);
            }
          }}
          className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] space-y-2"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="my-new-repo"
            aria-label="Repository name"
            className="fc-focus-ring w-full h-[30px] px-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] fc-mono text-[var(--fc-text-primary)]"
          />
          <CustomSwitch
            checked={newPrivate}
            onChange={setNewPrivate}
            label="Private repository"
          />
          <button
            type="submit"
            disabled={!newName.trim() || busy === "create"}
            className="fc-focus-ring w-full py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
          >
            {busy === "create" ? "Creating…" : "Create Repository"}
          </button>
        </form>
      )}

      {error && (
        <div className="p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[10.5px] text-[var(--fc-danger)] break-words">
          {error}
        </div>
      )}

      {repos.length === 0 && !loading ? (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] px-3 py-4 text-center text-[11.5px] text-[var(--fc-text-muted)]">
          No repositories found.
        </div>
      ) : (
        <div className="space-y-1.5">
          {repos.map((r) => (
            <div
              key={r.id}
              className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] p-2.5 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {r.private && <Lock className="w-3 h-3 text-[var(--fc-caution)] shrink-0" />}
                <span className="flex-1 min-w-0 truncate text-[11.5px] font-semibold fc-mono text-[var(--fc-text-primary)]">
                  {r.fullName}
                </span>
              </div>
              {r.description && (
                <p className="text-[10.5px] text-[var(--fc-text-secondary)] line-clamp-2 leading-snug">
                  {r.description}
                </p>
              )}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy === `clone:${r.id}`}
                  onClick={async () => {
                    setBusy(`clone:${r.id}`);
                    setError(null);
                    try {
                      await opencodeClient.cloneGithubRepo({ url: r.cloneUrl, folderName: r.name });
                      triggerHaptic("confirm");
                      onToast?.(`Cloning ${r.fullName}…`, "info");
                    } catch (err) {
                      setError((err as Error).message || "Clone failed");
                    } finally {
                      setBusy(null);
                    }
                  }}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] text-[var(--fc-text-primary)] disabled:opacity-50"
                >
                  <Download className="w-3 h-3 text-[var(--fc-accent)]" />
                  {busy === `clone:${r.id}` ? "Cloning…" : "Clone"}
                </button>
                {r.language && (
                  <span className="text-[10px] text-[var(--fc-text-muted)]">{r.language}</span>
                )}
                {r.htmlUrl && (
                  <a
                    href={r.htmlUrl}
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
