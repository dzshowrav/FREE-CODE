export interface VisualViewportBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Returns the currently visible viewport rectangle, accounting for Android soft
 * keyboard shrinkage (`window.visualViewport`) and falling back to window bounds.
 */
export function getVisualViewportBounds(): VisualViewportBounds {
  if (typeof window === "undefined") {
    return { left: 0, top: 0, width: 360, height: 640 };
  }
  const vv = window.visualViewport;
  if (vv && vv.width > 0 && vv.height > 0) {
    return {
      left: vv.offsetLeft || 0,
      top: vv.offsetTop || 0,
      width: vv.width,
      height: vv.height,
    };
  }
  return {
    left: 0,
    top: 0,
    width: window.innerWidth || 360,
    height: window.innerHeight || 640,
  };
}

function readSafeAreaPx(varName: string): number {
  if (typeof window === "undefined" || typeof document === "undefined") return 0;
  try {
    const raw = window.getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

/**
 * Clamps a floating toolbar/popover (`left`/`top` positioned relative to the viewport,
 * with `x` interpreted as center-X when `centeredX` is true) strictly inside the
 * visible viewport, respecting safe-area insets and the soft keyboard.
 */
export function clampToVisualViewport(input: {
  x: number;
  y: number;
  width: number;
  height: number;
  margin?: number;
  centeredX?: boolean;
}): { x: number; y: number; maxWidth: number } {
  const margin = input.margin ?? 8;
  const vp = getVisualViewportBounds();
  const safeTop = readSafeAreaPx("--fc-safe-top");
  const safeBottom = readSafeAreaPx("--fc-safe-bottom");
  const maxWidth = Math.max(120, Math.floor(vp.width - margin * 2));
  const effW = Math.min(Math.max(0, input.width), maxWidth);
  const effH = Math.max(0, input.height);

  const minY = vp.top + Math.max(margin, safeTop + 4);
  const maxY = Math.max(minY, vp.top + vp.height - effH - Math.max(margin, safeBottom + 4));
  const clampedY = Math.min(maxY, Math.max(minY, input.y));

  if (input.centeredX !== false) {
    const half = effW / 2;
    const minX = vp.left + half + margin;
    const maxX = Math.max(minX, vp.left + vp.width - half - margin);
    return {
      x: Math.min(maxX, Math.max(minX, input.x)),
      y: clampedY,
      maxWidth,
    };
  }

  const minX = vp.left + margin;
  const maxX = Math.max(minX, vp.left + vp.width - effW - margin);
  return {
    x: Math.min(maxX, Math.max(minX, input.x)),
    y: clampedY,
    maxWidth,
  };
}
