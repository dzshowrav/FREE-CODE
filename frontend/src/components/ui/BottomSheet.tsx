import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    if (sheetRef.current && !sheetRef.current.contains(document.activeElement)) {
      sheetRef.current.focus();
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--fc-bg-scrim)] backdrop-blur-[2px]"
      onClick={() => onCloseRef.current()}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: "calc(16px + var(--fc-safe-bottom))" }}
        className="fc-animate-enter w-full max-w-2xl max-h-[85dvh] flex flex-col rounded-t-[20px] bg-[var(--fc-bg-surface)] border-t border-x border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)] outline-none"
      >
        <div className="flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-[var(--fc-border)]" />
        </div>
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 pb-3 border-b border-[var(--fc-border-subtle)]">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-[var(--fc-text-primary)] truncate">{title}</h3>
            {subtitle && <p className="text-[12px] text-[var(--fc-text-secondary)] truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Close sheet"
            onClick={() => onCloseRef.current()}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="fc-scroll flex-1 px-4 pt-3">{children}</div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
};
