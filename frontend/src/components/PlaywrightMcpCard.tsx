import React, { useCallback, useEffect, useState } from "react";
import { Download, Globe, Loader2, Package, Square } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { OfflineComponentItem } from "../bridge/nativeBridge";
import { triggerHaptic } from "../utils/haptics";
import {
  formatBytesCompact,
  loadOfflineComponentsSnapshot,
  runExtractOfflineComponent,
} from "./devserver/OfflineComponentsSection";

interface PlaywrightState {
  ready: boolean;
  openTabs: number;
  maxTabs: number;
  lastError: string | null;
}

interface PlaywrightMcpCardProps {
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

/**
 * Termux-native Playwright MCP card housed inside Library -> MCP (`MarketplaceView`).
 * Keeps Dev Server strictly focused on web servers, PHP, sites, databases, and logs.
 */
export const PlaywrightMcpCard: React.FC<PlaywrightMcpCardProps> = ({ onToast }) => {
  const [state, setState] = useState<PlaywrightState | null>(null);
  const [jsPack, setJsPack] = useState<OfflineComponentItem | null>(null);
  const [busy, setBusy] = useState<"install" | "extract" | "close" | null>(null);

  const load = useCallback(async () => {
    try {
      const ov = await opencodeClient.getStackV2Overview();
      const pw = ov?.data?.playwright;
      if (pw) {
        setState({
          ready: Boolean(pw.probe?.ready),
          openTabs: Number(pw.openTabs ?? 0),
          maxTabs: Number(pw.maxTabs ?? 3),
          lastError: pw.lastError ?? null,
        });
      }
    } catch {
      // Backend may be offline while browsing cached MCP registry
    }
    try {
      const snap = await loadOfflineComponentsSnapshot();
      const found = snap?.components?.find((c) => c.id === "playwright-js") ?? null;
      setJsPack(found);
    } catch {
      setJsPack(null);
    }
  }, []);

  useEffect(() => {
    void load();
    const handler = () => void load();
    window.addEventListener("freecode:devserver-updated", handler);
    return () => window.removeEventListener("freecode:devserver-updated", handler);
  }, [load]);

  const ready = Boolean(state?.ready);
  const canExtractJs = Boolean(jsPack && jsPack.bundledInApk && !jsPack.installed);

  const handleInstallChromium = async () => {
    setBusy("install");
    triggerHaptic("confirm");
    try {
      const res = await opencodeClient.installPlaywrightChromium();
      onToast?.(
        res.ok ? "Playwright Chromium ready!" : res.error || "Playwright install failed",
        res.ok ? "success" : "danger",
      );
      await load();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Playwright install failed", "danger");
    } finally {
      setBusy(null);
    }
  };

  const handleExtractJs = async () => {
    if (!jsPack) return;
    setBusy("extract");
    triggerHaptic("confirm");
    try {
      const res = await runExtractOfflineComponent(jsPack.id);
      onToast?.(
        res.ok ? "Playwright JS extracted offline!" : res.error || "Extract failed",
        res.ok ? "success" : "danger",
      );
      await load();
    } finally {
      setBusy(null);
    }
  };

  const handleClose = async () => {
    setBusy("close");
    triggerHaptic("tick");
    try {
      await opencodeClient.closePlaywrightBrowser();
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-label="Termux-native Playwright MCP"
      className="p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] flex items-center justify-between gap-2.5 flex-wrap"
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <div className="w-8 h-8 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/25 flex items-center justify-center shrink-0">
          <Globe className="w-4 h-4 text-[var(--fc-accent)]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
              Playwright MCP
            </span>
            <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] text-[9.5px] font-semibold border bg-[#39845B]/12 text-[#39845B] border-[#39845B]/35">
              Built-in · Termux
            </span>
          </div>
          <div className="text-[11px] text-[var(--fc-text-secondary)] truncate">
            {ready
              ? `Ready · ${state?.openTabs ?? 0}/${state?.maxTabs ?? 3} tabs (headless Chromium)`
              : "Headless browser automation · Chromium download-only"}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {canExtractJs && jsPack && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleExtractJs()}
            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[11px] font-semibold disabled:opacity-50"
          >
            {busy === "extract" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Package className="w-3 h-3" />}
            Extract JS · {formatBytesCompact(jsPack.uncompressedBytes || jsPack.compressedBytes)}
          </button>
        )}
        {ready ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleClose()}
            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)] text-[11px] font-semibold disabled:opacity-50"
          >
            {busy === "close" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Square className="w-3 h-3" />}
            Close
          </button>
        ) : (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleInstallChromium()}
            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11px] font-semibold disabled:opacity-50"
          >
            {busy === "install" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            Install
          </button>
        )}
      </div>
    </section>
  );
};
