import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  Plug,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { McpServerInfo } from "../types/opencode";
import { Modal } from "./ui/Modal";

interface MarketplaceItem {
  id: string;
  name: string;
  description: string;
  kind: "mcp" | "skill" | "plugin";
  source: string;
  url: string;
  compatibility: "native" | "reusable-only" | "directory-only";
  compatNote?: string;
  installCommand?: string;
  mcpConfig?: Record<string, unknown>;
  verified?: boolean;
  envHints?: string[];
}

interface DirectoryItem {
  id: string;
  name: string;
  kind: "mcp" | "skill" | "plugin";
  url: string;
  notes: string;
  compatibility: "native" | "reusable-only" | "directory-only";
}

interface MarketplaceViewProps {
  mcpServers: McpServerInfo[];
  onRefreshHub: () => Promise<void> | void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

const FILTER_TABS: Array<{ id: "all" | "mcp" | "skill" | "plugin"; label: string }> = [
  { id: "all", label: "All" },
  { id: "mcp", label: "Connectors (MCP)" },
  { id: "skill", label: "Skills" },
  { id: "plugin", label: "Plugins" },
];

function compatBadge(c: "native" | "reusable-only" | "directory-only") {
  if (c === "native") {
    return {
      text: "FREE-CODE Native",
      cls: "bg-[#39845B]/12 text-[#39845B] border-[#39845B]/35",
    };
  }
  if (c === "directory-only") {
    return {
      text: "Directory Only",
      cls: "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35",
    };
  }
  return {
    text: "Reusable Skill/MCP Only",
    cls: "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]",
  };
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  mcpServers,
  onRefreshHub,
  onToast,
}) => {
  const [kind, setKind] = useState<"all" | "mcp" | "skill" | "plugin">("all");
  const [query, setQuery] = useState("");
  const [nativeOnly, setNativeOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [directories, setDirectories] = useState<DirectoryItem[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);
  const [totalRegistry, setTotalRegistry] = useState<number | undefined>();
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);

  // Mandatory security review modal state
  const [reviewItem, setReviewItem] = useState<MarketplaceItem | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewWarning, setReviewWarning] = useState("");
  const [reviewEnvHints, setReviewEnvHints] = useState<string[]>([]);
  const [reviewReadme, setReviewReadme] = useState<string | undefined>();
  const [installing, setInstalling] = useState(false);

  const loadCatalog = useCallback(async (targetKind: string, search: string, cursor?: string) => {
    if (cursor) setLoadingMore(true);
    else setLoading(true);
    try {
      const data = await opencodeClient.getMarketplaceCatalog({
        kind: targetKind,
        q: search,
        limit: 30,
        cursor,
      });
      const safeItems = Array.isArray(data?.items) ? data.items : [];
      const safeDirs = Array.isArray(data?.directories) ? data.directories : [];
      if (cursor) {
        setItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...safeItems.filter((it) => it && !seen.has(it.id))];
        });
      } else {
        setItems(safeItems);
      }
      setDirectories(safeDirs);
      setLiveConnected(Boolean(data?.liveRegistryConnected || data?.githubLiveConnected));
      setTotalRegistry(data?.totalMcpRegistry ?? data?.totalItems);
      setNextCursor(data?.nextCursor);
    } catch (err) {
      onToast(`Marketplace unavailable: ${(err as Error).message}`, "caution");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadCatalog(kind, query);
    }, query ? 260 : 0);
    return () => window.clearTimeout(t);
  }, [kind, query, loadCatalog]);

  const safeMcpServers = useMemo(
    () => (Array.isArray(mcpServers) ? mcpServers.filter((m) => m && typeof m === "object") : []),
    [mcpServers],
  );
  const readMcpStatus = (srv: McpServerInfo): { status: string; error?: string } => {
    const raw = (srv as { status?: unknown }).status;
    if (typeof raw === "string") return { status: raw };
    if (raw && typeof raw === "object") {
      const obj = raw as { status?: unknown; error?: unknown };
      return {
        status: typeof obj.status === "string" ? obj.status : "unknown",
        error: typeof obj.error === "string" ? obj.error : undefined,
      };
    }
    return { status: "unknown" };
  };
  const needsAttention = useMemo(
    () =>
      safeMcpServers.filter((m) => {
        const st = readMcpStatus(m).status;
        return st === "needs_auth" || st === "failed";
      }),
    [safeMcpServers],
  );
  const activeMcps = useMemo(
    () => safeMcpServers.filter((m) => readMcpStatus(m).status === "connected"),
    [safeMcpServers],
  );

  const filteredItems = useMemo(() => {
    return items.filter((it) => (nativeOnly ? it.compatibility === "native" : true));
  }, [items, nativeOnly]);

  const filteredDirs = useMemo(() => {
    return directories.filter((d) => (nativeOnly ? d.compatibility === "native" : true));
  }, [directories, nativeOnly]);

  const openSecurityReview = async (item: MarketplaceItem) => {
    setReviewItem(item);
    setReviewLoading(true);
    setReviewWarning(
      "Third-party tools can execute commands or access network resources. Review source, script, and required API keys before installing.",
    );
    setReviewEnvHints(item.envHints || []);
    setReviewReadme(undefined);
    try {
      const info = await opencodeClient.inspectMarketplaceItem(item.url);
      if (info.warning) setReviewWarning(info.warning);
      setReviewEnvHints(Array.from(new Set([...(item.envHints || []), ...(info.envHints || [])])));
      setReviewReadme(info.readmePreview);
    } catch {
      // Keep default warning even if remote README preview is unreachable
    } finally {
      setReviewLoading(false);
    }
  };

  const confirmInstall = async () => {
    if (!reviewItem) return;
    setInstalling(true);
    try {
      const res = await opencodeClient.installMarketplaceItem({
        id: reviewItem.id,
        kind: reviewItem.kind,
        url: reviewItem.url,
        installCommand: reviewItem.installCommand,
        mcpConfig: reviewItem.mcpConfig,
      });
      onToast(
        res.note || `Installed ${reviewItem.name}`,
        "success",
      );
      setReviewItem(null);
      await onRefreshHub();
    } catch (err) {
      onToast(`Install failed: ${(err as Error).message}`, "danger");
    } finally {
      setInstalling(false);
    }
  };

  const handleRemoveMcp = async (name: string) => {
    try {
      await opencodeClient.uninstallMarketplaceItem(name);
      onToast(`Removed MCP server ${name}`, "caution");
      await onRefreshHub();
    } catch (err) {
      onToast(`Remove failed: ${(err as Error).message}`, "danger");
    }
  };

  const kindIcon = (k: "mcp" | "skill" | "plugin") =>
    k === "mcp" ? Server : k === "skill" ? BookOpen : Plug;

  return (
    <div className="space-y-4">
      {/* Search + Registry status */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search live MCP registry, skills, plugins..."
              aria-label="Search marketplace"
              className="fc-focus-ring w-full min-h-[42px] pl-9 pr-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
          </div>
          <button
            type="button"
            aria-label="Refresh marketplace"
            onClick={() => void loadCatalog(kind, query)}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] px-3 text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto fc-scroll-x py-0.5">
          {FILTER_TABS.map((ft) => (
            <button
              key={ft.id}
              type="button"
              onClick={() => setKind(ft.id)}
              className={`fc-focus-ring shrink-0 px-3 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-medium border transition-colors ${
                kind === ft.id
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/40"
                  : "bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
              }`}
            >
              {ft.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={nativeOnly}
            onClick={() => setNativeOnly((v) => !v)}
            className={`fc-focus-ring shrink-0 px-3 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-medium border transition-colors ${
              nativeOnly
                ? "bg-[#39845B]/15 text-[#39845B] border-[#39845B]/40"
                : "bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
            }`}
          >
            Native Only
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[var(--fc-text-muted)] px-0.5">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${liveConnected ? "bg-[#39845B]" : "bg-[var(--fc-caution)]"}`}
            />
            {liveConnected
              ? `Official MCP Registry live${totalRegistry ? ` (${totalRegistry} servers indexed)` : ""}`
              : "Showing curated local index (offline or registry rate-limited)"}
          </span>
        </div>
      </div>

      {/* Needs attention */}
      {needsAttention.length > 0 && (kind === "all" || kind === "mcp") && (
        <section className="space-y-2">
          <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--fc-caution)] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            Needs attention ({needsAttention.length})
          </h3>
          <div className="space-y-2">
            {needsAttention.map((srv) => (
              <div
                key={srv.name}
                className="flex items-center justify-between gap-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/35"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                    {srv.name}
                  </div>
                  <div className="text-[11.5px] text-[var(--fc-text-secondary)] break-words">
                    {(() => {
                      const st = readMcpStatus(srv);
                      return st.error || st.status;
                    })()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemoveMcp(srv.name)}
                  className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11.5px] font-medium text-[var(--fc-danger)]"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active */}
      {activeMcps.length > 0 && (kind === "all" || kind === "mcp") && (
        <section className="space-y-2">
          <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[#39845B] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Active ({activeMcps.length})
          </h3>
          <div className="space-y-2">
            {activeMcps.map((srv) => (
              <div
                key={srv.name}
                className="flex items-center justify-between gap-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                    {srv.name}
                  </div>
                  <div className="text-[11px] text-[#39845B]">Connected &amp; active</div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${srv.name}`}
                  onClick={() => void handleRemoveMcp(srv.name)}
                  className="fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Discover */}
      <section className="space-y-2">
        <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--fc-text-secondary)] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
          Discover ({filteredItems.length})
        </h3>
        {filteredItems.length === 0 ? (
          <div className="py-6 text-center text-[13px] text-[var(--fc-text-muted)]">
            {loading ? "Loading registries..." : "No matching packages found."}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredItems.map((item) => {
              const Icon = kindIcon(item.kind);
              const badge = compatBadge(item.compatibility);
              const installable = Boolean(item.mcpConfig || item.installCommand || item.kind === "plugin");
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] space-y-2"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/25 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[var(--fc-accent)]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                          {item.name}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[10px] font-semibold border ${badge.cls}`}>
                          {badge.text}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--fc-text-secondary)] mt-0.5 line-clamp-2">
                        {item.description}
                      </p>
                      {item.compatNote && (
                        <p className="text-[11px] text-[var(--fc-caution)] mt-1">{item.compatNote}</p>
                      )}
                      <div className="text-[10.5px] fc-mono text-[var(--fc-text-muted)] mt-1 truncate">
                        {item.source}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[11.5px] font-medium text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Source
                    </a>
                    {installable && item.compatibility === "native" && (
                      <button
                        type="button"
                        onClick={() => void openSecurityReview(item)}
                        className="fc-focus-ring inline-flex items-center gap-1 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-inverse)] text-[11.5px] font-semibold hover:bg-[var(--fc-accent-hover)]"
                      >
                        <Download className="w-3 h-3" />
                        Review &amp; Install
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {nextCursor && !loading && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadCatalog(kind, query, nextCursor)}
              className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-60"
            >
              {loadingMore ? "Loading more..." : "Load more"}
            </button>
          </div>
        )}
      </section>

      {/* Curated Official & Community Directories */}
      <section className="space-y-2 pt-1">
        <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--fc-text-secondary)]">
          Ecosystem Directories ({filteredDirs.length})
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {filteredDirs.map((dir) => {
            const badge = compatBadge(dir.compatibility);
            return (
              <a
                key={dir.id}
                href={dir.url}
                target="_blank"
                rel="noopener noreferrer"
                className="fc-focus-ring p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] hover:border-[var(--fc-accent)]/40 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                    {dir.name}
                  </span>
                  <ExternalLink className="w-3 h-3 text-[var(--fc-text-muted)] shrink-0" />
                </div>
                <div className="text-[11px] text-[var(--fc-text-secondary)]">{dir.notes}</div>
                <span className={`inline-flex px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border ${badge.cls}`}>
                  {badge.text}
                </span>
              </a>
            );
          })}
        </div>
      </section>

      {/* Mandatory Security Review Modal before third-party install */}
      <Modal
        open={Boolean(reviewItem)}
        onClose={() => setReviewItem(null)}
        title="Security Review Before Install"
        subtitle={reviewItem?.name}
      >
        {reviewItem && (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[12px] text-[var(--fc-text-primary)]">
              <ShieldAlert className="w-4 h-4 text-[var(--fc-caution)] shrink-0 mt-0.5" />
              <span>{reviewWarning}</span>
            </div>

            <div className="space-y-1 text-[12px]">
              <div className="font-semibold text-[var(--fc-text-secondary)]">Source URL</div>
              <div className="fc-selectable fc-mono text-[11px] break-all p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)]">
                {reviewItem.url}
              </div>
            </div>

            {reviewItem.installCommand && (
              <div className="space-y-1 text-[12px]">
                <div className="font-semibold text-[var(--fc-text-secondary)]">Command</div>
                <div className="fc-selectable fc-mono text-[11px] break-all p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)]">
                  {reviewItem.installCommand}
                </div>
              </div>
            )}

            {reviewEnvHints.length > 0 && (
              <div className="space-y-1 text-[12px]">
                <div className="font-semibold text-[var(--fc-text-secondary)]">Detected Env / API Keys</div>
                <div className="flex flex-wrap gap-1.5">
                  {reviewEnvHints.map((env) => (
                    <span
                      key={env}
                      className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] fc-mono text-[var(--fc-text-primary)]"
                    >
                      {env}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {reviewLoading ? (
              <div className="text-[12px] text-[var(--fc-text-muted)]">Inspecting upstream README...</div>
            ) : reviewReadme ? (
              <div className="space-y-1 text-[12px]">
                <div className="font-semibold text-[var(--fc-text-secondary)]">Upstream README Preview</div>
                <pre className="fc-selectable fc-mono text-[10.5px] max-h-40 overflow-auto whitespace-pre-wrap break-words p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-secondary)]">
                  {reviewReadme}
                </pre>
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewItem(null)}
                className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[13px] font-medium text-[var(--fc-text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={installing}
                onClick={() => void confirmInstall()}
                className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-inverse)] text-[13px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-60"
              >
                {installing ? "Installing..." : "Install & Trust"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
