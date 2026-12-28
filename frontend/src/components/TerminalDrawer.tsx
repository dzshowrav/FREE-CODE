import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import {
  ArrowDown,
  Check,
  Clipboard,
  Copy,
  Keyboard,
  Layers,
  Link2,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Share2,
  Square,
  TextSelect,
  Trash2,
  X,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { nativeBridge } from "../bridge/nativeBridge";
import { triggerHaptic } from "../utils/haptics";
import { CustomSwitch } from "./ui/CustomSwitch";
import { Modal } from "./ui/Modal";
import { SlideOverDrawer } from "./ui/SlideOverDrawer";
import { TerminalLogo } from "./ui/TerminalLogo";

export type TerminalThemePreset = "ember-dark" | "oled" | "ember-light" | "catppuccin";
export type TerminalCursorStyle = "underline" | "block" | "bar";

export interface TerminalPreferences {
  logLevel: "off" | "normal" | "debug" | "verbose";
  keyLogging: boolean;
  pluginErrorNotifications: boolean;
  crashReportNotifications: boolean;
  softKeyboardEnabled: boolean;
  softKeyboardOnlyIfNoHardware: boolean;
  marginAdjustment: boolean;
  fontSize: number;
  themePreset: TerminalThemePreset;
  cursorStyle: TerminalCursorStyle;
  cursorBlink: boolean;
  promptStyle?: "powerline" | "classic";
  nerdFontIcons?: boolean;
  cleanLs?: boolean;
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

const EXTRA_KEYS_PAGE_2_ROW_1 = [
  { label: "|", seq: "|" },
  { label: "~", seq: "~" },
  { label: "&&", seq: "&&" },
  { label: ">", seq: ">" },
  { label: '"', seq: '"' },
  { label: "'", seq: "'" },
  { label: "^C", seq: "\x03" },
];

const EXTRA_KEYS_PAGE_2_ROW_2 = [
  { label: "`", seq: "`" },
  { label: "$", seq: "$" },
  { label: "=", seq: "=" },
  { label: ":", seq: ":" },
  { label: "\\", seq: "\\" },
  { label: "^D", seq: "\x04" },
  { label: "^L", seq: "\x0c" },
];

const TERMINAL_THEMES: Record<
  TerminalThemePreset,
  {
    label: string;
    surfaceBg: string;
    chromeBg: string;
    border: string;
    text: string;
    muted: string;
    keyBg: string;
    xterm: {
      background: string;
      foreground: string;
      cursor: string;
      cursorAccent: string;
      selectionBackground: string;
      black: string;
      red: string;
      green: string;
      yellow: string;
      blue: string;
      magenta: string;
      cyan: string;
      white: string;
      brightBlack: string;
      brightRed: string;
      brightGreen: string;
      brightYellow: string;
      brightBlue: string;
      brightMagenta: string;
      brightCyan: string;
      brightWhite: string;
    };
  }
> = {
  "ember-dark": {
    label: "Ember",
    surfaceBg: "radial-gradient(ellipse at top, #1F1914 0%, #15110E 70%, #120E0B 100%)",
    chromeBg: "rgba(27, 22, 18, 0.92)",
    border: "#362D26",
    text: "#F7F2EC",
    muted: "#BFB5AA",
    keyBg: "#2A231E",
    xterm: {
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
  },
  oled: {
    label: "OLED",
    surfaceBg: "#000000",
    chromeBg: "rgba(10, 10, 10, 0.95)",
    border: "#26211E",
    text: "#F5F2EE",
    muted: "#A69B90",
    keyBg: "#151210",
    xterm: {
      background: "#000000",
      foreground: "#F5F2EE",
      cursor: "#F47B32",
      cursorAccent: "#000000",
      selectionBackground: "rgba(244, 123, 50, 0.38)",
      black: "#000000",
      red: "#FF6E67",
      green: "#5AF78E",
      yellow: "#F4F99D",
      blue: "#66A3FF",
      magenta: "#FF92D0",
      cyan: "#6EE7E7",
      white: "#E8E2DA",
      brightBlack: "#6E6760",
      brightRed: "#FF948E",
      brightGreen: "#8BFBB1",
      brightYellow: "#FFFFB5",
      brightBlue: "#99C2FF",
      brightMagenta: "#FFB8E1",
      brightCyan: "#A5F3FC",
      brightWhite: "#FFFFFF",
    },
  },
  "ember-light": {
    label: "Ivory",
    surfaceBg: "linear-gradient(180deg, #FAF7F2 0%, #F3EDE3 100%)",
    chromeBg: "rgba(243, 238, 230, 0.94)",
    border: "#DFD5C8",
    text: "#29251F",
    muted: "#756D64",
    keyBg: "#FFFFFF",
    xterm: {
      background: "#FAF7F2",
      foreground: "#29251F",
      cursor: "#E96824",
      cursorAccent: "#FAF7F2",
      selectionBackground: "rgba(233, 104, 36, 0.24)",
      black: "#29251F",
      red: "#C94B43",
      green: "#2F7A52",
      yellow: "#B47A16",
      blue: "#35649C",
      magenta: "#8C4FA0",
      cyan: "#23787B",
      white: "#DCD0C3",
      brightBlack: "#756D64",
      brightRed: "#DF665D",
      brightGreen: "#39845B",
      brightYellow: "#D69A32",
      brightBlue: "#527EAB",
      brightMagenta: "#A96BBD",
      brightCyan: "#35989B",
      brightWhite: "#FFFFFF",
    },
  },
  catppuccin: {
    label: "Mocha",
    surfaceBg: "radial-gradient(ellipse at top, #242130 0%, #1B1926 75%, #16141F 100%)",
    chromeBg: "rgba(27, 25, 38, 0.92)",
    border: "#363347",
    text: "#CDD6F4",
    muted: "#A6ADC8",
    keyBg: "#282538",
    xterm: {
      background: "#1B1926",
      foreground: "#CDD6F4",
      cursor: "#FAB387",
      cursorAccent: "#1B1926",
      selectionBackground: "rgba(250, 179, 135, 0.30)",
      black: "#45475A",
      red: "#F38BA8",
      green: "#A6E3A1",
      yellow: "#F9E2AF",
      blue: "#89B4FA",
      magenta: "#F5C2E7",
      cyan: "#94E2D5",
      white: "#BAC2DE",
      brightBlack: "#6C7086",
      brightRed: "#F38BA8",
      brightGreen: "#A6E3A1",
      brightYellow: "#F9E2AF",
      brightBlue: "#89B4FA",
      brightMagenta: "#F5C2E7",
      brightCyan: "#94E2D5",
      brightWhite: "#FFFFFF",
    },
  },
};

const MIN_TERMINAL_FONT_SIZE = 6;
const MAX_TERMINAL_FONT_SIZE = 16;

// Minimum 40% smaller than previous 13px default (13 * 0.6 = 7.8px -> 7px crisp integer)
const TERMINAL_FONT_SIZE = 7;
const TERMINAL_LINE_HEIGHT = 1.25;
const QUICK_BAR_MARGIN_PX = 8;

const clampFontSize = (v: number) =>
  Math.min(MAX_TERMINAL_FONT_SIZE, Math.max(MIN_TERMINAL_FONT_SIZE, Math.round(v)));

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
  const [moreOpen, setMoreOpen] = useState(false);
  const [quickBarAnchor, setQuickBarAnchor] = useState<{ x: number; y: number } | null>(null);
  const [quickBarPos, setQuickBarPos] = useState<{ left: number; top: number } | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [copyFlash, setCopyFlash] = useState(false);
  const [keyPage, setKeyPage] = useState<0 | 1>(0);
  const [gridSize, setGridSize] = useState<{ cols: number; rows: number }>({ cols: 0, rows: 0 });
  const [runtimeModeInfo, setRuntimeModeInfo] = useState<{
    mode: "virtual-termux" | "native-fast";
    probeOk: boolean;
    error?: string;
  } | null>(null);
  const [scrollOffsetLines, setScrollOffsetLines] = useState(0);

  useEffect(() => {
    void opencodeClient
      .getRuntimeMode()
      .then((st) => {
        if (st) setRuntimeModeInfo({ mode: st.mode, probeOk: st.probeOk, error: st.error });
      })
      .catch(() => {});
    const onRt = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: "virtual-termux" | "native-fast"; probeOk?: boolean; error?: string }>).detail;
      if (detail?.mode) {
        setRuntimeModeInfo({ mode: detail.mode, probeOk: detail.probeOk !== false, error: detail.error });
      }
    };
    window.addEventListener("freecode.runtime.updated", onRt);
    return () => window.removeEventListener("freecode.runtime.updated", onRt);
  }, []);
  const [vvMetrics, setVvMetrics] = useState<{
    height: number | null;
    offsetTop: number;
    imeOpen: boolean;
  }>({ height: null, offsetTop: 0, imeOpen: false });
  const [urlPickerOpen, setUrlPickerOpen] = useState(false);
  const [detectedUrls, setDetectedUrls] = useState<string[]>([]);
  const [keepScreenOn, setKeepScreenOn] = useState(false);
  const [prefs, setPrefs] = useState<TerminalPreferences>(() =>
    nativeBridge.getTerminalPreferences(),
  );
  const activeTheme = TERMINAL_THEMES[prefs.themePreset] ?? TERMINAL_THEMES["ember-dark"];
  const currentFontSize = clampFontSize(prefs.fontSize ?? TERMINAL_FONT_SIZE);
  const longPressTimerRef = useRef<number | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const quickBarRef = useRef<HTMLDivElement | null>(null);
  const selectModeRef = useRef(false);
  const selStartRef = useRef<{ col: number; row: number } | null>(null);
  const pinchRef = useRef<{ startDist: number; startSize: number } | null>(null);
  const fontSizeRef = useRef(currentFontSize);
  selectModeRef.current = selectMode;
  fontSizeRef.current = currentFontSize;
  const touchStateRef = useRef<{
    active: boolean;
    lastY: number;
    accumPx: number;
    moved: boolean;
    velocityY: number;
    lastTs: number;
    rafId: number | null;
  }>({ active: false, lastY: 0, accumPx: 0, moved: false, velocityY: 0, lastTs: 0, rafId: null });

  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const ctrlRef = useRef(false);
  const altRef = useRef(false);
  const keyLogRef = useRef(prefs.keyLogging);
  const activePtyIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  ctrlRef.current = ctrlActive;
  altRef.current = altActive;
  keyLogRef.current = prefs.keyLogging;
  activePtyIdRef.current = activePtyId;

  const updatePref = <K extends keyof TerminalPreferences>(
    key: K,
    value: TerminalPreferences[K],
  ) => {
    const prevValue = prefs[key];
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      nativeBridge.saveTerminalPreferences(next);
      return next;
    });
    if (key === "promptStyle" || key === "nerdFontIcons" || key === "cleanLs") {
      const patch =
        key === "promptStyle"
          ? { promptStyle: value as "powerline" | "classic" }
          : key === "nerdFontIcons"
            ? { nerdFontIcons: Boolean(value) }
            : { cleanLs: Boolean(value) };
      void opencodeClient.setTerminalStyle(patch).catch((err) => {
        setPrefs((prev) => {
          const rollback = { ...prev, [key]: prevValue };
          nativeBridge.saveTerminalPreferences(rollback);
          return rollback;
        });
        onToast((err as Error).message || "Could not sync terminal style", "danger");
      });
    }
  };

  useEffect(() => {
    if (!open) return;
    void opencodeClient
      .getTerminalStyle()
      .then((st) => {
        if (!st) return;
        setPrefs((prev) => {
          const next = {
            ...prev,
            promptStyle: st.promptStyle,
            nerdFontIcons: st.nerdFontIcons,
            cleanLs: st.cleanLs,
          };
          nativeBridge.saveTerminalPreferences(next);
          return next;
        });
      })
      .catch(() => {});
  }, [open]);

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

