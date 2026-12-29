import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { PluginInfo } from "../types/opencode";
import type { InstallByAiEntry } from "../utils/installByAiPrompt";
import { Modal } from "./ui/Modal";

interface PluginCatalogItem {
  id: string;
  name: string;
  description: string;
  source: string;
  sources: string[];
  url: string;
  packageName?: string;
  version?: string;
  compatibility: "native" | "reusable-only";
  compatNote?: string;
  category?: string;
  stars?: number;
  verified?: boolean;
  envHints?: string[];
  updatedAt?: string;
  installSpec?: string;
}

interface PluginDirectoryItem {
  id: string;
  name: string;
  url: string;
  notes: string;
  compatibility: "native" | "reusable-only";
  official?: boolean;
}

interface PluginInspectData {
  url: string;
  packageName?: string;
  version?: string;
  compatibility: "native" | "reusable-only";
  compatNote?: string;
  packageJson?: {
    name?: string;
    version?: string;
    description?: string;
    main?: string;
    exports?: unknown;
    peerDependencies?: Record<string, string>;
    dependencies?: Record<string, string>;
    keywords?: string[];
    license?: string;
  };
  readmePreview: string;
  envHints: string[];
  installSpec?: string;
  warning: string;
}

type PluginFilterMode = "all" | "native" | "official" | "reusable" | "installed";

const PLUGIN_FILTER_CHIPS: Array<{ id: PluginFilterMode; label: string }> = [
  { id: "all", label: "All Plugins" },
  { id: "native", label: "Native" },
  { id: "official", label: "Official" },
  { id: "reusable", label: "Reusable Only" },
  { id: "installed", label: "Installed" },
];

export type PluginsLibraryMode = "full" | "installed-only" | "discover-only";

