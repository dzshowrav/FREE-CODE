# FREE-CODE

**FREE-CODE** is an Android coding agent application combining:
- **Execution core** from [termux/termux-app](https://github.com/termux/termux-app) (GPLv3): embedded bootstrap installer (`libtermux-bootstrap.so`), `$PREFIX` sandbox environment, `proot`/`LD_LIBRARY_PATH` execution wrapper, and `/dev/ptmx` PTY/shell runner — stripped of Termux's terminal activity UI.
- **Agent engine** from [anomalyco/opencode](https://github.com/anomalyco/opencode) (MIT): local `opencode` HTTP/SSE server, tool registry (`shell`, `read`, `write`, `edit`, `grep`, `glob`, etc.), permission approval engine, provider/model abstraction, and SQLite session persistence running under Node.js 26 inside `$PREFIX`.
- **Original WebView UI**: React + Vite + Tailwind CSS v4 + Alpine.js SPA with custom accessible UI primitives (zero native `<select>`, `<dialog>`, checkboxes, or browser alerts), Android Keystore-backed `EncryptedSharedPreferences` for provider API keys, and Android Foreground Service supervision.

---

## Architecture

```text
+-----------------------------------------------------------------------+
| Android Host (Kotlin, minSdk 24 / targetSdk 28)                       |
|                                                                       |
|  MainActivity (WebView + WebViewAssetLoader)                          |
|    ├── React + Vite + Tailwind + Alpine SPA (assets/www/)             |
|    ├── FreeCodeBridge (@JavascriptInterface window.FreeCodeNative)    |
|    ├── ApiKeyVault (Android Keystore + EncryptedSharedPreferences)    |
|    └── Storage Access Framework file picker (OS security boundary)    |
|                                                                       |
|  BootstrapManager (First-Run Setup)                                   |
|    ├── libtermux-bootstrap.so -> $PREFIX (/data/data/dev.freecode.app)|
|    ├── Termux APT (SHA-256 verified) -> nodejs, proot, ripgrep        |
|    └── assets/runtime/opencode-server.mjs -> $PREFIX/bin/freecode-opencode
|                                                                       |
|  OpencodeAgentService (Android Foreground Service + WakeLock)         |
|    └── Supervises loopback http://127.0.0.1:4096 (Basic Auth)         |
+-----------------------------------------------------------------------+
                                  |
                         Loopback HTTP + SSE
              (network_security_config: 127.0.0.1/localhost only)
                                  |
                                  v
+-----------------------------------------------------------------------+
| Local Agent Runtime ($PREFIX/bin/node + opencode-server.mjs)          |
|  - /api/info, /api/provider, /api/model, /api/integration             |
|  - /api/session, /api/session/:id/prompt, /api/session/:id/message    |
|  - /api/session/:id/permission/:reqId/reply, /api/session/:id/diff    |
|  - /api/event (SSE stream: text deltas, tool calls, permission.asked) |
|  - SQLite persistence (node:sqlite) + Termux shell tool execution     |
+-----------------------------------------------------------------------+
```

---

## Attribution & Licenses

- **FREE-CODE** is licensed under the **GNU General Public License v3.0 (GPLv3)** — see [LICENSE](./LICENSE).
- Third-party attributions and upstream licenses (`termux/termux-app` and `anomalyco/opencode`) are documented in [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).

---

## Local Build & Test

### Prerequisites
- JDK 17+
- Android SDK (compileSdk 36, NDK `29.0.14206865`)
- Node.js 22+ and Bun `1.4.4+`

### 1. Build Frontend & Run Unit/DOM Audit Tests
```bash
cd frontend
npm ci
npm test
npm run build
```

### 2. Build Headless `opencode` Runtime
```bash
git submodule update --init --recursive
./scripts/provision-opencode.sh
```

### 3. Build Android APK & Run Kotlin Unit Tests
```bash
./gradlew testDebugUnitTest
./gradlew assembleDebug
```

Debug APKs are written to `app/build/outputs/apk/debug/`.

---

## CI/CD & Release Signing

GitHub Actions (`.github/workflows/build-apk.yml`) runs:
1. **Test Job** (fail-fast): Frontend Vitest + DOM audit tests, Vite build, headless `opencode-server.mjs` bundle, and Android Gradle unit tests (`testDebugUnitTest`).
2. **Build Job**: Builds `assembleDebug` on pull requests and `assembleRelease` on `main` / version tags (`v*`). Release builds sign with `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD` secrets when configured, upload APKs as workflow artifacts, and attach signed APKs to GitHub Releases on `v*` tags.
3. **Emulator Verification Job**: Boots Android emulators at both phone (`pixel_6`) and tablet (`pixel_tablet`) profiles to run `connectedDebugAndroidTest` (WebView DOM audit + secret-leak `logcat` verification).