const HIDDEN_SCROLLBAR_THEME = {
  scrollbarSliderBackground: "transparent",
  scrollbarSliderHoverBackground: "transparent",
  scrollbarSliderActiveBackground: "transparent",
  overviewRulerBorder: "transparent",
} as const;

  const fitAndSyncSize = useCallback(() => {
    const fit = fitRef.current;
    const term = termRef.current;
    const ptyId = activePtyIdRef.current;
    if (!fit || !term) return;
    try {
      // Avoid @xterm/addon-fit's hardcoded 14px overviewRuler/scrollbar reservation
      // so the terminal fills the full screen width with zero wasted right-side strip.
      const core = (
        term as unknown as {
          _core?: {
            _renderService?: {
              dimensions?: { css?: { cell?: { width?: number; height?: number } } };
              clear?: () => void;
            };
          };
        }
      )._core;
      const cellW = core?._renderService?.dimensions?.css?.cell?.width ?? 0;
      const cellH = core?._renderService?.dimensions?.css?.cell?.height ?? 0;
      const parent = term.element?.parentElement;
      if (term.element && parent && cellW > 0 && cellH > 0) {
        const parentStyle = window.getComputedStyle(parent);
        const elStyle = window.getComputedStyle(term.element);
        const innerW =
          Math.max(0, parseFloat(parentStyle.getPropertyValue("width")) || parent.clientWidth) -
          (parseFloat(elStyle.getPropertyValue("padding-left")) || 0) -
          (parseFloat(elStyle.getPropertyValue("padding-right")) || 0);
        const innerH =
          Math.max(0, parseFloat(parentStyle.getPropertyValue("height")) || parent.clientHeight) -
          (parseFloat(elStyle.getPropertyValue("padding-top")) || 0) -
          (parseFloat(elStyle.getPropertyValue("padding-bottom")) || 0);
        const cols = Math.max(2, Math.floor(innerW / cellW));
        const rows = Math.max(1, Math.floor(innerH / cellH));
        if (term.cols !== cols || term.rows !== rows) {
          core?._renderService?.clear?.();
          term.resize(cols, rows);
        }
      } else {
        fit.fit();
      }
      if (term.cols > 0 && term.rows > 0) {
        setGridSize({ cols: term.cols, rows: term.rows });
        if (ptyId) {
          void opencodeClient.updatePty(ptyId, { size: { cols: term.cols, rows: term.rows } }).catch(() => {});
        }
      }
    } catch {
      // Ignore layout fit errors during mount/unmount or jsdom tests
    }
  }, []);

  const updateScrollBadge = useCallback((term?: XTerm | null) => {
    const t = term ?? termRef.current;
    if (!t) return;
    const buf = t.buffer.active;
    const behind = Math.max(0, buf.baseY - buf.viewportY);
    setScrollOffsetLines(behind);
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
      if (mountedRef.current) setLoading(true);
      try {
        let list = await opencodeClient.listPtys().catch(() => []);
        if (!mountedRef.current) return;
        if (list.length === 0 && autoCreate) {
          const created = await opencodeClient.createPty({ title: "Shell 1" });
          if (!mountedRef.current) return;
          list = [created];
        }
        setPtys(list);
        if (list.length > 0 && (!activePtyIdRef.current || !list.some((p) => p.id === activePtyIdRef.current))) {
          void connectPty(list[0].id);
        }
      } catch (err) {
        if (mountedRef.current) {
          onToast(`Could not load terminal sessions: ${(err as Error).message}`, "danger");
        }
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    },
    [connectPty, onToast],
  );

  const nerdFontEnabled = prefs.nerdFontIcons !== false;
  const terminalFontFamily = nerdFontEnabled
    ? '"FreeCodeNerdMono", "Roboto Mono", ui-monospace, monospace'
    : '"Roboto Mono", ui-monospace, monospace';
  const terminalFontFamilyRef = useRef(terminalFontFamily);
  terminalFontFamilyRef.current = terminalFontFamily;

  // Initialize xterm instance when drawer opens
  useEffect(() => {
    if (!open || !hostRef.current) return;
    let term: XTerm | null = null;
    try {
      term = new XTerm({
        cursorBlink: prefs.cursorBlink ?? true,
        cursorStyle: prefs.cursorStyle ?? "underline",
        fontFamily: terminalFontFamilyRef.current,
        fontSize: fontSizeRef.current,
        lineHeight: TERMINAL_LINE_HEIGHT,
        scrollback: 5000,
        convertEol: true,
        theme: { ...activeTheme.xterm, ...HIDDEN_SCROLLBAR_THEME },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      term.open(hostRef.current);
      // Handle OSC 52 write-only clipboard escape sequences emitted by gh / tmux / vim / SSH
      term.parser.registerOscHandler(52, (data) => {
        const semi = data.indexOf(";");
        if (semi === -1) return false;
        const payload = data.slice(semi + 1).trim();
        if (!payload || payload === "?") return false; // write-only for security
        try {
          const bin = atob(payload);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const text = new TextDecoder("utf-8").decode(bytes);
          if (text) {
            void nativeBridge.writeClipboard(text).then((ok) => {
              if (ok) onToast("Copied from terminal", "success");
            });
          }
          return true;
        } catch {
          return false;
        }
      });
      // Enable smooth single-finger touch scrollback, 2-finger pinch-to-zoom + compact clamped quick bar
      const hostEl = hostRef.current;
      const getLinePx = () => Math.max(8, Math.round(fontSizeRef.current * TERMINAL_LINE_HEIGHT));
      const pinchDist = (e: TouchEvent) => {
        if (e.touches.length < 2) return 0;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        return Math.hypot(dx, dy);
      };
      const clearLongPress = () => {
        if (longPressTimerRef.current !== null) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
      };
      const stopInertia = () => {
        if (touchStateRef.current.rafId !== null) {
          window.cancelAnimationFrame(touchStateRef.current.rafId);
          touchStateRef.current.rafId = null;
        }
      };
      const pointToCell = (clientX: number, clientY: number): { col: number; row: number } | null => {
        if (!term) return null;
        const screenEl = hostEl.querySelector(".xterm-screen") as HTMLElement | null;
        const rect = (screenEl ?? hostEl).getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || term.cols <= 0 || term.rows <= 0) return null;
        const col = Math.min(
          term.cols - 1,
          Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * term.cols)),
        );
        const vpRow = Math.min(
          term.rows - 1,
          Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * term.rows)),
        );
        return { col, row: term.buffer.active.viewportY + vpRow };
      };
      const selectRange = (
        a: { col: number; row: number },
        b: { col: number; row: number },
      ) => {
        if (!term) return;
        const aBeforeB = a.row < b.row || (a.row === b.row && a.col <= b.col);
        const start = aBeforeB ? a : b;
        const end = aBeforeB ? b : a;
        const len = Math.max(1, (end.row - start.row) * term.cols + (end.col - start.col) + 1);
        term.select(start.col, start.row, len);
      };
      const onTouchStart = (e: TouchEvent) => {
        if (e.touches.length === 2) {
          clearLongPress();
          stopInertia();
          pinchRef.current = { startDist: pinchDist(e), startSize: fontSizeRef.current };
          return;
        }
        if (e.touches.length !== 1) return;
        stopInertia();
        const touch = e.touches[0];
        const y = touch.clientY;
        const x = touch.clientX;
        if (selectModeRef.current) {
          clearLongPress();
          setQuickBarAnchor(null);
          const cell = pointToCell(x, y);
          if (cell) {
            selStartRef.current = cell;
            selectRange(cell, cell);
          }
          return;
        }
        touchStateRef.current = {
          active: true,
          lastY: y,
          accumPx: 0,
          moved: false,
          velocityY: 0,
          lastTs: performance.now(),
          rafId: null,
        };
        clearLongPress();
        longPressTimerRef.current = window.setTimeout(() => {
          if (!touchStateRef.current.moved) {
            const rect = viewportRef.current?.getBoundingClientRect();
            const relX = rect ? x - rect.left : x;
            const relY = rect ? y - rect.top : y;
            setQuickBarAnchor({ x: relX, y: relY });
            triggerHaptic("long_press");
          }
        }, 550);
      };
      const onTouchMove = (e: TouchEvent) => {
        if (e.touches.length === 2 && pinchRef.current) {
          const dist = pinchDist(e);
          if (pinchRef.current.startDist > 0) {
            const delta = Math.round((dist - pinchRef.current.startDist) / 28);
            const nextSize = clampFontSize(pinchRef.current.startSize + delta);
            if (nextSize !== fontSizeRef.current && term) {
              term.options.fontSize = nextSize;
              updatePref("fontSize", nextSize);
              setTimeout(fitAndSyncSize, 20);
            }
          }
          if (e.cancelable) e.preventDefault();
          return;
        }
        if (e.touches.length !== 1) return;
        if (selectModeRef.current) {
          if (selStartRef.current) {
            const cell = pointToCell(e.touches[0].clientX, e.touches[0].clientY);
            if (cell) selectRange(selStartRef.current, cell);
          }
          if (e.cancelable) e.preventDefault();
          return;
        }
        if (!touchStateRef.current.active) return;
        const y = e.touches[0].clientY;
        const now = performance.now();
        const dy = touchStateRef.current.lastY - y;
        const dt = Math.max(1, now - touchStateRef.current.lastTs);
        touchStateRef.current.lastY = y;
        touchStateRef.current.lastTs = now;
        if (Math.abs(dy) > 3) {
          touchStateRef.current.moved = true;
          clearLongPress();
          setQuickBarAnchor(null);
        }
        touchStateRef.current.velocityY = dy / dt;
        touchStateRef.current.accumPx += dy;
        const stepPx = getLinePx();
        const lines = Math.trunc(touchStateRef.current.accumPx / stepPx);
        if (lines !== 0) {
          term?.scrollLines(lines);
          updateScrollBadge(term);
          touchStateRef.current.accumPx -= lines * stepPx;
        }
        if (touchStateRef.current.moved && e.cancelable) {
          e.preventDefault();
        }
      };
      const onTouchEnd = (e: TouchEvent) => {
        if (e.touches.length < 2) pinchRef.current = null;
        clearLongPress();
        if (selectModeRef.current) {
          const hadDrag = Boolean(selStartRef.current);
          selStartRef.current = null;
          if (hadDrag && e.changedTouches.length > 0 && term?.hasSelection()) {
            const t = e.changedTouches[0];
            const rect = viewportRef.current?.getBoundingClientRect();
            setQuickBarAnchor({
              x: rect ? t.clientX - rect.left : t.clientX,
              y: rect ? t.clientY - rect.top : t.clientY,
            });
          }
          return;
        }
        if (!touchStateRef.current.active) return;
        touchStateRef.current.active = false;
        let v = touchStateRef.current.velocityY;
        if (Math.abs(v) < 0.08) return;
        let accum = 0;
        let prev = performance.now();
        const step = (ts: number) => {
          const dt = Math.min(32, Math.max(1, ts - prev));
          prev = ts;
          v *= Math.pow(0.92, dt / 16);
          if (Math.abs(v) < 0.04) {
            touchStateRef.current.rafId = null;
            return;
          }
          accum += v * dt;
          const stepPx = getLinePx();
          const lines = Math.trunc(accum / stepPx);
          if (lines !== 0) {
            term?.scrollLines(lines);
            updateScrollBadge(term);
            accum -= lines * stepPx;
          }
          touchStateRef.current.rafId = window.requestAnimationFrame(step);
        };
        touchStateRef.current.rafId = window.requestAnimationFrame(step);
      };
      hostEl.addEventListener("touchstart", onTouchStart, { passive: true });
      hostEl.addEventListener("touchmove", onTouchMove, { passive: false });
      hostEl.addEventListener("touchend", onTouchEnd, { passive: true });
      hostEl.addEventListener("touchcancel", onTouchEnd, { passive: true });
      (hostEl as unknown as { __fcCleanupTouch?: () => void }).__fcCleanupTouch = () => {
        clearLongPress();
        stopInertia();
        hostEl.removeEventListener("touchstart", onTouchStart);
        hostEl.removeEventListener("touchmove", onTouchMove);
        hostEl.removeEventListener("touchend", onTouchEnd);
        hostEl.removeEventListener("touchcancel", onTouchEnd);
      };
      term.onSelectionChange(() => {
        setHasSelection(Boolean(term?.hasSelection()));
      });
      term.onScroll(() => {
        updateScrollBadge(term);
      });
      term.onWriteParsed?.(() => {
        updateScrollBadge(term);
      });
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

    const onResize = () => {
      setQuickBarAnchor(null);
      fitAndSyncSize();
    };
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
      const hostCleanup = (hostRef.current as unknown as { __fcCleanupTouch?: () => void } | null)
        ?.__fcCleanupTouch;
      hostCleanup?.();
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
      term?.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [open, fitAndSyncSize, loadPtys, sendRawToPty]);

  // Dynamically track soft keyboard (IME) space via visualViewport + Android data-ime-open
  useEffect(() => {
    if (!open) return;
    const isAndroid = nativeBridge.isAndroidHost();
    let lastImeOpen = false;
    const syncViewport = () => {
      const vv = typeof window !== "undefined" ? window.visualViewport : null;
      const attrOpen =
        typeof document !== "undefined" &&
        document.documentElement.getAttribute("data-ime-open") === "1";
      const vvShrink = Boolean(vv && window.innerHeight - vv.height > 120);
      const imeOpen = attrOpen || vvShrink;
      setVvMetrics({
        // Android MainActivity already resizes WebView root padding for IME; avoid double-shrinking
        height: !isAndroid && vv ? Math.max(180, Math.round(vv.height)) : null,
        offsetTop: !isAndroid && vv ? Math.max(0, Math.round(vv.offsetTop)) : 0,
        imeOpen,
      });
      if (imeOpen !== lastImeOpen) {
        lastImeOpen = imeOpen;
        setQuickBarAnchor(null);
      }
      window.setTimeout(() => {
        fitAndSyncSize();
        if (imeOpen) termRef.current?.scrollToBottom();
      }, 40);
    };
    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", syncViewport);
    vv?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(syncViewport)
        : null;
    mo?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-ime-open"],
    });
    return () => {
      vv?.removeEventListener("resize", syncViewport);
      vv?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      mo?.disconnect();
    };
  }, [open, fitAndSyncSize]);

  // Live-sync theme preset, font family/size, cursor style & blink without recreating PTY session
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    let cancelled = false;
    try {
      term.options.fontFamily = terminalFontFamily;
      term.options.fontSize = currentFontSize;
      term.options.cursorStyle = prefs.cursorStyle ?? "underline";
      term.options.cursorBlink = prefs.cursorBlink ?? true;
      term.options.theme = { ...activeTheme.xterm, ...HIDDEN_SCROLLBAR_THEME };
      setTimeout(fitAndSyncSize, 20);
      if (nerdFontEnabled && typeof document !== "undefined" && "fonts" in document) {
        const face = `${currentFontSize}px "FreeCodeNerdMono"`;
        void document.fonts
          .load(face, "\uf07b\ue0a0\ue0b0\u2713")
          .then(() => {
            if (cancelled || !termRef.current) return;
            try {
              termRef.current.refresh(0, Math.max(0, termRef.current.rows - 1));
              fitAndSyncSize();
            } catch {
              // ignore after unmount
            }
          })
          .catch(() => {
            // graceful fallback to Roboto Mono
          });
      }
    } catch {
      // ignore in jsdom
    }
    return () => {
      cancelled = true;
    };
  }, [currentFontSize, terminalFontFamily, nerdFontEnabled, prefs.cursorStyle, prefs.cursorBlink, activeTheme, fitAndSyncSize]);

  // Strictly clamp compact Copy/Paste quick bar inside viewport bounds so it never leaves screen
  useLayoutEffect(() => {
    if (!quickBarAnchor) {
      setQuickBarPos(null);
      return;
    }
    const updatePos = () => {
      const vp = viewportRef.current;
      const bar = quickBarRef.current;
      if (!vp || !bar) return;
      const vpW = vp.clientWidth || window.visualViewport?.width || window.innerWidth;
      const vpH = vp.clientHeight || window.visualViewport?.height || window.innerHeight;
      const barW = bar.offsetWidth || 176;
      const barH = bar.offsetHeight || 38;
      const maxLeft = Math.max(QUICK_BAR_MARGIN_PX, vpW - barW - QUICK_BAR_MARGIN_PX);
      const maxTop = Math.max(QUICK_BAR_MARGIN_PX, vpH - barH - QUICK_BAR_MARGIN_PX);
      const desiredLeft = quickBarAnchor.x - barW / 2;
      const desiredTop = quickBarAnchor.y - barH - 12;
      const safeTop = desiredTop < QUICK_BAR_MARGIN_PX ? quickBarAnchor.y + 12 : desiredTop;
      setQuickBarPos({
        left: Math.min(maxLeft, Math.max(QUICK_BAR_MARGIN_PX, desiredLeft)),
        top: Math.min(maxTop, Math.max(QUICK_BAR_MARGIN_PX, safeTop)),
      });
    };
    updatePos();
    window.addEventListener("resize", updatePos);
    window.visualViewport?.addEventListener("resize", updatePos);
    return () => {
      window.removeEventListener("resize", updatePos);
      window.visualViewport?.removeEventListener("resize", updatePos);
    };
  }, [quickBarAnchor]);

  useEffect(() => {
    if (!quickBarAnchor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickBarAnchor(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [quickBarAnchor]);

  const readTerminalTranscript = (): string => {
    const term = termRef.current;
    if (!term) return "";
    const buf = term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buf.length; i++) {
      const line = buf.getLine(i);
      if (line) lines.push(line.translateToString(true));
    }
    return lines.join("\n").trimEnd();
  };

  const handleCopySelection = async () => {
    const sel = termRef.current?.getSelection() || "";
    const text = sel || readTerminalTranscript().slice(-2000);
    if (!text) {
      onToast("Nothing to copy yet", "caution");
      return;
    }
    const ok = await nativeBridge.writeClipboard(text);
    if (ok) {
      triggerHaptic("confirm");
      setCopyFlash(true);
      window.setTimeout(() => setCopyFlash(false), 900);
    }
    onToast(
      ok
        ? sel
          ? "Copied selected text"
          : "Copied recent terminal output"
        : "Clipboard unavailable",
      ok ? "success" : "danger",
    );
    setMoreOpen(false);
    setQuickBarAnchor(null);
  };

  const handlePasteClipboard = async () => {
    const text = await nativeBridge.readClipboard();
    if (!text) {
      onToast("Clipboard is empty", "caution");
    } else {
      sendRawToPty(text);
      onToast("Pasted to terminal", "success");
    }
    setMoreOpen(false);
    setQuickBarAnchor(null);
  };

  const handleSelectAll = () => {
    const term = termRef.current;
    if (!term) return;
    term.selectAll();
    setHasSelection(true);
    setMoreOpen(false);
    onToast("Selected all terminal text", "info");
  };

  const handleEnterSelectMode = () => {
    setMoreOpen(false);
    setQuickBarAnchor(null);
    setSelectMode(true);
    onToast("Select mode: drag text to select", "info");
  };

  const handleDeleteSelected = () => {
    const term = termRef.current;
    if (!term) return;
    const sel = term.getSelection();
    if (!sel) {
      onToast("Select text first", "caution");
      return;
    }
    const pos = term.getSelectionPosition?.();
    const buf = term.buffer.active;
    const activeRow = buf.viewportY + buf.cursorY;
    if (pos && pos.start.y === activeRow && pos.end.y === activeRow && pos.end.x > pos.start.x) {
      const startX = Math.max(0, pos.start.x);
      const endX = Math.max(startX, pos.end.x);
      const cursorX = buf.cursorX;
      // Only delete characters up to the active cursor position when editing current prompt line
      if (startX < cursorX) {
        const clampedEnd = Math.min(endX, cursorX);
        const delCount = clampedEnd - startX;
        const moveRight = cursorX > clampedEnd ? "\x1b[D".repeat(cursorX - clampedEnd) : "";
        sendRawToPty(moveRight + "\x7f".repeat(delCount));
        term.clearSelection();
        setHasSelection(false);
        setQuickBarAnchor(null);
        setSelectMode(false);
        onToast(`Deleted ${delCount} selected char(s)`, "success");
        return;
      }
    }
    term.clearSelection();
    setHasSelection(false);
    setQuickBarAnchor(null);
    onToast("Selection cleared (output is read-only)", "info");
  };

  const handleSelectUrls = () => {
    const transcript = readTerminalTranscript();
    const matches = Array.from(
      new Set(transcript.match(/https?:\/\/[^\s"'<>)\]]+/g) || []),
    );
    setDetectedUrls(matches.slice(-20).reverse());
    setMoreOpen(false);
    setUrlPickerOpen(true);
  };

  const handleShareText = async (mode: "transcript" | "selection") => {
    const text =
      mode === "selection"
        ? termRef.current?.getSelection() || ""
        : readTerminalTranscript();
    if (!text) {
      onToast(mode === "selection" ? "Select text first" : "Transcript is empty", "caution");
      return;
    }
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text });
      } else {
        await nativeBridge.writeClipboard(text);
        onToast(
          mode === "selection" ? "Copied selected text" : "Copied full transcript",
          "success",
        );
      }
    } catch {
      // User cancelled share sheet
    }
    setMoreOpen(false);
  };

  const handleResetTerminal = () => {
    termRef.current?.reset();
    sendRawToPty("reset\r");
    onToast("Terminal reset", "info");
    setMoreOpen(false);
  };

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
      setCtrlActive((v) => {
        const next = !v;
        triggerHaptic(next ? "tap" : "tick");
        return next;
      });
      return;
    }
    if (item.modifier === "alt") {
      setAltActive((v) => {
        const next = !v;
        triggerHaptic(next ? "tap" : "tick");
        return next;
      });
      return;
    }
    if (item.seq) {
      triggerHaptic("tick");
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
      className="fixed left-0 right-0 z-50 flex flex-col w-full fc-slide-over-enter"
      style={{
        top: vvMetrics.offsetTop ? `${vvMetrics.offsetTop}px` : "0px",
        height: vvMetrics.height !== null ? `${vvMetrics.height}px` : "100%",
        paddingTop: "var(--fc-safe-top, 0px)",
        background: activeTheme.surfaceBg,
        color: activeTheme.text,
        ["--fc-term-cursor" as string]: activeTheme.xterm.cursor,
      }}
    >
      {/* Sleek Frosted Terminal Top Bar */}
      <header
        className="flex items-center justify-between gap-2 px-2 h-11 shrink-0 backdrop-blur-md"
        style={{
          background: activeTheme.chromeBg,
          borderBottom: `1px solid ${activeTheme.border}`,
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            aria-label="Close terminal"
            onClick={onClose}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] opacity-80 hover:opacity-100 hover:bg-white/10"
            style={{ color: activeTheme.muted }}
          >
            <X className="w-4 h-4" />
          </button>
          <TerminalLogo size={16} animated={!connected} />
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              connected
                ? "bg-[#4CA474] shadow-[0_0_8px_rgba(76,164,116,0.75)]"
                : "bg-[#E5AC48] shadow-[0_0_8px_rgba(229,172,72,0.6)] animate-pulse"
            }`}
          />
          <span className="text-[12px] font-semibold fc-mono truncate">
            {ptys.find((p) => p.id === activePtyId)?.title || "FREE-CODE Terminal"}
          </span>
        </div>

        {/* Multi-session pill strip */}
        <div className="flex items-center gap-1 overflow-x-auto max-w-[38%]">
          {ptys.slice(0, 4).map((p, idx) => (
            <button
              key={p.id}
              type="button"
              aria-label={`Switch to terminal session ${idx + 1}`}
              onClick={() => void connectPty(p.id)}
              className="fc-focus-ring px-2 py-0.5 rounded-full text-[10px] fc-mono font-semibold border shrink-0 transition-colors"
              style={
                activePtyId === p.id
                  ? {
                      background: activeTheme.xterm.cursor,
                      borderColor: activeTheme.xterm.cursor,
                      color: "#FFFFFF",
                    }
                  : {
                      background: activeTheme.keyBg,
                      borderColor: activeTheme.border,
                      color: activeTheme.muted,
                    }
              }
            >
              {p.title ? p.title.slice(0, 8) : `[${idx + 1}]`}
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
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] opacity-80 hover:opacity-100"
            style={{ color: activeTheme.muted }}
          >
            <Keyboard className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Open terminal session switcher"
            onClick={() => setSwitcherOpen(true)}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] opacity-80 hover:opacity-100"
            style={{ color: activeTheme.muted }}
          >
            <Layers className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Open terminal settings"
            onClick={() => setSettingsOpen(true)}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] opacity-80 hover:opacity-100"
            style={{ color: activeTheme.muted }}
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Terminal actions menu"
            onClick={() => setMoreOpen(true)}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] opacity-80 hover:opacity-100"
            style={{ color: activeTheme.muted }}
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* xterm viewport */}
      <div
        ref={viewportRef}
        className={`relative flex-1 min-h-0 w-full overflow-hidden ${
          prefs.marginAdjustment ? "px-2 py-1.5" : "p-0"
        }`}
        style={{
          background: activeTheme.surfaceBg,
          boxShadow: "inset 0 1px 0 rgba(233, 104, 36, 0.14)",
        }}
      >
        <div
          ref={hostRef}
          onClick={() => {
            if (quickBarAnchor) {
              setQuickBarAnchor(null);
              return;
            }
            if (!selectMode && prefs.softKeyboardEnabled) termRef.current?.focus();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            const rect = viewportRef.current?.getBoundingClientRect();
            const relX = rect ? e.clientX - rect.left : e.clientX;
            const relY = rect ? e.clientY - rect.top : e.clientY;
            setQuickBarAnchor({ x: relX, y: relY });
            triggerHaptic("long_press");
          }}
          className="h-full w-full"
        />

        {/* Compact touch Selection Mode toolbar (clamped inside viewport) */}
        {selectMode && (
          <div
            role="toolbar"
            aria-label="Terminal select mode"
            style={{ maxWidth: "calc(100% - 16px)" }}
            className="absolute top-2 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#241E19]/95 border border-[#E96824]/60 shadow-lg backdrop-blur-sm overflow-x-auto"
          >
            <span className="text-[10px] font-medium text-[#F4B48B] whitespace-nowrap shrink-0 px-1">
              Drag text
            </span>
            <button
              type="button"
              onClick={handleSelectAll}
              className="fc-focus-ring px-2 py-1 rounded-full bg-[#322923] text-[#F7F2EC] border border-[#493D33] text-[10px] font-semibold whitespace-nowrap shrink-0"
            >
              All
            </button>
            <button
              type="button"
              onClick={() => void handleCopySelection()}
              className="fc-focus-ring px-2 py-1 rounded-full bg-[#E96824] text-white text-[10px] font-semibold whitespace-nowrap shrink-0"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={handleDeleteSelected}
              disabled={!hasSelection}
              className="fc-focus-ring px-2 py-1 rounded-full bg-[#C94B43]/20 border border-[#C94B43]/45 text-[#F28B82] text-[10px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              Del
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectMode(false);
                setQuickBarAnchor(null);
              }}
              className="fc-focus-ring px-2 py-1 rounded-full text-[#BFB5AA] hover:text-white text-[10px] font-semibold whitespace-nowrap shrink-0"
            >
              Done
            </button>
          </div>
        )}

        {/* Compact viewport-clamped Copy / Paste / Select / Delete floating bar (never overflows screen) */}
        {quickBarAnchor && (
          <div
            ref={quickBarRef}
            role="toolbar"
            aria-label="Terminal quick actions"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            style={{
              left: quickBarPos ? `${quickBarPos.left}px` : `${QUICK_BAR_MARGIN_PX}px`,
              top: quickBarPos ? `${quickBarPos.top}px` : `${QUICK_BAR_MARGIN_PX}px`,
              maxWidth: `calc(100% - ${QUICK_BAR_MARGIN_PX * 2}px)`,
              visibility: quickBarPos ? "visible" : "hidden",
            }}
            className="absolute z-30 inline-flex items-center gap-1 p-1 rounded-full bg-[#241E19]/95 border border-[#493D33] shadow-lg backdrop-blur-sm overflow-x-auto fc-scroll-x fc-term-pop"
          >
            <button
              type="button"
              onClick={() => void handleCopySelection()}
              className={`fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-full text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                copyFlash ? "bg-[#39845B]" : "bg-[#E96824] active:bg-[#C94F16]"
              }`}
            >
              {copyFlash ? (
                <Check className="w-3 h-3 shrink-0" />
              ) : (
                <Copy className="w-3 h-3 shrink-0" />
              )}
              {copyFlash ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#322923] text-[#F7F2EC] border border-[#493D33] text-[11px] font-semibold whitespace-nowrap shrink-0 active:bg-[#42362E]"
            >
              <Clipboard className="w-3 h-3 shrink-0" />
              Paste
            </button>
            <button
              type="button"
              onClick={handleEnterSelectMode}
              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#322923] text-[#F7F2EC] border border-[#493D33] text-[11px] font-semibold whitespace-nowrap shrink-0 active:bg-[#42362E]"
            >
              <TextSelect className="w-3 h-3 shrink-0" />
              Select
            </button>
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#C94B43]/20 border border-[#C94B43]/45 text-[#F28B82] text-[11px] font-semibold whitespace-nowrap shrink-0 active:bg-[#C94B43]/35"
            >
              <Trash2 className="w-3 h-3 shrink-0" />
              Del
            </button>
            <button
              type="button"
              aria-label="More terminal actions"
              onClick={() => {
                setQuickBarAnchor(null);
                setMoreOpen(true);
              }}
              className="fc-focus-ring inline-flex items-center justify-center w-6 h-6 rounded-full text-[#BFB5AA] hover:text-white hover:bg-white/10 shrink-0"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {/* Floating semi-transparent Scroll-to-Bottom pill */}
        {scrollOffsetLines > 0 && (
          <button
            type="button"
            aria-label="Scroll terminal to bottom"
            onClick={() => {
              termRef.current?.scrollToBottom();
              setScrollOffsetLines(0);
            }}
            className="fc-focus-ring fc-term-pop absolute right-2.5 bottom-2.5 z-20 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E96824]/85 text-white text-[10px] font-semibold shadow-lg backdrop-blur-sm active:bg-[#C94F16]"
          >
            <ArrowDown className="w-3 h-3" />
            <span>{scrollOffsetLines}L</span>
          </button>
        )}
      </div>

      {/* next11.md Phase 6: Non-blocking fallback strip if proot Virtual-Termux probe failed */}
      {runtimeModeInfo?.error && !runtimeModeInfo.probeOk && (
        <div
          role="status"
          aria-label="Virtual Termux fallback notice"
          className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 bg-[#E96824]/15 border-t border-[#E96824]/40 text-[10.5px] text-[#FFD3B8]"
        >
          <span className="min-w-0 flex-1 truncate">
            vTerm failed: {runtimeModeInfo.error}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                void opencodeClient
                  .setRuntimeMode({ mode: "virtual-termux", noSeccomp: true })
                  .then((next) => {
                    setRuntimeModeInfo({ mode: next.mode, probeOk: next.probeOk, error: next.error });
                    onToast?.(
                      next.probeOk ? "vTerm ready (no-seccomp)" : next.error || "vTerm probe failed",
                      next.probeOk ? "success" : "caution",
                    );
                  })
                  .catch((err) => onToast?.((err as Error).message || "Retry failed", "danger"));
              }}
              className="fc-focus-ring px-2 py-0.5 rounded bg-[#E96824] text-white text-[9.5px] font-semibold"
            >
              Retry no-seccomp
            </button>
            <button
              type="button"
              onClick={() => {
                void opencodeClient
                  .setRuntimeMode({ mode: "native-fast" })
                  .then((next) => {
                    setRuntimeModeInfo({ mode: next.mode, probeOk: next.probeOk, error: next.error });
                    onToast?.("Switched to Native Fast mode", "info");
                  })
                  .catch((err) => onToast?.((err as Error).message || "Switch failed", "danger"));
              }}
              className="fc-focus-ring px-2 py-0.5 rounded border border-white/25 bg-black/25 text-white text-[9.5px] font-semibold"
            >
              Native Fast
            </button>
          </div>
        </div>
      )}

      {/* Live Mini Status Strip (grid size, font stepper, modifiers, page toggle) */}
      <div
        aria-label="Terminal status strip"
        className="shrink-0 flex items-center justify-between gap-2 px-2 h-6 text-[10px] fc-mono select-none"
        style={{
          background: activeTheme.chromeBg,
          borderTop: `1px solid ${activeTheme.border}`,
          color: activeTheme.muted,
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate">
            {gridSize.cols > 0 ? `${gridSize.cols}×${gridSize.rows}` : "ready"}
          </span>
          {runtimeModeInfo && (
            <span
              title={
                runtimeModeInfo.mode === "virtual-termux"
                  ? "Running inside standalone proot Virtual-Termux"
                  : "Running in Native Fast mode"
              }
              className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                runtimeModeInfo.mode === "virtual-termux"
                  ? "bg-[#E96824]/20 text-[#E96824]"
                  : "bg-white/10 text-inherit"
              }`}
            >
              {runtimeModeInfo.mode === "virtual-termux" ? "vTerm" : "Native"}
            </span>
          )}
          {ctrlActive && (
            <span className="px-1.5 py-0.2 rounded bg-[#E96824] text-white text-[9px] font-bold">
              CTRL
            </span>
          )}
          {altActive && (
            <span className="px-1.5 py-0.2 rounded bg-[#E96824] text-white text-[9px] font-bold">
              ALT
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Decrease terminal font size"
            onClick={() => updatePref("fontSize", clampFontSize(currentFontSize - 1))}
            className="fc-focus-ring w-5 h-4 inline-flex items-center justify-center rounded border hover:bg-white/10"
            style={{ borderColor: activeTheme.border }}
          >
            <Minus className="w-2.5 h-2.5" />
          </button>
          <span className="min-w-[26px] text-center font-semibold" style={{ color: activeTheme.text }}>
            {currentFontSize}px
          </span>
          <button
            type="button"
            aria-label="Increase terminal font size"
            onClick={() => updatePref("fontSize", clampFontSize(currentFontSize + 1))}
            className="fc-focus-ring w-5 h-4 inline-flex items-center justify-center rounded border hover:bg-white/10"
            style={{ borderColor: activeTheme.border }}
          >
            <Plus className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            aria-label="Toggle extra keys page"
            onClick={() => setKeyPage((p) => (p === 0 ? 1 : 0))}
            className="fc-focus-ring ml-1 px-1.5 h-4 inline-flex items-center justify-center rounded border text-[9px] font-bold"
            style={{
              borderColor: keyPage === 1 ? activeTheme.xterm.cursor : activeTheme.border,
              color: keyPage === 1 ? activeTheme.xterm.cursor : activeTheme.muted,
            }}
          >
            {keyPage === 0 ? "1/2" : "2/2"}
          </button>
        </div>
      </div>

      {/* Custom DZ Ember Sleek Extra-Keys Bar (2 pages) */}
      <div
        aria-label="Terminal extra keys"
        className="fc-term-extra-keys shrink-0 px-1 py-1 space-y-1 select-none"
        style={{
          background: activeTheme.chromeBg,
          borderTop: `1px solid ${activeTheme.border}`,
          paddingBottom: vvMetrics.imeOpen ? "2px" : "max(4px, var(--fc-safe-bottom, 0px))",
        }}
      >
        {(keyPage === 0
          ? [EXTRA_KEYS_ROW_1, EXTRA_KEYS_ROW_2]
          : [EXTRA_KEYS_PAGE_2_ROW_1, EXTRA_KEYS_PAGE_2_ROW_2]
        ).map((row, rIdx) => (
          <div key={rIdx} className="grid grid-cols-7 gap-1">
            {row.map((item) => {
              const mod = "modifier" in item ? item.modifier : undefined;
              const isActiveMod = (mod === "ctrl" && ctrlActive) || (mod === "alt" && altActive);
              return (
                <button
                  key={item.label}
                  type="button"
                  aria-label={`Terminal key ${item.label}`}
                  aria-pressed={mod ? isActiveMod : undefined}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleExtraKey(item);
                  }}
                  className={`fc-focus-ring min-h-[34px] rounded-[7px] text-[10.5px] fc-mono font-semibold border transition-colors ${
                    isActiveMod ? "fc-term-key-active text-white" : "fc-term-key active:bg-[#E96824]/30"
                  }`}
                  style={
                    isActiveMod
                      ? { background: activeTheme.xterm.cursor, borderColor: "#F47B32" }
                      : {
                          background: activeTheme.keyBg,
                          borderColor: activeTheme.border,
                          color: activeTheme.text,
                        }
                  }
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
          <div className="space-y-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5">
            <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">Theme Preset</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(Object.keys(TERMINAL_THEMES) as TerminalThemePreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={prefs.themePreset === key}
                  onClick={() => updatePref("themePreset", key)}
                  className={`fc-tap-target fc-focus-ring rounded-[var(--fc-radius-sm)] border text-[11.5px] font-semibold ${
                    prefs.themePreset === key
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                      : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {TERMINAL_THEMES[key].label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--fc-text-primary)]">Font Size</span>
              <span className="text-[12px] fc-mono font-semibold text-[var(--fc-accent)]">
                {currentFontSize}px
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Smaller font"
                onClick={() => updatePref("fontSize", clampFontSize(currentFontSize - 1))}
                className="fc-tap-target fc-focus-ring px-3 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)] font-semibold"
              >
                −
              </button>
              <div className="flex-1 h-2 rounded-full bg-[var(--fc-bg-tool)] overflow-hidden">
                <div
                  className="h-full bg-[var(--fc-accent)] transition-all"
                  style={{
                    width: `${((currentFontSize - MIN_TERMINAL_FONT_SIZE) / (MAX_TERMINAL_FONT_SIZE - MIN_TERMINAL_FONT_SIZE)) * 100}%`,
                  }}
                />
              </div>
              <button
                type="button"
                aria-label="Larger font"
                onClick={() => updatePref("fontSize", clampFontSize(currentFontSize + 1))}
                className="fc-tap-target fc-focus-ring px-3 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)] font-semibold"
              >
                +
              </button>
            </div>
          </div>

          <div className="space-y-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5">
            <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">Cursor Style</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { value: "underline", label: "Underscore _" },
                  { value: "block", label: "Block █" },
                  { value: "bar", label: "Bar |" },
                ] as Array<{ value: TerminalCursorStyle; label: string }>
              ).map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-pressed={(prefs.cursorStyle ?? "underline") === c.value}
                  onClick={() => updatePref("cursorStyle", c.value)}
                  className={`fc-tap-target fc-focus-ring rounded-[var(--fc-radius-sm)] border text-[11px] font-semibold ${
                    (prefs.cursorStyle ?? "underline") === c.value
                      ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                      : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <CustomSwitch
              label="Blink Cursor"
              description="Subtle blink on active prompt cursor"
              checked={prefs.cursorBlink ?? true}
              onChange={(v) => updatePref("cursorBlink", v)}
            />
          </div>

          {/* next12.md Phase 5: Screenshot-3 bash Prompt & Clean ls controls */}
          <div className="space-y-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                Prompt &amp; Listing
              </div>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]">
                bash
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "powerline", label: "Powerline" },
                  { id: "classic", label: "Classic" },
                ] as const
              ).map((opt) => {
                const active = (prefs.promptStyle ?? "powerline") === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updatePref("promptStyle", opt.id)}
                    className={`fc-tap-target fc-focus-ring rounded-[var(--fc-radius-sm)] border text-[12px] font-semibold ${
                      active
                        ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-accent)]"
                        : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <CustomSwitch
              label="Nerd Font Icons"
              description="Use JetBrainsMono Nerd Font Mono for prompt & file icons"
              checked={prefs.nerdFontIcons !== false}
              onChange={(v) => updatePref("nerdFontIcons", v)}
            />
            <CustomSwitch
              label="Clean ls (hide drwx & owner)"
              description="Show Name -> Size -> Date without permissions or u0_a*"
              checked={prefs.cleanLs !== false}
              onChange={(v) => updatePref("cleanLs", v)}
            />
            <div className="rounded-[var(--fc-radius-sm)] bg-[#14110F] border border-[#2C241E] px-2.5 py-2 fc-mono text-[10.5px] leading-relaxed text-[#E7DED5] overflow-x-auto">
              {(prefs.promptStyle ?? "powerline") === "powerline" ? (
                <div className="whitespace-pre text-[#8CD99B]">{"┌─ ~/project             ✓\n├─ master ! ?\n└─> la"}</div>
              ) : (
                <div className="whitespace-pre text-[#E7DED5]">{"freecode:~/project $ la"}</div>
              )}
              {prefs.cleanLs !== false ? (
                <div className="whitespace-pre text-[#7CC4FA] mt-1">
                  {".cache/          3.4 KB  Sep 13 22:55\n"}
                  <span className="text-[#E7DED5]">{"run.sh            138 B  Sep 13 22:55"}</span>
                </div>
              ) : (
                <div className="whitespace-pre text-[#A89C92] mt-1">
                  {"drwxr-xr-x u0_a2886 3.4K .cache\n-rwxr-xr-x u0_a2886  138 run.sh"}
                </div>
              )}
            </div>
          </div>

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

      {/* Termux-style Copy / Paste / More Actions Modal (opened via top-bar button, not long-press) */}
      <Modal
        open={moreOpen}
        title="Terminal Actions"
        maxWidthClass="max-w-sm"
        subtitle={(() => {
          const active = ptys.find((p) => p.id === activePtyId);
          return active ? `${active.title}${active.pid ? ` (PID ${active.pid})` : ""}` : "Shell controls";
        })()}
        onClose={() => setMoreOpen(false)}
      >
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 pb-1">
            <button
              type="button"
              onClick={() => void handleCopySelection()}
              className="fc-tap-target fc-focus-ring flex items-center justify-center gap-2 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[13px] font-semibold"
            >
              <Copy className="w-4 h-4" />
              Copy
            </button>
            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              className="fc-tap-target fc-focus-ring flex items-center justify-center gap-2 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[13px] font-semibold"
            >
              <Clipboard className="w-4 h-4" />
              Paste
            </button>
          </div>

          <div className="divide-y divide-[var(--fc-border-subtle)] rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] overflow-hidden">
            {[
              { label: "Select text (drag)", Icon: TextSelect, onClick: handleEnterSelectMode },
              { label: "Select all", Icon: TextSelect, onClick: handleSelectAll },
              {
                label: "Delete selected",
                Icon: Trash2,
                danger: true,
                onClick: () => {
                  handleDeleteSelected();
                  setMoreOpen(false);
                },
              },
              { label: "Select URL", Icon: Link2, onClick: handleSelectUrls },
              {
                label: "Share transcript",
                Icon: Share2,
                onClick: () => void handleShareText("transcript"),
              },
              {
                label: "Share selected text",
                Icon: Copy,
                onClick: () => void handleShareText("selection"),
              },
              { label: "Reset", Icon: RotateCcw, onClick: handleResetTerminal },
              {
                label: (() => {
                  const active = ptys.find((p) => p.id === activePtyId);
                  return active?.pid ? `Kill process (${active.pid})` : "Kill process";
                })(),
                Icon: Square,
                danger: true,
                onClick: () => {
                  const active = ptys.find((p) => p.id === activePtyId);
                  if (active) void handleKillPty(active);
                  setMoreOpen(false);
                },
              },
              {
                label: "Settings",
                Icon: Settings,
                onClick: () => {
                  setMoreOpen(false);
                  setSettingsOpen(true);
                },
              },
            ].map((item) => {
              const Icon = item.Icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onClick}
                  className={`fc-tap-target fc-focus-ring w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-[13px] font-medium hover:bg-[var(--fc-bg-hover)] ${
                    item.danger ? "text-[var(--fc-danger)]" : "text-[var(--fc-text-primary)]"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0 opacity-85" />
                  <span>{item.label}</span>
                </button>
              );
            })}
            <div className="px-3.5 py-2.5">
              <CustomSwitch
                label="Keep screen on"
                description="Hold WakeLock while working in terminal"
                checked={keepScreenOn}
                onChange={(v) => {
                  setKeepScreenOn(v);
                  nativeBridge.setWakeLockEnabled(v);
                  onToast(v ? "WakeLock enabled" : "WakeLock released", "info");
                }}
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* URL Picker Modal */}
      <Modal
        open={urlPickerOpen}
        title="Detected URLs"
        subtitle={`${detectedUrls.length} URL(s) found in terminal buffer`}
        onClose={() => setUrlPickerOpen(false)}
      >
        {detectedUrls.length === 0 ? (
          <div className="py-4 text-center text-[13px] text-[var(--fc-text-muted)]">
            No URLs found in terminal scrollback.
          </div>
        ) : (
          <div className="space-y-2 max-h-[55dvh] overflow-y-auto fc-scroll">
            {detectedUrls.map((u) => (
              <div
                key={u}
                className="flex items-center gap-2 p-2.5 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)]"
              >
                <a
                  href={u}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fc-mono text-[11.5px] text-[var(--fc-accent)] break-all flex-1 min-w-0 underline"
                >
                  {u}
                </a>
                <button
                  type="button"
                  aria-label="Copy URL"
                  onClick={async () => {
                    const ok = await nativeBridge.writeClipboard(u);
                    onToast(ok ? "URL copied" : "Copy failed", ok ? "success" : "danger");
                  }}
                  className="fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};
