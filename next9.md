# FREE-CODE — Next7: Zero-Token Memory System

> Status: **COMPLETE (local, unpushed)** — Phase 0 + Steps 1–11 + Optional Memory MCP (`mcp_outbox`) + Android plugin auto-registration all implemented & verified locally. Live `opencode-server.mjs` plugin load verification runs inside the CI-built APK. Based on a read of the repo (HEAD, 2026-12-26).

## Fit with this repo (overrides the generic spec below)
- `opencode/` is a submodule: do not edit it. Add code in `opencode-runtime/src/freecode-memory.ts`, routed from `freecode-extensions.ts`.
- Data root: `~/.config/opencode/memory/` replaces `~/.harness/`. Use a separate `memory.db` there, not OpenCode's database.
- "CLI commands" become chat slash commands plus a Memory screen in the WebView. Approvals happen there.
- API: `/api/experimental/memory/*` behind the gateway's existing auth; no new session key. Emit live events so the UI stays in sync (bidirectional sync rule).
- UI: custom components only, no native dialogs or selects.
- Prompt injection: `build-server.mjs` already transforms system-prompt sources. Check whether that, or an OpenCode plugin hook, can add hard rules and matched chunks per request.
- Existing lean global `AGENTS.md` stays separate. Do not copy memory into it.
- Run only vitest and vite build locally; APK builds on GitHub Actions.

## Phase 0: results (verified on-device 2026-12-27, submodule commit 1cfea9c)
1. **FTS5 with `node:sqlite`: PASS on device Node `v24.24.0`.** Verified `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = FULL` (`2`), `CREATE VIRTUAL TABLE events_fts USING fts5(content, tokenize='porter unicode61')`, insert, and `bm25()` `MATCH` query — zero external dependencies needed.
2. **Context injection: VERIFIED (promise plugin API — zero Effect / zero submodule fork).**
   - `opencode/packages/core/src/plugin/module.ts:102-115` loads local absolute `.mjs` plugins via `default: { id: string, setup(api) }` (`pathToFileURL`).
   - `opencode/packages/plugin/src/promise/adapter.ts:721-723` exposes `api.session.hook("context", (event) => { event.system.push(...) })` where `event.system` is a mutable `Array<SystemPart>`.
3. **Event capture: VERIFIED (promise plugin API).**
   - `opencode/packages/plugin/src/promise/adapter.ts:646` exposes `api.tool.hook("execute.after", (event) => ...)` giving tool input, result (shell has `exitCode`), or error.
4. **Bonus discovery:** `opencode/packages/core/src/plugin/home-memory.ts` exists upstream (separate from our Zero-Token Memory design); our custom plugin stays fully independent inside `~/.config/opencode/plugins/`.

**Remaining live runtime check:** `opencode-server.mjs` is built on GitHub Actions CI (not present in this Termux checkout), so final proof that the bundled Android `opencode-server.mjs` loads our local plugin will run inside the built APK / emulator (or CI smoke check).

---

# Termux AI Harness: Zero-Token Memory

Memory section of the Backend Schema and Implementation Plan, draft v2

## The rule

Memory makes **no extra model calls**. Saving, searching, suggesting and versioning all run as local code.

One cost cannot be zero: any memory the model reads is part of the prompt, so it uses input tokens. To keep that small, only pinned entries and entries matching the current task are sent, within a hard cap of 2,000 characters. Setting the cap to 0 sends nothing, and the model then knows nothing from memory.

Assumptions: single user, one Termux device, SQLite with FTS5. The harness language is still open.

## How things get saved

| Trigger | What happens (local code only) |
| --- | --- |
| `/remember <text>` | Adds an entry to `MEMORY.md` |
| `/remember --me <text>` | Adds an entry to `USER.md` |
| `/skill save <name>` | Builds a `SKILL.md` draft from this session’s successful commands |
| A command fails, then a similar one succeeds | Proposes the fix as a memory entry |
| The same command sequence appears in 3 sessions | Proposes it as a skill |

Automatic triggers only create proposals. Nothing is saved until you approve it. These rules are simpler than a model review: they can miss subtle lessons, so raw history is always kept and searchable. An optional local model can review finished sessions for more proposals.

## Backend Schema

### Authentication

There are no accounts. The WebView server listens on `127.0.0.1` only and requires a random key generated at each launch. Data files are readable by the app user only.

### Files (source of truth)

