/**
 * next9.md Step 5: Lightweight OpenCode Local Promise Plugin
 *
 * Uses the verified promise plugin contract (`module.ts:102-115` + `promise/adapter.ts:646,721-723`):
 * - `api.session.hook("context", ...)` -> injects Hard Rules + matched FTS5 chunks (<= cap)
 * - `api.tool.hook("execute.after", ...)` -> captures tool commands/results/exitCode verbatim
 *
 * Zero edits to `opencode/` submodule. Talks solely to the local loopback gateway.
 */
function buildAuthHeader() {
  const pw = process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || ""
  if (!pw) return ""
  return `Basic ${Buffer.from(`opencode:${pw}`).toString("base64")}`
}

function getGatewayBase() {
  const port = process.env.FREECODE_GATEWAY_PORT || "4096"
  return `http://127.0.0.1:${port}`
}

function extractLastUserText(messages) {
  if (!Array.isArray(messages)) return ""
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (!m || m.role !== "user") continue
    if (typeof m.content === "string") return m.content
    if (Array.isArray(m.content)) {
      const txt = m.content
        .map((c) => (c && typeof c.text === "string" ? c.text : ""))
        .filter(Boolean)
        .join(" ")
      if (txt) return txt
    }
  }
  return ""
}

export default {
  id: "freecode-zero-token-memory",
  async setup(api) {
    const auth = buildAuthHeader()
    const base = getGatewayBase()
    const headers = {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: auth } : {}),
    }

    if (api?.session?.hook) {
      await api.session.hook("context", async (event) => {
        try {
          const query = extractLastUserText(event?.messages)
          const res = await fetch(`${base}/api/experimental/memory/prompt-context`, {
            method: "POST",
            headers,
            body: JSON.stringify({ query }),
            signal: AbortSignal.timeout(1500),
          })
          if (!res.ok) return
          const payload = await res.json()
          const text = payload?.data?.text
          if (text && Array.isArray(event.system)) {
            event.system.push({ type: "text", text })
          }
        } catch {
          // Never block model requests if memory gateway is momentarily unavailable
        }
      })
    }

    if (api?.tool?.hook) {
      await api.tool.hook("execute.after", async (event) => {
        try {
          const toolName = String(event?.tool || event?.name || "").toLowerCase()
          const input = event?.input || {}
          const result = event?.result ?? event?.output
          const err = event?.error
          const isShell = toolName === "shell" || toolName === "bash" || toolName === "execute"
          const exitCode = typeof result?.exitCode === "number" ? result.exitCode : err ? 1 : null
          const content = isShell
            ? String(input?.command || JSON.stringify(input))
            : `${toolName}: ${typeof result === "string" ? result : JSON.stringify(err || result || "")}`.slice(0, 4000)
          await fetch(`${base}/api/experimental/memory/events`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              sessionID: event?.sessionID,
              kind: isShell ? "command" : err ? "error" : "output",
              content,
              exitCode,
            }),
            signal: AbortSignal.timeout(1000),
          })
        } catch {
          // Best-effort event capture
        }
      })
    }
  },
}
