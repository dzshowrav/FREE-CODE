import { NodeServices } from "@effect/platform-node"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { AppProcess } from "@opencode/util/process"
import { Effect } from "effect"
import { randomBytes } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { start } from "../../opencode/packages/server/src/process"
import {
  ensureCoreMcpRegistered,
  ensureDefaultPermissionsRegistered,
  findFreePort,
  startExtensionGateway,
} from "./freecode-extensions"
import { resolveActiveShellLauncher } from "./freecode-runtime-mode"
import { getActiveRootDir } from "./freecode-workspaces"

declare const __OPENCODE_PKG_VERSION__: string | undefined

// Enable safe Node.js-compatible OpenCode capabilities (never enable full_codemode/opencode_api which hide native tools and expect Bun globals)
if (!process.env.OPENCODE_FLAGS) {
  process.env.OPENCODE_FLAGS = "todo,artifacts,session_asset,sqlite_fts,subagent_join,mcp_apps"
}

// Always prefer active isolated FREE-CODE shell launcher (freecode-vterm in virtual-termux,
// freecode-shell in native-fast) so PTY and AI shell tools never fall back to com.termux/etc/profile
if (process.env.PREFIX) {
  const launcher = resolveActiveShellLauncher(process.env.PREFIX)
  const terminfoDir = join(process.env.PREFIX, "share", "terminfo")
  process.env.TERMINFO = terminfoDir
  process.env.TERMINFO_DIRS = `${terminfoDir}:${join(process.env.PREFIX, "etc", "terminfo")}:/system/etc/terminfo`
  process.env.FREECODE_RUNTIME_MODE = launcher.mode
  process.env.FREECODE_PROOT_NO_SECCOMP = launcher.noSeccomp ? "1" : "0"
  if (launcher.shellBin && launcher.shellBin !== "/bin/sh") {
    process.env.SHELL = launcher.shellBin
  }
  if (launcher.rcFile) {
    process.env.ENV = launcher.rcFile
    process.env.BASH_ENV = launcher.rcFile
  }
}

function resolveOpencodeVersion(): string {
  if (typeof __OPENCODE_PKG_VERSION__ === "string" && __OPENCODE_PKG_VERSION__.trim()) {
    return __OPENCODE_PKG_VERSION__.trim()
  }
  try {
    const here = dirname(fileURLToPath(import.meta.url))
    const pkg = JSON.parse(readFileSync(join(here, "package.json"), "utf8")) as { version?: string }
    if (pkg.version && /^\d+\.\d+\.\d+/.test(pkg.version)) return pkg.version
  } catch {
    // Fallback to synchronized upstream version
  }
  return "2.6.7"
}

function argValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag)
  return idx !== -1 && idx + 1 < process.argv.length ? process.argv[idx + 1] : undefined
}

function truthy(v?: string) {
  return v === "1" || v?.toLowerCase() === "true"
}

const hostname = argValue("--hostname") ?? "127.0.0.1"
const portStr = argValue("--port")
const port = portStr ? Number(portStr) : 4096
const password =
  process.env.OPENCODE_PASSWORD ||
  process.env.OPENCODE_SERVER_PASSWORD ||
  randomBytes(24).toString("base64url")

const main = Effect.gen(function* () {
  // Start OpenCode core directly inside the user's persisted active root workspace
  try {
    const initialRoot = getActiveRootDir(process.cwd())
    if (initialRoot && existsSync(initialRoot)) {
      process.chdir(initialRoot)
    }
  } catch {
    // Non-fatal fallback to inherited cwd
  }
  const global = yield* Global.Service
  const opencodeVersion = resolveOpencodeVersion()
  const dbPath = join(global.data, "opencode.db")
  const allowedOrigins = ["https://appassets.androidplatform.net"]
  const internalPort = yield* Effect.promise(() => findFreePort(hostname))
  // Seed fresh freecode-core auth header & default permission rules BEFORE upstream boots
  // so upstream never hits 401 Unauthorized on freecode-core or races with a mid-boot reload.
  ensureCoreMcpRegistered({ hostname, publicPort: port, password })
  ensureDefaultPermissionsRegistered()
  yield* start({
    app: {
      name: process.env.OPENCODE_CLIENT ?? "cli",
      version: opencodeVersion,
      channel: process.env.OPENCODE_CHANNEL ?? "latest",
    },
    hostname,
    port: internalPort,
    password,
    cors: allowedOrigins,
    database: {
      path: dbPath,
    },
    models: {
      url: process.env.OPENCODE_MODELS_URL,
      file: process.env.OPENCODE_MODELS_PATH,
      fetch: !truthy(process.env.OPENCODE_DISABLE_MODELS_FETCH),
    },
    config: {
      directory: process.env.OPENCODE_CONFIG_DIR,
      project: !truthy(process.env.OPENCODE_DISABLE_PROJECT_CONFIG),
      claude: true,
      file: process.env.OPENCODE_CONFIG,
      content: process.env.OPENCODE_CONFIG_CONTENT,
    },
    instructions: {
      claude: true,
    },
    fs: {
      filewatcher: false,
      fff: false,
    },
  })
  startExtensionGateway({
    hostname,
    publicPort: port,
    internalPort,
    password,
    dbPath,
    allowedOrigins,
  })
  return yield* Effect.never
}).pipe(
  Effect.scoped,
  Effect.provide(
    LayerNode.compile(LayerNode.group([Global.node, AppProcess.node]), {
      replacements: [
        Global.node.replace(
          Global.layerWith(process.env.OPENCODE_CONFIG_DIR ? { config: process.env.OPENCODE_CONFIG_DIR } : {}),
        ),
      ],
    }),
  ),
  Effect.provide(NodeServices.layer),
)

Effect.runPromise(main).catch((err) => {
  console.error(err)
  process.exit(1)
})