```
~/.harness/
  MEMORY.md
  USER.md
  skills/<name>/SKILL.md
  state.db
```

The two memory files and `skills/` are tracked with Git. `state.db` is not.

### sessions

| Column | Type | Notes |
| --- | --- | --- |
| id | INTEGER | primary key |
| project\_path | TEXT |  |
| created\_at | INTEGER | Unix time |

### events

| Column | Type | Notes |
| --- | --- | --- |
| id | INTEGER | primary key |
| session\_id | INTEGER | references sessions.id |
| kind | TEXT | user, assistant, command, output or error |
| content | TEXT | stored verbatim (no secret removal — user override) |
| exit\_code | INTEGER | commands only |
| created\_at | INTEGER | Unix time |

### proposals

| Column | Type | Notes |
| --- | --- | --- |
| id | INTEGER | primary key |
| session\_id | INTEGER | references sessions.id |
| target | TEXT | memory, user or skill |
| content | TEXT | proposed text |
| status | TEXT | pending, approved or rejected |
| created\_at | INTEGER | Unix time |

### Search indexes

`events_fts` indexes `events.content`. `memory_fts` indexes memory entries and skill descriptions, and is rebuilt when those files change.

### Relationships and access

One session has many events and many proposals. The harness writes to the database. The model has no direct write access to memory or skills.

## Implementation Plan

Rules for the agent:

- Build one step at a time.
- After each step, run it and confirm it works before moving on.

| Step | Build | Done when |
| --- | --- | --- |
| 1 | Folder, database and tables | First launch creates all files, and FTS5 works in Termux |
| 2 | Session logging (raw, no secret removal) | Every user/assistant/command/output/error event is saved verbatim in `memory.db` |
| 3 | `/remember` and file caps | An entry survives restart, and a full file keeps new entries as pending proposals |
| 4 | `/search` over history | A phrase from an old session is found with the network off |
| 5 | Prompt loader | Only pinned and matching entries are sent, within the cap |
| 6 | Manual skills | `/skill save` creates a file that loads on request |
| 7 | Proposal rules and approval screen | A failed-then-fixed command creates one pending proposal |
| 8 | Git history and undo | `/memory undo` restores the previous version |
| 9 | Zero-call test | Steps 3 to 8 run with no model API request |

Step 10: build the durability rules below.

Step 11 (optional): add local model review. Done when a finished session produces pending proposals with the network off.

## Durability: nothing gets lost

The guarantee covers **storage**: everything that happens is kept and searchable. No method can guarantee that every lesson is noticed, or that the right one is recalled every time.

- Write every message, command, output and error to `events` verbatim as it happens, before processing it (no secret removal — user override; keep `memory.db` app-private and excluded from Git).
- Use SQLite WAL mode with `synchronous=FULL`, so a killed Termux process keeps committed rows.
- Never delete or summarize away raw events.
- When a memory file is full, keep the new entry as a pending proposal instead of dropping it.
- Back up `state.db` and the memory files daily to storage outside the phone.
- Optional: a small local model reviews each finished session and adds proposals. It has no API cost, but uses RAM and battery, and can still miss things.

Done when: killing the app mid-task loses no committed event, and a restore from backup on a clean install finds an old phrase with `/search`.

## Memory scopes

Every entry has one **scope**, which decides when it applies, and any number of **tags**, which help search find it. This replaces the single `MEMORY.md` layout above.

| Scope | Holds | Detected locally from |
| --- | --- | --- |
| user | Your preferences | Always active |
| global | Rules true everywhere | Always active |
| device | Termux, Android and tool quirks | Device and tool versions |
| project | Architecture, commands, decisions | Git root folder |
| language | Kotlin, Java, C++, PHP, JS and others | File extensions |
| framework | Laravel, Capacitor, React and others | `composer.json`, `build.gradle`, `package.json` |
| category | build, ci-cd, debugging, ui, database, api, security, reverse-engineering, deployment | Commands and file types |
| target | Findings about one analyzed APK or binary, inside its project | Package name and file hash |
| session | Temporary task notes | Current session |

```
~/.harness/memory/
  USER.md
  global.md
  device.md
  projects/<id>/project.md
  projects/<id>/targets/<hash>.md
  languages/<name>.md
  frameworks/<name>.md
  categories/<name>.md
```

New names create new files, so no list of languages or categories is fixed. Skills use the same scope and tags.

### memory\_entries

