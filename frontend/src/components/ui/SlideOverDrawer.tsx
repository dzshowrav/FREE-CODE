import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";

interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  scrollable?: boolean;
  widthClass?: string;
  children: React.ReactNode;
}

export const SlideOverDrawer: React.FC<SlideOverDrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  scrollable = true,
  widthClass = "w-full md:max-w-[680px]",
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragX, setDragX] = useState(0);

  useEffect(() => {
    if (!open) {
      setDragX(0);
      return;
    }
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

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    // Edge-start swipe (left 36px) so inner horizontal code scrolls stay unaffected
    if (t.clientX <= 36) {
      touchStartRef.current = { x: t.clientX, y: t.clientY };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = Math.abs(t.clientY - touchStartRef.current.y);
    if (dx > 12 && dx > dy) {
      setDragX(dx);
    }
  };

  const handleTouchEnd = () => {
    if (!touchStartRef.current) return;
    touchStartRef.current = null;
    if (dragX > 90) {
      setDragX(0);
      onCloseRef.current();
    } else {
      setDragX(0);
    }
  };

  const content = (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[var(--fc-bg-scrim)] backdrop-blur-[2px]"
      onClick={() => onCloseRef.current()}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={
          dragX > 0
            ? { transform: `translateX(${dragX}px)`, transition: "none" }
            : undefined
        }
        className={`fc-slide-over-enter relative flex flex-col h-[100dvh] ${widthClass} bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)] border-l border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)] outline-none`}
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
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
};
