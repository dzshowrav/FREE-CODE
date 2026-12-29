import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { InstallByAiEntry } from "../utils/installByAiPrompt";
import { Modal } from "./ui/Modal";

interface AgentCatalogItem {
  id: string;
  name: string;
  description: string;
  source: string;
  sources: string[];
  url: string;
  repoSlug: string;
  filePath?: string;
  format: "agents-md" | "subagent" | "persona";
  category?: string;
  stars?: number;
  verified?: boolean;
  estTokens?: number;
  modelHint?: string;
  toolsHint?: string[];
  updatedAt?: string;
}

interface AgentDirectoryItem {
  id: string;
  name: string;
  url: string;
  notes: string;
  official?: boolean;
}

interface AgentInspectData {
  url: string;
  repoSlug?: string;
  filePath?: string;
  branch?: string;
  fileType: "AGENTS.md" | "agent.md" | "README.md" | "preset" | "none";
  role?: string;
  modelHint?: string;
  toolsHint: string[];
  estTokens: number;
  preview: string;
  warning: string;
}

type AgentFilterMode = "all" | "official" | "subagent" | "persona" | "agents-md" | "installed";

const AGENT_FILTER_CHIPS: Array<{ id: AgentFilterMode; label: string }> = [
  { id: "all", label: "All Agents" },
  { id: "official", label: "Official" },
  { id: "subagent", label: "Subagents" },
  { id: "persona", label: "Personas" },
  { id: "agents-md", label: "AGENTS.md" },
  { id: "installed", label: "Installed" },
];

export interface AgentsLibraryViewProps {
  onRefreshHub: () => Promise<void> | void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
  onInstallByAi?: (entry: InstallByAiEntry) => void;
}

function normalizeSlug(raw?: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "");
}

function formatStars(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
  return String(count);
}

function formatLabel(fmt: AgentCatalogItem["format"]): string {
  if (fmt === "agents-md") return "AGENTS.md";
  if (fmt === "subagent") return "Subagent";
  return "Persona";
}