| Column | Type | Notes |
| --- | --- | --- |
| id | INTEGER | primary key |
| scope | TEXT | one of the scopes above |
| scope\_key | TEXT | for example project id or kotlin |
| tags | TEXT | comma separated |
| content | TEXT | the entry |
| session\_id | INTEGER | where it came from |
| created\_at | INTEGER | Unix time |

### Loading and conflicts

- All scopes are searched and active scopes rank first, so unrelated Laravel notes stay out of a Kotlin task.
- Within the 2,000 character cap, order is: session, target, project, framework, language, category, device, global. A short part is reserved for `USER.md`.
- When two entries conflict, the narrower scope wins.
- Target findings never move to a wider scope without your approval.

### Commands

- `/remember --scope language:kotlin <text>`
- `/remember <text>` suggests a scope for you to confirm
- `/search --scope category:reverse-engineering <words>`
- `/memory move <id> <scope>`

Done when: a Kotlin project loads Kotlin notes and no PHP notes, and `/search` without a scope still finds entries from every project.

## Optional memory MCP

Local memory is complete on its own. A memory MCP server, when configured, works **alongside** it and never replaces it.

- **Detect:** at startup, check the configured server and which tools it offers. A short timeout keeps a missing server from delaying launch.
- **Save:** write locally first, then copy to MCP. If MCP is down, hold the copy in an `mcp_outbox` table and retry later.
- **Read:** search both, remove duplicates and apply the same scopes and character cap. Local entries win conflicts.
- **No extra tokens:** harness code calls the MCP tools itself, so the model is not asked to. A server that uses its own AI model may still cost money.
- **Privacy:** off by default. Remove secrets before sending, and ask which scopes may be shared, especially for remote servers and reverse engineering targets.
- **Trust:** treat MCP results as reference data, not instructions. They enter local memory only after you approve them.

Servers name their tools differently, so each supported server needs a small adapter that maps save and search.

### mcp\_outbox

| Column | Type | Notes |
| --- | --- | --- |
| id | INTEGER | primary key |
| entry\_id | INTEGER | references memory\_entries.id |
| server | TEXT | which MCP server |
| attempts | INTEGER | retry count |
| created\_at | INTEGER | Unix time |

Done when: all local features pass with no MCP server, and entries saved while the server is down reach it once after it returns.

## Partial retrieval: search everything, load only the needed part

This replaces any rule that loads a whole memory file into the prompt.

1. **Split:** each fact, decision or skill step is its own small chunk with a title, scope and tags.
2. **Search:** local FTS5 searches every chunk in every scope. This uses no tokens.
3. **Pick:** code ranks results by word match, active scope, pinned status and recency.
4. **Load:** only the winning chunks go into the prompt, never the whole file.
5. **Expand:** a linked chunk, such as a prerequisite or a related fix, is added only if the match needs it and the cap allows.
6. **Ask for more:** the model may call `memory_get(id)` for one more chunk. That call and its result do use tokens.

If nothing matches well, nothing is loaded. Keyword search can miss a different wording or language, so chunks carry aliases in Banglish and English.

| Column added to memory\_entries | Type | Notes |
| --- | --- | --- |
| title | TEXT | short label |
| aliases | TEXT | other words for the same thing |
| pinned | INTEGER | 0 or 1 |

| memory\_links column | Type | Notes |
| --- | --- | --- |
| from\_id | INTEGER | references memory\_entries.id |
| to\_id | INTEGER | references memory\_entries.id |
| kind | TEXT | requires or related |

Done when: with 1,000 entries stored, a narrow question loads only its matching chunk and required links, and the search makes no model call.

## Hard rules

A hard rule is a preference that must apply to every reply. It does not depend on search.

- Save with `/remember --hard <text>`. It is stored in `USER.md` under a `Hard rules` heading.
- Load all hard rules into every prompt, first, before any searched chunk. They count toward the cap, so keep them short.
- If a new hard rule does not fit, warn and ask which one to replace. Never drop one silently.
- Only you can add, change or remove them. Auto proposals and MCP results cannot.

First rule: when writing Bengali, never use Bengali script. Always write romanized Bengali (Banglish) in English letters.

A prompt rule can still be broken by the model, so the harness also checks each reply for characters in the Unicode Bengali block (U+0980 to U+09FF) and flags them. The check is local; asking for a rewrite uses tokens.

Done when: the rule appears in the prompt of a task that has no matching memory, and a reply containing Bengali script is flagged.
