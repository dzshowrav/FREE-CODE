import path from "node:path"
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { builtinModules } from "node:module"
import { readFile } from "node:fs/promises"
import { build } from "../frontend/node_modules/vite/dist/node/index.js"
import { compiledModelsSnapshotModule, bundledModelsSnapshot } from "../opencode/packages/core/script/models-snapshot"

const rootDir = path.resolve(import.meta.dirname)
const runtimeOutDir = path.resolve(rootDir, "../app/src/main/assets/runtime")
mkdirSync(runtimeOutDir, { recursive: true })
const opencodePkg = JSON.parse(await readFile(path.resolve(rootDir, "../opencode/package.json"), "utf8"))
const opencodeVersion = opencodePkg.version || "2.6.7"

function resolvePhotonWasm() {
  const coreWasm = path.resolve(rootDir, "../opencode/packages/core/node_modules/@silvia-odwyer/photon-node/photon_rs_bg.wasm")
  if (existsSync(coreWasm)) return coreWasm
  const bunStore = path.resolve(rootDir, "../opencode/node_modules/.bun")
  if (existsSync(bunStore)) {
    const match = readdirSync(bunStore).filter((d) => d.startsWith("@silvia-odwyer+photon-node@")).sort().pop()
    if (match) {
      const cand = path.join(bunStore, match, "node_modules/@silvia-odwyer/photon-node/photon_rs_bg.wasm")
      if (existsSync(cand)) return cand
    }
  }
  return null
}

function resolveWsEntry() {
  const simWs = path.resolve(rootDir, "../opencode/packages/simulation/node_modules/ws/wrapper.mjs")
  if (existsSync(simWs)) return simWs
  const bunStore = path.resolve(rootDir, "../opencode/node_modules/.bun")
  if (existsSync(bunStore)) {
    const match = readdirSync(bunStore).filter((d) => d.startsWith("ws@")).sort().pop()
    if (match) {
      const cand = path.join(bunStore, match, "node_modules/ws/wrapper.mjs")
      if (existsSync(cand)) return cand
    }
  }
  return "ws"
}

console.log("[opencode-runtime] Compiling models.dev snapshot...")
const snapshotModule = compiledModelsSnapshotModule(await bundledModelsSnapshot())

