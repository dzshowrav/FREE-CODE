/**
 * next12.md Phase 4: Shared Terminal Style State (Screenshot-3 bash prompt & clean ls)
 *
 * Persisted atomically to `~/.config/opencode/terminal-style.json` so Node runtime,
 * Android native bridge, WebView UI, and already-open bash PTYs stay 100% synced
 * with zero manual reload or shell restart.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export type TerminalPromptStyle = "powerline" | "classic"
export type TerminalLsColumnOrder = "name-size-date"

export interface TerminalStyleSnapshot {
  version: number
  promptStyle: TerminalPromptStyle
  nerdFontIcons: boolean
  cleanLs: boolean
  lsColumnOrder: TerminalLsColumnOrder
  updatedAt: number
}

export function getTerminalStyleFilePath(): string {
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "terminal-style.json")
}

export function readTerminalStyleState(): TerminalStyleSnapshot {
  let promptStyle: TerminalPromptStyle =
    process.env.FREECODE_PROMPT_STYLE === "classic" ? "classic" : "powerline"
  let nerdFontIcons = process.env.FREECODE_NERD_ICONS !== "0"
  let cleanLs = process.env.FREECODE_LS_CLEAN !== "0"
  let updatedAt = Date.now()

  const filePath = getTerminalStyleFilePath()
  if (existsSync(filePath)) {
    try {
      const raw = JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>
      if (raw.promptStyle === "classic" || raw.promptStyle === "powerline") {
        promptStyle = raw.promptStyle
      }
      if (typeof raw.nerdFontIcons === "boolean") nerdFontIcons = raw.nerdFontIcons
      if (typeof raw.cleanLs === "boolean") cleanLs = raw.cleanLs
      if (typeof raw.updatedAt === "number") updatedAt = raw.updatedAt
    } catch {
      // Fall back to env/defaults if JSON is temporarily unreadable
    }
  }

  return {
    version: 1,
    promptStyle,
    nerdFontIcons,
    cleanLs,
    lsColumnOrder: "name-size-date",
    updatedAt,
  }
}

export function writeTerminalStyleState(patch: {
  promptStyle?: TerminalPromptStyle
  nerdFontIcons?: boolean
  cleanLs?: boolean
}): TerminalStyleSnapshot {
  const cur = readTerminalStyleState()
  const next: TerminalStyleSnapshot = {
    version: 1,
    promptStyle:
      patch.promptStyle === "classic" || patch.promptStyle === "powerline"
        ? patch.promptStyle
        : cur.promptStyle,
    nerdFontIcons: typeof patch.nerdFontIcons === "boolean" ? patch.nerdFontIcons : cur.nerdFontIcons,
    cleanLs: typeof patch.cleanLs === "boolean" ? patch.cleanLs : cur.cleanLs,
    lsColumnOrder: "name-size-date",
    updatedAt: Date.now(),
  }

  const filePath = getTerminalStyleFilePath()
  mkdirSync(join(filePath, ".."), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  writeFileSync(tmpPath, JSON.stringify(next, null, 2) + "\n", "utf8")
  renameSync(tmpPath, filePath)

  process.env.FREECODE_PROMPT_STYLE = next.promptStyle
  process.env.FREECODE_NERD_ICONS = next.nerdFontIcons ? "1" : "0"
  process.env.FREECODE_LS_CLEAN = next.cleanLs ? "1" : "0"
  return next
}
