import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  dismissible?: boolean;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  dismissible = true,
  maxWidthClass = "max-w-lg",
  children,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
      panelRef.current.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissible) {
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
  }, [open, dismissible]);

  if (!open) return null;

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--fc-bg-scrim)] backdrop-blur-[2px]"
      onClick={() => {
        if (dismissible) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`fc-animate-enter w-full ${maxWidthClass} max-h-[88dvh] flex flex-col rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)] outline-none`}
      >
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--fc-border-subtle)]">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold text-[var(--fc-text-primary)] truncate">{title}</h2>
            {subtitle && <p className="text-[13px] text-[var(--fc-text-secondary)] mt-0.5 truncate">{subtitle}</p>}
          </div>
          {dismissible && (
            <button
              type="button"
              aria-label="Close dialog"
              onClick={() => onCloseRef.current()}
              className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] hover:text-[var(--fc-text-primary)] shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        <div className="fc-scroll flex-1 p-5">{children}</div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
};
