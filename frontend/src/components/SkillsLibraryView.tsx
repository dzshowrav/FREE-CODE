import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronRight,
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
import type { SkillInfo } from "../types/opencode";
import type { InstallByAiEntry } from "../utils/installByAiPrompt";
import { Modal } from "./ui/Modal";

interface SkillCatalogItem {
  id: string;
  name: string;
  description: string;
  source: string;
  sources: string[];
  url: string;
  repoSlug: string;
  skillPath?: string;
  format: "single" | "pack";
  category?: string;
  stars?: number;
  verified?: boolean;
  androidReady: boolean;
  requiredBins?: string[];
  envHints?: string[];
  updatedAt?: string;
  installCommand?: string;
}

interface SkillDirectoryItem {
  id: string;
  name: string;
  url: string;
  notes: string;
  official?: boolean;
}

interface SkillInspectData {
  url: string;
  repoSlug?: string;
  skillPath?: string;
  branch?: string;
  format: "single" | "pack";
  fileType: "SKILL.md" | "README.md" | "none";
  frontmatter?: {
    name?: string;
    description?: string;
    license?: string;
    triggers?: string[];
    allowedTools?: string[];
    bodyPreview: string;
    requiredBins: string[];
    envHints: string[];
    rawFrontmatter?: string;
  };
  summary: string;
  preview: string;
  envHints: string[];
  requiredBins: string[];
  installMode: "direct" | "pack";
  installCommand?: string;
  rawDownloadUrl?: string;
  warning: string;
}

type SkillFilterMode = "all" | "official" | "single" | "pack" | "workflow" | "installed";

const SKILL_FILTER_CHIPS: Array<{ id: SkillFilterMode; label: string }> = [
  { id: "all", label: "All Skills" },
  { id: "official", label: "Official" },
  { id: "single", label: "Single Skill" },
  { id: "pack", label: "Pack" },
  { id: "workflow", label: "Workflow" },
  { id: "installed", label: "Installed" },
];

export type SkillsLibraryMode = "full" | "installed-only" | "discover-only";

interface SkillsLibraryViewProps {
  mode?: SkillsLibraryMode;
  skills: SkillInfo[];
  onRunSkill: (skill: SkillInfo) => Promise<void>;
  onCloseHub: () => void;
  onRefreshHub: () => Promise<void> | void;
  onBrowseLibrary?: () => void;
  onInstallByAi?: (entry: InstallByAiEntry) => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

function normalizeSkillKey(raw?: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "");
}

function formatStars(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
  return String(count);
}

