import React, { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { ClockTimeoutIcon } from "./ClockTimeoutIcon";
import {
  classifyRetryInfo,
  formatRetryLabel,
  type RetryStateInfo,
} from "../RetryStatusBanner";

export type TrayToastTone = "info" | "success" | "caution" | "danger";

export interface TrayShellItem {
  id: string;
  cmd: string;
}

export interface TrayToastItem {
  id: string;
  message: string;
  createdAt: number;
  durationMs: number;
  tone?: TrayToastTone;
}

interface QueueTrayProps {
  shells: TrayShellItem[];
  toasts?: TrayToastItem[];
  onDismissToast?: (id: string) => void;
  retry?: RetryStateInfo | null;
  onSwitchModel?: () => void;
}

function toneColor(tone?: TrayToastTone): string {
  if (tone === "success") return "var(--fc-success)";
  if (tone === "caution") return "var(--fc-caution)";
  if (tone === "danger") return "var(--fc-danger)";
  return "var(--fc-accent)";
}

export const STORAGE_TRAY_TOASTS = "freecode:trayToasts";

export function loadPersistedTrayToasts(): TrayToastItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_TRAY_TOASTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TrayToastItem[];
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter(
      (t) =>
        t &&
        typeof t.id === "string" &&
        typeof t.message === "string" &&
        typeof t.createdAt === "number" &&
        typeof t.durationMs === "number" &&
        now - t.createdAt < t.durationMs,
    );
  } catch {
    return [];
  }
}

