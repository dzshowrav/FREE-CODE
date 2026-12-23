# Third-Party Licenses

FREE-CODE incorporates infrastructure and engine components from the following upstream open-source projects.

---

## 1. termux/termux-app

- **Upstream Repository:** https://github.com/termux/termux-app
- **Upstream License:** GNU General Public License v3.0 only (GPL-3.0-only), with component exceptions noted below.
- **Included Subsystems:**
  - `terminal-emulator/` (PTY/JNI `termux.c`, `TerminalSession`) — originally derived from Jack Palevich's *Terminal Emulator for Android* under Apache License 2.0.
  - `termux-shared/` (bootstrap/environment/shell execution infrastructure, stripped of terminal UI components) — MIT License with GPL-3.0-only for `com.termux.shared.termux.*` (except `TermuxConstants.java` and `TermuxPropertyConstants.java` which are MIT), GPL-2.0-only with Classpath exception for `com.termux.shared.file.filesystem.*`, and Apache 2.0 for `StreamGobbler.java`.
  - `app/src/main/cpp/` (`termux-bootstrap.c`, `termux-bootstrap-zip.S`, `Android.mk`) — GPL-3.0-only.

See the root [LICENSE](./LICENSE) file for the full GNU General Public License v3.0 text.

---

## 2. anomalyco/opencode

- **Upstream Repository:** https://github.com/anomalyco/opencode
- **Upstream License:** MIT License
- **Included Subsystems:**
  - `opencode/` (vendored headless agent runtime, HTTP/SSE API server, protocol schemas, tool registry, permission engine, and SQLite session store).

```text
MIT License

Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
