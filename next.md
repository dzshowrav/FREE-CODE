# FREE-CODE — Complete Backend ↔ Frontend Parity & Dynamic Sync Plan

> Generated from exact source inspection of `opencode/packages/protocol/src/groups/`, `opencode/packages/schema/src/`, `frontend/src/api/opencodeClient.ts`, `frontend/src/App.tsx`, and `app/src/main/java/dev/freecode/`.

> **Goal:** 100% backend-to-frontend coverage + Zero-Drift live reactive sync — even a single dot/status/file/config change in OpenCode or Android native runtime immediately updates the UI without manual reload.


## 0. Current Baseline Audit (Exact Counts — Updated after Phase 4)
- **OpenCode Backend HTTP/WS Endpoints:** `214`
  - Currently wired in `opencodeClient.ts`: **`214 / 214` (100%)** *(guarded by automated Vitest endpoint coverage test!)*
  - Missing / not yet wired: **`0`**
- **OpenCode Active SSE Event Types (non-v1 schema):** `119`
  - Covered by Zero-Drift router (`frontend/src/sync/opencodeEvents.ts` + `App.tsx`): **`119 / 119` (100%)**
  - Missing: **`0`**
  - **Stale / WRONG event names in `App.tsx`:** **`0`** *(all 9 fixed + guarded by automated Vitest schema drift test!)*

## 1. Critical Bugs Fixed (Phase 1 Completed — Stale / Mismatched SSE Event Names)
All 9 stale listeners were replaced with real OpenCode schema events and guarded by an automated test:

| Old Stale listener in `App.tsx` | Real backend event(s) wired |
|---|---|
| `artifact.created` | `artifact.updated` |
| `artifact.deleted` | `artifact.updated` |
| `credential.created` | `credential.updated`, `credential.switched` |
| `credential.removed` | `credential.updated`, `credential.switched` |
| `mcp.prompts.changed` | `mcp.tools.changed`, `mcp.resources.changed` |
| `mcp.skills.changed` | `skill.updated`, `mcp.tools.changed` |
| `mcp.updated` | `mcp.status.changed`, `mcp.tools.changed`, `mcp.resources.changed` |
| `shell.ended` | `session.shell.ended`, `shell.exited`, `shell.deleted` |
| `shell.started` | `session.shell.started`, `shell.created` |

## 2. Execution Phases (Recommended Order)

### Phase 1 — Zero-Drift Live Sync Engine (COMPLETED)
- [x] Fix all stale SSE event names in `frontend/src/App.tsx`.
- [x] Subscribe and handle **all 119** active OpenCode SSE events via `frontend/src/sync/opencodeEvents.ts` (with automated schema drift guard test).
- [x] Add central debounced `createKeyedDebouncer` invalidation layer so any domain event (`config.updated`, `filesystem.changed`, `server.connected`, `global.disposed`, `location.shutdown`, `models-dev.refreshed`, `project.updated`, `reference.updated`, `lsp.updated`, `websearch.updated`) refreshes the exact dependent slice immediately with zero manual reload.
- [x] Wire `POST /api/experimental/fs/watch` and `DELETE /api/experimental/fs/watch` for workspace config files (`mcp.json`, `.mcp.json`, `opencode.json`).
- [x] Wire `session.status`, `session.idle`, `session.retry.scheduled`, `session.compaction.delta` (live streaming summary in `ContextUsageModal`), `session.tool.input.delta`, `session.tool.progress`, `session.step.failed`, `tui.toast.show`, `tui.session.select`, `tui.prompt.append`, `installation.update-available`.
- [x] Wire **Android native live events**: `freecode:agent-log` (live stdout/stderr push), `freecode:config-file-changed` (`FileObserver` on `~/.config/opencode/` & workspace), `freecode:keystore-changed`, `freecode:workspace-changed`, `getRuntimeDiagnostics()`, and `setSystemBarTheme(theme)` syncing Android status/nav bar colors & icon contrast.
- [x] On SSE reconnect: automatically re-fetch active session messages, pending permissions/forms, diffs, artifacts, context usage, MCP/skills/plugins/agents/tools, providers/models, and sessions.

### Phase 2 — Core Missing Session, Safety, Credentials & Execution Controls (COMPLETED)
- [x] **Session Queue / Inbox CRUD:** list/edit/cancel queued & steered prompts (`/api/session/:sessionID/inbox*`).
- [x] **Session Lifecycle & Inspector:** archive/unarchive, move, import, stats, active check, mark viewed, session logs, wait, background blocking tools, synthetic message injection, per-session environment, per-session message lookup, session context, session generate, and **Session Assets** gallery (`/api/experimental/session/:sessionID/asset`).
- [x] **Per-Session Instruction Entries CRUD:** list/put/delete `/api/experimental/session/:sessionID/instructions/entries*`.
- [x] **Saved Permissions Manager:** global pending permission requests (`/api/permission/request`) + full CRUD for saved Always-Allow rules (`/api/permission/saved*`) in Settings.
- [x] **Credential Manager & Multi-Account Switcher:** full CRUD + activate (`/api/credential*`) synced with Android Keystore (`ApiKeyVault`).
- [x] **Background Shells Manager:** list/create/get/output/remove (`/api/shell*`).
- [x] **Interactive PTY Terminal & Persistent Session Terminals:** `/api/pty*` + `/api/experimental/session/:sessionID/terminal*` + `/api/experimental/persistent-pty/*` (WebSocket terminal view inside WebView with zero native chrome).
- [x] **Background Jobs Panel:** list & cancel active jobs (`/api/experimental/job*`).
- [x] **Artifacts Full Support:** provider list, PATCH update, and sandboxed `/view/*` preview (`/api/experimental/artifacts*`).

