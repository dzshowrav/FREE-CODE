import React, { useCallback, useEffect, useState } from "react";
import { Clock, Cpu, GitBranch, Pause, Play, RefreshCw, Search, Settings2, Trash2 } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { nativeBridge } from "../bridge/nativeBridge";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

export type DevToolsTab = "vcs" | "config" | "automations" | "runtime";

interface DevToolsModalProps {
  open: boolean;
  initialTab?: DevToolsTab;
  onClose: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const DevToolsModal: React.FC<DevToolsModalProps> = ({
  open,
  initialTab = "vcs",
  onClose,
  onToast,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 900 : true,
  );
  const [tab, setTab] = useState<DevToolsTab>(initialTab);
  const [loading, setLoading] = useState(false);

  // VCS
  const [vcsInfo, setVcsInfo] = useState<Record<string, unknown> | null>(null);
  const [vcsStatus, setVcsStatus] = useState<Array<Record<string, unknown>>>([]);
  const [branches, setBranches] = useState<Record<string, unknown> | null>(null);

  // Config & Flags
  const [configText, setConfigText] = useState("");
  const [configPath, setConfigPath] = useState<string>("");
  const [flags, setFlags] = useState<Record<string, unknown>>({});
  const [shells, setShells] = useState<Array<{ id?: string; path?: string; name?: string }>>([]);

  // Automations
  const [automations, setAutomations] = useState<Array<Record<string, unknown>>>([]);

  // Runtime & Search
  const [diagnostics, setDiagnostics] = useState<Record<string, unknown> | null>(null);
  const [projects, setProjects] = useState<Array<Record<string, unknown>>>([]);
  const [searchProviders, setSearchProviders] = useState<Array<{ id: string; name?: string }>>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResult, setSearchResult] = useState<string>("");
  const [toolchainState, setToolchainState] = useState<{
    status: "idle" | "installing" | "ready" | "error";
    message: string;
    progress: number;
  }>({ status: "idle", message: "", progress: 0 });