console.log("[opencode-runtime] Bundling headless opencode-server.mjs via Vite SSR...")
const buildResult = await build({
  configFile: false,
  root: rootDir,
  plugins: [
    {
      name: "freecode:resolve-workspace",
      enforce: "pre",
      resolveId(source, importer, options) {
        if (
          importer &&
          importer.replaceAll("\\", "/").endsWith("/opencode-runtime/src/freecode-entry.ts") &&
          !source.startsWith(".") &&
          !path.isAbsolute(source) &&
          !source.startsWith("node:") &&
          !source.startsWith("virtual:")
        ) {
          return this.resolve(source, path.resolve(rootDir, "../opencode/packages/server/src/process.ts"), {
            ...options,
            skipSelf: true,
          })
        }
      },
    },
    {
      name: "freecode:raw-text",
      enforce: "pre",
      async load(id) {
        if (snapshotModule && /models-dev[/\\]bundled\.[jt]s$/.test(id)) return snapshotModule
        if (!id.endsWith(".md") && !id.endsWith(".txt")) return
        return `export default ${JSON.stringify(await readFile(id, "utf8"))}`
      },
    },
    {
      name: "freecode:runtime-fixes",
      enforce: "pre",
      transform(code, id) {
        const norm = id.replaceAll("\\", "/")
        if (norm.endsWith("turndown/lib/turndown.es.js")) {
          return (
            `import domino from "@mixmark-io/domino"\n` +
            code.replace("    var domino = require('@mixmark-io/domino');", "")
          )
        }
        if (norm.endsWith("/packages/core/src/pty/pty.node.ts")) {
          return [
            'import { createRequire } from "node:module";',
            'import { spawn as cpSpawn } from "node:child_process";',
            "let cachedPty;",
            "function getNativePty() {",
            "  if (cachedPty !== undefined) return cachedPty;",
            "  try {",
            '    cachedPty = createRequire(import.meta.url)(process.env.OPENCODE_NODE_PTY_PATH ?? "@lydell/node-pty");',
            "  } catch {",
            "    cachedPty = null;",
            "  }",
            "  return cachedPty;",
            "}",
            "export function spawn(file, args, opts = {}) {",
            "  const native = getNativePty();",
            "  if (native) {",
            "    const proc = native.spawn(file, args, opts);",
            "    return {",
            "      pid: proc.pid,",
            "      onData: (fn) => proc.onData(fn),",
            "      onExit: (fn) => proc.onExit(fn),",
            "      write: (d) => proc.write(d),",
            "      resize: (c, r) => proc.resize(c, r),",
            "      kill: (sig) => proc.kill(sig),",
            "    };",
            "  }",
            '  const proc = cpSpawn(file, args, { cwd: opts.cwd, env: opts.env, stdio: ["pipe", "pipe", "pipe"] });',
            "  return {",
            "    pid: proc.pid ?? 0,",
            "    onData(fn) {",
            '      const onOut = (buf) => fn(buf.toString("utf8"));',
            '      proc.stdout?.on("data", onOut);',
            '      proc.stderr?.on("data", onOut);',
            '      return { dispose: () => { proc.stdout?.off("data", onOut); proc.stderr?.off("data", onOut); } };',
            "    },",
            "    onExit(fn) {",
            '      const onClose = (code, signal) => fn({ exitCode: code ?? 0, signal: signal ?? undefined });',
            '      proc.once("exit", onClose);',
            '      return { dispose: () => proc.off("exit", onClose) };',
            "    },",
            "    write: (d) => { proc.stdin?.write(d); },",
            "    resize: () => {},",
            "    kill: (sig) => { proc.kill(sig); },",
            "  };",
            "}",
          ].join("\n")
        }
        if (norm.endsWith("/packages/core/src/image/photon-wasm.node.ts")) {
          return [
            'import path from "node:path";',
            'import { fileURLToPath } from "node:url";',
            'export default process.env.OPENCODE_PHOTON_WASM_PATH ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "photon_rs_bg.wasm");',
          ].join("\n")
        }
        if (norm.endsWith("/fff-node/dist/index.js") || norm.endsWith("/fff-node/dist/index.cjs")) {
          return "export const FileFinder = undefined;\nexport default { FileFinder: undefined };"
        }
        if (norm.endsWith("/ffi-rs/index.js")) {
          return [
            "const noop = () => undefined;",
            "export const DataType = new Proxy({}, { get: (_t, k) => k });",
            "export const PointerType = {};",
            "export const FFITypeTag = {};",
            "export const open = noop;",
            "export const close = noop;",
            "export const load = () => ({});",
            "export const define = () => ({});",
            "export const isNullPointer = () => true;",
            "export const createPointer = noop;",
            "export const restorePointer = noop;",
            "export const unwrapPointer = noop;",
            "export const wrapPointer = noop;",
            "export const freePointer = noop;",
            "export const funcConstructor = () => noop;",
            "export default { DataType, PointerType, FFITypeTag, open, close, load, define, isNullPointer, createPointer, restorePointer, unwrapPointer, wrapPointer, freePointer, funcConstructor };",
          ].join("\n")
        }
        if (norm.endsWith("/fff-node/dist/src/binary.js")) {
          return code.replace("export function findBinary() {", "export function findBinary() { return '';")
        }
      },
    },
  ],
  resolve: {
    conditions: ["node"],
    alias: [
      { find: /^virtual:opencode-app-assets$/, replacement: path.resolve(rootDir, "src/empty-assets.ts") },
      { find: /^ws$/, replacement: resolveWsEntry() },
    ],
  },
  define: {
    "process.env.WS_NO_BUFFER_UTIL": JSON.stringify("1"),
    "__OPENCODE_PKG_VERSION__": JSON.stringify(opencodeVersion),
  },
  ssr: { noExternal: true },
  build: {
    ssr: "src/freecode-entry.ts",
    target: "node26",
    outDir: runtimeOutDir,
    emptyOutDir: false,
    minify: true,
    rollupOptions: {
      output: {
        format: "esm",
        entryFileNames: "opencode-server.mjs",
        inlineDynamicImports: true,
        banner: [
          'import { fileURLToPath as __fcFileURLToPath } from "node:url";',
          'import { dirname as __fcDirname } from "node:path";',
          "var __filename = __fcFileURLToPath(import.meta.url);",
          "var __dirname = __fcDirname(__filename);",
        ].join("\n"),
      },
    },
  },
})

writeFileSync(path.join(runtimeOutDir, "package.json"), JSON.stringify({ type: "module" }, null, 2) + "\n")
const photonWasmSrc = resolvePhotonWasm()
if (!photonWasmSrc) {
  throw new Error("Could not locate @silvia-odwyer/photon-node/photon_rs_bg.wasm")
}
copyFileSync(photonWasmSrc, path.join(runtimeOutDir, "photon_rs_bg.wasm"))
const outputs = Array.isArray(buildResult) ? buildResult.flatMap((r) => r.output ?? []) : buildResult?.output ?? []
const builtinSet = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)])
const externalImports = outputs.flatMap((o) => o.imports ?? []).filter((imp) => !imp.startsWith("node:") && !builtinSet.has(imp) && !imp.startsWith("./"))
console.log("[opencode-runtime] External non-builtin imports in bundle:", JSON.stringify(externalImports))
if (externalImports.length > 0) {
  throw new Error(`Unbundled third-party imports remain in opencode-server.mjs: ${externalImports.join(", ")}`)
}
console.log("[opencode-runtime] Built:", path.join(runtimeOutDir, "opencode-server.mjs"))