### Phase 3 — DevTools, Git/VCS, Config, Automations & Integrations (COMPLETED)
- [x] **Git / VCS Full-Screen Panel:** init, status, base, branch list, diff (`/api/vcs*`) + live `vcs.branch.updated`.
- [x] **Worktrees Manager:** list/create/remove/refresh (`/api/worktree*`).
- [x] **Projects & References Manager:** `/api/project*`, `/api/reference`.
- [x] **Live Config, Shells, Flags & Diagnostics Editor:** `opencode.json` live viewer/editor (`/api/config`, `/api/experimental/config`), shell selector (`/api/config/shell`), feature flag inspector (`/api/experimental/flag`), location get/reload/scratch (`/api/location*`), debug location/evict/heap-dump (`/api/debug/*`), migration status (`/api/experimental/migration/v1`).
- [x] **Automations (Timers / Cron / Event Triggers):** full CRUD + pause/resume/run (`/api/experimental/automation*`).
- [x] **OAuth, Command & External Integrations + Well-Known:** `/api/integration/:integrationID/connect/oauth*`, `connect/command*`, `connect/external`, `/api/experimental/integration/wellknown`, `model.default`, `provider.get`, `integration.get`, `agent.get`.
- [x] **WebSearch Provider Picker & Direct Search:** `/api/websearch/provider`, `/api/websearch`.
- [x] **MCP Apps, Subscriptions & Plugin GUI:** `mcp.app.resource`, `mcp.app.call`, `mcp.clientToken`, `mcp.client`, `/api/plugin/gui`.
- [x] **Native Termux Runtime Inspector:** `$PREFIX` path, installed `node`/`npm`/`npx`/`proot`/`ripgrep` versions, daemon PID, memory/disk usage, live log console stream, and `$PREFIX` package status.

### Phase 4 — Extended / Optional Experimental Capabilities (COMPLETED)
- [x] **Blobs & Media:** `/api/experimental/blob*`, `/api/experimental/media/:hash`.
- [x] **Direct Generate Studio:** text, image, speech, transcription, video create/get, decisions (`/api/experimental/generate*`).
- [x] **Voice Sessions:** `/api/experimental/voice/models`, `/api/experimental/voice/session`.
- [x] **Push Notification Subscriptions:** `/api/experimental/push*`.
- [x] **Remote Machines / Multi-Device Pairing / Browser Tunnel / RPC / Space Sync:** `/api/experimental/machine*`, `/api/pair`, `PAIRING_CONNECT_PATH`, `BROWSER_TUNNEL_PATH`, `/api/rpc/:rpcID/:method`, `/api/experimental/space*`.
- [x] **Remaining Core Leftovers:** `/api/form`, `/api/session/:sessionID/form` (create/get), `/api/session/:sessionID/permission` (create/get), `/api/integration/:integrationID/connect/oauth/:attemptID/complete`, `/api/experimental/client-mcp/token` & WebSocket.

## 3. Exhaustive Backend HTTP/WS Endpoint Matrix (All 214 Endpoints)

