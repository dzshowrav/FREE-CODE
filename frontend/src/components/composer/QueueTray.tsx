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

/**
 * Tucked tray perched behind the composer card (`ai_studio_code (9).html`).
 * Renders clock-countdown toasts on top and spinning running shell commands below.
 * Scrolls inside after 3 items with hidden scrollbar; collapses smoothly when empty.
 */
export const QueueTray: React.FC<QueueTrayProps> = ({ shells, toasts = [] }) => {
  const [now, setNow] = useState(() => Date.now());
  const visible = shells.length > 0 || toasts.length > 0;

  useEffect(() => {
    if (toasts.length === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [toasts.length]);

  const activeToasts = toasts.filter((t) => now - t.createdAt < t.durationMs);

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
