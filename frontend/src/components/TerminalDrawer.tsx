import React, { useCallback, useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import {
  Keyboard,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { nativeBridge } from "../bridge/nativeBridge";
import { CustomSwitch } from "./ui/CustomSwitch";
import { Modal } from "./ui/Modal";
import { SlideOverDrawer } from "./ui/SlideOverDrawer";

export interface TerminalPreferences {
  logLevel: "off" | "normal" | "debug" | "verbose";
  keyLogging: boolean;
  pluginErrorNotifications: boolean;
  crashReportNotifications: boolean;
  softKeyboardEnabled: boolean;
  softKeyboardOnlyIfNoHardware: boolean;
  marginAdjustment: boolean;
}

interface PtyItem {
  id: string;
  title: string;
  command: string;
  status: string;
  pid: number;
  exitCode?: number;
}

interface TerminalDrawerProps {
  open: boolean;
  onClose: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

const EXTRA_KEYS_ROW_1 = [
  { label: "ESC", seq: "\x1b" },
  { label: "/", seq: "/" },
  { label: "-", seq: "-" },
  { label: "HOME", seq: "\x1b[H" },
  { label: "↑", seq: "\x1b[A" },
  { label: "END", seq: "\x1b[F" },
  { label: "PGUP", seq: "\x1b[5~" },
];

const EXTRA_KEYS_ROW_2 = [
  { label: "TAB", seq: "\t" },
  { label: "CTRL", modifier: "ctrl" as const },
  { label: "ALT", modifier: "alt" as const },
  { label: "←", seq: "\x1b[D" },
  { label: "↓", seq: "\x1b[B" },
  { label: "→", seq: "\x1b[C" },
  { label: "PGDN", seq: "\x1b[6~" },
];

const LOG_LEVELS: Array<{ value: TerminalPreferences["logLevel"]; label: string }> = [
  { value: "off", label: "Off" },
  { value: "normal", label: "Normal" },
  { value: "debug", label: "Debug" },
  { value: "verbose", label: "Verbose" },
];

export const TerminalDrawer: React.FC<TerminalDrawerProps> = ({ open, onClose, onToast }) => {
  const [ptys, setPtys] = useState<PtyItem[]>([]);
  const [activePtyId, setActivePtyId] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ctrlActive, setCtrlActive] = useState(false);
  const [altActive, setAltActive] = useState(false);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<PtyItem | null>(null);
  const [renameText, setRenameText] = useState("");
  const [prefs, setPrefs] = useState<TerminalPreferences>(() =>
    nativeBridge.getTerminalPreferences(),
  );

  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const ctrlRef = useRef(false);
  const altRef = useRef(false);
  const keyLogRef = useRef(prefs.keyLogging);
  const activePtyIdRef = useRef<string | null>(null);

  ctrlRef.current = ctrlActive;
  altRef.current = altActive;
  keyLogRef.current = prefs.keyLogging;
  activePtyIdRef.current = activePtyId;

  const updatePref = <K extends keyof TerminalPreferences>(
    key: K,
    value: TerminalPreferences[K],
  ) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      nativeBridge.saveTerminalPreferences(next);
      return next;
    });
  };

  useEffect(() => {
    const onNativePrefs = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<TerminalPreferences>>).detail;
      if (detail && typeof detail === "object") {
        setPrefs((prev) => ({ ...prev, ...detail }));
      }
    };
    window.addEventListener("freecode:terminal-prefs-changed", onNativePrefs);
    return () => window.removeEventListener("freecode:terminal-prefs-changed", onNativePrefs);
  }, []);

  const sendRawToPty = useCallback((raw: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      if (keyLogRef.current) {
        // Key logging stays local in memory/console only when explicitly opted in by user
        console.debug("[fc-term:key]", raw.length);
      }
      ws.send(raw);
    }
  }, []);

  const fitAndSyncSize = useCallback(() => {
    const fit = fitRef.current;
    const term = termRef.current;
    const ptyId = activePtyIdRef.current;
    if (!fit || !term) return;
    try {
      fit.fit();
      if (ptyId && term.cols > 0 && term.rows > 0) {
        void opencodeClient.updatePty(ptyId, { size: { cols: term.cols, rows: term.rows } }).catch(() => {});
      }
    } catch {
      // Ignore layout fit errors during mount/unmount or jsdom tests
    }
  }, []);

  const connectPty = useCallback(
    async (ptyId: string) => {
      wsRef.current?.close();
      wsRef.current = null;
      setActivePtyId(ptyId);
      setConnected(false);
      termRef.current?.reset();
      try {
        const ticket = await opencodeClient.createPtyConnectToken(ptyId);
        const url = opencodeClient.getPtyWebSocketUrl(ptyId, ticket);
        const ws = new WebSocket(url);
        wsRef.current = ws;
        ws.onopen = () => {
          setConnected(true);
          setTimeout(fitAndSyncSize, 40);
        };
        ws.onclose = () => {
          setConnected(false);
        };
        ws.onerror = () => {
          setConnected(false);
        };
        ws.onmessage = (ev) => {
          const chunk = typeof ev.data === "string" ? ev.data : "";
          if (chunk) termRef.current?.write(chunk);
        };
      } catch (err) {
        onToast(`Terminal connect failed: ${(err as Error).message}`, "danger");
      }
    },
    [fitAndSyncSize, onToast],
  );

  const loadPtys = useCallback(
    async (autoCreate = false) => {
      setLoading(true);
      try {
        let list = await opencodeClient.listPtys().catch(() => []);
        if (list.length === 0 && autoCreate) {
          const created = await opencodeClient.createPty({ title: "Shell 1" });
          list = [created];
        }
        setPtys(list);
        if (list.length > 0 && (!activePtyIdRef.current || !list.some((p) => p.id === activePtyIdRef.current))) {
          void connectPty(list[0].id);
        }
      } catch (err) {
        onToast(`Could not load terminal sessions: ${(err as Error).message}`, "danger");
      } finally {
        setLoading(false);
      }
    },
    [connectPty, onToast],
  );

  // Initialize xterm instance when drawer opens
  useEffect(() => {
    if (!open || !hostRef.current) return;
    let term: XTerm | null = null;
    try {
      term = new XTerm({
        cursorBlink: true,
        cursorStyle: "bar",
        fontFamily: '"Roboto Mono", ui-monospace, monospace',
        fontSize: 13,
        lineHeight: 1.25,
        scrollback: 5000,
        convertEol: false,
        theme: {
          background: "#171310",
          foreground: "#F7F2EC",
          cursor: "#E96824",
          cursorAccent: "#FFFFFF",
          selectionBackground: "rgba(233, 104, 36, 0.35)",
          black: "#1F1A16",
          red: "#DF665D",
          green: "#4CA474",
          yellow: "#E5AC48",
          blue: "#6B9FD4",
          magenta: "#C48BD4",
          cyan: "#58B9B9",
          white: "#EDE6DE",
          brightBlack: "#756D64",
          brightRed: "#F28B82",
          brightGreen: "#7ED3A5",
          brightYellow: "#F6C86E",
          brightBlue: "#93C0EB",
          brightMagenta: "#DCA8EB",
          brightCyan: "#86D8D8",
          brightWhite: "#FFFFFF",
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      term.open(hostRef.current);
      term.onData((data) => {
        let outgoing = data;
        if (ctrlRef.current && data.length === 1) {
          const code = data.toUpperCase().charCodeAt(0);
          if (code >= 64 && code <= 95) outgoing = String.fromCharCode(code - 64);
          setCtrlActive(false);
        }
        if (altRef.current && outgoing.length > 0) {
          outgoing = `\x1b${outgoing}`;
          setAltActive(false);
        }
        sendRawToPty(outgoing);
      });
      termRef.current = term;
      fitRef.current = fit;
      setTimeout(fitAndSyncSize, 60);
    } catch {
      // jsdom / canvas-less fallback
    }

    const onResize = () => fitAndSyncSize();
    window.addEventListener("resize", onResize);
    const ro =
      typeof ResizeObserver !== "undefined" && hostRef.current
        ? new ResizeObserver(() => fitAndSyncSize())
        : null;
    if (ro && hostRef.current) ro.observe(hostRef.current);

    void loadPtys(true);

    return () => {
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
      term?.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [open, fitAndSyncSize, loadPtys, sendRawToPty]);

  const handleCreatePty = async () => {
    try {
      const created = await opencodeClient.createPty({ title: `Shell ${ptys.length + 1}` });
      setPtys((prev) => [...prev, created]);
      await connectPty(created.id);
      setSwitcherOpen(false);
      onToast(`Started ${created.title || "new session"}`, "success");
    } catch (err) {
      onToast(`Failed to create session: ${(err as Error).message}`, "danger");
    }
  };

  const handleKillPty = async (pty: PtyItem) => {
    try {
      await opencodeClient.removePty(pty.id);
      const remaining = ptys.filter((p) => p.id !== pty.id);
      setPtys(remaining);
      if (activePtyId === pty.id) {
        if (remaining.length > 0) {
          await connectPty(remaining[0].id);
        } else {
          wsRef.current?.close();
          setActivePtyId(null);
          setConnected(false);
          termRef.current?.clear();
        }
      }
      onToast(`Closed ${pty.title || pty.id}`, "caution");
    } catch (err) {
      onToast(`Failed to close session: ${(err as Error).message}`, "danger");
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameText.trim()) return;
    try {
      await opencodeClient.updatePty(renameTarget.id, { title: renameText.trim() });
      setPtys((prev) =>
        prev.map((p) => (p.id === renameTarget.id ? { ...p, title: renameText.trim() } : p)),
      );
      setRenameTarget(null);
      setRenameText("");
      onToast("Session renamed", "success");
    } catch (err) {
      onToast(`Rename failed: ${(err as Error).message}`, "danger");
    }
  };

  const handleExtraKey = (item: { label: string; seq?: string; modifier?: "ctrl" | "alt" }) => {
    if (item.modifier === "ctrl") {
      setCtrlActive((v) => !v);
      return;
    }
    if (item.modifier === "alt") {
      setAltActive((v) => !v);
      return;
    }
    if (item.seq) {
      let seq = item.seq;
      if (altActive) {
        seq = `\x1b${seq}`;
        setAltActive(false);
      }
      if (ctrlActive && seq.length === 1) {
        const code = seq.toUpperCase().charCodeAt(0);
        if (code >= 64 && code <= 95) seq = String.fromCharCode(code - 64);
        setCtrlActive(false);
      }
      sendRawToPty(seq);
      termRef.current?.focus();
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="FREE-CODE Terminal"
      className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full bg-[#171310] text-[#F7F2EC] fc-slide-over-enter"
      style={{ paddingTop: "var(--fc-safe-top, 0px)" }}
    >
      {/* Terminal Top Bar */}
      <header className="flex items-center justify-between gap-2 px-2.5 h-12 border-b border-[#362D26] bg-[#1B1612] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            aria-label="Close terminal"
            onClick={onClose}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[#BFB5AA] hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              connected ? "bg-[#4CA474]" : "bg-[#E5AC48] animate-pulse"
            }`}
          />
          <span className="text-[13px] font-semibold fc-mono truncate">
            {ptys.find((p) => p.id === activePtyId)?.title || "FREE-CODE Terminal"}
          </span>
        </div>

        {/* Multi-session quick strip */}
        <div className="flex items-center gap-1 overflow-x-auto max-w-[40%]">
          {ptys.slice(0, 4).map((p, idx) => (
            <button
              key={p.id}
              type="button"
              aria-label={`Switch to terminal session ${idx + 1}`}
              onClick={() => void connectPty(p.id)}
              className={`fc-focus-ring px-2 py-1 rounded-[6px] text-[11px] fc-mono font-semibold border shrink-0 ${
                activePtyId === p.id
                  ? "bg-[#E96824] border-[#E96824] text-white"
                  : "bg-[#2A231E] border-[#362D26] text-[#BFB5AA]"
              }`}
            >
              [{idx + 1}]
            </button>
          ))}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            aria-label="Toggle soft keyboard focus"
            onClick={() => {
              if (prefs.softKeyboardEnabled) termRef.current?.focus();
            }}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[#BFB5AA] hover:text-white"
          >
            <Keyboard className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Open terminal session switcher"
            onClick={() => setSwitcherOpen(true)}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[#BFB5AA] hover:text-white"
          >
            <Layers className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Open terminal settings"
            onClick={() => setSettingsOpen(true)}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[#BFB5AA] hover:text-white"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* xterm viewport */}
      <div
        className={`flex-1 min-h-0 w-full overflow-hidden bg-[#171310] ${
          prefs.marginAdjustment ? "px-2 py-1.5" : "p-0"
        }`}
      >
        <div
          ref={hostRef}
          onClick={() => {
            if (prefs.softKeyboardEnabled) termRef.current?.focus();
          }}
          className="h-full w-full"
        />
      </div>

      {/* Custom DZ Ember Extra-Keys Bar */}
      <div
        aria-label="Terminal extra keys"
        className="shrink-0 bg-[#1B1612] border-t border-[#362D26] px-1 py-1 space-y-1 select-none"
        style={{ paddingBottom: "max(4px, var(--fc-safe-bottom, 0px))" }}
      >
        {[EXTRA_KEYS_ROW_1, EXTRA_KEYS_ROW_2].map((row, rIdx) => (
          <div key={rIdx} className="grid grid-cols-7 gap-1">
            {row.map((item) => {
              const isActiveMod =
                (item.modifier === "ctrl" && ctrlActive) ||
                (item.modifier === "alt" && altActive);
              return (
                <button
                  key={item.label}
                  type="button"
                  aria-label={`Terminal key ${item.label}`}
                  aria-pressed={item.modifier ? isActiveMod : undefined}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleExtraKey(item);
                  }}
                  className={`fc-focus-ring min-h-[40px] rounded-[7px] text-[11px] fc-mono font-semibold border transition-colors ${
                    isActiveMod
                      ? "bg-[#E96824] border-[#F47B32] text-white"
                      : "bg-[#2A231E] border-[#362D26] text-[#F7F2EC] active:bg-[#E96824]/30"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Multi-Session Switcher Slide-Over */}
      <SlideOverDrawer
        open={switcherOpen}
        title="Terminal Sessions"
        subtitle={`${ptys.length} active shell session(s)`}
        onClose={() => setSwitcherOpen(false)}
      >
        <div className="space-y-3 pb-6">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleCreatePty()}
              className="fc-tap-target fc-focus-ring flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>New Session</span>
            </button>
            <button
              type="button"
              aria-label="Refresh terminal sessions"
              onClick={() => void loadPtys(false)}
              className="fc-tap-target fc-focus-ring px-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {ptys.length === 0 ? (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-5 text-center text-[13px] text-[var(--fc-text-muted)]">
              No active terminal sessions yet.
            </div>
          ) : (
            ptys.map((p, idx) => (
              <div
                key={p.id}
                className={`rounded-[var(--fc-radius-md)] border p-3 flex items-center justify-between gap-2 ${
                  activePtyId === p.id
                    ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/45"
                    : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    void connectPty(p.id);
                    setSwitcherOpen(false);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                    [{idx + 1}] {p.title || p.id}
                  </div>
                  <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate">
                    PID {p.pid} · {p.status}
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Rename terminal ${p.title || p.id}`}
                    onClick={() => {
                      setRenameTarget(p);
                      setRenameText(p.title || "");
                    }}
                    className="fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Close terminal ${p.title || p.id}`}
                    onClick={() => void handleKillPty(p)}
                    className="fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </SlideOverDrawer>

      {/* Custom FREE-CODE Terminal Settings Slide-Over */}
      <SlideOverDrawer
        open={settingsOpen}
        title="FREE-CODE Terminal Settings"
        subtitle="Synced with Android SharedPreferences"
        onClose={() => setSettingsOpen(false)}
      >
        <div className="space-y-4 pb-6">
          <div className="space-y-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5">
            <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">Log Level</div>
            <div className="grid grid-cols-4 gap-1.5">
              {LOG_LEVELS.map((lvl) => (
                <button
                  key={lvl.value}
                  type="button"
                  aria-pressed={prefs.logLevel === lvl.value}
                  onClick={() => updatePref("logLevel", lvl.value)}
                  className={`fc-tap-target fc-focus-ring rounded-[var(--fc-radius-sm)] border text-[12px] font-semibold ${
                    prefs.logLevel === lvl.value
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                      : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5">
            <CustomSwitch
              label="Terminal Key Logging"
              description="Log key input lengths for debugging inside console"
              checked={prefs.keyLogging}
              onChange={(v) => updatePref("keyLogging", v)}
            />
            <CustomSwitch
              label="Plugin Error Notifications"
              description="Surface plugin error toasts inside terminal view"
              checked={prefs.pluginErrorNotifications}
              onChange={(v) => updatePref("pluginErrorNotifications", v)}
            />
            <CustomSwitch
              label="Crash Report Notifications"
              description="Alert when a shell session terminates unexpectedly"
              checked={prefs.crashReportNotifications}
              onChange={(v) => updatePref("crashReportNotifications", v)}
            />
            <CustomSwitch
              label="Soft Keyboard Enabled"
              description="Show on-screen keyboard when tapping terminal surface"
              checked={prefs.softKeyboardEnabled}
              onChange={(v) => updatePref("softKeyboardEnabled", v)}
            />
            <CustomSwitch
              label="Soft Keyboard Only If No Hardware"
              description="Suppress soft keyboard when an external keyboard is attached"
              checked={prefs.softKeyboardOnlyIfNoHardware}
              onChange={(v) => updatePref("softKeyboardOnlyIfNoHardware", v)}
            />
            <CustomSwitch
              label="Terminal Margin Adjustment"
              description="Add comfortable edge padding around terminal viewport"
              checked={prefs.marginAdjustment}
              onChange={(v) => {
                updatePref("marginAdjustment", v);
                setTimeout(fitAndSyncSize, 40);
              }}
            />
          </div>
        </div>
      </SlideOverDrawer>

      {/* Custom Rename Modal (zero Android AlertDialog) */}
      <Modal
        open={Boolean(renameTarget)}
        title="Rename Terminal Session"
        onClose={() => setRenameTarget(null)}
      >
        <form noValidate onSubmit={(e) => void handleRenameSubmit(e)} className="space-y-3">
          <input
            type="text"
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            placeholder="Session name"
            aria-label="New terminal session name"
            className="fc-focus-ring w-full min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)]"
          />
          <button
            type="submit"
            className="fc-tap-target fc-focus-ring w-full py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold"
          >
            Save Name
          </button>
        </form>
      </Modal>
    </div>
  );
};