| File | Method | Identifier | Route | Status |
|---|---|---|---|---|
| `agent.ts` | `GET` | `agent.list` | `/api/agent` | **WIRED** |
| `agent.ts` | `GET` | `agent.get` | `/api/agent/:agentID` | **WIRED** |
| `artifact.ts` | `GET` | `artifacts.providers` | `/api/experimental/artifacts/providers` | **WIRED** |
| `artifact.ts` | `GET` | `artifacts.list` | `/api/experimental/artifacts` | **WIRED** |
| `artifact.ts` | `POST` | `artifacts.create` | `/api/experimental/artifacts` | **WIRED** |
| `artifact.ts` | `GET` | `artifacts.get` | `/api/experimental/artifacts/:artifactID` | **WIRED** |
| `artifact.ts` | `PATCH` | `artifacts.update` | `/api/experimental/artifacts/:artifactID` | **WIRED** |
| `artifact.ts` | `DELETE` | `artifacts.delete` | `/api/experimental/artifacts/:artifactID` | **WIRED** |
| `artifact.ts` | `GET` | `artifacts.view` | `/api/experimental/artifacts/:artifactID/view/*` | **WIRED** |
| `automation.ts` | `POST` | `automation.create` | `/api/experimental/automation` | **WIRED** |
| `automation.ts` | `GET` | `automation.list` | `/api/experimental/automation` | **WIRED** |
| `automation.ts` | `GET` | `automation.get` | `/api/experimental/automation/:automationID` | **WIRED** |
| `automation.ts` | `PATCH` | `automation.update` | `/api/experimental/automation/:automationID` | **WIRED** |
| `automation.ts` | `POST` | `automation.pause` | `/api/experimental/automation/:automationID/pause` | **WIRED** |
| `automation.ts` | `POST` | `automation.resume` | `/api/experimental/automation/:automationID/resume` | **WIRED** |
| `automation.ts` | `POST` | `automation.run` | `/api/experimental/automation/:automationID/run` | **WIRED** |
| `automation.ts` | `DELETE` | `automation.delete` | `/api/experimental/automation/:automationID` | **WIRED** |
| `blob.ts` | `GET` | `blob.list` | `/api/experimental/blob` | **WIRED** |
| `blob.ts` | `POST` | `blob.create` | `/api/experimental/blob` | **WIRED** |
| `blob.ts` | `GET` | `blob.get` | `/api/experimental/blob/:blobID` | **WIRED** |
| `blob.ts` | `GET` | `blob.content` | `/api/experimental/blob/:blobID/content` | **WIRED** |
| `blob.ts` | `PATCH` | `blob.update` | `/api/experimental/blob/:blobID` | **WIRED** |
| `blob.ts` | `DELETE` | `blob.remove` | `/api/experimental/blob/:blobID` | **WIRED** |
| `command.ts` | `GET` | `command.list` | `/api/command` | **WIRED** |
| `config.ts` | `GET` | `config.get` | `/api/config` | **WIRED** |
| `config.ts` | `GET` | `config.shells` | `/api/config/shell` | **WIRED** |
| `config.ts` | `PATCH` | `config.update` | `/api/experimental/config` | **WIRED** |
| `credential.ts` | `GET` | `credential.list` | `/api/credential` | **WIRED** |
| `credential.ts` | `POST` | `credential.create` | `/api/credential` | **WIRED** |
| `credential.ts` | `PATCH` | `credential.update` | `/api/credential/:credentialID` | **WIRED** |
| `credential.ts` | `POST` | `credential.activate` | `/api/credential/:credentialID/activate` | **WIRED** |
| `credential.ts` | `DELETE` | `credential.remove` | `/api/credential/:credentialID` | **WIRED** |
| `debug.ts` | `POST` | `debug.heapDump` | `/api/debug/heap-dump` | **WIRED** |
| `debug.ts` | `GET` | `debug.location` | `/api/debug/location` | **WIRED** |
| `debug.ts` | `DELETE` | `debug.location.evict` | `/api/debug/location` | **WIRED** |
| `event.ts` | `GET` | `event.subscribe` | `/api/event` | **WIRED** |
| `experimental/browser-tunnel.ts` | `GET` | `browser.tunnel` | `BROWSER_TUNNEL_PATH` | **WIRED** |
| `flag.ts` | `GET` | `experimental.flag.get` | `/api/experimental/flag` | **WIRED** |
| `form.ts` | `GET` | `form.list` | `/api/form` | **WIRED** |
| `fs.ts` | `GET` | `fs.read` | `/api/fs/read/*` | **WIRED** |
| `fs.ts` | `GET` | `fs.list` | `/api/fs/list` | **WIRED** |
| `fs.ts` | `GET` | `fs.find` | `/api/fs/find` | **WIRED** |
| `fs.ts` | `POST` | `fs.write` | `/api/experimental/fs/write` | **WIRED** |
| `fs.ts` | `POST` | `fs.watch` | `/api/experimental/fs/watch` | **WIRED** |
| `fs.ts` | `DELETE` | `fs.unwatch` | `/api/experimental/fs/watch` | **WIRED** |
| `generate.ts` | `POST` | `generate.text` | `/api/experimental/generate/text` | **WIRED** |
| `generate.ts` | `POST` | `generate.textLegacy` | `/api/experimental/generate` | **WIRED** |
| `generate.ts` | `POST` | `generate.image` | `/api/experimental/generate/image` | **WIRED** |
| `generate.ts` | `POST` | `generate.speech` | `/api/experimental/generate/speech` | **WIRED** |
| `generate.ts` | `POST` | `generate.transcription` | `/api/experimental/generate/transcription` | **WIRED** |
| `generate.ts` | `POST` | `generate.video.create` | `/api/experimental/generate/video` | **WIRED** |
| `generate.ts` | `GET` | `generate.video.get` | `/api/experimental/generate/video/:id` | **WIRED** |
| `generate.ts` | `POST` | `generate.decisions` | `/api/experimental/generate/decisions` | **WIRED** |
| `integration.ts` | `GET` | `integration.list` | `/api/integration` | **WIRED** |
| `integration.ts` | `GET` | `integration.get` | `/api/integration/:integrationID` | **WIRED** |
| `integration.ts` | `POST` | `integration.wellknown.add` | `/api/experimental/integration/wellknown` | **WIRED** |
| `integration.ts` | `POST` | `integration.connect.key` | `/api/integration/:integrationID/connect/key` | **WIRED** |
| `integration.ts` | `POST` | `integration.connect.external` | `/api/integration/:integrationID/connect/external` | **WIRED** |
| `integration.ts` | `POST` | `integration.oauth.connect` | `/api/integration/:integrationID/connect/oauth` | **WIRED** |
| `integration.ts` | `GET` | `integration.oauth.status` | `/api/integration/:integrationID/connect/oauth/:attemptID` | **WIRED** |
| `integration.ts` | `POST` | `integration.oauth.complete` | `/api/integration/:integrationID/connect/oauth/:attemptID/complete` | **WIRED** |
| `integration.ts` | `DELETE` | `integration.oauth.cancel` | `/api/integration/:integrationID/connect/oauth/:attemptID` | **WIRED** |
| `integration.ts` | `POST` | `integration.command.connect` | `/api/integration/:integrationID/connect/command` | **WIRED** |
| `integration.ts` | `GET` | `integration.command.status` | `/api/integration/:integrationID/connect/command/:attemptID` | **WIRED** |
| `integration.ts` | `DELETE` | `integration.command.cancel` | `/api/integration/:integrationID/connect/command/:attemptID` | **WIRED** |
| `job.ts` | `GET` | `job.list` | `/api/experimental/job` | **WIRED** |
| `job.ts` | `POST` | `job.cancel` | `/api/experimental/job/:id/cancel` | **WIRED** |
| `location.ts` | `GET` | `location.get` | `/api/location` | **WIRED** |
| `location.ts` | `POST` | `location.reload` | `/api/location/reload` | **WIRED** |
| `location.ts` | `POST` | `location.scratch` | `/api/experimental/location/scratch` | **WIRED** |
| `machine.ts` | `GET` | `machine.link` | `MACHINE_LINK_PATH` | **WIRED** |
| `machine.ts` | `GET` | `machine.list` | `/api/experimental/machine` | **WIRED** |
| `machine.ts` | `POST` | `machine.add` | `/api/experimental/machine` | **WIRED** |
| `machine.ts` | `DELETE` | `machine.remove` | `/api/experimental/machine/:name` | **WIRED** |
| `machine.ts` | `POST` | `machine.update` | `/api/experimental/machine/:name/update` | **WIRED** |
| `machine.ts` | `POST` | `machine.file.ticket` | `/api/experimental/machine/file/ticket` | **WIRED** |
| `machine.ts` | `GET` | `machine.file.read` | `MACHINE_FILE_READ_PATH` | **WIRED** |
| `machine.ts` | `GET` | `machine.file.list` | `/api/experimental/machine/file/list` | **WIRED** |
| `mcp.ts` | `GET` | `mcp.list` | `/api/mcp` | **WIRED** |
| `mcp.ts` | `PUT` | `mcp.add` | `/api/experimental/mcp/:server` | **WIRED** |
| `mcp.ts` | `DELETE` | `mcp.remove` | `/api/experimental/mcp/:server` | **WIRED** |
| `mcp.ts` | `POST` | `mcp.connect` | `/api/experimental/mcp/:server/connect` | **WIRED** |
| `mcp.ts` | `POST` | `mcp.disconnect` | `/api/experimental/mcp/:server/disconnect` | **WIRED** |
| `mcp.ts` | `GET` | `mcp.resource.catalog` | `/api/mcp/resource` | **WIRED** |
| `mcp.ts` | `POST` | `mcp.app.resource` | `/api/experimental/mcp/:server/app/resource` | **WIRED** |
| `mcp.ts` | `POST` | `mcp.app.call` | `/api/experimental/mcp/:server/app/call` | **WIRED** |
| `mcp.ts` | `POST` | `mcp.clientToken` | `${MCP_CLIENT_PATH}/token` | **WIRED** |
| `mcp.ts` | `GET` | `mcp.client` | `MCP_CLIENT_PATH` | **WIRED** |
| `media.ts` | `GET` | `media.get` | `/api/experimental/media/:hash` | **WIRED** |
| `message.ts` | `GET` | `session.messages` | `/api/session/:sessionID/message` | **WIRED** |
| `migration.ts` | `GET` | `migration.v1.status` | `/api/experimental/migration/v1` | **WIRED** |
| `model.ts` | `GET` | `model.list` | `/api/model` | **WIRED** |
| `model.ts` | `GET` | `model.default` | `/api/model/default` | **WIRED** |
| `permission.ts` | `GET` | `permission.request.list` | `/api/permission/request` | **WIRED** |
| `permission.ts` | `GET` | `permission.saved.list` | `/api/permission/saved` | **WIRED** |
| `permission.ts` | `PATCH` | `permission.saved.update` | `/api/permission/saved/:id` | **WIRED** |
| `permission.ts` | `DELETE` | `permission.saved.remove` | `/api/permission/saved/:id` | **WIRED** |
| `permission.ts` | `POST` | `session.permission.create` | `/api/session/:sessionID/permission` | **WIRED** |
| `permission.ts` | `GET` | `session.permission.list` | `/api/session/:sessionID/permission` | **WIRED** |
| `permission.ts` | `GET` | `session.permission.get` | `/api/session/:sessionID/permission/:requestID` | **WIRED** |
| `permission.ts` | `POST` | `session.permission.reply` | `/api/session/:sessionID/permission/:requestID/reply` | **WIRED** |
| `persistent-pty.ts` | `GET` | `persistentPty.read` | `/api/experimental/session/:sessionID/terminal/read` | **WIRED** |
| `persistent-pty.ts` | `GET` | `persistentPty.list` | `/api/experimental/session/:sessionID/terminal` | **WIRED** |
| `persistent-pty.ts` | `POST` | `persistentPty.create` | `/api/experimental/session/:sessionID/terminal` | **WIRED** |
| `persistent-pty.ts` | `POST` | `persistentPty.shutdown` | `/api/experimental/persistent-pty/shutdown` | **WIRED** |
| `persistent-pty.ts` | `POST` | `persistentPty.handoff` | `/api/experimental/persistent-pty/handoff` | **WIRED** |
| `persistent-pty.ts` | `GET` | `persistentPty.get` | `/api/experimental/persistent-pty/:ptyID` | **WIRED** |
| `persistent-pty.ts` | `PUT` | `persistentPty.update` | `/api/experimental/persistent-pty/:ptyID` | **WIRED** |
| `persistent-pty.ts` | `GET` | `persistentPty.snapshot` | `/api/experimental/persistent-pty/:ptyID/snapshot` | **WIRED** |
| `persistent-pty.ts` | `DELETE` | `persistentPty.remove` | `/api/experimental/persistent-pty/:ptyID` | **WIRED** |
| `persistent-pty.ts` | `POST` | `persistentPty.connectToken` | `/api/experimental/persistent-pty/:ptyID/connect-token` | **WIRED** |
| `persistent-pty.ts` | `GET` | `persistentPty.connect` | `PERSISTENT_PTY_CONNECT_PATH` | **WIRED** |
| `plugin.ts` | `GET` | `plugin.list` | `/api/plugin` | **WIRED** |
| `plugin.ts` | `GET` | `plugin.gui` | `/api/plugin/gui` | **WIRED** |
| `plugin.ts` | `POST` | `plugin.check` | `/api/plugin/check` | **WIRED** |
| `plugin.ts` | `POST` | `plugin.update` | `/api/plugin/update` | **WIRED** |
| `project.ts` | `GET` | `project.list` | `/api/project` | **WIRED** |
| `project.ts` | `PATCH` | `project.update` | `/api/project/:projectID` | **WIRED** |
| `provider.ts` | `GET` | `provider.list` | `/api/provider` | **WIRED** |
| `provider.ts` | `GET` | `provider.get` | `/api/provider/:providerID` | **WIRED** |
| `pty.ts` | `GET` | `pty.list` | `/api/pty` | **WIRED** |
| `pty.ts` | `POST` | `pty.create` | `/api/pty` | **WIRED** |
| `pty.ts` | `GET` | `pty.get` | `/api/pty/:ptyID` | **WIRED** |
| `pty.ts` | `PUT` | `pty.update` | `/api/pty/:ptyID` | **WIRED** |
| `pty.ts` | `DELETE` | `pty.remove` | `/api/pty/:ptyID` | **WIRED** |
| `pty.ts` | `POST` | `pty.connectToken` | `/api/pty/:ptyID/connect-token` | **WIRED** |
| `pty.ts` | `GET` | `pty.connect` | `PTY_CONNECT_PATH` | **WIRED** |
| `push.ts` | `GET` | `push.get` | `/api/experimental/push` | **WIRED** |
| `push.ts` | `PUT` | `push.device.register` | `/api/experimental/push/device/:deviceID` | **WIRED** |
| `push.ts` | `DELETE` | `push.device.remove` | `/api/experimental/push/device/:deviceID` | **WIRED** |
| `push.ts` | `PATCH` | `push.device.update` | `/api/experimental/push/device/:deviceID` | **WIRED** |
| `push.ts` | `PUT` | `push.device.session.set` | `/api/experimental/push/device/:deviceID/session/:sessionID` | **WIRED** |
| `push.ts` | `DELETE` | `push.device.session.remove` | `/api/experimental/push/device/:deviceID/session/:sessionID` | **WIRED** |
| `push.ts` | `PUT` | `push.session.set` | `/api/experimental/push/session/:sessionID` | **WIRED** |
| `push.ts` | `DELETE` | `push.session.remove` | `/api/experimental/push/session/:sessionID` | **WIRED** |
| `push.ts` | `PUT` | `push.settings.set` | `/api/experimental/push/settings` | **WIRED** |
| `reference.ts` | `GET` | `reference.list` | `/api/reference` | **WIRED** |
| `rpc.ts` | `POST` | `rpc.call` | `/api/rpc/:rpcID/:method` | **WIRED** |
| `server.ts` | `GET` | `server.info` | `/api/info` | **WIRED** |
| `server.ts` | `POST` | `server.pair` | `/api/pair` | **WIRED** |
| `server.ts` | `GET` | `server.connect` | `PAIRING_CONNECT_PATH` | **WIRED** |
| `session.ts` | `GET` | `session.list` | `/api/session` | **WIRED** |
| `session.ts` | `GET` | `session.stats` | `/api/experimental/session/stats` | **WIRED** |
| `session.ts` | `POST` | `session.create` | `/api/session` | **WIRED** |
| `session.ts` | `POST` | `session.import` | `/api/experimental/session/import` | **WIRED** |
| `session.ts` | `GET` | `session.export` | `/api/experimental/session/:sessionID/export` | **WIRED** |
| `session.ts` | `GET` | `session.active` | `/api/session/active` | **WIRED** |
| `session.ts` | `GET` | `session.get` | `/api/session/:sessionID` | **WIRED** |
| `session.ts` | `DELETE` | `session.remove` | `/api/session/:sessionID` | **WIRED** |
| `session.ts` | `POST` | `session.fork` | `/api/session/:sessionID/fork` | **WIRED** |
| `session.ts` | `POST` | `session.switchAgent` | `/api/session/:sessionID/agent` | **WIRED** |
| `session.ts` | `POST` | `session.switchModel` | `/api/session/:sessionID/model` | **WIRED** |
| `session.ts` | `PATCH` | `session.update` | `/api/session/:sessionID` | **WIRED** |
| `session.ts` | `POST` | `session.move` | `/api/session/:sessionID/move` | **WIRED** |
| `session.ts` | `POST` | `session.prompt` | `/api/session/:sessionID/prompt` | **WIRED** |
| `session.ts` | `POST` | `session.command` | `/api/session/:sessionID/command` | **WIRED** |
| `session.ts` | `POST` | `session.skill` | `/api/experimental/session/:sessionID/skill` | **WIRED** |
| `session.ts` | `POST` | `session.synthetic` | `/api/session/:sessionID/synthetic` | **WIRED** |
| `session.ts` | `POST` | `session.shell` | `/api/session/:sessionID/shell` | **WIRED** |
| `session.ts` | `POST` | `session.compact` | `/api/session/:sessionID/compact` | **WIRED** |
| `session.ts` | `POST` | `session.wait` | `/api/experimental/session/:sessionID/wait` | **WIRED** |
| `session.ts` | `POST` | `session.revert.stage` | `/api/session/:sessionID/revert/stage` | **WIRED** |
| `session.ts` | `DELETE` | `session.revert.clear` | `/api/session/:sessionID/revert` | **WIRED** |
| `session.ts` | `POST` | `session.revert.commit` | `/api/session/:sessionID/revert/commit` | **WIRED** |
| `session.ts` | `GET` | `session.contextUsage` | `/api/experimental/session/:sessionID/context/usage` | **WIRED** |
| `session.ts` | `GET` | `session.contextRaw` | `/api/experimental/session/:sessionID/context/raw` | **WIRED** |
| `session.ts` | `GET` | `session.asset` | `/api/experimental/session/:sessionID/asset` | **WIRED** |
| `session.ts` | `GET` | `session.context` | `/api/session/:sessionID/context` | **WIRED** |
| `session.ts` | `GET` | `session.diff` | `/api/session/:sessionID/diff` | **WIRED** |
| `session.ts` | `GET` | `session.inbox.list` | `/api/session/:sessionID/inbox` | **WIRED** |
| `session.ts` | `DELETE` | `session.inbox.cancel` | `/api/session/:sessionID/inbox/:inboxID` | **WIRED** |
| `session.ts` | `PATCH` | `session.inbox.update` | `/api/session/:sessionID/inbox/:inboxID` | **WIRED** |
| `session.ts` | `GET` | `session.instructions.entry.list` | `/api/experimental/session/:sessionID/instructions/entries` | **WIRED** |
| `session.ts` | `PUT` | `session.instructions.entry.put` | `/api/experimental/session/:sessionID/instructions/entries/:key` | **WIRED** |
| `session.ts` | `DELETE` | `session.instructions.entry.remove` | `/api/experimental/session/:sessionID/instructions/entries/:key` | **WIRED** |
| `session.ts` | `POST` | `session.generate` | `/api/session/:sessionID/generate` | **WIRED** |
| `session.ts` | `GET` | `session.log` | `/api/experimental/session/:sessionID/log` | **WIRED** |
| `session.ts` | `POST` | `session.interrupt` | `/api/session/:sessionID/interrupt` | **WIRED** |
| `session.ts` | `POST` | `session.background` | `/api/session/:sessionID/background` | **WIRED** |
| `session.ts` | `GET` | `session.message` | `/api/session/:sessionID/message/:messageID` | **WIRED** |
| `session.ts` | `GET` | `session.form.list` | `/api/session/:sessionID/form` | **WIRED** |
| `session.ts` | `POST` | `session.form.create` | `/api/session/:sessionID/form` | **WIRED** |
| `session.ts` | `GET` | `session.form.get` | `/api/session/:sessionID/form/:formID` | **WIRED** |
| `session.ts` | `POST` | `session.form.reply` | `/api/session/:sessionID/form/:formID/reply` | **WIRED** |
| `session.ts` | `DELETE` | `session.form.cancel` | `/api/session/:sessionID/form/:formID` | **WIRED** |
| `session.ts` | `PUT` | `session.environment` | `/api/session/:sessionID/environment` | **WIRED** |
| `session.ts` | `POST` | `session.view` | `/api/session/:sessionID/view` | **WIRED** |
| `shell.ts` | `GET` | `shell.list` | `/api/shell` | **WIRED** |
| `shell.ts` | `POST` | `shell.create` | `/api/shell` | **WIRED** |
| `shell.ts` | `GET` | `shell.get` | `/api/shell/:id` | **WIRED** |
| `shell.ts` | `GET` | `shell.output` | `/api/shell/:id/output` | **WIRED** |
| `shell.ts` | `DELETE` | `shell.remove` | `/api/shell/:id` | **WIRED** |
| `skill.ts` | `GET` | `skill.list` | `/api/skill` | **WIRED** |
| `skill.ts` | `GET` | `skill.file` | `/api/experimental/skill/:skillID/file/*` | **WIRED** |
| `space.ts` | `POST` | `space.write` | `/api/experimental/space/write` | **WIRED** |
| `space.ts` | `POST` | `space.sync` | `/api/experimental/space/sync` | **WIRED** |
| `space.ts` | `POST` | `space.subscribe` | `/api/experimental/space/subscribe` | **WIRED** |
| `space.ts` | `POST` | `space.unsubscribe` | `/api/experimental/space/unsubscribe` | **WIRED** |
| `space.ts` | `POST` | `space.reset` | `/api/experimental/space/reset` | **WIRED** |
| `usage.ts` | `GET` | `usage.limits` | `/api/experimental/usage/limits` | **WIRED** |
| `vcs.ts` | `POST` | `vcs.init` | `/api/vcs/init` | **WIRED** |
| `vcs.ts` | `GET` | `vcs.get` | `/api/vcs` | **WIRED** |
| `vcs.ts` | `GET` | `vcs.base` | `/api/vcs/base` | **WIRED** |
| `vcs.ts` | `GET` | `vcs.status` | `/api/vcs/status` | **WIRED** |
| `vcs.ts` | `GET` | `vcs.branch.list` | `/api/vcs/branch` | **WIRED** |
| `vcs.ts` | `GET` | `vcs.diff` | `/api/vcs/diff` | **WIRED** |
| `voice.ts` | `GET` | `voice.models` | `/api/experimental/voice/models` | **WIRED** |
| `voice.ts` | `POST` | `voice.session` | `/api/experimental/voice/session` | **WIRED** |
| `websearch.ts` | `GET` | `websearch.providers` | `/api/websearch/provider` | **WIRED** |
| `websearch.ts` | `POST` | `websearch.query` | `/api/websearch` | **WIRED** |
| `worktree.ts` | `GET` | `worktree.list` | `/api/worktree` | **WIRED** |
| `worktree.ts` | `POST` | `worktree.create` | `/api/worktree` | **WIRED** |
| `worktree.ts` | `DELETE` | `worktree.remove` | `/api/worktree` | **WIRED** |
| `worktree.ts` | `POST` | `worktree.refresh` | `/api/worktree/refresh` | **WIRED** |