export const SkillsLibraryView: React.FC<SkillsLibraryViewProps> = ({
  mode = "full",
  skills,
  onRunSkill,
  onCloseHub,
  onRefreshHub,
  onBrowseLibrary,
  onInstallByAi,
  onToast,
}) => {
  const showInstalled = mode !== "discover-only";
  const showDiscover = mode !== "installed-only";
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filter, setFilter] = useState<SkillFilterMode>("all");
  const [items, setItems] = useState<SkillCatalogItem[]>([]);
  const [directories, setDirectories] = useState<SkillDirectoryItem[]>([]);
  const [installedSlugs, setInstalledSlugs] = useState<string[]>([]);
  const [sourceCounts, setSourceCounts] = useState({
    official: 0,
    github: 0,
    awesome: 0,
    npm: 0,
    seed: 0,
  });
  const [sourceLive, setSourceLive] = useState({
    official: false,
    github: false,
    awesome: false,
    npm: false,
  });
  const [totalItems, setTotalItems] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reviewItem, setReviewItem] = useState<SkillCatalogItem | null>(null);
  const [inspectData, setInspectData] = useState<SkillInspectData | null>(null);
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
        const res = await opencodeClient.getSkillsCatalog({
          q: debouncedQuery || undefined,
          filter,
          limit: 24,
          cursor: opts.cursor,
          refresh: opts.refresh,
        });
        setItems((prev) => (opts.append ? [...prev, ...res.items] : res.items));
        setDirectories(res.directories || []);
        setInstalledSlugs(res.installedSlugs || []);
        setSourceCounts(res.sourceCounts || { official: 0, github: 0, awesome: 0, npm: 0, seed: 0 });
        setSourceLive({
          official: Boolean(res.officialLive),
          github: Boolean(res.githubLive),
          awesome: Boolean(res.awesomeLive),
          npm: Boolean(res.npmLive),
        });
        setTotalItems(res.totalItems || 0);
        setNextCursor(res.nextCursor);
      } catch (err) {
        setError((err as Error)?.message || "Could not load Skills catalog.");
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

  // Dynamic zero-reload sync on freecode.skills.updated SSE (App.tsx already refreshes capabilities)
  useEffect(() => {
    if (!showDiscover) return;
    const handler = () => {
      void loadCatalog();
    };
    window.addEventListener("freecode:skills-updated", handler);
    return () => window.removeEventListener("freecode:skills-updated", handler);
  }, [loadCatalog, showDiscover]);

  const installedLookup = useMemo(() => {
    const set = new Set<string>();
    for (const s of installedSlugs) set.add(normalizeSkillKey(s));
    for (const sk of skills) {
      set.add(normalizeSkillKey(sk.name));
      set.add(normalizeSkillKey(sk.id));
    }
    return set;
  }, [installedSlugs, skills]);

  const findMatchedInstalledSkill = useCallback(
    (entry: SkillCatalogItem): SkillInfo | undefined => {
      const candidates = [
        normalizeSkillKey(entry.name),
        normalizeSkillKey(entry.skillPath ? entry.skillPath.split("/").pop() : ""),
        normalizeSkillKey(entry.repoSlug.split("/").pop()),
      ].filter(Boolean);
      return skills.find((sk) => {
        const nk = normalizeSkillKey(sk.name);
        const ik = normalizeSkillKey(sk.id);
        return candidates.includes(nk) || candidates.includes(ik);
      });
    },
    [skills],
  );

  const isEntryInstalled = useCallback(
    (entry: SkillCatalogItem): boolean => {
      const candidates = [
        normalizeSkillKey(entry.name),
        normalizeSkillKey(entry.skillPath ? entry.skillPath.split("/").pop() : ""),
        normalizeSkillKey(entry.repoSlug.split("/").pop()),
      ].filter(Boolean);
      return candidates.some((c) => installedLookup.has(c));
    },
    [installedLookup],
  );

  const handleOpenReview = async (item: SkillCatalogItem) => {
    setReviewItem(item);
    setInspectData(null);
    setInspectLoading(true);
    try {
      const info = await opencodeClient.inspectSkillItem(item.url, item.skillPath);
      setInspectData(info);
    } catch {
      setInspectData({
        url: item.url,
        repoSlug: item.repoSlug,
        skillPath: item.skillPath,
        format: item.format,
        fileType: "none",
        summary: item.description,
        preview: "",
        envHints: item.envHints || [],
        requiredBins: item.requiredBins || [],
        installMode: item.format === "single" ? "direct" : "pack",
        installCommand: item.installCommand,
        warning:
          "Third-party skills contain SKILL.md instructions that guide AI tool calls and shell commands. Review carefully before installing.",
      });
    } finally {
      setInspectLoading(false);
    }
  };

  const handleConfirmInstall = async () => {
    if (!reviewItem) return;
    setInstalling(true);
    try {
      const res = await opencodeClient.installSkillItem({
        id: reviewItem.id,
        name: inspectData?.frontmatter?.name || reviewItem.name,
        url: reviewItem.url,
        repoSlug: inspectData?.repoSlug || reviewItem.repoSlug,
        skillPath: inspectData?.skillPath || reviewItem.skillPath,
        branch: inspectData?.branch,
        format: inspectData?.installMode === "direct" ? "single" : reviewItem.format,
      });
      if (!res.ok) {
        onToast(res.error || "Skill install failed", "danger");
        return;
      }
      onToast(res.note || `Installed ${reviewItem.name}`, "success");
      setReviewItem(null);
      setInspectData(null);
      await onRefreshHub();
      if (showDiscover) {
        await loadCatalog();
      }
    } catch (err) {
      onToast((err as Error)?.message || "Skill install failed", "danger");
    } finally {
      setInstalling(false);
    }
  };

  const handleRemoveSkill = async (slugOrName: string) => {
    const cleanId = normalizeSkillKey(slugOrName);
    if (!cleanId) return;
    setRemovingId(cleanId);
    try {
      const res = await opencodeClient.uninstallSkillItem(cleanId);
      if (!res.ok) {
        onToast(res.error || "Could not remove skill", "danger");
        return;
      }
      setConfirmRemoveId(null);
      onToast(`Removed skill "${res.removed || cleanId}"`, "info");
      await onRefreshHub();
      if (showDiscover) {
        await loadCatalog();
      }
    } catch (err) {
      onToast((err as Error)?.message || "Could not remove skill", "danger");
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Installed Skills Section */}
      {showInstalled && (
        <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
            Installed Skills ({skills.length})
          </div>
          {installedSlugs.length > skills.length && (
            <div className="text-[11px] text-[var(--fc-text-muted)]">
              {installedSlugs.length} on disk
            </div>
          )}
        </div>

        {skills.length === 0 ? (
          <div className="rounded-[var(--fc-radius-md)] border border-dashed border-[var(--fc-border)] px-4 py-5 text-center text-[12.5px] text-[var(--fc-text-muted)] space-y-2.5">
            <div>
              {showDiscover
                ? "No skills installed yet. Browse Discover Skills below to install a SKILL.md directly."
                : "No skills installed yet. Open Library → Skills to discover & install SKILL.md packs directly."}
            </div>
            {!showDiscover && onBrowseLibrary && (
              <button
                type="button"
                onClick={onBrowseLibrary}
                className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Browse Skills Library
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {skills.map((sk) => {
              const openSk = expandedSkillId === sk.id;
              const slugKey = normalizeSkillKey(sk.name);
              const confirming = confirmRemoveId === slugKey;
              return (
                <div
                  key={sk.id}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => setExpandedSkillId(openSk ? null : sk.id)}
                      className="fc-focus-ring flex-1 min-w-0 flex items-center gap-2 text-left"
                    >
                      <ChevronRight
                        className={`w-4 h-4 text-[var(--fc-text-muted)] shrink-0 transition-transform ${
                          openSk ? "rotate-90" : ""
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-[var(--fc-text-primary)] truncate">
                          {sk.name}
                        </div>
                        {sk.description && (
                          <div className="text-[12px] text-[var(--fc-text-secondary)] truncate">
                            {sk.description}
                          </div>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await onRunSkill(sk);
                          onCloseHub();
                        }}
                        className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
                      >
                        Activate
                      </button>
                      {confirming ? (
                        <button
                          type="button"
                          disabled={removingId === slugKey}
                          onClick={() => void handleRemoveSkill(sk.name)}
                          className="fc-tap-target fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger)] text-white text-[12px] font-semibold disabled:opacity-60"
                        >
                          {removingId === slugKey ? "..." : "Confirm"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Remove skill ${sk.name}`}
                          onClick={() => setConfirmRemoveId(slugKey)}
                          className="fc-tap-target fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {openSk && (
                    <div className="border-t border-[var(--fc-border-subtle)] px-3.5 py-2.5 bg-[var(--fc-bg-tool)]">
                      <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] mb-1.5 truncate">
                        {sk.path}
                      </div>
                      <pre className="fc-selectable fc-mono text-[12px] max-h-56 overflow-auto whitespace-pre-wrap break-words text-[var(--fc-text-secondary)]">
                        {sk.content || "(Body loads dynamically when invoked)"}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* 2. Discover Skills Section */}
      {showDiscover && (
      <section className={`space-y-3 ${showInstalled ? "border-t border-[var(--fc-border-subtle)] pt-4" : ""}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
            Discover Skills ({totalItems})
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
            placeholder="Search SKILL.md, React, Laravel, TDD, PDF..."
            className="fc-focus-ring w-full min-h-[42px] pl-9 pr-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
          />
        </div>

        {/* Skill-Only Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 fc-scroll-x">
          {SKILL_FILTER_CHIPS.map((chip) => {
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
            { label: "Official", live: sourceLive.official, count: sourceCounts.official },
            { label: "GitHub", live: sourceLive.github, count: sourceCounts.github },
            { label: "awesome-skills", live: sourceLive.awesome, count: sourceCounts.awesome },
            { label: "npm", live: sourceLive.npm, count: sourceCounts.npm },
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
            Searching Official repos, GitHub, awesome-skills &amp; npm...
          </div>
        ) : items.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
            No skills matched your search. Try another keyword or clear filters.
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => {
              const installed = isEntryInstalled(item);
              const matchedSkill = installed ? findMatchedInstalledSkill(item) : undefined;
              const slugKey = normalizeSkillKey(item.skillPath?.split("/").pop() || item.name);
              const confirming = confirmRemoveId === `disc-${slugKey}`;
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
                        {item.format === "single" ? "Single" : "Pack"}
                      </span>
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

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--fc-text-muted)] fc-mono">
                      <span>{item.repoSlug}</span>
                      {item.sources.length > 0 && (
                        <span>· {item.sources.join(", ")}</span>
                      )}
                    </div>
                  </div>

                  {/* Action Row */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {installed ? (
                      <>
                        {matchedSkill && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onRunSkill(matchedSkill);
                              onCloseHub();
                            }}
                            className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
                          >
                            Activate
                          </button>
                        )}
                        {confirming ? (
                          <button
                            type="button"
                            disabled={removingId === slugKey}
                            onClick={() => void handleRemoveSkill(matchedSkill?.name || slugKey)}
                            className="fc-tap-target fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger)] text-white text-[12px] font-semibold"
                          >
                            {removingId === slugKey ? "Removing..." : "Confirm Remove"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(`disc-${slugKey}`)}
                            className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[12px] font-medium text-[var(--fc-text-secondary)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        )}
                      </>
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
                                kind: "skill",
                                id: item.id,
                                name: item.name,
                                url: item.url,
                                source: item.source,
                                repoSlug: item.repoSlug,
                                skillPath: item.skillPath,
                                format: item.format,
                                requiredBins: item.requiredBins,
                                envHints: item.envHints,
                                installCommand: item.installCommand,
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
                {loadingMore ? "Loading more..." : "Load more skills"}
              </button>
            )}
          </div>
        )}
      </section>
      )}

      {/* 3. Skills-Only Directories */}
      {showDiscover && directories.length > 0 && (
        <section className="space-y-2 border-t border-[var(--fc-border-subtle)] pt-4">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
            <BookOpen className="w-3.5 h-3.5" />
            Skills Directories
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
        title={reviewItem ? `Review Skill: ${reviewItem.name}` : "Review Skill"}
      >
        {reviewItem && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-caution)]/40 bg-[var(--fc-caution-soft)] px-3 py-2.5 text-[12px] text-[var(--fc-caution)]">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {inspectData?.warning ||
                  "Third-party skills contain SKILL.md instructions that guide AI tool calls and shell commands. Review before installing."}
              </span>
            </div>

            {inspectLoading ? (
              <div className="py-6 text-center text-[12.5px] text-[var(--fc-text-muted)]">
                Inspecting upstream SKILL.md...
              </div>
            ) : (
              inspectData && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-full font-semibold bg-[var(--fc-accent)]/15 text-[var(--fc-accent)] border border-[var(--fc-accent)]/35">
                      {inspectData.installMode === "direct"
                        ? "Direct Download (Fast)"
                        : "Direct Pack Download (Fast)"}
                    </span>
                    <span className="px-2 py-0.5 rounded-full border border-[var(--fc-border)] bg-[var(--fc-bg-secondary)] text-[var(--fc-text-secondary)] fc-mono">
                      {inspectData.fileType}
                    </span>
                    {inspectData.frontmatter?.license && (
                      <span className="px-2 py-0.5 rounded-full border border-[var(--fc-border)] text-[var(--fc-text-muted)]">
                        {inspectData.frontmatter.license}
                      </span>
                    )}
                  </div>

                  {/* Parsed SKILL.md Frontmatter */}
                  {inspectData.frontmatter && (
                    <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-secondary)] p-3 space-y-1.5 text-[12px]">
                      {inspectData.frontmatter.name && (
                        <div>
                          <span className="text-[var(--fc-text-muted)]">name: </span>
                          <span className="fc-mono font-semibold text-[var(--fc-text-primary)]">
                            {inspectData.frontmatter.name}
                          </span>
                        </div>
                      )}
                      {inspectData.frontmatter.description && (
                        <div className="text-[var(--fc-text-secondary)]">
                          {inspectData.frontmatter.description}
                        </div>
                      )}
                      {inspectData.frontmatter.allowedTools &&
                        inspectData.frontmatter.allowedTools.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[var(--fc-text-muted)]">allowed-tools:</span>
                            {inspectData.frontmatter.allowedTools.map((t) => (
                              <span
                                key={t}
                                className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-tool)] fc-mono text-[11px] text-[var(--fc-text-primary)]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      {inspectData.frontmatter.triggers &&
                        inspectData.frontmatter.triggers.length > 0 && (
                          <div className="text-[11.5px] text-[var(--fc-text-muted)]">
                            triggers: {inspectData.frontmatter.triggers.join(", ")}
                          </div>
                        )}
                    </div>
                  )}

                  {/* Required Bins / Env Hints */}
                  {(inspectData.requiredBins.length > 0 || inspectData.envHints.length > 0) && (
                    <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] p-2.5 space-y-1.5 text-[11.5px]">
                      {inspectData.requiredBins.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--fc-caution)] shrink-0" />
                          <span className="text-[var(--fc-text-secondary)] font-medium">
                            Referenced binaries:
                          </span>
                          {inspectData.requiredBins.map((b) => (
                            <span
                              key={b}
                              className="px-1.5 py-0.5 rounded bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] fc-mono text-[var(--fc-text-primary)]"
                            >
                              {b}
                            </span>
                          ))}
                        </div>
                      )}
                      {inspectData.envHints.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[var(--fc-text-secondary)] font-medium">
                            Env vars:
                          </span>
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
                    </div>
                  )}

                  {/* Raw Preview */}
                  {inspectData.preview && (
                    <pre className="fc-selectable fc-mono text-[11.5px] max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] p-3 text-[var(--fc-text-secondary)]">
                      {inspectData.preview}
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
                Cancel
              </button>
              <button
                type="button"
                disabled={inspectLoading || installing}
                onClick={() => void handleConfirmInstall()}
                className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                {installing
                  ? "Installing..."
                  : inspectData?.installMode === "direct"
                    ? "Install SKILL.md"
                    : "Install Pack"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
