import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";

interface FullScreenViewProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  scrollable?: boolean;
  children: React.ReactNode;
}

export const FullScreenView: React.FC<FullScreenViewProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  scrollable = true,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    if (containerRef.current && !containerRef.current.contains(document.activeElement)) {
      containerRef.current.focus();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (prevFocus && prevFocus.isConnected && !prevFocus.closest("[role='dialog']")) {
        prevFocus.focus?.();
      }
    };
  }, [open]);

  if (!open) return null;

  const content = (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)] outline-none fc-animate-enter"
    >
      <header
        className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 border-b border-[var(--fc-border)] bg-[var(--fc-bg-surface)]"
        style={{ paddingTop: "calc(10px + var(--fc-safe-top))" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label={`Back from ${title}`}
            onClick={() => onCloseRef.current()}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-[var(--fc-text-primary)] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[11.5px] text-[var(--fc-text-secondary)] truncate">{subtitle}</p>
            )}
          </div>
        </div>
        {headerActions && <div className="flex items-center gap-1.5 shrink-0">{headerActions}</div>}
      </header>

      <div
        className={`${
          scrollable ? "fc-scroll" : "overflow-hidden flex flex-col"
        } flex-1 min-h-0 px-4 py-4`}
        style={{ paddingBottom: "calc(16px + var(--fc-safe-bottom))" }}
      >
        <div className="max-w-3xl w-full mx-auto h-full flex flex-col min-h-0">{children}</div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
};