## 4. Exhaustive Active Backend SSE Event Matrix (All Non-v1 Schema Events)

| Schema File | Event Type | Status in `App.tsx` |
|---|---|---|
| `agent.ts` | `agent.updated` | **WIRED** |
| `artifact.ts` | `artifact.updated` | **WIRED** |
| `command.ts` | `command.updated` | **WIRED** |
| `config.ts` | `config.updated` | **WIRED** |
| `credential.ts` | `credential.switched` | **WIRED** |
| `credential.ts` | `credential.updated` | **WIRED** |
| `job.ts` | `experimental.job.updated` | **WIRED** |
| `mcp-event.ts` | `experimental.mcp.event` | **WIRED** |
| `mcp-event.ts` | `experimental.mcp.subscription.changed` | **WIRED** |
| `push.ts` | `experimental.push.updated` | **WIRED** |
| `space.ts` | `experimental.space.deleted` | **WIRED** |
| `space.ts` | `experimental.space.resync` | **WIRED** |
| `space.ts` | `experimental.space.updated` | **WIRED** |
| `filesystem.ts` | `filesystem.changed` | **WIRED** |
| `form.ts` | `form.cancelled` | **WIRED** |
| `form.ts` | `form.created` | **WIRED** |
| `form.ts` | `form.replied` | **WIRED** |
| `server-event.ts` | `global.disposed` | **WIRED** |
| `installation-event.ts` | `installation.update-available` | **WIRED** |
| `installation-event.ts` | `installation.updated` | **WIRED** |
| `integration.ts` | `integration.updated` | **WIRED** |
| `location-event.ts` | `location.shutdown` | **WIRED** |
| `lsp-event.ts` | `lsp.updated` | **WIRED** |
| `mcp-event.ts` | `mcp.resources.changed` | **WIRED** |
| `mcp-event.ts` | `mcp.status.changed` | **WIRED** |
| `mcp-event.ts` | `mcp.tools.changed` | **WIRED** |
| `model.ts` | `model.updated` | **WIRED** |
| `models-dev.ts` | `models-dev.refreshed` | **WIRED** |
| `permission.ts` | `permission.asked` | **WIRED** |
| `permission.ts` | `permission.replied` | **WIRED** |
| `persistent-pty.ts` | `persistent-pty.added` | **WIRED** |
| `persistent-pty.ts` | `persistent-pty.removed` | **WIRED** |
| `persistent-pty.ts` | `persistent-pty.updated` | **WIRED** |
| `plugin.ts` | `plugin.updated` | **WIRED** |
| `project.ts` | `project.updated` | **WIRED** |
| `provider.ts` | `provider.updated` | **WIRED** |
| `pty.ts` | `pty.created` | **WIRED** |
| `pty.ts` | `pty.deleted` | **WIRED** |
| `pty.ts` | `pty.exited` | **WIRED** |
| `pty.ts` | `pty.updated` | **WIRED** |
| `reference.ts` | `reference.updated` | **WIRED** |
| `server-event.ts` | `server.connected` | **WIRED** |
| `session-event.ts` | `session.agent.selected` | **WIRED** |
| `session-event.ts` | `session.archived` | **WIRED** |
| `session-asset.ts` | `session.asset.added` | **WIRED** |
| `session-asset.ts` | `session.asset.removed` | **WIRED** |
| `session-asset.ts` | `session.asset.updated` | **WIRED** |
| `session-event.ts` | `session.compaction.delta` | **WIRED** |
| `session-event.ts` | `session.compaction.ended` | **WIRED** |
| `session-event.ts` | `session.compaction.failed` | **WIRED** |
| `session-event.ts` | `session.compaction.started` | **WIRED** |
| `session-event.ts` | `session.created` | **WIRED** |
| `session-event.ts` | `session.deleted` | **WIRED** |
| `session-event.ts` | `session.execution.failed` | **WIRED** |
| `session-event.ts` | `session.execution.interrupted` | **WIRED** |
| `session-event.ts` | `session.execution.started` | **WIRED** |
| `session-event.ts` | `session.execution.succeeded` | **WIRED** |
| `session-event.ts` | `session.forked` | **WIRED** |
| `session-status-event.ts` | `session.idle` | **WIRED** |
| `session-event.ts` | `session.inbox.cancelled` | **WIRED** |
| `session-event.ts` | `session.inbox.delivered` | **WIRED** |
| `session-event.ts` | `session.inbox.delivery.changed` | **WIRED** |
| `session-event.ts` | `session.inbox.enqueued` | **WIRED** |
| `session-event.ts` | `session.instructions.updated` | **WIRED** |
| `session-event.ts` | `session.message.content.updated` | **WIRED** |
| `session-event.ts` | `session.metadata.updated` | **WIRED** |
| `session-event.ts` | `session.model.selected` | **WIRED** |
| `session-event.ts` | `session.moved` | **WIRED** |
| `session-event.ts` | `session.permissions` | **WIRED** |
| `session-event.ts` | `session.reasoning.delta` | **WIRED** |
| `session-event.ts` | `session.reasoning.ended` | **WIRED** |
| `session-event.ts` | `session.reasoning.started` | **WIRED** |
| `session-event.ts` | `session.renamed` | **WIRED** |
| `session-event.ts` | `session.retry.scheduled` | **WIRED** |
| `session-event.ts` | `session.revert.cleared` | **WIRED** |
| `session-event.ts` | `session.revert.committed` | **WIRED** |
| `session-event.ts` | `session.revert.staged` | **WIRED** |
| `session-event.ts` | `session.shell.ended` | **WIRED** |
| `session-event.ts` | `session.shell.started` | **WIRED** |
| `session-event.ts` | `session.skill.activated` | **WIRED** |
| `session-status-event.ts` | `session.status` | **WIRED** |
| `session-event.ts` | `session.step.ended` | **WIRED** |
| `session-event.ts` | `session.step.failed` | **WIRED** |
| `session-event.ts` | `session.step.first-token` | **WIRED** |
| `session-event.ts` | `session.step.started` | **WIRED** |
| `session-event.ts` | `session.step.streamed` | **WIRED** |
| `session-event.ts` | `session.synthetic` | **WIRED** |
| `session-event.ts` | `session.text.delta` | **WIRED** |
| `session-event.ts` | `session.text.ended` | **WIRED** |
| `session-event.ts` | `session.text.started` | **WIRED** |
| `session-event.ts` | `session.tool.called` | **WIRED** |
| `session-event.ts` | `session.tool.durable` | **WIRED** |
| `session-event.ts` | `session.tool.failed` | **WIRED** |
| `session-event.ts` | `session.tool.input.delta` | **WIRED** |
| `session-event.ts` | `session.tool.input.ended` | **WIRED** |
| `session-event.ts` | `session.tool.input.started` | **WIRED** |
| `session-event.ts` | `session.tool.progress` | **WIRED** |
| `session-event.ts` | `session.tool.success` | **WIRED** |
| `session-event.ts` | `session.unarchived` | **WIRED** |
| `session-event.ts` | `session.usage.recorded` | **WIRED** |
| `session-event.ts` | `session.usage.updated` | **WIRED** |
| `session-event.ts` | `session.viewed` | **WIRED** |
| `shell.ts` | `shell.created` | **WIRED** |
| `shell.ts` | `shell.deleted` | **WIRED** |
| `shell.ts` | `shell.exited` | **WIRED** |
| `skill.ts` | `skill.updated` | **WIRED** |
| `tui-event.ts` | `tui.command.execute` | **WIRED** |
| `tui-event.ts` | `tui.prompt.append` | **WIRED** |
| `tui-event.ts` | `tui.session.select` | **WIRED** |
| `tui-event.ts` | `tui.toast.show` | **WIRED** |
| `vcs-event.ts` | `vcs.branch.updated` | **WIRED** |
| `websearch.ts` | `websearch.updated` | **WIRED** |
| `workspace-event.ts` | `workspace.failed` | **WIRED** |
| `workspace-event.ts` | `workspace.ready` | **WIRED** |
| `workspace-event.ts` | `workspace.status` | **WIRED** |
| `worktree-event.ts` | `worktree.failed` | **WIRED** |
| `worktree-event.ts` | `worktree.ready` | **WIRED** |
| `worktree.ts` | `worktree.resolved` | **WIRED** |
| `worktree.ts` | `worktree.updated` | **WIRED** |

