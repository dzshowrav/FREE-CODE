import { NodeServices } from "@effect/platform-node"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { AppProcess } from "@opencode/util/process"
import { Effect } from "effect"
import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { start } from "../../opencode/packages/server/src/process"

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
  const global = yield* Global.Service
  yield* start({
    app: {
      name: process.env.OPENCODE_CLIENT ?? "free-code-android",
      version: "1.0.0",
      channel: "release",
    },
    hostname,
    port,
    password,
    cors: ["https://appassets.androidplatform.net"],
    database: {
      path: join(global.data, "opencode.db"),
    },
    models: {
      url: process.env.OPENCODE_MODELS_URL,
      file: process.env.OPENCODE_MODELS_PATH,
      fetch: !truthy(process.env.OPENCODE_DISABLE_MODELS_FETCH),
    },
    config: {
      directory: process.env.OPENCODE_CONFIG_DIR,
      project: !truthy(process.env.OPENCODE_DISABLE_PROJECT_CONFIG),
      claude: false,
      file: process.env.OPENCODE_CONFIG,
      content: process.env.OPENCODE_CONFIG_CONTENT,
    },
    instructions: {
      claude: false,
    },
    fs: {
      filewatcher: false,
      fff: false,
    },
  })
  console.log(`server listening on http://${hostname}:${port}`)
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
