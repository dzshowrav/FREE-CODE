/**
 * Built-in lightweight MCP Streamable HTTP server hosted directly inside
 * opencode-runtime (zero extra child Node processes, zero submodule fork).
 *
 * Phases 2-6 register their tools here:
 *  - Phase 2: tool_search, call_deferred_tool
 *  - Phase 3: memory_list, memory_read, memory_write, memory_append, memory_str_replace, memory_delete
 *  - Phase 4: present_files
 *  - Phase 5: ask_user_input
 *  - Phase 6: ui_guide, marketplace_search, suggest_install
 */
import type http from "node:http"

export interface CoreMcpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface CoreMcpCallContext {
  sessionID?: string
  dbPath: string
  cwd?: string
  emitEvent: (type: string, data: Record<string, unknown>) => void
}

export type CoreMcpToolHandler = (
  args: Record<string, unknown>,
  ctx: CoreMcpCallContext,
) => Promise<unknown> | unknown

interface RegisteredEntry {
  def: CoreMcpToolDefinition
  handler: CoreMcpToolHandler
}

const registry = new Map<string, RegisteredEntry>()

export const CORE_MCP_SERVER_NAME = "freecode-core"
export const CORE_MCP_PATH = "/api/experimental/mcp/core"
export const CORE_MCP_PROTOCOL_VERSION = "2025-11-25"

export const CORE_SSE_EVENTS = [
  "freecode.tool_search.updated",
  "freecode.memory.updated",
  "freecode.files.presented",
  "freecode.prompt.asked",
  "freecode.prompt.resolved",
  "freecode.marketplace.suggested",
  "freecode.workspace.updated",
  "freecode.workspace.clone.progress",
  "freecode.storage.updated",
  "freecode.runtime.updated",
  "freecode.terminal.style.updated",
  "freecode.mcp.updated",
  "freecode.skills.updated",
  "freecode.plugins.updated",
  "freecode.agents.updated",
  "freecode.tools.updated",
  "freecode.library.index.updated",
  "freecode.permission.mode.updated",
  "freecode.haptics.updated",
  "freecode.github.updated",
  "freecode.devserver.updated",
] as const

export function registerCoreMcpTool(def: CoreMcpToolDefinition, handler: CoreMcpToolHandler): void {
  registry.set(def.name, { def, handler })
}

export function listCoreMcpTools(): CoreMcpToolDefinition[] {
  return Array.from(registry.values()).map((entry) => entry.def)
}

export function getCoreMcpToolCount(): number {
  return registry.size
}

export function clearCoreMcpToolsForTest(): void {
  registry.clear()
}

// Always register a tiny health tool so Phase 1 initialize/tools/list/tools/call work end-to-end
registerCoreMcpTool(
  {
    name: "freecode_core_status",
    description: "Report FREE-CODE built-in core MCP server status and registered tool names.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  () => ({
    ok: true,
    server: CORE_MCP_SERVER_NAME,
    protocolVersion: CORE_MCP_PROTOCOL_VERSION,
    tools: Array.from(registry.keys()),
  }),
)

function jsonRpcResult(id: string | number | null, result: unknown) {
  return { jsonrpc: "2.0", id, result }
}

function jsonRpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } }
}

export async function handleCoreMcpJsonRpc(
  payload: Record<string, unknown>,
  ctx: CoreMcpCallContext,
): Promise<{ status: number; body: unknown | null }> {
  const method = typeof payload.method === "string" ? payload.method : ""
  const hasId = Object.prototype.hasOwnProperty.call(payload, "id")
  const id = hasId ? ((payload.id as string | number | null) ?? null) : null
  const params =
    payload.params && typeof payload.params === "object"
      ? (payload.params as Record<string, unknown>)
      : {}

  if (!method) {
    return { status: 400, body: jsonRpcError(id, -32600, "Invalid JSON-RPC request: missing method") }
  }

  // Notifications require no response body
  if (method.startsWith("notifications/") || !hasId) {
    return { status: 202, body: null }
  }

  if (method === "initialize") {
    return {
      status: 200,
      body: jsonRpcResult(id, {
        protocolVersion: CORE_MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: true },
        },
        serverInfo: {
          name: CORE_MCP_SERVER_NAME,
          version: "1.0.0",
        },
      }),
    }
  }

  if (method === "ping") {
    return { status: 200, body: jsonRpcResult(id, {}) }
  }

  if (method === "tools/list") {
    return {
      status: 200,
      body: jsonRpcResult(id, {
        tools: listCoreMcpTools(),
      }),
    }
  }

  if (method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : ""
    const rawArgs =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {}
    const entry = registry.get(toolName)
    if (!entry) {
      return {
        status: 200,
        body: jsonRpcError(id, -32602, `Unknown tool: ${toolName}`),
      }
    }
    try {
      const result = await entry.handler(rawArgs, ctx)
      const text = typeof result === "string" ? result : JSON.stringify(result, null, 2)
      return {
        status: 200,
        body: jsonRpcResult(id, {
          content: [{ type: "text", text }],
          structuredContent: typeof result === "object" && result !== null ? result : { value: result },
          isError: false,
        }),
      }
    } catch (err) {
      return {
        status: 200,
        body: jsonRpcResult(id, {
          content: [{ type: "text", text: (err as Error).message || "Tool execution failed" }],
          isError: true,
        }),
      }
    }
  }

  return {
    status: 200,
    body: jsonRpcError(id, -32601, `Method not found: ${method}`),
  }
}

export async function dispatchCoreMcpHttp(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  body: Record<string, unknown>,
  ctx: CoreMcpCallContext,
): Promise<void> {
  const sessionHeader = req.headers["x-opencode-session"]
  const sessionID =
    typeof sessionHeader === "string" && sessionHeader.trim() ? sessionHeader.trim() : ctx.sessionID
  const { status, body: rpcBody } = await handleCoreMcpJsonRpc(body, { ...ctx, sessionID })
  if (rpcBody === null) {
    res.writeHead(status)
    res.end()
    return
  }
  const serialized = JSON.stringify(rpcBody)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(serialized),
  })
  res.end(serialized)
}

/**
 * Ensures `freecode-core` is registered inside opencode.json `mcp.servers`
 * pointing to our authenticated loopback HTTP endpoint without touching user servers.
 */
export function buildCoreMcpServerEntry(hostname: string, publicPort: number, password: string) {
  const basic = Buffer.from(`freecode:${password}`, "utf8").toString("base64")
  return {
    type: "remote",
    url: `http://${hostname}:${publicPort}${CORE_MCP_PATH}`,
    enabled: true,
    headers: {
      Authorization: `Basic ${basic}`,
    },
  }
}
