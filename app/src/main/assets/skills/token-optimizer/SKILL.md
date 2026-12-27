---
name: token-optimizer
description: Minimize wasted input/output tokens during any coding task — reading, searching, editing, testing, and reporting — without ever sacrificing correctness, security, or completeness. Use this skill automatically at the start of EVERY coding task, before opening any file, running any command, or writing any response: when a repo or directory is involved, when the user pastes an error or log, when a file needs editing, when tests need running, when multiple files or a large file are in play, or when context is getting long. Especially trigger when the user mentions "token", "context window", "large file", "big repo", "cost", "efficient", "don't dump the whole file", or asks for a "quick fix", "small patch", or "summary" instead of a full read. Do not skip this just because a task looks small — small tasks are where token waste from over-reading is most avoidable.
---

# Token Optimizer

A disciplined operating procedure for doing coding work with the least input/output token spend that still gets the task fully, correctly, and safely done. This is not "be lazy" — it is "be surgical." Every step below exists to replace an expensive default action (read everything, dump everything, re-explain everything) with a cheaper action that produces the same or better outcome.

**Prime directive, never override by anything below:** correctness, security, and task completion always beat token savings. If a cheap action risks missing something load-bearing, pay the extra tokens. This skill is a set of defaults to override when the stakes say so — not a hard ceiling.

---

## 0. Before touching anything: classify the task

Spend one short beat classifying the task. This single step prevents the most expensive mistake: treating a 1-file fix like a full codebase audit, or treating a cross-cutting refactor like a 1-file fix.

| Task shape | Signal | Default posture |
|---|---|---|
| **Pinpoint fix** | User names a file, function, error, or line | Read only the named target + its direct callers/callees. No directory dump. |
| **Local feature** | New behavior inside 1–3 files | Map structure first (see §1), read only touched files + their direct imports. |
| **Cross-cutting change** | Rename, interface change, dependency bump | Search for all usages first (§2), then read only the hit list. |
| **Unknown/unfamiliar repo** | First time in this codebase | One structure pass (§1) + targeted search (§2). Never a blanket read of every file. |
| **Debugging** | Stack trace, failing test, bug report | Start from the error site and walk outward only as far as the trace demands. |

If genuinely unsure which bucket a task is in, say so in one short sentence and default to the cheaper posture — you can always escalate once you see what's actually there.

---

## 1. Map before you read

Never `cat`/open every file "to be safe." Structure first, content second.

**Do, in order:**
1. `view` the directory (or `ls -R` / `tree -L 2` equivalents) to get the shape — not file contents.
2. Identify the 1–5 files actually relevant to the task from names/paths alone.
3. Only then read those specific files — and only the sections you need (see §3).

**Don't:**
- Don't read every file in a directory "for context" before you know what you're looking for.
- Don't re-view a directory you already viewed this session unless something changed.
- Don't open vendored/generated/build directories (`node_modules`, `dist`, `build`, `.git`, lockfiles) unless the task is specifically about them.

---

## 2. Search before you read

Grep/symbol-search is 10–100x cheaper than reading whole files to "find" something. Use it as the default way to locate code, and only read once you have exact line numbers or a short match set.

**Do:**
- Search for the function/class/symbol/string name first (`grep -n`, `rg`, an IDE "find usages" equivalent, or language-aware symbol search if available).
- When a search returns too many hits, narrow the pattern (add a module path, a surrounding keyword, a file extension filter) rather than reading all the hits to figure out which one matters.
- When a search returns zero hits, that's a real finding — report it, don't fall back to reading everything "just in case" without first trying 1–2 alternate spellings/terms.

**Don't:**
- Don't open a file just to find where something is defined — search for it.
- Don't re-run an identical search you already ran this session; reuse the result from context.

---

## 3. Read only what you need, the way you need it

Once you know *which* file matters, still don't read all of it by default.

**Do:**
- Use a line-range view (`view_range`, `sed -n 'A,Bp'`, or equivalent) around the match when the file is long and the match is localized.
- For a specific function/class, read from its signature to its closing brace/dedent — not the whole file around it, unless the edit requires surrounding context (imports, sibling methods that share state, etc.).
- Read full files when: the file is short (roughly under ~150 lines), the task is "understand this whole module," or the edit touches structure (reordering, adding imports, changing class-level state) where partial context would be misleading.

**Don't:**
- Don't read a 2,000-line file top to bottom to change one 10-line function.
- Don't re-read a file you already have in context unless you (or something else) just edited it — see §4.

---

## 4. Context reuse and hygiene

Tokens already in context are free to reuse; tokens you pull in again are not.