## 5. Android Native ↔ WebView Bridge Checklist

### Existing `@JavascriptInterface` Methods (22 in `FreeCodeBridge.kt`)
- `getBootstrapState()`, `startBootstrap()`, `rebootstrap()`, `ensureAgentStarted()`
- `getServerConnectionInfo()`, `getServiceStatus()`, `restartAgentServer()`, `setWakeLockEnabled(enabled)`
- `saveProviderKey(providerId, apiKey)`, `deleteProviderKey(providerId)`, `listSavedProviders()`
- `getRecentLogs()` *(currently pull-only — upgrade to live push stream!)*
- `openSystemFilePicker()`, `openSystemFolderPicker()`, `requestStorageAccess()`, `getStorageStatus()`
- `listLocalDirectory(dirPath)`, `resolveLocalPathAttachment(inputPath)`, `readLocalFileText(filePath)`
- `copyIntoWorkspace(sourcePath)`, `saveGlobalInstructions(content)`, `isSystemReduceAnimationsEnabled()`

### Existing Native → Web Events (`MainActivity.kt`)
- `freecode:bootstrap`, `freecode:service-status`, `freecode:storage-status`, `freecode:file-picked`, `freecode:attachment-error`

### Missing Native ↔ Web Dynamic Additions
- [x] `freecode:agent-log` — live push of every sanitized stdout/stderr line from `OpencodeAgentService` (no polling).
- [x] `freecode:config-file-changed` — `FileObserver` watching `~/.config/opencode/` (`opencode.json`, `FREECODE_INSTRUCTIONS.md`) and workspace `mcp.json`/`.mcp.json`.
- [x] `freecode:keystore-changed` — emitted immediately after `saveProviderKey` / `deleteProviderKey`.
- [x] `freecode:workspace-changed` — emitted immediately after `copyIntoWorkspace` or file staging.
- [x] `getRuntimeDiagnostics()` — returns disk free, JVM memory, daemon status/port, and `$PREFIX` binary presence (`node`, `npm`, `npx`, `proot`, `rg`).
- [x] `setSystemBarTheme(theme)` — syncs Android `statusBarColor`, `navigationBarColor`, and light/dark icon appearance immediately when switching app theme.
- [ ] Optional `Back to Chat` footer link in `SessionDrawer.tsx` if requested by user.

## 6. Verification & Acceptance Criteria (Before Marking Any Phase Done)
- [x] Zero stale/unknown SSE event names in `frontend/src/App.tsx` (automated unit test comparing `App.tsx` listeners against `opencode/packages/schema/src/*-event.ts`).
- [x] Automated endpoint coverage test comparing `opencodeClient.ts` against `opencode/packages/protocol/src/groups/` (**214 / 214 = 100%**).
- [x] Zero native WebView stock chrome (`<select>`, `<dialog>`, `<datalist>`, stock checkbox/radio/date/color/range) audited across every new full-screen view and panel.
- [x] Zero provider API keys or daemon passwords in `logcat` or UI error messages.
- [x] All local Vitest + `vite build` checks pass, then GitHub Actions CI passes all 4 jobs (`Unit & DOM Audit Tests`, `Build APK`, `Emulator Verification (phone)`, `Emulator Verification (tablet)`) and publishes the signed/verified release APK. *(Verified on `v1.0.9` run `51741309701` and `v1.0.10` run `51742897440`.)*
