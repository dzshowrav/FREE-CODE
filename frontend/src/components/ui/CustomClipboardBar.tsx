import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Clipboard, Copy, Scissors, TextSelect, Trash2 } from "lucide-react";
import { nativeBridge } from "../../bridge/nativeBridge";

interface MenuState {
  open: boolean;
  x: number;
  y: number;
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
    target: null,
    selectedText: "",
  });

  // Clamp toolbar strictly inside viewport horizontally & vertically after measuring rendered size
  useLayoutEffect(() => {
    if (!menu.open || !barRef.current) return;
    const width = barRef.current.offsetWidth || 240;
    const height = barRef.current.offsetHeight || 40;
    const half = width / 2;
    const minX = half + 8;
    const maxX = Math.max(minX, window.innerWidth - half - 8);
    const minY = 8;
    const maxY = Math.max(minY, window.innerHeight - height - 8);
    const clampedX = Math.min(maxX, Math.max(minX, menu.x));
    const clampedY = Math.min(maxY, Math.max(minY, menu.y));
    if (Math.abs(clampedX - menu.x) > 0.5 || Math.abs(clampedY - menu.y) > 0.5) {
      setMenu((prev) => ({ ...prev, x: clampedX, y: clampedY }));
    }
  }, [menu.open, menu.x, menu.y, menu.target]);

  useEffect(() => {
    const openForElement = (el: EventTarget | null, clientX?: number, clientY?: number) => {
      const editable =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
          ? el
          : document.activeElement instanceof HTMLInputElement ||
              document.activeElement instanceof HTMLTextAreaElement
            ? document.activeElement
            : null;
      const sel = window.getSelection()?.toString() ?? "";
      if (!editable && !sel) return;
      const rect = editable?.getBoundingClientRect();
      const approxHalf = 140;
      const rawX = clientX ?? (rect ? rect.left + rect.width / 2 : window.innerWidth / 2);
      const minX = approxHalf + 8;
      const maxX = Math.max(minX, window.innerWidth - approxHalf - 8);
      const x = Math.min(maxX, Math.max(minX, rawX));
      const y = Math.max(52, (clientY ?? (rect ? rect.top : window.innerHeight / 2)) - 52);
      setMenu({ open: true, x, y, target: editable, selectedText: sel });
    };

    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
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
    if (text) await nativeBridge.writeClipboard(text);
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
        maxWidth: "calc(100vw - 16px)",
      }}
      className="fixed z-[90] inline-flex items-center gap-0.5 px-1.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-strong)] shadow-[var(--fc-shadow-lg)] overflow-x-auto fc-animate-enter"
    >
      {menu.target && (
        <button
          type="button"
          onClick={() => void handleCut()}
          className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)]"
        >
          <Scissors className="w-3.5 h-3.5" />
          <span>Cut</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)]"
      >
        <Copy className="w-3.5 h-3.5" />
        <span>Copy</span>
      </button>
      {menu.target && (
        <button
          type="button"
          onClick={() => void handlePaste()}
          className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)]"
        >
          <Clipboard className="w-3.5 h-3.5" />
          <span>Paste</span>
        </button>
      )}
      <button
        type="button"
        onClick={handleSelectAll}
        className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-accent-soft)] hover:text-[var(--fc-accent)] whitespace-nowrap shrink-0"
      >
        <TextSelect className="w-3.5 h-3.5" />
        <span>All</span>
      </button>
      {menu.target && (
        <button
          type="button"
          onClick={handleDeleteSelected}
          className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-semibold text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)] whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete</span>
        </button>
      )}
    </div>
  );
};