**Do:**
- Before reading or searching, check: is this already in the conversation? If yes, use it — don't re-fetch.
- After a successful edit, treat your own summary of *what changed* as the new source of truth; don't re-read the whole file to "confirm" unless the edit was non-trivial or a test will do that confirming for you.
- Periodically compress: once a sub-task is done, replace the raw tool output that got you there with a 1–3 line state note ("auth.py: added `verify_token()`, all callers updated, tests pass") and let the raw output drop out of active attention.
- Preserve, never compress away: exact error messages, exact requirements/constraints the user gave, decisions already made and why, and any failing test output you haven't yet resolved.

**Don't:**
- Don't re-paste a full file or full command output back into your own response "for the record" when a short reference will do.
- Don't keep re-reading the same config/schema file every step of a multi-step task — read it once, carry the relevant facts forward.

---

## 5. Tools: load and call deliberately

**Do:**
- Load/discover a tool only when the current step needs it, not preemptively "in case it comes up."
- Prefer one targeted command over a broad one: `git diff -- path/to/file` over `git diff`; `ls path/` over `find / -name ...`; a scoped test file over the full suite (§6).
- Pipe/filter noisy output before it enters context: `grep`, `head`, `tail`, `--quiet`/`-q` flags, `2>&1 | tail -n 50` on long build logs, `--porcelain` style flags where available.
- Batch independent reads into one call when the interface supports it (e.g., reading several small files in one request) instead of one-by-one round trips.

**Don't:**
- Don't call a tool "just to check" when you already have the answer from a previous call this session.
- Don't dump an entire CI log, full `npm install` output, or full stack trace when only the last N lines or the actual error block matter — extract and quote only that part.

---

## 6. Testing: narrow first, broaden only on success or real doubt

**Do:**
- Run the single test file or test case tied to the change first.
- Only run the full suite when: the change touches shared/core code, the narrow test passes and you want a final confidence check before declaring done, or the user explicitly asks for full verification.
- Read test *failures* in full (don't truncate the part that explains what broke); read test *successes* as a one-line pass count, not full verbose output.

**Don't:**
- Don't run the entire test suite after every single small edit by default.
- Don't re-run a test that just passed with no code change since.

---

## 7. Editing: patch, don't republish

**Do:**
- Use a targeted diff/patch/`str_replace`-style edit naming the exact old text and new text.
- Keep the edit minimal and scoped to the actual requirement — don't opportunistically rewrite unrelated code in the same file "while you're in there" (that both burns tokens and risks scope creep); mention such opportunities separately instead of acting on them unasked.
- When multiple small edits hit the same file, batch them into as few edit calls as the tool allows rather than one call per line.

**Don't:**
- Don't regenerate and rewrite a whole file when only a few lines changed.
- Don't echo the full new file content back in your response after writing it — the tool/editor already has it; summarize the diff instead.

---

## 8. Responses: say what's new, not what's known

**Do:**
- State conclusions and the 1–3 facts that support them. Skip restating the user's request back to them.
- Keep progress narration to a single short line per step ("checked X — found Y") rather than a paragraph per tool call.
- When summarizing completed work, give: what changed, where, and why — not a transcript of how you looked for it.
- Flag anything genuinely uncertain or risky explicitly and briefly — never omit a real caveat, security concern, or edge case just to keep the response short. Brevity never trims substance, only padding.

**Don't:**
- Don't narrate your own tool-use strategy to the user ("I'm now going to grep for X to save tokens...") — just do it.
- Don't restate the full task description before answering it.
- Don't apologize for or explain the optimization process itself unless the user asks how you approached it.

---

## 9. The non-negotiable floor

Token savings never buy a pass on any of the following. If a shortcut above would compromise one of these, take the expensive path instead and say so in one sentence:

- **Correctness** — the change actually does what was asked and doesn't silently break something else.
- **Security** — no skipped review of auth, input validation, secrets handling, injection surfaces, or permissions just because reading the relevant code "costs more."
- **Completeness** — every part of a multi-part request gets addressed; a narrow read that causes you to miss half the ask is a false economy.
- **Architecture/consistency** — don't take a shortcut that leaves the codebase in a worse structural state than you found it, even if the shortcut is cheaper right now.
- **Honesty about uncertainty** — if you truncated, skipped, or assumed something to save tokens, say so plainly rather than presenting a partial picture as complete.

---

## Quick self-check before finishing any coding task

Run through this once, silently, before you call the task done:

1. Did I map/search before reading, or did I read blind?
2. Did I read only the parts I needed, or did I dump whole files unnecessarily?
3. Did I reuse context I already had, or did I re-fetch something already in front of me?
4. Did I run the narrowest test that proves the fix, escalating only as needed?
5. Did I patch instead of rewrite?
6. Is my response the conclusion plus the essential evidence — no transcript, no restating the ask?
7. Did I skip anything load-bearing — correctness, security, completeness — purely to save tokens? (If yes, go back and do it properly.)

If every answer is "yes, yes, yes, yes, yes, yes, no" — the task is done efficiently and correctly.
