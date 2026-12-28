import { nativeBridge } from "../bridge/nativeBridge";

export type HapticKind = "tick" | "tap" | "confirm" | "reject" | "long_press";
export type HapticIntensity = "off" | "light" | "medium" | "strong";

export const STORAGE_HAPTICS = "freecode:haptics";

const VALID_INTENSITIES = new Set<HapticIntensity>(["off", "light", "medium", "strong"]);
const listeners = new Set<(level: HapticIntensity) => void>();

let cachedIntensity: HapticIntensity | null = null;

function readInitialIntensity(): HapticIntensity {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_HAPTICS) : null;
    if (raw && VALID_INTENSITIES.has(raw as HapticIntensity)) {
      return raw as HapticIntensity;
    }
  } catch {
    // Ignore storage errors
  }
  return "medium";
}

export function getHapticIntensity(): HapticIntensity {
  if (cachedIntensity === null) cachedIntensity = readInitialIntensity();
  return cachedIntensity;
}

export function setHapticIntensity(level: HapticIntensity): HapticIntensity {
  const safe: HapticIntensity = VALID_INTENSITIES.has(level) ? level : "medium";
  cachedIntensity = safe;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_HAPTICS, safe);
    }
  } catch {
    // Ignore storage errors
  }
  for (const fn of listeners) fn(safe);
  return safe;
}

export function subscribeHaptics(listener: (level: HapticIntensity) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveHapticKind(
  kind: HapticKind,
  intensity: HapticIntensity,
): HapticKind | null {
  if (intensity === "off") return null;
  if (intensity === "light") {
    if (kind === "tap" || kind === "long_press") return "tick";
    if (kind === "reject") return "tap";
    return kind;
  }
  if (intensity === "strong") {
    if (kind === "tick") return "tap";
    return kind;
  }
  return kind;
}

/**
 * Triggers crisp native Android haptic feedback via `FreeCodeBridge.triggerHaptic()`
 * (uses `View.performHapticFeedback()`, respecting OS touch-feedback settings).
 */
export function triggerHaptic(kind: HapticKind): void {
  const resolved = resolveHapticKind(kind, getHapticIntensity());
  if (!resolved) return;
  nativeBridge.triggerHaptic(resolved);
}
