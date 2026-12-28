import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Clipboard, Copy, Scissors, TextSelect, Trash2 } from "lucide-react";
import { nativeBridge } from "../../bridge/nativeBridge";
import { clampToVisualViewport, getVisualViewportBounds } from "../../utils/viewportClamp";
import { triggerHaptic } from "../../utils/haptics";

function isInsideTerminal(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  return Boolean(el.closest(".xterm") || el.classList.contains("xterm-helper-textarea"));
}

interface MenuState {
  open: boolean;
  x: number;
  y: number;
  maxWidth: number;
  target: HTMLInputElement | HTMLTextAreaElement | null;
  selectedText: string;
}

/**
 * Custom FREE-CODE floating clipboard pill toolbar replacing Android's native
 * stock ActionMode floating bar (Cut / Copy / Paste / Select all).
 */
export const CustomClipboardBar: React.FC = () => {
  const barRef = useRef<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<MenuState>({
    open: false,
    x: 0,
    y: 0,
    maxWidth: 344,
    target: null,
    selectedText: "",
  });

  // Clamp toolbar strictly inside visible viewport (including soft keyboard & safe-area insets)
  useLayoutEffect(() => {
    if (!menu.open || !barRef.current) return;
    const width = barRef.current.offsetWidth || 220;
    const height = barRef.current.offsetHeight || 38;
    const clamped = clampToVisualViewport({
      x: menu.x,
      y: menu.y,
      width,
      height,
      margin: 8,
      centeredX: true,
    });
    if (
      Math.abs(clamped.x - menu.x) > 0.5 ||
      Math.abs(clamped.y - menu.y) > 0.5 ||
      Math.abs(clamped.maxWidth - menu.maxWidth) > 0.5
    ) {
      setMenu((prev) => ({ ...prev, x: clamped.x, y: clamped.y, maxWidth: clamped.maxWidth }));
    }
  }, [menu.open, menu.x, menu.y, menu.maxWidth, menu.target]);

  useEffect(() => {
    if (!menu.open) return;
    const reclamp = () => {
      const bar = barRef.current;
      if (!bar) return;
      setMenu((prev) => {
        if (!prev.open) return prev;
        const clamped = clampToVisualViewport({
          x: prev.x,
          y: prev.y,
          width: bar.offsetWidth || 220,
          height: bar.offsetHeight || 38,
          margin: 8,
          centeredX: true,
        });
        if (
          Math.abs(clamped.x - prev.x) <= 0.5 &&
          Math.abs(clamped.y - prev.y) <= 0.5 &&
          Math.abs(clamped.maxWidth - prev.maxWidth) <= 0.5
        ) {
          return prev;
        }
        return { ...prev, x: clamped.x, y: clamped.y, maxWidth: clamped.maxWidth };
      });
    };
    window.addEventListener("resize", reclamp);
    window.visualViewport?.addEventListener("resize", reclamp);
    window.visualViewport?.addEventListener("scroll", reclamp);
    return () => {
      window.removeEventListener("resize", reclamp);
      window.visualViewport?.removeEventListener("resize", reclamp);
      window.visualViewport?.removeEventListener("scroll", reclamp);
    };
  }, [menu.open]);

  useEffect(() => {
    const openForElement = (el: EventTarget | null, clientX?: number, clientY?: number) => {
      // Never pop up over xterm.js terminal — TerminalDrawer owns its own selection quickBar.
      if (isInsideTerminal(el) || isInsideTerminal(document.activeElement)) return;
      const editable =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
          ? el
          : document.activeElement instanceof HTMLInputElement ||
              document.activeElement instanceof HTMLTextAreaElement
            ? document.activeElement
            : null;
      if (editable && isInsideTerminal(editable)) return;
      const sel = window.getSelection()?.toString() ?? "";
      if (!editable && !sel) return;
      const vp = getVisualViewportBounds();
      const rect = editable?.getBoundingClientRect();
      const rawX = clientX ?? (rect ? rect.left + rect.width / 2 : vp.left + vp.width / 2);
      const rawY = (clientY ?? (rect ? rect.top : vp.top + vp.height / 2)) - 48;
      const clamped = clampToVisualViewport({
        x: rawX,
        y: rawY,
        width: 240,
        height: 40,
        margin: 8,
        centeredX: true,
      });
      setMenu({
        open: true,
        x: clamped.x,
        y: clamped.y,
        maxWidth: clamped.maxWidth,
        target: editable,
        selectedText: sel,
      });
      triggerHaptic("long_press");
    };

    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (isInsideTerminal(target) || isInsideTerminal(document.activeElement)) return;
      const isEditable =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      const hasSel = Boolean(window.getSelection()?.toString());
      if (isEditable || hasSel || target?.closest(".fc-selectable")) {
        e.preventDefault();
        openForElement(target, e.clientX, e.clientY);
      }
    };

    const onNativeSelectionMenu = () => {
      openForElement(document.activeElement);
    };

    const onPointerDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el?.closest("[data-fc-clipboard-bar]")) {
        setMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
      }
    };

    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("freecode:selection-menu", onNativeSelectionMenu);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("freecode:selection-menu", onNativeSelectionMenu);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  if (!menu.open) return null;

  const getEditableSelection = (el: HTMLInputElement | HTMLTextAreaElement) => {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    return { start, end, text: el.value.slice(start, end) };
  };

  const replaceEditableRange = (
    el: HTMLInputElement | HTMLTextAreaElement,
    start: number,
    end: number,
    replacement: string,
  ) => {
    const nextVal = el.value.slice(0, start) + replacement + el.value.slice(end);
    const setter =
      el instanceof HTMLTextAreaElement
        ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
        : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(el, nextVal);
    else el.value = nextVal;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
    const caret = start + replacement.length;
    el.setSelectionRange?.(caret, caret);
  };

  const handleCopy = async () => {
    const text = menu.target
      ? getEditableSelection(menu.target).text || menu.target.value
      : menu.selectedText;
    if (text) {
      await nativeBridge.writeClipboard(text);
      triggerHaptic("confirm");
    }
    setMenu((prev) => ({ ...prev, open: false }));
  };

  const handleCut = async () => {
    if (!menu.target) return;
    const { start, end, text } = getEditableSelection(menu.target);
    if (text) {
      await nativeBridge.writeClipboard(text);
      replaceEditableRange(menu.target, start, end, "");
    }
    setMenu((prev) => ({ ...prev, open: false }));
  };

  const handleDeleteSelected = () => {
    if (!menu.target) return;
    const { start, end, text } = getEditableSelection(menu.target);
    if (text) {
      replaceEditableRange(menu.target, start, end, "");
    } else if (menu.target.value) {
      replaceEditableRange(menu.target, 0, menu.target.value.length, "");
    }
    setMenu((prev) => ({ ...prev, open: false }));
  };

  const handlePaste = async () => {
    if (!menu.target) return;
    const pasted = await nativeBridge.readClipboard();
    if (pasted) {
      const { start, end } = getEditableSelection(menu.target);
      replaceEditableRange(menu.target, start, end, pasted);
    }
    setMenu((prev) => ({ ...prev, open: false }));
  };

  const handleSelectAll = () => {
    if (menu.target) {
      menu.target.focus();
      menu.target.select();
    } else {
      const sel = window.getSelection();
      const node = sel?.anchorNode?.parentElement?.closest(".fc-selectable");
      if (sel && node) {
        const range = document.createRange();
        range.selectNodeContents(node);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    setMenu((prev) => ({ ...prev, open: false }));
  };

  return (
    <div
      ref={barRef}
      data-fc-clipboard-bar="1"
      role="toolbar"
      aria-label="FREE-CODE clipboard actions"
      style={{
        left: menu.x,
        top: menu.y,
        transform: "translateX(-50%)",
        maxWidth: `${menu.maxWidth}px`,
      }}
      className="fixed z-[90] inline-flex items-center gap-0.5 px-1 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-strong)] shadow-[var(--fc-shadow-lg)] overflow-x-auto fc-scroll-x fc-animate-enter"
    >
      {menu.target && (
        <button
          type="button"
          onClick={() => void handleCut()}
          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-pill)] text-[11.5px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)] whitespace-nowrap shrink-0"
        >
          <Scissors className="w-3.5 h-3.5 shrink-0" />
          <span>Cut</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-pill)] text-[11.5px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)] whitespace-nowrap shrink-0"
      >
        <Copy className="w-3.5 h-3.5 shrink-0" />
        <span>Copy</span>
      </button>
      {menu.target && (
        <button
          type="button"
          onClick={() => void handlePaste()}
          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-pill)] text-[11.5px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)] whitespace-nowrap shrink-0"
        >
          <Clipboard className="w-3.5 h-3.5 shrink-0" />
          <span>Paste</span>
        </button>
      )}
      <button
        type="button"
        onClick={handleSelectAll}
        className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-pill)] text-[11.5px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)] whitespace-nowrap shrink-0"
      >
        <TextSelect className="w-3.5 h-3.5 shrink-0" />
        <span>All</span>
      </button>
      {menu.target && (
        <button
          type="button"
          onClick={handleDeleteSelected}
          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-pill)] text-[11.5px] font-semibold text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)] whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" />
          <span>Delete</span>
        </button>
      )}
    </div>
  );
};