interface PluginsLibraryViewProps {
  mode?: PluginsLibraryMode;
  plugins: PluginInfo[];
  onCheckPluginUpdates: () => Promise<void>;
  onUpdatePlugins: (targets: string[]) => Promise<void>;
  onAddPluginPackage: (pkg: string) => Promise<void>;
  onRefreshHub: () => Promise<void> | void;
  onBrowseLibrary?: () => void;
  onInstallByAi?: (entry: InstallByAiEntry) => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

function normalizePkgBase(spec?: string): string {
  const s = String(spec || "").trim();
  if (!s) return "";
  if (s.startsWith("@")) {
    const slashIdx = s.indexOf("/");
    if (slashIdx < 0) return s.toLowerCase();
    const versionAt = s.indexOf("@", slashIdx + 1);
    return (versionAt > 0 ? s.slice(0, versionAt) : s).toLowerCase();
  }
  const versionAt = s.indexOf("@");
  return (versionAt > 0 ? s.slice(0, versionAt) : s).toLowerCase();
}

function formatStars(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
  return String(count);
}

export const PluginsLibraryView: React.FC<PluginsLibraryViewProps> = ({
  mode = "full",
  plugins,
  onCheckPluginUpdates,
  onUpdatePlugins,
  onAddPluginPackage,
  onRefreshHub,
  onBrowseLibrary,
  onInstallByAi,
  onToast,
}) => {
  const showInstalled = mode !== "discover-only";
  const showDiscover = mode !== "installed-only";
  const [pluginSpec, setPluginSpec] = useState("");
  const [busy, setBusy] = useState(false);
  const [restartNeeded, setRestartNeeded] = useState(false);
  const [confirmRemoveSpec, setConfirmRemoveSpec] = useState<string | null>(null);
  const [removingSpec, setRemovingSpec] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filter, setFilter] = useState<PluginFilterMode>("all");
  const [items, setItems] = useState<PluginCatalogItem[]>([]);
  const [directories, setDirectories] = useState<PluginDirectoryItem[]>([]);
  const [installedSpecs, setInstalledSpecs] = useState<string[]>([]);
  const [sourceCounts, setSourceCounts] = useState({
    awesome: 0,
    github: 0,
    npm: 0,
    reusable: 0,
  });
  const [sourceLive, setSourceLive] = useState({
    awesome: false,
    github: false,
    npm: false,
    reusable: true,
  });
  const [totalItems, setTotalItems] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reviewItem, setReviewItem] = useState<PluginCatalogItem | null>(null);
  const [inspectData, setInspectData] = useState<PluginInspectData | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [installing, setInstalling] = useState(false);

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
        const res = await opencodeClient.getPluginsCatalog({
          q: debouncedQuery || undefined,
          filter,
          limit: 24,
          cursor: opts.cursor,
          refresh: opts.refresh,
        });
        setItems((prev) => (opts.append ? [...prev, ...res.items] : res.items));
        setDirectories(res.directories || []);
        setInstalledSpecs(res.installedSpecs || []);
        setSourceCounts(res.sourceCounts || { awesome: 0, github: 0, npm: 0, reusable: 0 });
        setSourceLive({
          awesome: Boolean(res.awesomeLive),
          github: Boolean(res.githubLive),
          npm: Boolean(res.npmLive),
          reusable: Boolean(res.reusableLive),
        });
        setTotalItems(res.totalItems || 0);
        setNextCursor(res.nextCursor);
      } catch (err) {
        setError((err as Error)?.message || "Could not load Plugins catalog.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [debouncedQuery, filter],
  );

  useEffect(() => {
    if (!showDiscover) return;
    void loadCatalog();
  }, [loadCatalog, showDiscover]);

  // Dynamic zero-reload sync on freecode.plugins.updated SSE (App.tsx already refreshes capabilities)
  useEffect(() => {
    if (!showDiscover) return;
    const handler = () => {
      void loadCatalog();
    };
    window.addEventListener("freecode:plugins-updated", handler);
    return () => window.removeEventListener("freecode:plugins-updated", handler);
  }, [loadCatalog, showDiscover]);

  const outdatedPlugins = useMemo(
    () => plugins.filter((p) => p.source.type === "package" && p.source.outdated),
    [plugins],
  );

  const installedBaseSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of installedSpecs) set.add(normalizePkgBase(s));
    for (const p of plugins) {
      if (p.source.type === "package") set.add(normalizePkgBase(p.source.target));
    }
    return set;
  }, [installedSpecs, plugins]);

  const isEntryInstalled = useCallback(
    (item: PluginCatalogItem): boolean => {
      if (item.packageName && installedBaseSet.has(normalizePkgBase(item.packageName))) return true;
      if (item.installSpec && installedBaseSet.has(normalizePkgBase(item.installSpec))) return true;
      return false;
    },
    [installedBaseSet],
  );

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const spec = pluginSpec.trim();
    if (!spec) return;
    setBusy(true);
    try {
      await onAddPluginPackage(spec);
      setPluginSpec("");
      setRestartNeeded(true);
      await loadCatalog();
    } catch (err) {
      onToast((err as Error)?.message || "Failed to add plugin", "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleOpenReview = async (item: PluginCatalogItem) => {
    setReviewItem(item);
    setInspectData(null);
    setInspectLoading(true);
    try {
      const info = await opencodeClient.inspectPluginItem(item.url, item.packageName);
      setInspectData(info);
    } catch {
      setInspectData({
        url: item.url,
        packageName: item.packageName,
        version: item.version,
        compatibility: item.compatibility,
        compatNote: item.compatNote,
        readmePreview: "",
        envHints: item.envHints || [],
        installSpec: item.installSpec,
        warning:
          item.compatibility === "reusable-only"
            ? "Reusable-Only Index: Do not install as a native OpenCode plugin wrapper."
            : "Third-party plugins execute code inside the FREE-CODE runtime process. Review carefully before installing.",
      });
    } finally {
      setInspectLoading(false);
    }
  };

  const handleConfirmInstall = async () => {
    if (!reviewItem) return;
    const spec = inspectData?.installSpec || inspectData?.packageName || reviewItem.installSpec || reviewItem.packageName;
    if (!spec || inspectData?.compatibility === "reusable-only" || reviewItem.compatibility === "reusable-only") {
      onToast("No native installable npm package spec found for this entry.", "caution");
      return;
    }
    setInstalling(true);
    try {
      const res = await opencodeClient.installPluginItem({ installSpec: spec });
      if (!res.ok) {
        onToast(res.error || "Plugin install failed", "danger");
        return;
      }
      if (res.restartRequired) setRestartNeeded(true);
      onToast(
        res.alreadyInstalled
          ? `${spec} is already registered.`
          : `Added plugin "${res.package || spec}". Restart engine to apply.`,
        "success",
      );
      setReviewItem(null);
      setInspectData(null);
      await onRefreshHub();
      if (showDiscover) {
        await loadCatalog();
      }
    } catch (err) {
      onToast((err as Error)?.message || "Plugin install failed", "danger");
    } finally {
      setInstalling(false);
    }
  };

  const handleRemovePlugin = async (spec: string) => {
    const clean = spec.trim();
    if (!clean) return;
    setRemovingSpec(clean);
    try {
      const res = await opencodeClient.uninstallPluginItem(clean);
      if (!res.ok) {
        onToast(res.error || "Could not remove plugin", "danger");
        return;
      }
      if (res.restartRequired) setRestartNeeded(true);
      setConfirmRemoveSpec(null);
      onToast(`Removed plugin "${res.removed || clean}". Restart engine to apply.`, "info");
      await onRefreshHub();
      if (showDiscover) {
        await loadCatalog();
      }
    } catch (err) {
      onToast((err as Error)?.message || "Could not remove plugin", "danger");
    } finally {
      setRemovingSpec(null);
    }
  };

  const installableSpec =
    inspectData?.installSpec || inspectData?.packageName || reviewItem?.installSpec || reviewItem?.packageName;
  const isReusableReview =
    reviewItem?.compatibility === "reusable-only" || inspectData?.compatibility === "reusable-only";

  return (
    <div className="space-y-5">
      {/* Manual Add + Restart Notice */}
      {(showInstalled || restartNeeded) && (
        <section className="space-y-3">
          {showInstalled && (
            <form noValidate onSubmit={handleManualAdd} className="flex gap-2">
              <input
                type="text"
                value={pluginSpec}
                onChange={(e) => setPluginSpec(e.target.value)}
                placeholder="npm package or plugin path..."
                className="fc-focus-ring flex-1 min-h-[44px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
              />
              <button
                type="submit"
                disabled={busy || !pluginSpec.trim()}
                className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                Install
              </button>
            </form>
          )}

          {restartNeeded && (
            <div className="flex items-center gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] px-3 py-2 text-[12px] text-[var(--fc-caution)]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Restart engine to apply plugin changes.</span>
            </div>
          )}
        </section>
      )}

      {/* 1. Installed Plugins Section */}
      {showInstalled && (
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
            Installed Plugins ({plugins.length})
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onCheckPluginUpdates();
                } finally {
                  setBusy(false);
                }
              }}
              className="fc-focus-ring px-2.5 py-1 rounded bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
            >
              Check updates
            </button>
            {outdatedPlugins.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const targets = outdatedPlugins
                    .map((p) => (p.source.type === "package" ? p.source.target : ""))
                    .filter(Boolean);
                  setBusy(true);
                  try {
                    await onUpdatePlugins(targets);
                    setRestartNeeded(true);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Update ({outdatedPlugins.length})
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          {plugins.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] border border-dashed border-[var(--fc-border)] px-4 py-5 text-center text-[12.5px] text-[var(--fc-text-muted)] space-y-2.5">
              <div>
                {showDiscover
                  ? "No plugins reported yet. Browse Discover Plugins below or add an npm package above."
                  : "No plugins reported yet. Open Library → Plugins or add an npm package above."}
              </div>
              {!showDiscover && onBrowseLibrary && (
                <button
                  type="button"
                  onClick={onBrowseLibrary}
                  className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Browse Plugins Library
                </button>
              )}
            </div>
          ) : (
            plugins.map((pl, idx) => {
              const title =
                pl.id ||
                (pl.source.type === "package"
                  ? pl.source.target
                  : pl.source.type === "local"
                    ? pl.source.path
                    : pl.source.type);
              const pkgTarget = pl.source.type === "package" ? pl.source.target : "";
              const confirming = Boolean(pkgTarget && confirmRemoveSpec === pkgTarget);
              return (
                <div
                  key={`${title}-${idx}`}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Cpu className="w-3.5 h-3.5 text-[var(--fc-text-secondary)] shrink-0" />
                      <span className="fc-mono text-[13px] font-medium text-[var(--fc-text-primary)] truncate">
                        {title}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--fc-text-muted)] mt-0.5 truncate">
                      {pl.source.type}
                      {pl.source.type === "package" && pl.source.version
                        ? ` · v${pl.source.version}`
                        : ""}
                      {pl.source.type === "package" && pl.source.outdated
                        ? " · update available"
                        : ""}
                    </div>
                    {pl.state.status === "failed" && (
                      <div className="text-[11px] text-[var(--fc-danger)] truncate mt-0.5">
                        {pl.state.error}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] font-medium ${
                        pl.state.status === "active"
                          ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                          : "bg-[var(--fc-danger-soft)] text-[var(--fc-danger)]"
                      }`}
                    >
                      {pl.state.status}
                    </span>
                    {pkgTarget &&
                      (confirming ? (
                        <button
                          type="button"
                          disabled={removingSpec === pkgTarget}
                          onClick={() => void handleRemovePlugin(pkgTarget)}
                          className="fc-tap-target fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger)] text-white text-[11.5px] font-semibold"
                        >
                          {removingSpec === pkgTarget ? "..." : "Confirm"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Remove plugin ${pkgTarget}`}
                          onClick={() => setConfirmRemoveSpec(pkgTarget)}
                          className="fc-tap-target fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
      )}

      {/* 2. Discover Plugins Section */}
      {showDiscover && (
      <section className={`space-y-3 ${showInstalled ? "border-t border-[var(--fc-border-subtle)] pt-4" : ""}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
            Discover Plugins ({totalItems})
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

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search OpenCode plugins, auth, memory, hooks..."
            className="fc-focus-ring w-full min-h-[42px] pl-9 pr-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
          />
        </div>

        {/* Plugin-Only Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 fc-scroll-x">
          {PLUGIN_FILTER_CHIPS.map((chip) => {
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

        {/* 4-Source Live Status Strip */}
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border-subtle)] bg-[var(--fc-bg-secondary)] px-3 py-2 text-[11px] text-[var(--fc-text-secondary)]">
          {[
            { label: "awesome-opencode", live: sourceLive.awesome, count: sourceCounts.awesome },
            { label: "GitHub", live: sourceLive.github, count: sourceCounts.github },
            { label: "npm", live: sourceLive.npm, count: sourceCounts.npm },
            { label: "Reusable Indexes", live: sourceLive.reusable, count: sourceCounts.reusable },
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
            Searching awesome-opencode, GitHub, npm &amp; reusable indexes...
          </div>
        ) : items.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
            No plugins matched your search. Try another keyword or clear filters.
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => {
              const installed = isEntryInstalled(item);
              const isReusable = item.compatibility === "reusable-only";
              const spec = item.installSpec || item.packageName || "";
              const confirming = Boolean(spec && confirmRemoveSpec === `disc-${spec}`);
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
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                          isReusable
                            ? "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35"
                            : "bg-[var(--fc-accent)]/12 text-[var(--fc-accent)] border-[var(--fc-accent)]/30"
                        }`}
                      >
                        {isReusable ? "Reusable Only" : "Native"}
                      </span>
                      {item.verified && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--fc-accent)]/12 text-[var(--fc-accent)] border border-[var(--fc-accent)]/30">
                          <CheckCircle2 className="w-3 h-3" />
                          Official
                        </span>
                      )}
                      {item.version && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-secondary)] border border-[var(--fc-border)] fc-mono text-[10.5px] text-[var(--fc-text-secondary)]">
                          v{item.version}
                        </span>
                      )}
                      {item.category && (
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--fc-bg-tool)] text-[var(--fc-text-muted)]">
                          {item.category}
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

                    {item.compatNote && isReusable && (
                      <p className="text-[11.5px] text-[var(--fc-caution)]">
                        {item.compatNote}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--fc-text-muted)] fc-mono">
                      <span>{item.packageName || item.source}</span>
                      {item.sources.length > 0 && <span>· {item.sources.join(", ")}</span>}
                    </div>
                  </div>

                  {/* Action Row */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {installed ? (
                      confirming ? (
                        <button
                          type="button"
                          disabled={removingSpec === spec}
                          onClick={() => void handleRemovePlugin(spec)}
                          className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger)] text-white text-[12px] font-semibold"
                        >
                          {removingSpec === spec ? "Removing..." : "Confirm Remove"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveSpec(`disc-${spec}`)}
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
                          className={`fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] font-semibold ${
                            isReusable || !spec
                              ? "border border-[var(--fc-border)] bg-[var(--fc-bg-secondary)] text-[var(--fc-text-primary)]"
                              : "bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                          }`}
                        >
                          <Download className="w-3.5 h-3.5" />
                          {isReusable || !spec ? "Inspect" : "Review & Install"}
                        </button>
                        {onInstallByAi && (
                          <button
                            type="button"
                            onClick={() =>
                              onInstallByAi({
                                kind: "plugin",
                                id: item.id,
                                name: item.name,
                                url: item.url,
                                source: item.source,
                                packageName: item.packageName,
                                installSpec: item.installSpec,
                                envHints: item.envHints,
                                compatibility: item.compatibility,
                                compatNote: item.compatNote,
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
                {loadingMore ? "Loading more..." : "Load more plugins"}
              </button>
            )}
          </div>
        )}
      </section>
      )}

      {/* 3. Plugins-Only Directories */}
      {showDiscover && directories.length > 0 && (
        <section className="space-y-2 border-t border-[var(--fc-border-subtle)] pt-4">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
            <BookOpen className="w-3.5 h-3.5" />
            Plugins Directories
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
                  <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[var(--fc-text-primary)]">
                    <span className="truncate">{dir.name}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                        dir.compatibility === "reusable-only"
                          ? "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)]"
                          : "bg-[var(--fc-accent)]/12 text-[var(--fc-accent)]"
                      }`}
                    >
                      {dir.compatibility === "reusable-only" ? "Reusable Only" : "Native"}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[var(--fc-text-muted)] truncate">
                    {dir.notes}
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Mandatory Security Review Modal */}
      <Modal
        open={Boolean(reviewItem)}
        onClose={() => {
          if (!installing) {
            setReviewItem(null);
            setInspectData(null);
          }
        }}
        title={reviewItem ? `Review Plugin: ${reviewItem.name}` : "Review Plugin"}
      >
        {reviewItem && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] px-3 py-2.5 text-[12px] text-[var(--fc-caution)]">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {inspectData?.warning ||
                  "Third-party plugins execute code inside the FREE-CODE runtime process. Review carefully before installing."}
              </span>
            </div>

            {inspectLoading ? (
              <div className="py-6 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Inspecting upstream package.json &amp; README...
              </div>
            ) : (
              inspectData && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold border ${
                        isReusableReview
                          ? "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35"
                          : "bg-[var(--fc-accent)]/15 text-[var(--fc-accent)] border-[var(--fc-accent)]/35"
                      }`}
                    >
                      {isReusableReview ? "Reusable Only (Not Direct Install)" : "Native OpenCode Plugin"}
                    </span>
                    {inspectData.packageJson?.license && (
                      <span className="px-2 py-0.5 rounded-full border border-[var(--fc-border)] text-[var(--fc-text-muted)]">
                        {inspectData.packageJson.license}
                      </span>
                    )}
                    {inspectData.version && (
                      <span className="px-2 py-0.5 rounded-full border border-[var(--fc-border)] bg-[var(--fc-bg-secondary)] fc-mono text-[var(--fc-text-secondary)]">
                        v{inspectData.version}
                      </span>
                    )}
                  </div>

                  {/* Parsed package.json Metadata */}
                  {inspectData.packageJson && (
                    <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-secondary)] p-3 space-y-1.5 text-[12px]">
                      {inspectData.packageJson.name && (
                        <div>
                          <span className="text-[var(--fc-text-muted)]">package: </span>
                          <span className="fc-mono font-semibold text-[var(--fc-text-primary)]">
                            {inspectData.packageJson.name}
                          </span>
                        </div>
                      )}
                      {inspectData.packageJson.description && (
                        <div className="text-[var(--fc-text-secondary)]">
                          {inspectData.packageJson.description}
                        </div>
                      )}
                      {inspectData.packageJson.peerDependencies &&
                        Object.keys(inspectData.packageJson.peerDependencies).length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[var(--fc-text-muted)]">peerDependencies:</span>
                            {Object.entries(inspectData.packageJson.peerDependencies).map(
                              ([k, v]) => (
                                <span
                                  key={k}
                                  className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-tool)] fc-mono text-[11px] text-[var(--fc-text-primary)]"
                                >
                                  {k}@{v}
                                </span>
                              ),
                            )}
                          </div>
                        )}
                    </div>
                  )}

                  {inspectData.envHints.length > 0 && (
                    <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] p-2.5 flex flex-wrap items-center gap-1 text-[11.5px]">
                      <span className="text-[var(--fc-text-secondary)] font-medium">Env vars:</span>
                      {inspectData.envHints.map((e) => (
                        <span
                          key={e}
                          className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] fc-mono text-[var(--fc-caution)]"
                        >
                          {e}
                        </span>
                      ))}
                    </div>
                  )}

                  {inspectData.readmePreview && (
                    <pre className="fc-selectable fc-mono text-[11.5px] max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] p-3 text-[var(--fc-text-secondary)]">
                      {inspectData.readmePreview}
                    </pre>
                  )}
                </div>
              )
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={installing}
                onClick={() => {
                  setReviewItem(null);
                  setInspectData(null);
                }}
                className="fc-tap-target fc-focus-ring px-3.5 py-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[13px] font-medium text-[var(--fc-text-secondary)]"
              >
                Close
              </button>
              {!isReusableReview && installableSpec && (
                <button
                  type="button"
                  disabled={inspectLoading || installing}
                  onClick={() => void handleConfirmInstall()}
                  className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  {installing ? "Installing..." : "Install Plugin"}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
