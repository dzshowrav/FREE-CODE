/**
 * next17.md Phase 1: Shared Haptic Feedback Preference State
 *
 * Persisted atomically to `~/.config/opencode/haptics.json` so WebView UI and
 * backend stay 100% synced across sessions with zero manual reload.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export type HapticIntensity = "off" | "light" | "medium" | "strong"

export interface HapticPreferenceSnapshot {
  version: number
  intensity: HapticIntensity
  updatedAt: number
}

const VALID_INTENSITIES = new Set<HapticIntensity>(["off", "light", "medium", "strong"])

export function getHapticsFilePath(): string {
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "haptics.json")
}

export function readHapticsState(): HapticPreferenceSnapshot {
  let intensity: HapticIntensity = "medium"
  let updatedAt = Date.now()
  const filePath = getHapticsFilePath()
  if (existsSync(filePath)) {
    try {
      const raw = JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>
      if (typeof raw.intensity === "string" && VALID_INTENSITIES.has(raw.intensity as HapticIntensity)) {
        intensity = raw.intensity as HapticIntensity
      }
      if (typeof raw.updatedAt === "number") updatedAt = raw.updatedAt
    } catch {
      // Fall back to default when unreadable
    }
  }
  return { version: 1, intensity, updatedAt }
}

export function writeHapticsState(intensity: unknown): HapticPreferenceSnapshot {
  if (typeof intensity !== "string" || !VALID_INTENSITIES.has(intensity as HapticIntensity)) {
    throw new Error("Invalid haptic intensity (expected off | light | medium | strong)")
  }
  const next: HapticPreferenceSnapshot = {
    version: 1,
    intensity: intensity as HapticIntensity,
    updatedAt: Date.now(),
  }
  const filePath = getHapticsFilePath()
  mkdirSync(join(filePath, ".."), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  writeFileSync(tmpPath, JSON.stringify(next, null, 2) + "\n", "utf8")
  renameSync(tmpPath, filePath)
  return next
}
