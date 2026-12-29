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
        if (
          (norm.endsWith("/packages/core/src/session/runner/prompt/system.txt") ||
            norm.includes("/packages/core/src/plugin/system-prompt/") ||
            norm.endsWith("/packages/core/src/plugin/provider/claude-agent/language-model/system-prompt.ts")) &&
          code.includes("running in OpenCode")
        ) {
          return code.replaceAll("running in OpenCode", "running in FREE-CODE")
        }
        if (norm.endsWith("turndown/lib/turndown.es.js")) {
          return (
            `import domino from "@mixmark-io/domino"\n` +
            code.replace("    var domino = require('@mixmark-io/domino');", "")
          )
        }
        if (norm.endsWith("/packages/core/src/models-dev.ts")) {
          let next = code
          const patchedTimeout = next.replace('Effect.timeout("10 seconds")', 'Effect.timeout("3 seconds")')
          if (patchedTimeout === next) {
            console.warn('[opencode-runtime] WARN: models-dev.ts timeout pattern not found; keeping upstream timeout')
          } else {
            next = patchedTimeout
          }
          const patchedLog = next.replace(
            'Effect.logError("Failed to fetch models.dev", { cause })',
            'Effect.logWarning("models.dev refresh skipped (using bundled snapshot)", { cause })',
          )
          if (patchedLog === next) {
            console.warn('[opencode-runtime] WARN: models-dev.ts logError pattern not found; keeping upstream log')
          } else {
            next = patchedLog
          }
          return next === code ? undefined : next
        }
        if (norm.endsWith("/packages/core/src/pty/pty.node.ts")) {
          return [
            'import { createRequire } from "node:module";',
            'import { existsSync, readFileSync } from "node:fs";',
            'import { join } from "node:path";',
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
            "let cachedPython;",
            "function findPythonBin() {",
            "  if (cachedPython !== undefined) return cachedPython;",
            '  const prefix = process.env.PREFIX || "";',
            "  const candidates = [",
            '    prefix ? join(prefix, "bin", "python3") : "",',
            '    prefix ? join(prefix, "bin", "python") : "",',
            "  ].filter(Boolean);",
            "  cachedPython = candidates.find((p) => existsSync(p)) || null;",
            "  return cachedPython;",
            "}",
            // Real Linux PTY bridge using Python stdlib pty/termios/fcntl so Android gets a true
            // controlling TTY (setsid + TIOCSCTTY), job control, TIOCSWINSZ resize via fd 3, and ONLCR.
            "const PY_PTY_BRIDGE = [",
            '  "import fcntl, os, pty, select, signal, struct, sys, termios",',
            '  "cmd = sys.argv[1]",',
            '  "args = sys.argv[1:]",',
            '  "rows = int(os.environ.get(\\"FC_PTY_ROWS\\", \\"24\\"))",',
            '  "cols = int(os.environ.get(\\"FC_PTY_COLS\\", \\"80\\"))",',
            '  "ctl_fd = int(os.environ.get(\\"FC_PTY_CTL_FD\\", \\"-1\\"))",',
            '  "master, slave = pty.openpty()",',
            '  "try:",',
            '  "  fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack(\\"HHHH\\", rows, cols, 0, 0))",',
            '  "  attrs = termios.tcgetattr(slave)",',
            '  "  attrs[1] |= termios.OPOST | termios.ONLCR",',
            '  "  termios.tcsetattr(slave, termios.TCSANOW, attrs)",',
            '  "except Exception:",',
            '  "  pass",',
            '  "pid = os.fork()",',
            '  "if pid == 0:",',
            '  "  os.close(master)",',
            '  "  if ctl_fd >= 3 and ctl_fd != slave:",',
            '  "    try:",',
            '  "      os.close(ctl_fd)",',
            '  "    except Exception:",',
            '  "      pass",',
            '  "  os.setsid()",',
            '  "  try:",',
            '  "    fcntl.ioctl(slave, termios.TIOCSCTTY, 0)",',
            '  "  except Exception:",',
            '  "    pass",',
            '  "  os.dup2(slave, 0)",',
            '  "  os.dup2(slave, 1)",',
            '  "  os.dup2(slave, 2)",',
            '  "  if slave > 2:",',
            '  "    os.close(slave)",',
            '  "  os.execvpe(cmd, args, os.environ)",',
            '  "os.close(slave)",',
            '  "stopping = False",',
            '  "def _term(_sig, _frm):",',
            '  "  global stopping",',
            '  "  stopping = True",',
            '  "  try:",',
            '  "    os.killpg(pid, signal.SIGTERM)",',
            '  "  except Exception:",',
            '  "    pass",',
            '  "signal.signal(signal.SIGTERM, _term)",',
            '  "signal.signal(signal.SIGHUP, _term)",',
            '  "fds = [master, 0]",',
            '  "has_ctl = False",',
            '  "if ctl_fd >= 3 and ctl_fd != master:",',
            '  "  try:",',
            '  "    os.fstat(ctl_fd)",',
            '  "    fds.append(ctl_fd)",',
            '  "    has_ctl = True",',
            '  "  except Exception:",',
            '  "    has_ctl = False",',
            '  "ctl_buf = b\\"\\"",',
            '  "while not stopping:",',
            '  "  try:",',
            '  "    rlist, _, _ = select.select(fds, [], [], 0.25)",',
            '  "  except InterruptedError:",',
            '  "    continue",',
            '  "  except Exception:",',
            '  "    break",',
            '  "  if not rlist:",',
            '  "    try:",',
            '  "      wp, _ = os.waitpid(pid, os.WNOHANG)",',
            '  "      if wp == pid:",',
            '  "        break",',
            '  "    except ChildProcessError:",',
            '  "      break",',
            '  "    continue",',
            '  "  if master in rlist:",',
            '  "    try:",',
            '  "      data = os.read(master, 8192)",',
            '  "      if not data:",',
            '  "        break",',
            '  "      os.write(1, data)",',
            '  "    except OSError:",',
            '  "      break",',
            '  "  if 0 in rlist:",',
            '  "    try:",',
            '  "      data = os.read(0, 4096)",',
            '  "      if not data:",',
            '  "        fds = [f for f in fds if f != 0]",',
            '  "      else:",',
            '  "        os.write(master, data)",',
            '  "    except OSError:",',
            '  "      fds = [f for f in fds if f != 0]",',
            '  "  if has_ctl and ctl_fd in rlist:",',
            '  "    try:",',
            '  "      chunk = os.read(ctl_fd, 512)",',
            '  "      if not chunk:",',
            '  "        has_ctl = False",',
            '  "        fds = [f for f in fds if f != ctl_fd]",',
            '  "      else:",',
            '  "        ctl_buf += chunk",',
            '  "        while b\\"\\\\n\\" in ctl_buf:",',
            '  "          line, ctl_buf = ctl_buf.split(b\\"\\\\n\\", 1)",',
            '  "          parts = line.decode(\\"utf-8\\", \\"ignore\\").split(\\",\\")",',
            '  "          if len(parts) == 2:",',
            '  "            c, r = max(2, int(parts[0])), max(1, int(parts[1]))",',
            '  "            fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack(\\"HHHH\\", r, c, 0, 0))",',
            '  "            try:",',
            '  "              os.killpg(pid, signal.SIGWINCH)",',
            '  "            except Exception:",',
            '  "              pass",',
            '  "    except Exception:",',
            '  "      has_ctl = False",',
            '  "      fds = [f for f in fds if f != ctl_fd]",',
            '  "try:",',
            '  "  os.close(master)",',
            '  "except Exception:",',
            '  "  pass",',
            '  "try:",',
            '  "  _, status = os.waitpid(pid, 0)",',
            '  "  code = os.waitstatus_to_exitcode(status) if hasattr(os, \\"waitstatus_to_exitcode\\") else (status >> 8)",',
            '  "except Exception:",',
            '  "  code = 0",',
            '  "sys.exit(code)",',
            '].join("\\n");',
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
            "  const prefix = opts.env?.PREFIX || process.env.PREFIX || '';",
            "  const home = opts.env?.HOME || process.env.HOME || '';",
            "  let rtMode = opts.env?.FREECODE_RUNTIME_MODE || process.env.FREECODE_RUNTIME_MODE || '';",
            "  try {",
            "    const cfgDir = process.env.OPENCODE_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode');",
            "    const rtFile = join(cfgDir, 'runtime-mode.json');",
            "    if (existsSync(rtFile)) {",
            "      const parsed = JSON.parse(readFileSync(rtFile, 'utf8'));",
            "      if (parsed && (parsed.mode === 'virtual-termux' || parsed.mode === 'native-fast')) rtMode = parsed.mode;",
            "    }",
            "  } catch {}",
            "  const fcVterm = prefix ? join(prefix, 'bin', 'freecode-vterm') : '';",
            "  const fcVtermRc = prefix ? join(prefix, 'etc', 'freecode-vterm.bashrc') : '';",
            "  const fcNativeShell = prefix ? join(prefix, 'bin', 'freecode-shell') : '';",
            "  const fcNativeRc = prefix ? join(prefix, 'etc', 'freecode.bashrc') : '';",
            "  const useVterm = Boolean(fcVterm && existsSync(fcVterm) && (rtMode === 'virtual-termux' || (file && String(file).endsWith('/freecode-vterm'))));",
            "  const fcShell = useVterm ? fcVterm : fcNativeShell;",
            "  const fcRc = useVterm && fcVtermRc && existsSync(fcVtermRc) ? fcVtermRc : fcNativeRc;",
            "  const resolvedFile = (!file || file.endsWith('/bash') || file === 'bash') && fcShell && existsSync(fcShell) ? fcShell : file;",
            "  const resolvedArgs = (resolvedFile === fcShell || (file && String(file).endsWith('/freecode-vterm'))) ? (args || []).filter((a) => a !== '-l' && a !== '--login') : (args || []);",
            "  const terminfoDir = prefix ? join(prefix, 'share', 'terminfo') : '';",
            "  const env = {",
            "    ...(opts.env || process.env),",
            "    TERM: (opts.env && opts.env.TERM) || 'xterm-256color',",
            "    ...(fcShell && existsSync(fcShell) ? { SHELL: fcShell } : {}),",
            "    ...(fcRc && existsSync(fcRc) ? { ENV: fcRc, BASH_ENV: fcRc } : {}),",
            "    ...(terminfoDir ? { TERMINFO: terminfoDir, TERMINFO_DIRS: terminfoDir + ':' + join(prefix, 'etc', 'terminfo') + ':/system/etc/terminfo' } : {}),",
            "    FC_PTY_COLS: String(opts.cols || 80),",
            "    FC_PTY_ROWS: String(opts.rows || 24),",
            "  };",
            "  const pyBin = findPythonBin();",
            "  if (pyBin) {",
            '    const proc = cpSpawn(pyBin, ["-u", "-c", PY_PTY_BRIDGE, resolvedFile, ...resolvedArgs], { cwd: opts.cwd, env: { ...env, FC_PTY_CTL_FD: "3" }, stdio: ["pipe", "pipe", "pipe", "pipe"] });',
            "    const ctl = proc.stdio?.[3];",
            "    ctl?.on?.('error', () => {});",
            "    proc.stdin?.on?.('error', () => {});",
            "    return {",
            "      pid: proc.pid ?? 0,",
            "      onData(fn) {",
            '        const onOut = (buf) => fn(buf.toString("utf8"));',
            '        proc.stdout?.on("data", onOut);',
            '        proc.stderr?.on("data", onOut);',
            '        return { dispose: () => { proc.stdout?.off("data", onOut); proc.stderr?.off("data", onOut); } };',
            "      },",
            "      onExit(fn) {",
            '        const onClose = (code, signal) => fn({ exitCode: code ?? 0, signal: signal ?? undefined });',
            '        proc.once("exit", onClose);',
            '        return { dispose: () => proc.off("exit", onClose) };',
            "      },",
            "      write: (d) => { try { proc.stdin?.write(d); } catch {} },",
            "      resize: (c, r) => { try { if (ctl && !ctl.destroyed) ctl.write(`${Math.max(2, c)},${Math.max(1, r)}\\n`); } catch {} },",
            "      kill: (sig) => { try { proc.kill(sig); } catch {} },",
            "    };",
            "  }",
            '  const proc = cpSpawn(resolvedFile, resolvedArgs, { cwd: opts.cwd, env, stdio: ["pipe", "pipe", "pipe"] });',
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
            "    write: (d) => { try { proc.stdin?.write(d); } catch {} },",
            "    resize: () => {},",
            "    kill: (sig) => { try { proc.kill(sig); } catch {} },",
            "  };",
            "}",
          ].join("\n")
        }
        if (norm.endsWith("/packages/core/src/mcp/stdio.ts")) {
          const transformed = code
            .replace(
              "ChildProcess.make(options.command, [...options.args], {",
              `(() => {
              const __prefix = process.env.PREFIX || "";
              const __origCmd = options.command;
              const __origArgs = [...options.args];
              let __cmd = __origCmd;
              let __args = __origArgs;
              try {
                const __npxCli = __prefix ? __fcJoin(__prefix, "lib/node_modules/npm/bin/npx-cli.js") : "";
                const __npmCli = __prefix ? __fcJoin(__prefix, "lib/node_modules/npm/bin/npm-cli.js") : "";
                if ((__origCmd === "npx" || __origCmd.endsWith("/npx")) && __npxCli && __fcExistsSync(__npxCli)) {
                  __cmd = process.execPath;
                  __args = [__npxCli, ...__origArgs];
                } else if ((__origCmd === "npm" || __origCmd.endsWith("/npm")) && __npmCli && __fcExistsSync(__npmCli)) {
                  __cmd = process.execPath;
                  __args = [__npmCli, ...__origArgs];
                } else if (__origCmd.startsWith("/") && __fcExistsSync(__origCmd)) {
                  const __head = __fcReadFileSync(__origCmd, "utf8").slice(0, 160);
                  if (__head.startsWith("#!") && __head.split("\\n")[0].includes("node")) {
                    __cmd = process.execPath;
                    __args = [__origCmd, ...__origArgs];
                  }
                } else if (!__origCmd.includes("/") && __prefix && __fcExistsSync(__fcJoin(__prefix, "bin", __origCmd))) {
                  const __bin = __fcJoin(__prefix, "bin", __origCmd);
                  const __head = __fcReadFileSync(__bin, "utf8").slice(0, 160);
                  if (__head.startsWith("#!") && __head.split("\\n")[0].includes("node")) {
                    __cmd = process.execPath;
                    __args = [__bin, ...__origArgs];
                  } else {
                    __cmd = __bin;
                  }
                }
              } catch {}
              return ChildProcess.make(__cmd, __args, {`,
            )
            .replace(
              "              forceKillAfter: FORCE_KILL_AFTER,\n            }),",
              "              forceKillAfter: FORCE_KILL_AFTER,\n            }); })(),",
            )
          return `import { existsSync as __fcExistsSync, readFileSync as __fcReadFileSync } from "node:fs";\nimport { join as __fcJoin } from "node:path";\n${transformed}`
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
