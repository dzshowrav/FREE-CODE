/**
 * next11.md Phase 3: Standalone `proot` Virtual-Termux Runtime Mode State & Launcher Resolver
 *
 * Keeps `opencode-server.mjs` at 100% native speed outside `proot`, while routing AI shell
 * execution (`POST /api/experimental/shell/run`) and interactive PTY sessions (`POST /api/pty`)
 * through `$PREFIX/bin/freecode-vterm` when mode is `"virtual-termux"`.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export type RuntimeShellMode = "virtual-termux" | "native-fast"

export const TERMUX_VIRTUAL_PREFIX = "/data/data/com.termux/files/usr"

export interface RuntimeModeSnapshot {
  version: number
  mode: RuntimeShellMode
  noSeccomp: boolean
  prootAvailable: boolean
  vtermAvailable: boolean
  probeOk: boolean
  innerPrefix: string
  activeRoot: string
  updatedAt: number
  error?: string
}

export function getRuntimeModeFilePath(): string {
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "runtime-mode.json")
}

export function readRuntimeModeState(activeRoot = ""): RuntimeModeSnapshot {
  const prefix = process.env.PREFIX || ""
  const prootAvailable = Boolean(prefix && existsSync(join(prefix, "bin", "proot")))
  const vtermAvailable = Boolean(prefix && existsSync(join(prefix, "bin", "freecode-vterm")))
  const filePath = getRuntimeModeFilePath()

  let mode: RuntimeShellMode =
    process.env.FREECODE_RUNTIME_MODE === "native-fast"
      ? "native-fast"
      : process.env.FREECODE_RUNTIME_MODE === "virtual-termux"
        ? "virtual-termux"
        : prootAvailable && vtermAvailable
          ? "virtual-termux"
          : "native-fast"
  let noSeccomp = process.env.FREECODE_PROOT_NO_SECCOMP === "1"
  let probeOk = mode === "native-fast" || vtermAvailable
  let updatedAt = Date.now()
  let error: string | undefined

  if (existsSync(filePath)) {
    try {
      const raw = JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>
      if (raw.mode === "virtual-termux" || raw.mode === "native-fast") mode = raw.mode
      if (typeof raw.noSeccomp === "boolean") noSeccomp = raw.noSeccomp
      if (typeof raw.probeOk === "boolean") probeOk = raw.probeOk
      if (typeof raw.updatedAt === "number") updatedAt = raw.updatedAt
      if (typeof raw.error === "string" && raw.error.trim()) error = raw.error.trim()
    } catch {
      // Keep env/default snapshot
    }
  }

  return {
    version: 1,
    mode,
    noSeccomp,
    prootAvailable,
    vtermAvailable,
    probeOk,
    innerPrefix: mode === "virtual-termux" ? TERMUX_VIRTUAL_PREFIX : prefix || "/usr",
    activeRoot: activeRoot || process.env.FREECODE_ACTIVE_ROOT || "",
    updatedAt,
    ...(error ? { error } : {}),
  }
}

export function writeRuntimeModeState(
  patch: {
    mode?: RuntimeShellMode
    noSeccomp?: boolean
    probeOk?: boolean
    error?: string
  },
  activeRoot = "",
): RuntimeModeSnapshot {
  const cur = readRuntimeModeState(activeRoot)
  const nextMode: RuntimeShellMode =
    patch.mode === "native-fast" || patch.mode === "virtual-termux" ? patch.mode : cur.mode
  const nextNoSeccomp = typeof patch.noSeccomp === "boolean" ? patch.noSeccomp : cur.noSeccomp
  const nextProbeOk =
    typeof patch.probeOk === "boolean"
      ? patch.probeOk
      : nextMode === "native-fast"
        ? true
        : cur.vtermAvailable
  const next: RuntimeModeSnapshot = {
    version: 1,
    mode: nextMode,
    noSeccomp: nextNoSeccomp,
    prootAvailable: cur.prootAvailable,
    vtermAvailable: cur.vtermAvailable,
    probeOk: nextProbeOk,
    innerPrefix: nextMode === "virtual-termux" ? TERMUX_VIRTUAL_PREFIX : process.env.PREFIX || "/usr",
    activeRoot: activeRoot || cur.activeRoot,
    updatedAt: Date.now(),
    ...(patch.error ? { error: patch.error } : {}),
  }

  const filePath = getRuntimeModeFilePath()
  mkdirSync(join(filePath, ".."), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  writeFileSync(tmpPath, JSON.stringify(next, null, 2) + "\n", "utf8")
  renameSync(tmpPath, filePath)
  process.env.FREECODE_RUNTIME_MODE = next.mode
  process.env.FREECODE_PROOT_NO_SECCOMP = next.noSeccomp ? "1" : "0"
  return next
}

export function resolveActiveShellLauncher(prefix: string): {
  shellBin: string
  rcFile: string
  mode: RuntimeShellMode
  noSeccomp: boolean
  innerPrefix: string
} {
  const state = readRuntimeModeState()
  const fcVterm = prefix ? join(prefix, "bin", "freecode-vterm") : ""
  const fcVtermRc = prefix ? join(prefix, "etc", "freecode-vterm.bashrc") : ""
  const fcShell = prefix ? join(prefix, "bin", "freecode-shell") : ""
  const fcRc = prefix ? join(prefix, "etc", "freecode.bashrc") : ""

  if (state.mode === "virtual-termux" && fcVterm && existsSync(fcVterm)) {
    return {
      shellBin: fcVterm,
      rcFile: fcVtermRc && existsSync(fcVtermRc) ? fcVtermRc : "",
      mode: "virtual-termux",
      noSeccomp: state.noSeccomp,
      innerPrefix: TERMUX_VIRTUAL_PREFIX,
    }
  }
  return {
    shellBin: fcShell && existsSync(fcShell) ? fcShell : "/bin/sh",
    rcFile: fcRc && existsSync(fcRc) ? fcRc : "",
    mode: "native-fast",
    noSeccomp: state.noSeccomp,
    innerPrefix: prefix || "/usr",
  }
}

export async function syncRuntimeModeWithAndroidBridge(
  mode: RuntimeShellMode,
  noSeccomp?: boolean,
): Promise<Partial<RuntimeModeSnapshot> | null> {
  const bridgeUrl = process.env.FREECODE_ANDROID_BRIDGE?.trim()
  const bridgeToken = process.env.FREECODE_ANDROID_TOKEN?.trim()
  if (!bridgeUrl || !bridgeToken) return null
  try {
    const res = await fetch(`${bridgeUrl}/runtime/mode`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bridgeToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        mode,
        ...(typeof noSeccomp === "boolean" ? { noSeccomp } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    return (await res.json()) as Partial<RuntimeModeSnapshot>
  } catch {
    return null
  }
}