  useEffect(() => {
    const onProgress = (ev: Event) => {
      const d = (ev as CustomEvent<{ status?: string; message?: string; progress?: number }>).detail;
      if (!d) return;
      const st = d.status === "installing" || d.status === "ready" || d.status === "error" ? d.status : "idle";
      setToolchainState({ status: st, message: d.message ?? "", progress: Number(d.progress ?? 0) });
      if (st === "ready") {
        setDiagnostics(nativeBridge.getRuntimeDiagnostics());
        onToast("C/C++ toolchain installed (clang & make)", "success");
      } else if (st === "error") {
        onToast(d.message || "Toolchain install failed", "danger");
      }
    };
    window.addEventListener("freecode:toolchain-progress", onProgress);
    return () => window.removeEventListener("freecode:toolchain-progress", onProgress);
  }, [onToast]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      setDiagnostics(nativeBridge.getRuntimeDiagnostics());
      const [info, status, br, cfgDocs, flagMap, shList, autoList, projList, wsProv] = await Promise.all([
        opencodeClient.getVcsInfo().catch(() => null),
        opencodeClient.getVcsStatus().catch(() => []),
        opencodeClient.listVcsBranches().catch(() => null),
        opencodeClient.getConfig().catch(() => []),
        opencodeClient.getFeatureFlags().catch(() => ({})),
        opencodeClient.listConfigShells().catch(() => []),
        opencodeClient.listAutomations().catch(() => []),
        opencodeClient.listProjects().catch(() => []),
        opencodeClient.listWebSearchProviders().catch(() => []),
      ]);
      setVcsInfo(info);
      setVcsStatus(status);
      setBranches(br);
      const doc = cfgDocs.find((d) => d.type === "document" && d.path);
      if (doc?.path) {
        setConfigPath(doc.path);
        setConfigText(JSON.stringify(doc.info, null, 2));
      }
      setFlags(flagMap);
      setShells(shList);
      setAutomations(autoList);
      setProjects(projList);
      setSearchProviders(wsProv);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void refreshAll();
  }, [open, refreshAll]);

  const headerActions = (
    <button
      type="button"
      aria-label="Refresh developer tools"
      onClick={() => void refreshAll()}
      className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]"
    >
      <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
    </button>
  );

  const body = (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] p-1 border border-[var(--fc-border)]">
        {[
          { value: "vcs" as const, label: "Git", Icon: GitBranch },
          { value: "config" as const, label: "Config", Icon: Settings2 },
          { value: "automations" as const, label: "Auto", Icon: Clock },
          { value: "runtime" as const, label: "Runtime", Icon: Cpu },
        ].map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`fc-tap-target fc-focus-ring flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 rounded-[var(--fc-radius-sm)] text-[11px] font-medium ${
              tab === value
                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border border-[var(--fc-accent)]/35"
                : "text-[var(--fc-text-secondary)] border border-transparent hover:bg-[var(--fc-bg-hover)]"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* GIT / VCS */}
      {tab === "vcs" && (
        <div className="space-y-3">
          {!vcsInfo ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-4 text-center space-y-2.5">
              <div className="text-[13px] text-[var(--fc-text-secondary)]">
                No Git repository detected in current workspace.
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await opencodeClient.initVcs("git");
                    onToast("Initialized Git repository", "success");
                    void refreshAll();
                  } catch (e) {
                    onToast(`Git init failed: ${(e as Error).message}`, "danger");
                  }
                }}
                className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold"
              >
                Init Git Repo
              </button>
            </div>
          ) : (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                Branch: <span className="fc-mono text-[var(--fc-accent)]">{String((vcsInfo as { branch?: string }).branch || "HEAD")}</span>
              </div>
              <div className="text-[11.5px] text-[var(--fc-text-muted)]">
                {vcsStatus.length} modified/untracked file(s)
              </div>
              {branches && (
                <pre className="fc-selectable fc-mono text-[11px] max-h-32 overflow-y-auto p-2 rounded bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]">
                  {JSON.stringify(branches, null, 2)}
                </pre>
              )}
              {vcsStatus.length > 0 && (
                <div className="divide-y divide-[var(--fc-border-subtle)]">
                  {vcsStatus.slice(0, 40).map((f, i) => (
                    <div key={i} className="py-1.5 flex items-center justify-between gap-2 text-[12px]">
                      <span className="fc-mono text-[var(--fc-text-primary)] truncate">{String(f.file || f.path || "")}</span>
                      <span className="fc-mono text-[11px] text-[var(--fc-caution)] shrink-0">{String(f.status || "")}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* CONFIG & FLAGS */}
      {tab === "config" && (
        <div className="space-y-3">
          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="fc-mono text-[11px] text-[var(--fc-text-muted)] truncate">
                {configPath || "opencode.json"}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    await opencodeClient.reloadLocations().catch(() => {});
                    onToast("Reloaded FREE-CODE configuration", "success");
                  }}
                  className="fc-focus-ring px-2.5 py-1 rounded bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[11px] font-medium text-[var(--fc-text-primary)]"
                >
                  Reload
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      JSON.parse(configText);
                      await opencodeClient.writeFileText(configPath || "opencode.json", configText + "\n");
                      await opencodeClient.reloadLocations().catch(() => {});
                      onToast("Saved & reloaded configuration", "success");
                    } catch (e) {
                      onToast(`Config save failed: ${(e as Error).message}`, "danger");
                    }
                  }}
                  className="fc-focus-ring px-2.5 py-1 rounded bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold"
                >
                  Save
                </button>
              </div>
            </div>
            <textarea
              rows={8}
              value={configText}
              onChange={(e) => setConfigText(e.target.value)}
              aria-label="FREE-CODE config editor"
              className="fc-focus-ring w-full p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] fc-mono text-[12px] text-[var(--fc-text-primary)] resize-y"
            />
          </div>

          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-1.5">
            <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
              Shells ({shells.length}) · Feature Flags ({Object.keys(flags).length})
            </div>
            <pre className="fc-selectable fc-mono text-[11px] max-h-40 overflow-y-auto text-[var(--fc-text-secondary)]">
              {JSON.stringify(flags, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {/* AUTOMATIONS */}
      {tab === "automations" && (
        <div className="space-y-2.5">
          {automations.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No scheduled automations configured yet.
            </div>
          ) : (
            automations.map((auto) => {
              const id = String(auto.id || "");
              const paused = auto.status === "paused" || auto.paused === true;
              return (
                <div
                  key={id}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {String(auto.title || auto.name || id)}
                    </div>
                    <div className="fc-mono text-[11px] text-[var(--fc-text-muted)]">
                      {String(auto.status || (paused ? "paused" : "active"))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={paused ? "Resume automation" : "Pause automation"}
                      onClick={async () => {
                        if (paused) await opencodeClient.resumeAutomation(id);
                        else await opencodeClient.pauseAutomation(id);
                        void refreshAll();
                      }}
                      className="p-1.5 rounded border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-primary)]"
                    >
                      {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      aria-label="Run automation now"
                      onClick={async () => {
                        await opencodeClient.runAutomation(id);
                        onToast("Automation triggered", "success");
                      }}
                      className="px-2 py-1 rounded bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[11px] font-semibold"
                    >
                      Run
                    </button>
                    <button
                      type="button"
                      aria-label="Delete automation"
                      onClick={async () => {
                        await opencodeClient.deleteAutomation(id);
                        void refreshAll();
                      }}
                      className="p-1.5 rounded text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* RUNTIME & WEBSEARCH */}
      {tab === "runtime" && (
        <div className="space-y-3">
          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2">
            <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
              FREE-CODE Sandbox Runtime Inspector
            </div>
            {diagnostics ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {["hasNode", "hasNpm", "hasNpx", "hasPython", "hasGit", "hasCurl", "hasClang", "hasMake", "hasProot", "hasRipgrep", "hasEnvGuide"].map((k) => {
                    const ok = Boolean(diagnostics[k]);
                    return (
                      <span
                        key={k}
                        className={`px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[11px] fc-mono border ${
                          ok
                            ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/35"
                            : "bg-[var(--fc-danger-soft)] text-[var(--fc-danger)] border-[var(--fc-danger)]/35"
                        }`}
                      >
                        {k.replace("has", "")}: {ok ? "OK" : "MISSING"}
                      </span>
                    );
                  })}
                </div>
                <pre className="fc-selectable fc-mono text-[11px] text-[var(--fc-text-secondary)] max-h-40 overflow-y-auto">
                  {JSON.stringify(diagnostics, null, 2)}
                </pre>
              </>
            ) : (
              <div className="text-[12px] text-[var(--fc-text-muted)]">
                Runtime diagnostics are available inside the Android app.
              </div>
            )}
          </div>

          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                  Optional C/C++ Toolchain (clang &amp; make)
                </div>
                <div className="text-[11.5px] text-[var(--fc-text-muted)]">
                  Kept optional (~300 MB) so first-run setup stays fast. Updates FREECODE_ENV.md automatically.
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] font-semibold border shrink-0 ${
                  diagnostics?.hasClang && diagnostics?.hasMake
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/35"
                    : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
                }`}
              >
                {diagnostics?.hasClang && diagnostics?.hasMake ? "Installed" : "Optional"}
              </span>
            </div>

            {toolchainState.status === "installing" && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--fc-text-secondary)] fc-mono">
                  <span className="truncate pr-2">{toolchainState.message}</span>
                  <span>{toolchainState.progress}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--fc-bg-elevated)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--fc-accent)] transition-all duration-200"
                    style={{ width: `${Math.max(4, toolchainState.progress)}%` }}
                  />
                </div>
              </div>
            )}

            {toolchainState.status === "error" && toolchainState.message && (
              <div className="text-[11.5px] text-[var(--fc-danger)] bg-[var(--fc-danger-soft)] px-2.5 py-2 rounded-[var(--fc-radius-sm)]">
                {toolchainState.message}
              </div>
            )}

            <button
              type="button"
              disabled={toolchainState.status === "installing" || Boolean(diagnostics?.hasClang && diagnostics?.hasMake)}
              onClick={() => {
                setToolchainState({ status: "installing", message: "Starting clang & make installer...", progress: 2 });
                nativeBridge.installCppToolchain();
              }}
              className="fc-tap-target fc-focus-ring w-full py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-50"
            >
              {diagnostics?.hasClang && diagnostics?.hasMake
                ? "C/C++ Toolchain Installed"
                : toolchainState.status === "installing"
                  ? "Installing clang & make..."
                  : "Install clang / make"}
            </button>
          </div>

          <form
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              if (!searchQuery.trim()) return;
              try {
                const res = await opencodeClient.runWebSearch(searchQuery.trim());
                setSearchResult(JSON.stringify(res, null, 2));
              } catch (err) {
                setSearchResult((err as Error).message);
              }
            }}
            className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2"
          >
            <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
              Direct WebSearch ({searchProviders.length} providers)
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Query FREE-CODE websearch..."
                aria-label="Web search query"
                className="fc-focus-ring flex-1 min-h-[42px] px-3 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
              />
              <button
                type="submit"
                className="fc-tap-target fc-focus-ring px-3 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] inline-flex items-center gap-1 text-[12px] font-semibold"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Go</span>
              </button>
            </div>
            {searchResult && (
              <pre className="fc-selectable fc-mono text-[11px] max-h-40 overflow-y-auto p-2 rounded bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]">
                {searchResult}
              </pre>
            )}
          </form>

          {projects.length > 0 && (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 text-[12px] text-[var(--fc-text-secondary)]">
              Projects registered: {projects.length}
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="DevTools, Git & Config"
        subtitle="VCS, config, flags, automations & runtime"
        headerActions={headerActions}
      >
        {body}
      </FullScreenView>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="DevTools, Git & Config"
      subtitle="VCS, config, flags, automations & runtime"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3">
        <div className="flex justify-end">{headerActions}</div>
        {body}
      </div>
    </Modal>
  );
};
