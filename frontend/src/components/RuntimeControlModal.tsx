import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Play, Plus, RefreshCw, Square, Trash2 } from "lucide-react";
import { TerminalGlyph, TerminalLogo } from "./ui/TerminalLogo";
import { opencodeClient } from "../api/opencodeClient";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

export type RuntimeTab = "terminal" | "shells" | "jobs";

interface RuntimeControlModalProps {
  open: boolean;
  initialTab?: RuntimeTab;
  activeSessionId: string | null;
  onClose: () => void;
  onOpenFullTerminal?: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const RuntimeControlModal: React.FC<RuntimeControlModalProps> = ({
  open,
  initialTab = "terminal",
  activeSessionId,
  onClose,
  onOpenFullTerminal,
  onToast,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 900 : true,
  );
  const [tab, setTab] = useState<RuntimeTab>(initialTab);
  const [loading, setLoading] = useState(false);

  // PTY state
  const [ptys, setPtys] = useState<Array<{ id: string; title: string; command: string; status: string; pid: number; exitCode?: number }>>([]);
  const [activePtyId, setActivePtyId] = useState<string | null>(null);
  const [termOutput, setTermOutput] = useState("");
  const [termInput, setTermInput] = useState("");
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const termEndRef = useRef<HTMLDivElement | null>(null);

  // Shells state
  const [shells, setShells] = useState<Array<{ id: string; status: string; command: string; cwd: string; exit?: number }>>([]);
  const [shellCmd, setShellCmd] = useState("");
  const [selectedShellId, setSelectedShellId] = useState<string | null>(null);
  const [shellOut, setShellOut] = useState("");

  // Jobs state
  const [jobs, setJobs] = useState<Array<{ id: string; kind?: string; title?: string; status: string; command?: string; sessionID?: string }>>([]);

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
      const [pList, sList, jList] = await Promise.all([
        opencodeClient.listPtys().catch(() => []),
        opencodeClient.listShells().catch(() => []),
        opencodeClient.listJobs(activeSessionId || undefined).catch(() => []),
      ]);
      setPtys(pList);
      setShells(sList);
      setJobs(jList);
    } finally {
      setLoading(false);
    }
  }, [activeSessionId]);

  useEffect(() => {
    if (!open) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }
    void refreshAll();
  }, [open, refreshAll]);

  useEffect(() => {
    termEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [termOutput]);

  const connectPty = async (ptyId: string) => {
    wsRef.current?.close();
    setActivePtyId(ptyId);
    setTermOutput("");
    setWsConnected(false);
    try {
      const ticket = await opencodeClient.createPtyConnectToken(ptyId);
      const url = opencodeClient.getPtyWebSocketUrl(ptyId, ticket);
      const ws = new WebSocket(url);
      wsRef.current = ws;
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setWsConnected(false);
      ws.onmessage = (ev) => {
        const chunk = typeof ev.data === "string" ? ev.data : "";
        if (chunk) setTermOutput((prev) => (prev + chunk).slice(-32000));
      };
    } catch (err) {
      onToast(`PTY connect failed: ${(err as Error).message}`, "danger");
    }
  };

  const handleCreatePty = async () => {
    try {
      const created = await opencodeClient.createPty({ title: "FREE-CODE Terminal" });
      await refreshAll();
      await connectPty(created.id);
      onToast("Terminal started", "success");
    } catch (err) {
      onToast(`Terminal create failed: ${(err as Error).message}`, "danger");
    }
  };

  const handleSendPty = (raw: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(raw);
    } else {
      onToast("Connect to a terminal first", "caution");
    }
  };

  const handleRunShell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shellCmd.trim()) return;
    try {
      const created = await opencodeClient.createShell(shellCmd.trim());
      setShellCmd("");
      setSelectedShellId(created.id);
      await refreshAll();
      const out = await opencodeClient.readShellOutput(created.id).catch(() => ({ text: "" }));
      setShellOut(out.text);
      onToast("Background shell started", "success");
    } catch (err) {
      onToast(`Shell failed: ${(err as Error).message}`, "danger");
    }
  };

  const headerActions = (
    <button
      type="button"
      aria-label="Refresh runtime panels"
      onClick={() => void refreshAll()}
      className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)]"
    >
      <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
    </button>
  );

  const body = (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] p-1 border border-[var(--fc-border)]">
        {[
          { value: "terminal" as const, label: `Terminal (${ptys.length})`, Icon: TerminalGlyph },
          { value: "shells" as const, label: `Shells (${shells.length})`, Icon: Play },
          { value: "jobs" as const, label: `Jobs (${jobs.length})`, Icon: Activity },
        ].map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`fc-tap-target fc-focus-ring flex items-center justify-center gap-1.5 px-2 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium ${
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

      {/* PTY TERMINAL */}
      {tab === "terminal" && (
        <div className="space-y-3">
          {onOpenFullTerminal && (
            <button
              type="button"
              onClick={onOpenFullTerminal}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[13px] font-semibold"
            >
              <TerminalLogo size={16} animated={wsConnected} />
              <span>Open Full-Screen Interactive Terminal</span>
            </button>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCreatePty()}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>New Terminal</span>
            </button>
            <span className="text-[11.5px] text-[var(--fc-text-muted)]">
              {wsConnected ? "Live WebSocket connected" : "Disconnected"}
            </span>
          </div>

          {ptys.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {ptys.map((p) => (
                <div key={p.id} className="inline-flex items-center rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => void connectPty(p.id)}
                    className={`px-2.5 py-1 text-[11.5px] font-medium ${
                      activePtyId === p.id ? "text-[var(--fc-accent)] bg-[var(--fc-accent-soft)]" : "text-[var(--fc-text-primary)]"
                    }`}
                  >
                    {p.title || p.id.slice(0, 8)} · {p.status}
                  </button>
                  <button
                    type="button"
                    aria-label={`Close terminal ${p.title || p.id}`}
                    onClick={async () => {
                      await opencodeClient.removePty(p.id).catch(() => {});
                      if (activePtyId === p.id) {
                        wsRef.current?.close();
                        setActivePtyId(null);
                      }
                      void refreshAll();
                    }}
                    className="px-1.5 py-1 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] border-l border-[var(--fc-border-subtle)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[#0A0D12] p-3 fc-mono text-[12px] text-[#E6EDF3] h-64 overflow-y-auto fc-selectable whitespace-pre-wrap break-words">
            {termOutput || "Tap 'New Terminal' or select a PTY session to begin."}
            <div ref={termEndRef} />
          </div>

          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              handleSendPty(termInput + "\n");
              setTermInput("");
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={termInput}
              onChange={(e) => setTermInput(e.target.value)}
              placeholder="Type command and press Enter..."
              aria-label="Terminal input"
              className="fc-focus-ring flex-1 min-h-[44px] px-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
            <button
              type="button"
              onClick={() => handleSendPty("\u0003")}
              className="fc-tap-target fc-focus-ring px-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[var(--fc-danger)] text-[11.5px] font-semibold"
            >
              Ctrl+C
            </button>
            <button
              type="submit"
              className="fc-tap-target fc-focus-ring px-3.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold"
            >
              Run
            </button>
          </form>
        </div>
      )}

      {/* BACKGROUND SHELLS */}
      {tab === "shells" && (
        <div className="space-y-3">
          <form noValidate onSubmit={handleRunShell} className="flex gap-2">
            <input
              type="text"
              value={shellCmd}
              onChange={(e) => setShellCmd(e.target.value)}
              placeholder="Spawn background shell command..."
              aria-label="Shell command"
              className="fc-focus-ring flex-1 min-h-[44px] px-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] fc-mono text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
            <button
              type="submit"
              disabled={!shellCmd.trim()}
              className="fc-tap-target fc-focus-ring px-3.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-40"
            >
              Spawn
            </button>
          </form>

          {shells.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No active background shells.
            </div>
          ) : (
            <div className="space-y-2">
              {shells.map((sh) => (
                <div
                  key={sh.id}
                  className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      setSelectedShellId(sh.id);
                      const out = await opencodeClient.readShellOutput(sh.id).catch(() => ({ text: "" }));
                      setShellOut(out.text);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="fc-mono text-[12.5px] font-semibold text-[var(--fc-text-primary)] truncate">
                      $ {sh.command}
                    </div>
                    <div className="text-[11px] text-[var(--fc-text-muted)] truncate">
                      {sh.status} · {sh.cwd}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Kill shell ${sh.id}`}
                    onClick={async () => {
                      await opencodeClient.removeShell(sh.id).catch(() => {});
                      if (selectedShellId === sh.id) setSelectedShellId(null);
                      void refreshAll();
                    }}
                    className="fc-tap-target fc-focus-ring px-2.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {selectedShellId && (
            <pre className="fc-selectable fc-mono fc-scroll-x max-h-56 overflow-y-auto p-3 rounded-[var(--fc-radius-md)] bg-[#0A0D12] border border-[var(--fc-border)] text-[12px] text-[#E6EDF3] whitespace-pre-wrap break-words">
              {shellOut || "(no output yet)"}
            </pre>
          )}
        </div>
      )}

      {/* BACKGROUND JOBS */}
      {tab === "jobs" && (
        <div className="space-y-2.5">
          {jobs.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No background jobs running.
            </div>
          ) : (
            jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                    {job.title || job.command || job.id}
                  </div>
                  <div className="text-[11px] fc-mono text-[var(--fc-text-muted)]">
                    {job.kind || "job"} · {job.status}
                  </div>
                </div>
                {job.status === "running" && (
                  <button
                    type="button"
                    aria-label={`Cancel job ${job.id}`}
                    onClick={async () => {
                      await opencodeClient.cancelJob(job.id).catch(() => {});
                      onToast("Cancelled background job", "caution");
                      void refreshAll();
                    }}
                    className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] text-[var(--fc-danger)] text-[12px] font-medium"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            ))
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
        title="Terminal, Shells & Jobs"
        subtitle="Live PTY, background commands & jobs"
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
      title="Terminal, Shells & Jobs"
      subtitle="Live PTY, background commands & jobs"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3">
        <div className="flex justify-end">{headerActions}</div>
        {body}
      </div>
    </Modal>
  );
};
