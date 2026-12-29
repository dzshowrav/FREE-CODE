import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Wrench,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { InstallByAiEntry } from "../utils/installByAiPrompt";
import { Modal } from "./ui/Modal";

interface ToolCatalogItem {
  id: string;
  name: string;
  description: string;
  kind: "cli" | "builtin" | "deferred";
  source: string;
  sources: string[];
  url?: string;
  binary?: string;
  pkgName?: string;
  replaces?: string;
  category?: string;
  installed: boolean;
  installable: boolean;
  estTokens?: number;
}

type ToolFilterMode = "all" | "cli" | "builtin" | "deferred" | "installed" | "missing";

const TOOL_FILTER_CHIPS: Array<{ id: ToolFilterMode; label: string }> = [
  { id: "all", label: "All Tools" },
  { id: "cli", label: "Modern CLI" },
  { id: "builtin", label: "Built-in AI" },
  { id: "deferred", label: "Deferred MCP" },
  { id: "installed", label: "Installed" },
  { id: "missing", label: "Not Installed" },
];

export interface ToolsLibraryViewProps {
  onRefreshHub: () => Promise<void> | void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
  onInstallByAi?: (entry: InstallByAiEntry) => void;
}

function kindBadgeLabel(kind: ToolCatalogItem["kind"]): string {
  if (kind === "cli") return "Modern CLI";
  if (kind === "builtin") return "Built-in AI";
  return "Deferred MCP";
}

export const ToolsLibraryView: React.FC<ToolsLibraryViewProps> = ({
  onRefreshHub,
  onToast,
  onInstallByAi,
}) => {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filter, setFilter] = useState<ToolFilterMode>("all");
  const [items, setItems] = useState<ToolCatalogItem[]>([]);
  const [awesomeLive, setAwesomeLive] = useState(false);
  const [sourceCounts, setSourceCounts] = useState({ cli: 0, builtin: 0, deferred: 0, installed: 0 });
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reviewItem, setReviewItem] = useState<ToolCatalogItem | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 260);
    return () => window.clearTimeout(t);
  }, [query]);

  const loadCatalog = useCallback(
    async (opts: { refresh?: boolean } = {}) => {
      setLoading(true);
      setError(null);
      try {
        const res = await opencodeClient.getToolsLibraryCatalog({
          q: debouncedQuery || undefined,
          filter,
          refresh: opts.refresh,
        });
        setItems(res.items || []);
        setAwesomeLive(Boolean(res.awesomeLive));
        setSourceCounts(res.sourceCounts || { cli: 0, builtin: 0, deferred: 0, installed: 0 });
        setTotalItems(res.totalItems || 0);
      } catch (err) {
        setError((err as Error)?.message || "Could not load Tools catalog.");
      } finally {
        setLoading(false);
      }
    },
    [debouncedQuery, filter],
  );

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const handler = () => void loadCatalog();
    window.addEventListener("freecode:tools-updated", handler);
    return () => window.removeEventListener("freecode:tools-updated", handler);
  }, [loadCatalog]);

  const handleInstall = async () => {
    if (!reviewItem || !reviewItem.pkgName) return;
    setInstalling(true);
    try {
      const res = await opencodeClient.installAllowlistedTool(reviewItem.pkgName);
      if (!res.ok) {
        onToast(res.error || "Could not install package", "danger");
        return;
      }
      onToast(`Installed ${res.pkg || reviewItem.pkgName} via Termux pkg`, "success");
      setReviewItem(null);
      await onRefreshHub();
      await loadCatalog();
    } catch (err) {
      onToast((err as Error)?.message || "Tool install failed", "danger");
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="space-y-3.5" data-testid="tools-library-view">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
          <Wrench className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
          Discover Tools ({totalItems})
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
          placeholder="Search ripgrep, fd, bat, eza, jq, built-in AI tools..."
          aria-label="Search Tools Library"
          className="fc-focus-ring w-full min-h-[42px] pl-9 pr-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
        />
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 fc-scroll-x">
        {TOOL_FILTER_CHIPS.map((chip) => {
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
          { label: "Modern CLI", live: awesomeLive, count: sourceCounts.cli },
          { label: "Built-in AI", live: true, count: sourceCounts.builtin },
          { label: "Deferred MCP", live: sourceCounts.deferred > 0, count: sourceCounts.deferred },
          { label: "Installed", live: true, count: sourceCounts.installed },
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
          Scanning Termux binaries, modern-unix &amp; AI tool registries...
        </div>
      ) : items.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
          No tools matched your search. Try another keyword or clear filters.
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2.5"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[14px] font-semibold fc-mono text-[var(--fc-text-primary)] break-words">
                    {item.name}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--fc-bg-secondary)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]">
                    {kindBadgeLabel(item.kind)}
                  </span>
                  {item.replaces && (
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--fc-bg-tool)] fc-mono text-[var(--fc-text-muted)]">
                      {item.replaces} → {item.binary || item.name}
                    </span>
                  )}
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
                  {item.installed && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--fc-accent)]/15 text-[var(--fc-accent)] border border-[var(--fc-accent)]/35">
                      <CheckCircle2 className="w-3 h-3" />
                      Installed
                    </span>
                  )}
                </div>

                <p className="text-[12.5px] text-[var(--fc-text-secondary)] leading-relaxed">
                  {item.description}
                </p>

                <div className="text-[11px] text-[var(--fc-text-muted)] fc-mono">
                  {item.source}
                  {item.sources.length > 0 ? ` · ${item.sources.join(", ")}` : ""}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {!item.installed && item.installable && item.pkgName && (
                  <button
                    type="button"
                    onClick={() => setReviewItem(item)}
                    className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Review &amp; Install
                  </button>
                )}

                {!item.installed && onInstallByAi && (
                  <button
                    type="button"
                    onClick={() =>
                      onInstallByAi({
                        kind: "tool",
                        id: item.id,
                        name: item.name,
                        url: item.url,
                        source: item.source,
                        packageName: item.pkgName,
                        binary: item.binary,
                      })
                    }
                    className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/45 text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)] text-[11.5px] font-semibold whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    INSTALL BY AI
                  </button>
                )}

                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-secondary)]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Source
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(reviewItem)}
        onClose={() => {
          if (!installing) setReviewItem(null);
        }}
        title={reviewItem ? `Install Tool: ${reviewItem.pkgName || reviewItem.name}` : "Install Tool"}
      >
        {reviewItem && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] px-3 py-2.5 text-[12px] text-[var(--fc-caution)]">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                This runs allowlisted <code className="fc-mono">pkg install -y {reviewItem.pkgName}</code> directly with no shell interpolation.
              </span>
            </div>
            <div className="text-[12.5px] text-[var(--fc-text-secondary)]">
              {reviewItem.description}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--fc-border-subtle)]">
              <button
                type="button"
                disabled={installing}
                onClick={() => setReviewItem(null)}
                className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleInstall()}
                className="fc-tap-target fc-focus-ring px-3.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-60"
              >
                {installing ? "Installing..." : "Confirm Install"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
