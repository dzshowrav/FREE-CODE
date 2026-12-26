import React, { useEffect, useState } from "react";
import { ClockTimeoutIcon } from "./ClockTimeoutIcon";

export interface TrayShellItem {
  id: string;
  cmd: string;
}

export interface TrayToastItem {
  id: string;
  message: string;
  createdAt: number;
  durationMs: number;
}

interface QueueTrayProps {
  shells: TrayShellItem[];
  toasts?: TrayToastItem[];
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
export const QueueTray: React.FC<QueueTrayProps> = ({ shells, toasts = [] }) => {
  const [now, setNow] = useState(() => Date.now());
  const activeToasts = toasts.filter((t) => now - t.createdAt < t.durationMs);
  const visible = shells.length > 0 || activeToasts.length > 0;

  useEffect(() => {
    persistTrayToasts(toasts);
    if (toasts.length === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [toasts]);

  return (
    <div
      aria-live="polite"
      className={`w-[calc(100%-16px)] mx-auto rounded-t-[13px] border border-b-0 bg-[var(--fc-bg-secondary)] px-2.5 overflow-hidden transition-all duration-200 ${
        visible
          ? "max-h-[72px] pt-1 pb-4 -mb-3 opacity-100 border-[var(--fc-border)] shadow-[var(--fc-shadow-sm)]"
          : "max-h-0 pt-0 pb-0 mb-0 opacity-0 border-transparent pointer-events-none"
      }`}
    >
      <div
        className="max-h-[54px] overflow-y-auto overflow-x-hidden overscroll-contain flex flex-col gap-0.5 fc-scroll"
        style={{ scrollbarWidth: "none" }}
      >
        {activeToasts.map((t) => {
          const progress = Math.min(1, Math.max(0, (now - t.createdAt) / t.durationMs));
          return (
            <div
              key={t.id}
              className="h-[17px] min-h-[17px] flex items-center gap-1.5 min-w-0"
            >
              <ClockTimeoutIcon progress={progress} />
              <span className="text-[11px] leading-none font-medium text-[var(--fc-text-primary)] truncate flex-1">
                {t.message}
              </span>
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
  );
};
