import React from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "info" | "success" | "caution" | "danger";
}

export const ToastStack: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 flex flex-col gap-2 pointer-events-none"
      style={{ marginTop: "var(--fc-safe-top)" }}
    >
      {toasts.map((t) => {
        const tone = t.tone ?? "info";
        const Icon = tone === "success" ? CheckCircle2 : tone === "danger" || tone === "caution" ? AlertCircle : Info;
        const accentClass =
          tone === "success"
            ? "text-[var(--fc-accent)]"
            : tone === "caution"
              ? "text-[var(--fc-caution)]"
              : tone === "danger"
                ? "text-[var(--fc-danger)]"
                : "text-[var(--fc-text-secondary)]";
        return (
          <div
            key={t.id}
            role="status"
            className="fc-animate-enter pointer-events-auto flex items-center gap-3 px-3.5 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)]"
          >
            <Icon className={`w-4 h-4 shrink-0 ${accentClass}`} />
            <span className="text-[13px] font-medium text-[var(--fc-text-primary)] flex-1">{t.message}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(t.id)}
              className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