export function persistTrayToasts(toasts: TrayToastItem[]) {
  try {
    const now = Date.now();
    const alive = toasts.filter((t) => now - t.createdAt < t.durationMs);
    if (alive.length > 0) {
      localStorage.setItem(STORAGE_TRAY_TOASTS, JSON.stringify(alive.slice(0, 12)));
    } else {
      localStorage.removeItem(STORAGE_TRAY_TOASTS);
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Tucked tray perched behind the composer card (`ai_studio_code (9).html`).
 * Renders clock-countdown toasts on top and spinning running shell commands below.
 * Persists remaining toast countdowns in localStorage across reloads.
 * Scrolls inside after 3 items with hidden scrollbar; collapses smoothly when empty.
 */
export const QueueTray: React.FC<QueueTrayProps> = ({
  shells,
  toasts = [],
  onDismissToast,
  retry = null,
  onSwitchModel,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [retryDetailOpen, setRetryDetailOpen] = useState(false);
  const [initialDelaySec, setInitialDelaySec] = useState(0);
  const activeToasts = toasts.filter((t) => now - t.createdAt < t.durationMs);
  const visible = shells.length > 0 || activeToasts.length > 0 || Boolean(retry);

  useEffect(() => {
    persistTrayToasts(toasts);
    if (toasts.length === 0 && !retry) return;
    const id = window.setInterval(() => setNow(Date.now()), retry ? 250 : 120);
    return () => window.clearInterval(id);
  }, [toasts, retry]);

  useEffect(() => {
    if (!retry) {
      setRetryDetailOpen(false);
      setInitialDelaySec(0);
      return;
    }
    setNow(Date.now());
    setInitialDelaySec(Math.max(0, Math.ceil((retry.at - Date.now()) / 1000)));
  }, [retry?.sessionId, retry?.attempt, retry?.at]);

  const retryInfo = retry ? classifyRetryInfo(retry.errorType, retry.errorMessage) : null;
  const retryCountLabel = retry ? formatRetryLabel(retry) : "";
  const remainSec = retry ? Math.max(0, Math.ceil((retry.at - now) / 1000)) : 0;
  const escalated = Boolean(
    retry &&
      retryInfo &&
      (retry.attempt >= 3 || retryInfo.isEscalatedReason || initialDelaySec > 3),
  );
  const rawRetryDetail =
    retry?.errorMessage ||
    retry?.errorType ||
    "Upstream provider interrupted or rate-limited this request.";

  return (
    <div className="relative z-[2]">
      {retry && retryDetailOpen && (
        <div
          role="region"
          aria-label="Retry error details"
          className="absolute left-2 right-2 bottom-[calc(100%+4px)] z-30 rounded-[var(--fc-radius-md)] border border-[var(--fc-caution)]/45 bg-[var(--fc-bg-elevated)] px-2.5 py-2 shadow-[var(--fc-shadow-md)] fc-animate-enter"
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[11px] font-semibold text-[var(--fc-text-primary)]">
                Retry {retryCountLabel} · {retryInfo?.policyLabel}
              </div>
              <div className="fc-selectable text-[11px] text-[var(--fc-text-secondary)] break-words">
                {rawRetryDetail}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close retry details"
              onClick={() => setRetryDetailOpen(false)}
              className="shrink-0 p-0.5 rounded text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      <div
        aria-live="polite"
        style={
          visible && escalated
            ? { backgroundImage: "linear-gradient(var(--fc-caution-soft), var(--fc-caution-soft))" }
            : undefined
        }
        className={`w-[calc(100%-16px)] mx-auto rounded-[13px] border px-2.5 overflow-hidden transition-all duration-200 ${
          visible
            ? `${retry ? "max-h-[96px]" : "max-h-[72px]"} py-1 mb-1.5 opacity-100 ${
                escalated
                  ? "border-[var(--fc-caution)]/50 bg-[var(--fc-bg-surface)]"
                  : "border-[var(--fc-border)] bg-[var(--fc-bg-secondary)]"
              } shadow-[var(--fc-shadow-sm)]`
            : "max-h-0 py-0 mb-0 opacity-0 border-transparent bg-[var(--fc-bg-secondary)] pointer-events-none"
        }`}
      >
        <div
          className={`${retry ? "max-h-[78px]" : "max-h-[54px]"} overflow-y-auto overflow-x-hidden overscroll-contain flex flex-col gap-0.5 fc-scroll`}
          style={{ scrollbarWidth: "none" }}
        >
          {retry && retryInfo && (
            <div className="h-[24px] min-h-[24px] flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                aria-expanded={retryDetailOpen}
                aria-label="Toggle retry details"
                onClick={() => setRetryDetailOpen((v) => !v)}
                className="fc-focus-ring flex items-center gap-1.5 min-w-0 flex-1 text-left rounded"
              >
                <RefreshCw
                  className={`w-[11px] h-[11px] shrink-0 animate-spin ${
                    escalated ? "text-[var(--fc-caution)]" : "text-[var(--fc-text-muted)]"
                  }`}
                />
                <span
                  className={`text-[11px] leading-none font-medium truncate ${
                    escalated ? "text-[var(--fc-text-primary)]" : "text-[var(--fc-text-secondary)]"
                  }`}
                >
                  Retry {retryCountLabel} · {retryInfo.shortLabel}
                </span>
                <span className="fc-mono text-[10.5px] leading-none text-[var(--fc-text-muted)] shrink-0">
                  · {remainSec > 0 ? `${remainSec}s` : "retrying…"}
                </span>
              </button>
              {onSwitchModel && (
                <button
                  type="button"
                  aria-label="Switch model"
                  onClick={onSwitchModel}
                  className={`fc-focus-ring shrink-0 px-2 py-0.5 rounded-[var(--fc-radius-pill)] text-[10.5px] font-semibold leading-none transition-colors ${
                    escalated
                      ? "bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] hover:bg-[var(--fc-accent-hover)]"
                      : "bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
                  }`}
                >
                  Switch
                </button>
              )}
            </div>
          )}

          {activeToasts.map((t) => {
          const progress = Math.min(1, Math.max(0, (now - t.createdAt) / t.durationMs));
          const textColor =
            t.tone === "danger"
              ? "text-[var(--fc-danger)]"
              : t.tone === "caution"
                ? "text-[var(--fc-caution)]"
                : "text-[var(--fc-text-primary)]";
          return (
            <div
              key={t.id}
              data-toast-tone={t.tone || "info"}
              className="h-[18px] min-h-[18px] flex items-center gap-1.5 min-w-0"
            >
              <ClockTimeoutIcon progress={progress} color={toneColor(t.tone)} />
              <span className={`text-[11px] leading-none font-medium truncate flex-1 ${textColor}`}>
                {t.message}
              </span>
              {onDismissToast && (
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => onDismissToast(t.id)}
                  className="shrink-0 p-0.5 rounded text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          );
        })}

        {shells.map((s) => (
          <div
            key={s.id}
            className="h-[17px] min-h-[17px] flex items-center gap-1.5 min-w-0"
          >
            <span
              aria-hidden="true"
              className="w-[10px] h-[10px] rounded-full border-[1.5px] border-[#39845B]/25 border-t-[#39845B] animate-spin shrink-0"
            />
            <span className="fc-mono text-[10.8px] leading-none text-[var(--fc-text-secondary)] truncate flex-1">
              {s.cmd}
            </span>
          </div>
        ))}
        </div>
      </div>
    </div>
  );
};
