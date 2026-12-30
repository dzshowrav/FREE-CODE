import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Plug,
  Power,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  Wrench,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { McpServerInfo } from "../types/opencode";
import { Modal } from "./ui/Modal";
import { diagnoseMcpUiError } from "../utils/mcpDiagnostics";
import type { InstallByAiEntry } from "../utils/installByAiPrompt";
import { PlaywrightMcpCard } from "./PlaywrightMcpCard";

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
  transport?: "remote" | "local" | "docker" | "unknown";
  runtime?: "http" | "sse" | "node" | "python" | "docker" | "go" | "rust" | "binary" | "unknown";
  runtimes?: Array<"http" | "sse" | "node" | "python" | "docker" | "go" | "rust" | "binary" | "unknown">;
  supportsDocker?: boolean;
  androidReady?: boolean;
  category?: string;
  stars?: number;
  language?: string;
  updatedAt?: string;
  packageName?: string;
  sources?: string[];
  requiresAuth?: boolean;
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
  onInstallByAi?: (entry: InstallByAiEntry) => void;
}

type McpFilterMode = "all" | "remote" | "local" | "android" | "official";
const MCP_FILTER_CHIPS: Array<{ id: McpFilterMode; label: string }> = [
  { id: "all", label: "All MCPs" },
  { id: "remote", label: "Remote" },
  { id: "local", label: "Local" },
  { id: "android", label: "Android Ready" },
  { id: "official", label: "Official" },
];

function formatStars(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
  return String(count);
}

function transportBadge(item: MarketplaceItem): { text: string; cls: string } | null {
  if (item.kind !== "mcp") return null;
  if (item.transport === "remote") {
    return {
      text: item.runtime === "sse" ? "Remote · SSE" : "Remote · HTTP",
      cls: "bg-[#2563EB]/12 text-[#2563EB] border-[#2563EB]/30",
    };
  }
  if (item.transport === "docker") {
    return {
      text: "Docker",
      cls: "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35",
    };
  }
  if (item.transport === "local") {
    const rt =
      item.runtime && item.runtime !== "unknown"
        ? ` · ${item.runtime}`
        : "";
    return {
      text: `Local${rt}`,
      cls: item.androidReady
        ? "bg-[#39845B]/12 text-[#39845B] border-[#39845B]/35"
        : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]",
    };
  }
  return null;
}

function formatConfigSourceLabel(src?: "readme-json" | "readme-cli" | "package-json"): string | null {
  if (src === "readme-json") return "Detected from README JSON";
  if (src === "readme-cli") return "Detected from README CLI";
  if (src === "package-json") return "Detected from package.json";
  return null;
}