export const AgentsLibraryView: React.FC<AgentsLibraryViewProps> = ({
  onRefreshHub,
  onToast,
  onInstallByAi,
}) => {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filter, setFilter] = useState<AgentFilterMode>("all");
  const [items, setItems] = useState<AgentCatalogItem[]>([]);
  const [directories, setDirectories] = useState<AgentDirectoryItem[]>([]);
  const [installedSlugs, setInstalledSlugs] = useState<string[]>([]);
  const [sourceCounts, setSourceCounts] = useState({ official: 0, awesome: 0, github: 0 });
  const [sourceLive, setSourceLive] = useState({ official: true, awesome: false, github: false });
  const [totalItems, setTotalItems] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reviewItem, setReviewItem] = useState<AgentCatalogItem | null>(null);
  const [inspectData, setInspectData] = useState<AgentInspectData | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirmRemoveSlug, setConfirmRemoveSlug] = useState<string | null>(null);
  const [removingSlug, setRemovingSlug] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 260);
    return () => window.clearTimeout(t);
  }, [query]);

  const loadCatalog = useCallback(
    async (opts: { append?: boolean; cursor?: string; refresh?: boolean } = {}) => {
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await opencodeClient.getAgentsCatalog({
          q: debouncedQuery || undefined,
          filter,
          limit: 24,
          cursor: opts.cursor,
          refresh: opts.refresh,
        });
        setItems((prev) => (opts.append ? [...prev, ...res.items] : res.items));
        setDirectories(res.directories || []);
        setInstalledSlugs(res.installedSlugs || []);
        setSourceCounts(res.sourceCounts || { official: 0, awesome: 0, github: 0 });
        setSourceLive({
          official: Boolean(res.officialLive),
          awesome: Boolean(res.awesomeLive),
          github: Boolean(res.githubLive),
        });
        setTotalItems(res.totalItems || 0);
        setNextCursor(res.nextCursor);
      } catch (err) {
        setError((err as Error)?.message || "Could not load Agents catalog.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [debouncedQuery, filter],
  );

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const handler = () => void loadCatalog();
    window.addEventListener("freecode:agents-updated", handler);
    return () => window.removeEventListener("freecode:agents-updated", handler);
  }, [loadCatalog]);

  const installedSet = useMemo(
    () => new Set(installedSlugs.map((s) => normalizeSlug(s))),
    [installedSlugs],
  );

  const matchInstalledSlug = useCallback(
    (entry: AgentCatalogItem): string | undefined => {
      const candidates = [
        normalizeSlug(entry.name),
        normalizeSlug(entry.filePath ? entry.filePath.split("/").pop() : ""),
        normalizeSlug(entry.repoSlug.split("/").pop()),
        normalizeSlug(entry.id.replace(/^agent-preset-/, "")),
      ].filter(Boolean);
      return candidates.find((c) => installedSet.has(c));
    },
    [installedSet],
  );

  const handleOpenReview = async (item: AgentCatalogItem) => {
    setReviewItem(item);
    setInspectData(null);
    setInspectLoading(true);
    try {
      const info = await opencodeClient.inspectAgentItem(
        item.id.startsWith("agent-preset-") ? item.id : item.url,
        item.filePath,
      );
      setInspectData(info);
    } catch {
      setInspectData({
        url: item.url,
        repoSlug: item.repoSlug,
        fileType: "none",
        toolsHint: [],
        estTokens: item.estTokens || 0,
        preview: "",
        warning: "Could not preview upstream markdown. Verify source URL before installing.",
      });
    } finally {
      setInspectLoading(false);
    }
  };

  const handleInstall = async () => {
    if (!reviewItem) return;
    setInstalling(true);
    try {
      const res = await opencodeClient.installAgentItem({
        id: reviewItem.id,
        name: reviewItem.name,
        url: reviewItem.url,
        repoSlug: reviewItem.repoSlug,
        filePath: inspectData?.filePath || reviewItem.filePath,
        branch: inspectData?.branch,
      });
      if (!res.ok) {
        onToast(res.error || "Could not install agent", "danger");
        return;
      }
      onToast(`Installed agent "${res.id || reviewItem.name}"`, "success");
      setReviewItem(null);
      setInspectData(null);
      await onRefreshHub();
      await loadCatalog();
    } catch (err) {
      onToast((err as Error)?.message || "Could not install agent", "danger");
    } finally {
      setInstalling(false);
    }
  };

  const handleRemove = async (slug: string) => {
    setRemovingSlug(slug);
    try {
      const res = await opencodeClient.uninstallAgentItem(slug);
      if (!res.ok) {
        onToast(res.error || "Could not remove agent", "danger");
        return;
      }
      setConfirmRemoveSlug(null);
      onToast(`Removed agent "${res.removed || slug}"`, "info");
      await onRefreshHub();
      await loadCatalog();
    } catch (err) {
      onToast((err as Error)?.message || "Could not remove agent", "danger");
    } finally {
      setRemovingSlug(null);
    }
  };

  return (
    <div className="space-y-3.5" data-testid="agents-library-view">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
          <Bot className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
          Discover Agents ({totalItems})
        </div>
        <button
          type="button"
          onClick={() => void loadCatalog({ refresh: true })}
          disabled={loading}
          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] font-medium text-[var(--fc-text-secondary)] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search AGENTS.md, subagents, reviewer, architect..."
          aria-label="Search Agents Library"
          className="fc-focus-ring w-full min-h-[42px] pl-9 pr-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
        />
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 fc-scroll-x">
        {AGENT_FILTER_CHIPS.map((chip) => {
          const active = filter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`fc-focus-ring shrink-0 px-3 py-1.5 rounded-full border text-[12px] font-medium transition-colors ${
                active
                  ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                  : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border-subtle)] bg-[var(--fc-bg-secondary)] px-3 py-2 text-[11px] text-[var(--fc-text-secondary)]">
        {[
          { label: "Official", live: sourceLive.official, count: sourceCounts.official },
          { label: "Awesome", live: sourceLive.awesome, count: sourceCounts.awesome },
          { label: "GitHub", live: sourceLive.github, count: sourceCounts.github },
        ].map((src) => (
          <span key={src.label} className="inline-flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                src.live ? "bg-[var(--fc-accent)]" : "bg-[var(--fc-text-muted)]/50"
              }`}
            />
            <span className="font-medium text-[var(--fc-text-primary)]">{src.label}</span>
            <span className="fc-mono text-[var(--fc-text-muted)]">{src.count}</span>
          </span>
        ))}
      </div>

      {error && (
        <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-danger)]/40 bg-[var(--fc-danger-soft)] px-3 py-2 text-[12.5px] text-[var(--fc-danger)]">
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
          Searching Official presets, VoltAgent, Agency Agents &amp; GitHub...
        </div>
      ) : items.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
          No agents matched your search. Try another keyword or clear filters.
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const installedSlug = matchInstalledSlug(item);
            const installed = Boolean(installedSlug);
            const confirming = Boolean(installedSlug && confirmRemoveSlug === installedSlug);
            return (
              <div
                key={item.id}
                className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[14px] font-semibold text-[var(--fc-text-primary)] break-words">
                      {item.name}
                    </span>
                    {item.verified && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--fc-accent)]/12 text-[var(--fc-accent)] border border-[var(--fc-accent)]/30">
                        <CheckCircle2 className="w-3 h-3" />
                        Official
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--fc-bg-secondary)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]">
                      {formatLabel(item.format)}
                    </span>
                    {item.category && (
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--fc-bg-tool)] text-[var(--fc-text-muted)]">
                        {item.category}
                      </span>
                    )}
                    {typeof item.estTokens === "number" && item.estTokens > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-tool)] fc-mono text-[10.5px] text-[var(--fc-text-muted)]">
                        ~{item.estTokens} tok
                      </span>
                    )}
                    {typeof item.stars === "number" && item.stars > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] fc-mono text-[var(--fc-text-muted)]">
                        <Star className="w-3 h-3" />
                        {formatStars(item.stars)}
                      </span>
                    )}
                    {installed && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--fc-accent)]/15 text-[var(--fc-accent)] border border-[var(--fc-accent)]/35">
                        Installed
                      </span>
                    )}
                  </div>

                  <p className="text-[12.5px] text-[var(--fc-text-secondary)] leading-relaxed">
                    {item.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--fc-text-muted)] fc-mono">
                    <span>{item.repoSlug}</span>
                    {item.sources.length > 0 && <span>· {item.sources.join(", ")}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {installed && installedSlug ? (
                    confirming ? (
                      <button
                        type="button"
                        disabled={removingSlug === installedSlug}
                        onClick={() => void handleRemove(installedSlug)}
                        className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger)] text-white text-[12px] font-semibold"
                      >
                        {removingSlug === installedSlug ? "Removing..." : "Confirm Remove"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveSlug(installedSlug)}
                        className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-secondary)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleOpenReview(item)}
                        className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Review &amp; Install
                      </button>
                      {onInstallByAi && (
                        <button
                          type="button"
                          onClick={() =>
                            onInstallByAi({
                              kind: "agent",
                              id: item.id,
                              name: item.name,
                              url: item.url,
                              source: item.source,
                              repoSlug: item.repoSlug,
                              skillPath: item.filePath,
                              format: item.format,
                            })
                          }
                          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/45 text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)] text-[11.5px] font-semibold whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          INSTALL BY AI
                        </button>
                      )}
                    </>
                  )}

                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-secondary)]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Source
                  </a>
                </div>
              </div>
            );
          })}

          {nextCursor && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadCatalog({ append: true, cursor: nextCursor })}
              className="fc-tap-target fc-focus-ring w-full py-2.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12.5px] font-semibold text-[var(--fc-text-secondary)] disabled:opacity-60"
            >
              {loadingMore ? "Loading more..." : "Load more agents"}
            </button>
          )}
        </div>
      )}

      {directories.length > 0 && (
        <section className="space-y-2 border-t border-[var(--fc-border-subtle)] pt-4">
          <div className="text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
            Agents Directories
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {directories.map((dir) => (
              <a
                key={dir.id}
                href={dir.url}
                target="_blank"
                rel="noopener noreferrer"
                className="fc-focus-ring flex items-start justify-between gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                    <span>{dir.name}</span>
                    {dir.official && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--fc-accent)]/12 text-[var(--fc-accent)] font-semibold">
                        Official
                      </span>
                    )}
                  </div>
                  <div className="text-[11.5px] text-[var(--fc-text-muted)] truncate">{dir.notes}</div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
              </a>
            ))}
          </div>
        </section>
      )}

      <Modal
        open={Boolean(reviewItem)}
        onClose={() => {
          if (!installing) {
            setReviewItem(null);
            setInspectData(null);
          }
        }}
        title={reviewItem ? `Review Agent: ${reviewItem.name}` : "Review Agent"}
      >
        {reviewItem && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] px-3 py-2.5 text-[12px] text-[var(--fc-caution)]">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{inspectData?.warning || "Review agent instructions before installing."}</span>
            </div>

            {inspectLoading ? (
              <div className="py-6 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Inspecting agent markdown...
              </div>
            ) : (
              inspectData && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-full font-semibold bg-[var(--fc-accent)]/15 text-[var(--fc-accent)] border border-[var(--fc-accent)]/35">
                      Direct .md Install (Zero npx)
                    </span>
                    <span className="px-2 py-0.5 rounded-full border border-[var(--fc-border)] bg-[var(--fc-bg-secondary)] fc-mono text-[var(--fc-text-secondary)]">
                      {inspectData.fileType}
                    </span>
                    <span className="px-2 py-0.5 rounded-full border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] fc-mono text-[var(--fc-text-muted)]">
                      ~{inspectData.estTokens} tok
                    </span>
                  </div>
                  {inspectData.preview && (
                    <pre className="fc-selectable fc-mono text-[11.5px] max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] p-3 text-[var(--fc-text-secondary)]">
                      {inspectData.preview}
                    </pre>
                  )}
                </div>
              )
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--fc-border-subtle)]">
              <button
                type="button"
                disabled={installing}
                onClick={() => {
                  setReviewItem(null);
                  setInspectData(null);
                }}
                className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={installing || inspectLoading}
                onClick={() => void handleInstall()}
                className="fc-tap-target fc-focus-ring px-3.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-60"
              >
                {installing ? "Installing..." : "Install Agent"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