function parseManualMcpInput(raw: string): {
  installCommand?: string;
  mcpConfig?: Record<string, unknown>;
} {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (/^https?:\/\//i.test(trimmed)) {
    return {
      installCommand: trimmed,
      mcpConfig: { type: "remote", url: trimmed, enabled: true },
    };
  }
  const tokens = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((t) =>
    t.replace(/^["']|["']$/g, ""),
  );
  if (!tokens || tokens.length === 0) return {};
  return {
    installCommand: trimmed,
    mcpConfig: { type: "local", command: tokens, enabled: true },
  };
}

export function normalizeMcpMatchKey(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(mcp|reg|npm|gh-repo|awesome)-/, "")
    .replace(/[^a-z0-9]/g, "");
}

function findInstalledMcpServer(
  item: MarketplaceItem,
  servers: McpServerInfo[],
): McpServerInfo | null {
  if (item.kind !== "mcp" || servers.length === 0) return null;
  const candidates = new Set<string>();
  const add = (val?: string) => {
    if (!val) return;
    const full = normalizeMcpMatchKey(val);
    if (full.length >= 3) candidates.add(full);
    const tail = val.includes("/") ? val.split("/").pop() : "";
    if (tail) {
      const tk = normalizeMcpMatchKey(tail);
      if (tk.length >= 3) candidates.add(tk);
    }
  };
  add(item.id);
  add(item.name);
  add(item.packageName);
  if (candidates.size === 0) return null;

  for (const srv of servers) {
    const sk = normalizeMcpMatchKey(srv.name);
    if (sk.length >= 3 && candidates.has(sk)) return srv;
  }
  return null;
}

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
  onInstallByAi,
}) => {
  const [mcpFilter, setMcpFilter] = useState<McpFilterMode>("all");
  const [query, setQuery] = useState("");
  const [nativeOnly, setNativeOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [directories, setDirectories] = useState<DirectoryItem[]>([]);
  const [sourceStatus, setSourceStatus] = useState({
    registry: false,
    github: false,
    awesome: false,
    npm: false,
  });
  const [sourceCounts, setSourceCounts] = useState<{
    registry: number;
    github: number;
    awesome: number;
    npm: number;
    seed: number;
  } | null>(null);
  const [totalRegistry, setTotalRegistry] = useState<number | undefined>();
  const [awesomeFeedCount, setAwesomeFeedCount] = useState<number>(4);
  const [totalItems, setTotalItems] = useState<number>(0);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [nextRegistryCursor, setNextRegistryCursor] = useState<string | undefined>();
  const [nextGithubPage, setNextGithubPage] = useState<number | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);

  // Mandatory security review modal state
  const [reviewItem, setReviewItem] = useState<MarketplaceItem | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewWarning, setReviewWarning] = useState("");
  const [reviewEnvHints, setReviewEnvHints] = useState<string[]>([]);
  const [reviewReadme, setReviewReadme] = useState<string | undefined>();
  const [reviewCommandInput, setReviewCommandInput] = useState("");
  const [reviewConfigSource, setReviewConfigSource] = useState<
    "readme-json" | "readme-cli" | "package-json" | undefined
  >();
  const [reviewResolvedConfig, setReviewResolvedConfig] = useState<
    Record<string, unknown> | undefined
  >();
  const [installing, setInstalling] = useState(false);

  const loadCatalog = useCallback(
    async (
      targetKind: string,
      search: string,
      filterMode: McpFilterMode,
      opts?: { cursor?: string; registryCursor?: string; githubPage?: number; refresh?: boolean },
    ) => {
      const appending = Boolean(opts?.cursor || opts?.registryCursor || (opts?.githubPage && opts.githubPage > 1));
      if (appending) setLoadingMore(true);
      else setLoading(true);
      try {
        const data = await opencodeClient.getMarketplaceCatalog({
          kind: targetKind,
          q: search,
          limit: 30,
          filter: targetKind === "all" || targetKind === "mcp" ? filterMode : "all",
          cursor: opts?.cursor,
          registryCursor: opts?.registryCursor,
          githubPage: opts?.githubPage,
          refresh: opts?.refresh,
        });
        const safeItems = Array.isArray(data?.items) ? data.items : [];
        const safeDirs = Array.isArray(data?.directories) ? data.directories : [];
        if (appending) {
          setItems((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...safeItems.filter((it) => it && !seen.has(it.id))];
          });
        } else {
          setItems(safeItems);
        }
        setDirectories(safeDirs);
        setSourceStatus({
          registry: Boolean(data?.liveRegistryConnected),
          github: Boolean(data?.githubLiveConnected),
          awesome: Boolean(data?.awesomeLiveConnected),
          npm: Boolean(data?.npmLiveConnected),
        });
        setSourceCounts(data?.sourceCounts ?? null);
        if (typeof data?.awesomeFeedCount === "number" && data.awesomeFeedCount > 0) {
          setAwesomeFeedCount(data.awesomeFeedCount);
        }
        setTotalRegistry(data?.totalMcpRegistry);
        setTotalItems(data?.totalItems ?? safeItems.length);
        setNextCursor(data?.nextCursor);
        setNextRegistryCursor(data?.nextRegistryCursor);
        setNextGithubPage(data?.nextGithubPage);
      } catch (err) {
        onToast(`Marketplace unavailable: ${(err as Error).message}`, "caution");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadCatalog("mcp", query, mcpFilter);
    }, query ? 260 : 0);
    return () => window.clearTimeout(t);
  }, [query, mcpFilter, loadCatalog]);

  // Dynamic zero-reload sync on freecode.mcp.updated / mcp.status.changed
  useEffect(() => {
    const handler = () => {
      void loadCatalog("mcp", query, mcpFilter);
    };
    window.addEventListener("freecode:mcp-updated", handler);
    return () => window.removeEventListener("freecode:mcp-updated", handler);
  }, [loadCatalog, query, mcpFilter]);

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
    return items.filter(
      (it) => it.kind === "mcp" && (nativeOnly ? it.compatibility === "native" : true),
    );
  }, [items, nativeOnly]);

  const filteredDirs = useMemo(() => {
    return directories.filter(
      (d) => d.kind === "mcp" && (nativeOnly ? d.compatibility === "native" : true),
    );
  }, [directories, nativeOnly]);

  const [reviewSecretInputs, setReviewSecretInputs] = useState<Record<string, string>>({});
  const [reviewSecretReveal, setReviewSecretReveal] = useState<Record<string, boolean>>({});

  const closeSecurityReview = () => {
    setReviewItem(null);
    setReviewSecretInputs({});
    setReviewSecretReveal({});
    setReviewCommandInput("");
    setReviewConfigSource(undefined);
    setReviewResolvedConfig(undefined);
  };

  const openSecurityReview = async (item: MarketplaceItem) => {
    setReviewItem(item);
    setReviewLoading(true);
    setReviewSecretInputs({});
    setReviewSecretReveal({});
    const initialCmd =
      item.installCommand ||
      (typeof item.mcpConfig?.url === "string" ? item.mcpConfig.url : "");
    setReviewCommandInput(initialCmd);
    setReviewConfigSource(undefined);
    setReviewResolvedConfig(item.mcpConfig);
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
      if (!item.mcpConfig && info.suggestedMcpConfig) {
        setReviewResolvedConfig(info.suggestedMcpConfig);
        setReviewConfigSource(info.suggestedConfigSource);
        setReviewCommandInput(
          info.suggestedInstallCommand ||
            (typeof info.suggestedMcpConfig.url === "string" ? info.suggestedMcpConfig.url : ""),
        );
      }
    } catch {
      // Keep default warning even if remote README preview is unreachable
    } finally {
      setReviewLoading(false);
    }
  };

  const confirmInstall = async () => {
    if (!reviewItem) return;
    const baseCmd =
      reviewItem.installCommand ||
      (typeof reviewItem.mcpConfig?.url === "string" ? reviewItem.mcpConfig.url : "");
    const edited = reviewCommandInput.trim() !== baseCmd.trim();
    const parsedManual = edited ? parseManualMcpInput(reviewCommandInput) : {};
    const effectiveConfig =
      reviewItem.kind === "mcp"
        ? (edited ? parsedManual.mcpConfig : reviewResolvedConfig ?? reviewItem.mcpConfig) ??
          parseManualMcpInput(reviewCommandInput).mcpConfig
        : reviewItem.mcpConfig;
    const effectiveCommand =
      (edited ? parsedManual.installCommand : reviewCommandInput.trim()) ||
      reviewItem.installCommand;
    if (reviewItem.kind === "mcp" && !effectiveConfig) {
      onToast("Enter an MCP command (e.g. npx -y pkg) or remote URL before installing", "caution");
      return;
    }
    setInstalling(true);
    try {
      const envEntries = Object.entries(reviewSecretInputs)
        .map(([k, v]) => [k, v.trim()] as const)
        .filter(([, v]) => v.length > 0);
      const secretsPayload =
        reviewItem.kind === "mcp" && envEntries.length > 0
          ? { env: Object.fromEntries(envEntries) }
          : undefined;
      const res = await opencodeClient.installMarketplaceItem({
        id: reviewItem.id,
        kind: reviewItem.kind,
        url: reviewItem.url,
        installCommand: effectiveCommand,
        mcpConfig: effectiveConfig,
        ...(secretsPayload ? { secrets: secretsPayload } : {}),
      });
      onToast(
        res.note || `Installed ${reviewItem.name}`,
        "success",
      );
      closeSecurityReview();
      await onRefreshHub();
    } catch (err) {
      onToast(`Install failed: ${(err as Error).message}`, "danger");
    } finally {
      setInstalling(false);
    }
  };

  const [repairingName, setRepairingName] = useState<string | null>(null);
  const [oauthBusyName, setOauthBusyName] = useState<string | null>(null);
  const [togglingName, setTogglingName] = useState<string | null>(null);

  const handleToggleMcp = async (name: string, connect: boolean) => {
    setTogglingName(name);
    try {
      if (connect) {
        await opencodeClient.connectMcpServer(name);
        onToast(`Connected MCP server ${name}`, "success");
      } else {
        await opencodeClient.disconnectMcpServer(name);
        onToast(`Disconnected MCP server ${name}`, "caution");
      }
      await onRefreshHub();
    } catch (err) {
      onToast((err as Error).message || `Failed to ${connect ? "connect" : "disconnect"} ${name}`, "danger");
    } finally {
      setTogglingName(null);
    }
  };

  const handleAuthenticateMcp = async (name: string) => {
    setOauthBusyName(name);
    try {
      const res = await opencodeClient.startMcpOAuth(name);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
        onToast(`Complete sign-in for ${name} in your browser`, "info");
      } else {
        onToast(`OAuth status for ${name}: ${res.status}`, res.ok ? "info" : "caution");
      }
      await onRefreshHub();
    } catch (err) {
      onToast((err as Error).message || `Could not start OAuth for ${name}`, "danger");
    } finally {
      setOauthBusyName(null);
    }
  };

  const handleRepairMcp = async (name?: string) => {
    setRepairingName(name || "__all__");
    try {
      const res = await opencodeClient.repairMcpServers(name);
      if (res.failed.length > 0) {
        onToast(
          `Repaired ${res.repaired.length}; failed: ${res.failed.map((f) => f.name).join(", ")}`,
          "caution",
        );
      } else if (res.repaired.length > 0) {
        onToast(
          `Switched ${res.repaired.map((r) => r.name).join(", ")} to direct Node launch`,
          "success",
        );
      } else {
        onToast("No broken npx MCP servers needed repair", "info");
      }
      await onRefreshHub();
    } catch (err) {
      onToast((err as Error).message || "MCP repair failed", "danger");
    } finally {
      setRepairingName(null);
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
              placeholder="Search live MCP registry, GitHub, awesome-mcp, npm..."
              aria-label="Search MCP Library"
              className="fc-focus-ring w-full min-h-[42px] pl-9 pr-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
          </div>
          <button
            type="button"
            aria-label="Refresh MCP Library"
            onClick={() => void loadCatalog("mcp", query, mcpFilter, { refresh: true })}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] px-3 text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto fc-scroll-x py-0.5" role="group" aria-label="MCP transport filters">
          {MCP_FILTER_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              aria-pressed={mcpFilter === chip.id}
              onClick={() => setMcpFilter(chip.id)}
              className={`fc-focus-ring shrink-0 px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[11px] font-medium border transition-colors ${
                mcpFilter === chip.id
                  ? "bg-[var(--fc-text-primary)] text-[var(--fc-text-inverse)] border-[var(--fc-text-primary)]"
                  : "bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
              }`}
            >
              {chip.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={nativeOnly}
            onClick={() => setNativeOnly((v) => !v)}
            className={`fc-focus-ring shrink-0 px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[11px] font-medium border transition-colors ${
              nativeOnly
                ? "bg-[#39845B]/15 text-[#39845B] border-[#39845B]/40"
                : "bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
            }`}
          >
            Native Only
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--fc-text-muted)] px-0.5">
          {[
            { label: "Registry", ok: sourceStatus.registry, count: totalRegistry ?? sourceCounts?.registry },
            { label: "GitHub", ok: sourceStatus.github, count: sourceCounts?.github },
            { label: `${awesomeFeedCount}x Awesome`, ok: sourceStatus.awesome, count: sourceCounts?.awesome },
            { label: "npm", ok: sourceStatus.npm, count: sourceCounts?.npm },
          ].map((s) => (
            <span
              key={s.label}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${s.ok ? "bg-[#39845B]" : "bg-[var(--fc-caution)]"}`} />
              <span>{s.label}</span>
              {typeof s.count === "number" && s.count > 0 && (
                <span className="fc-mono text-[var(--fc-text-secondary)]">{formatStars(s.count)}</span>
              )}
            </span>
          ))}
        </div>
      </div>

      {/* Termux-native built-in Playwright MCP (its proper home inside Library -> MCP) */}
      <PlaywrightMcpCard onToast={onToast} />

      {/* Needs attention */}
      {needsAttention.length > 0 && (() => {
        const repairableCount = needsAttention.filter(
          (srv) => diagnoseMcpUiError(readMcpStatus(srv).error).isEnvShebangError,
        ).length;
        return (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--fc-caution)] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Needs attention ({needsAttention.length})
            </h3>
            {repairableCount >= 2 && (
              <button
                type="button"
                disabled={repairingName !== null}
                onClick={() => void handleRepairMcp()}
                className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
              >
                <Wrench className={`w-3 h-3 ${repairingName === "__all__" ? "animate-spin" : ""}`} />
                Repair All
              </button>
            )}
          </div>
          <div className="space-y-2">
            {needsAttention.map((srv) => {
              const st = readMcpStatus(srv);
              const diag = diagnoseMcpUiError(st.error, st.status);
              return (
              <div
                key={srv.name}
                className="flex items-center justify-between gap-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/35"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                    {srv.name}
                  </div>
                  <div className="text-[11.5px] text-[var(--fc-text-secondary)] break-words">
                    {diag.cleanedError || st.status}
                  </div>
                  {diag.hint && (
                    <div className="text-[11px] text-[var(--fc-caution)] break-words mt-1">
                      {diag.hint}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {diag.isNeedsAuth && (
                    <button
                      type="button"
                      disabled={oauthBusyName === srv.name}
                      onClick={() => void handleAuthenticateMcp(srv.name)}
                      className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-50"
                    >
                      <LogIn className="w-3 h-3" />
                      Authenticate
                    </button>
                  )}
                  {diag.isEnvShebangError && (
                    <button
                      type="button"
                      disabled={repairingName !== null}
                      onClick={() => void handleRepairMcp(srv.name)}
                      className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-50"
                    >
                      <Wrench className={`w-3 h-3 ${repairingName === srv.name ? "animate-spin" : ""}`} />
                      Repair
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRemoveMcp(srv.name)}
                    className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11.5px] font-medium text-[var(--fc-danger)]"
                  >
                    Remove
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </section>
        );
      })()}

      {/* Active */}
      {activeMcps.length > 0 && (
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
          Discover ({totalItems > filteredItems.length ? `${filteredItems.length} / ${totalItems}` : filteredItems.length})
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
              const tBadge = transportBadge(item);
              const needsKey = Boolean(item.requiresAuth || (item.envHints && item.envHints.length > 0));
              const isGithubRepo = /github\.com\/[^/]+\/[^/]+/i.test(item.url);
              const installable = Boolean(
                item.mcpConfig ||
                  item.installCommand ||
                  item.kind === "plugin" ||
                  (item.kind === "mcp" && isGithubRepo),
              );
              const matchedSrv = findInstalledMcpServer(item, safeMcpServers);
              const matchedStatus = matchedSrv ? readMcpStatus(matchedSrv) : null;
              const matchedDiag =
                matchedSrv && matchedStatus
                  ? diagnoseMcpUiError(matchedStatus.error, matchedStatus.status)
                  : null;
              const isMatchedAttention =
                matchedStatus?.status === "needs_auth" || matchedStatus?.status === "failed";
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
                        <span className="text-[13.5px] font-semibold text-[var(--fc-text-primary)] break-words">
                          {item.name}
                        </span>
                        {matchedSrv && (
                          <span
                            className={`px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border ${
                              matchedStatus?.status === "connected"
                                ? "bg-[#39845B]/12 text-[#39845B] border-[#39845B]/35"
                                : isMatchedAttention
                                  ? "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35"
                                  : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
                            }`}
                          >
                            {matchedStatus?.status === "connected"
                              ? "Installed · Active"
                              : isMatchedAttention
                                ? "Installed · Attention"
                                : "Installed"}
                          </span>
                        )}
                        {tBadge && (
                          <span className={`px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border ${tBadge.cls}`}>
                            {tBadge.text}
                          </span>
                        )}
                        {item.kind === "mcp" && item.supportsDocker && item.transport !== "docker" && (
                          <span
                            title="Docker image also available"
                            className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
                          >
                            Docker
                          </span>
                        )}
                        {item.verified && (
                          <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/35">
                            Official
                          </span>
                        )}
                        {needsKey && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35">
                            <KeyRound className="w-2.5 h-2.5" />
                            Key
                          </span>
                        )}
                        {typeof item.stars === "number" && item.stars > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]">
                            <Star className="w-2.5 h-2.5 text-[var(--fc-caution)]" />
                            {formatStars(item.stars)}
                          </span>
                        )}
                        {!tBadge && (
                          <span className={`px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[10px] font-semibold border ${badge.cls}`}>
                            {badge.text}
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-[var(--fc-text-secondary)] mt-0.5 line-clamp-2">
                        {item.description}
                      </p>
                      {item.compatNote && (
                        <p className="text-[11px] text-[var(--fc-caution)] mt-1">{item.compatNote}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] fc-mono text-[var(--fc-text-muted)] mt-1">
                        {item.category && (
                          <span className="text-[var(--fc-text-secondary)]">{item.category}</span>
                        )}
                        <span className="truncate">
                          {item.sources && item.sources.length > 0 ? item.sources.join(" · ") : item.source}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] text-[11.5px] font-medium text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Source
                    </a>
                    {matchedSrv ? (
                      <>
                        {matchedDiag?.isNeedsAuth ? (
                          <button
                            type="button"
                            disabled={oauthBusyName === matchedSrv.name}
                            onClick={() => void handleAuthenticateMcp(matchedSrv.name)}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-50"
                          >
                            <LogIn className="w-3 h-3" />
                            Authenticate
                          </button>
                        ) : matchedDiag?.isEnvShebangError ? (
                          <button
                            type="button"
                            disabled={repairingName !== null}
                            onClick={() => void handleRepairMcp(matchedSrv.name)}
                            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold disabled:opacity-50"
                          >
                            <Wrench className={`w-3 h-3 ${repairingName === matchedSrv.name ? "animate-spin" : ""}`} />
                            Repair
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={togglingName === matchedSrv.name}
                            onClick={() =>
                              void handleToggleMcp(
                                matchedSrv.name,
                                matchedStatus?.status !== "connected",
                              )
                            }
                            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[11.5px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
                          >
                            <Power className="w-3 h-3" />
                            {matchedStatus?.status === "connected" ? "Disconnect" : "Connect"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemoveMcp(matchedSrv.name)}
                          className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[11.5px] font-medium text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                      </>
                    ) : (
                      <>
                        {installable && item.compatibility === "native" && (
                          <button
                            type="button"
                            onClick={() => void openSecurityReview(item)}
                            className="fc-focus-ring inline-flex items-center gap-1 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold hover:bg-[var(--fc-accent-hover)]"
                          >
                            <Download className="w-3 h-3" />
                            Review &amp; Install
                          </button>
                        )}
                        {onInstallByAi && (
                          <button
                            type="button"
                            onClick={() =>
                              onInstallByAi({
                                kind: "mcp",
                                id: item.id,
                                name: item.name,
                                url: item.url,
                                source: item.source,
                                packageName: item.packageName,
                                installCommand: item.installCommand,
                                mcpConfig: item.mcpConfig,
                                envHints: item.envHints,
                                compatibility: item.compatibility,
                                compatNote: item.compatNote,
                              })
                            }
                            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-accent)]/45 text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)] text-[11.5px] font-semibold whitespace-nowrap"
                          >
                            <Sparkles className="w-3 h-3 shrink-0" />
                            INSTALL BY AI
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {(nextCursor || nextRegistryCursor || nextGithubPage) && !loading && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() =>
                void loadCatalog(
                  "mcp",
                  query,
                  mcpFilter,
                  nextCursor
                    ? { cursor: nextCursor }
                    : nextRegistryCursor
                      ? { registryCursor: nextRegistryCursor }
                      : { githubPage: nextGithubPage },
                )
              }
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
          MCP Directories ({filteredDirs.length})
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
        onClose={closeSecurityReview}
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

            {reviewItem.kind === "mcp" ? (
              <div className="space-y-1.5 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="review-mcp-command"
                    className="font-semibold text-[var(--fc-text-secondary)]"
                  >
                    Command or Remote MCP URL
                  </label>
                  {formatConfigSourceLabel(reviewConfigSource) && (
                    <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border bg-[#39845B]/12 text-[#39845B] border-[#39845B]/35">
                      {formatConfigSourceLabel(reviewConfigSource)}
                    </span>
                  )}
                </div>
                <input
                  id="review-mcp-command"
                  type="text"
                  autoComplete="off"
                  value={reviewCommandInput}
                  onChange={(e) => {
                    setReviewCommandInput(e.target.value);
                    const parsed = parseManualMcpInput(e.target.value);
                    setReviewResolvedConfig(parsed.mcpConfig);
                  }}
                  placeholder="npx -y <package> or https://host/mcp"
                  className="fc-focus-ring w-full min-h-[40px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[11.5px] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                />
                {!reviewLoading && !reviewCommandInput.trim() && (
                  <p className="text-[11px] text-[var(--fc-caution)]">
                    No install command detected from upstream README. Paste a command (e.g. npx -y pkg) or remote MCP URL above, or check Source.
                  </p>
                )}
              </div>
            ) : reviewItem.installCommand ? (
              <div className="space-y-1 text-[12px]">
                <div className="font-semibold text-[var(--fc-text-secondary)]">Command</div>
                <div className="fc-selectable fc-mono text-[11px] break-all p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)]">
                  {reviewItem.installCommand}
                </div>
              </div>
            ) : null}

            {reviewEnvHints.length > 0 && (
              <div className="space-y-2 text-[12px] p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[var(--fc-text-primary)] inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                    API Keys / Env Vars (optional now)
                  </div>
                  <span className="text-[10px] text-[var(--fc-text-muted)]">Stored 0600</span>
                </div>
                <div className="space-y-2">
                  {reviewEnvHints.map((envName) => {
                    const shown = Boolean(reviewSecretReveal[envName]);
                    return (
                      <div key={envName} className="space-y-1">
                        <label
                          htmlFor={`review-secret-${envName}`}
                          className="block text-[10.5px] fc-mono font-medium text-[var(--fc-text-secondary)]"
                        >
                          {envName}
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id={`review-secret-${envName}`}
                            type={shown ? "text" : "password"}
                            autoComplete="off"
                            value={reviewSecretInputs[envName] || ""}
                            onChange={(e) =>
                              setReviewSecretInputs((prev) => ({ ...prev, [envName]: e.target.value }))
                            }
                            placeholder={`Enter ${envName} (masked after save)`}
                            className="fc-focus-ring flex-1 min-h-[40px] px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                          />
                          <button
                            type="button"
                            aria-label={shown ? `Hide ${envName}` : `Show ${envName}`}
                            onClick={() =>
                              setReviewSecretReveal((prev) => ({ ...prev, [envName]: !prev[envName] }))
                            }
                            className="fc-tap-target fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]"
                          >
                            {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="text-[10.5px] text-[var(--fc-text-muted)]">
                  Stored privately on device (mode 0600). Masked after saving; leave blank to configure later via Keys.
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
                onClick={closeSecurityReview}
                className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[13px] font-medium text-[var(--fc-text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  installing ||
                  (reviewItem.kind === "mcp" && !reviewCommandInput.trim() && !reviewItem.mcpConfig)
                }
                onClick={() => void confirmInstall()}
                className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-60"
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
