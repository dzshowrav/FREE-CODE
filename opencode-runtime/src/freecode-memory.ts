/**
 * Phase 3 (next7.md): Cross-Session Persistent Memory CRUD (`memory_*`)
 *
 * Sandboxed inside `~/.config/opencode/memory/` with strict filename whitelist,
 * path-traversal guard, atomic temp->rename writes, and 256 KB/file · 2 MB total caps.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { join, resolve, sep } from "node:path"
import { registerCoreMcpTool } from "./freecode-core-mcp"

export const MAX_MEMORY_FILE_BYTES = 256 * 1024
export const MAX_MEMORY_TOTAL_BYTES = 2 * 1024 * 1024
const MEMORY_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}\.md$/

export interface MemoryFileSummary {
  name: string
  title: string
  sizeBytes: number
  estTokens: number
  updatedAt: number
}

export interface MemoryListResult {
  rootDir: string
  files: MemoryFileSummary[]
  totalBytes: number
  maxTotalBytes: number
  totalEstTokens: number
}

let memoryRootOverride: string | null = null

export function setMemoryRootForTest(dir: string | null): void {
  memoryRootOverride = dir
}

export function getMemoryRootDir(): string {
  if (memoryRootOverride) return resolve(memoryRootOverride)
  const cfgDir = process.env.OPENCODE_CONFIG_DIR || join(homedir(), ".config", "opencode")
  return resolve(join(cfgDir, "memory"))
}

function ensureMemoryRoot(): string {
  const root = getMemoryRootDir()
  mkdirSync(root, { recursive: true })
  return root
}

export function assertValidMemoryName(rawName: string): string {
  const name = String(rawName || "").trim().toLowerCase()
  if (!name || !MEMORY_NAME_RE.test(name) || name.includes("..")) {
    throw new Error(`Invalid memory filename "${rawName}". Use lowercase letters, digits, ., _, - ending in .md`)
  }
  return name
}

function resolveMemoryPath(rawName: string): { name: string; fullPath: string; root: string } {
  const name = assertValidMemoryName(rawName)
  const root = ensureMemoryRoot()
  const fullPath = resolve(join(root, name))
  if (!fullPath.startsWith(root + sep)) {
    throw new Error("Path traversal blocked")
  }
  if (existsSync(fullPath) && lstatSync(fullPath).isSymbolicLink()) {
    throw new Error("Symlinks are not allowed inside memory directory")
  }
  return { name, fullPath, root }
}

function extractTitle(name: string, content: string): string {
  const firstHeading = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith("#"))
  if (firstHeading) return firstHeading.replace(/^#+\s*/, "").slice(0, 80)
  return name.replace(/\.md$/, "")
}

export function listMemoryFiles(): MemoryListResult {
  const root = ensureMemoryRoot()
  const entries = readdirSync(root)
  const files: MemoryFileSummary[] = []
  let totalBytes = 0

  for (const raw of entries) {
    if (!MEMORY_NAME_RE.test(raw)) continue
    const full = resolve(join(root, raw))
    try {
      if (!full.startsWith(root + sep)) continue
      const lst = lstatSync(full)
      if (!lst.isFile() || lst.isSymbolicLink()) continue
      const st = statSync(full)
      const content = readFileSync(full, "utf8")
      const sizeBytes = st.size
      totalBytes += sizeBytes
      files.push({
        name: raw,
        title: extractTitle(raw, content),
        sizeBytes,
        estTokens: Math.max(1, Math.ceil(content.length / 4)),
        updatedAt: Math.round(st.mtimeMs),
      })
    } catch {
      // skip unreadable entry
    }
  }

  files.sort((a, b) => b.updatedAt - a.updatedAt)
  return {
    rootDir: root,
    files,
    totalBytes,
    maxTotalBytes: MAX_MEMORY_TOTAL_BYTES,
    totalEstTokens: files.reduce((acc, f) => acc + f.estTokens, 0),
  }
}

export function readMemoryFile(rawName: string): {
  name: string
  content: string
  sizeBytes: number
  estTokens: number
  updatedAt: number
} {
  const { name, fullPath } = resolveMemoryPath(rawName)
  if (!existsSync(fullPath)) {
    throw new Error(`Memory file "${name}" not found`)
  }
  const content = readFileSync(fullPath, "utf8")
  const st = statSync(fullPath)
  return {
    name,
    content,
    sizeBytes: st.size,
    estTokens: Math.max(1, Math.ceil(content.length / 4)),
    updatedAt: Math.round(st.mtimeMs),
  }
}

function writeAtomicChecked(rawName: string, content: string): {
  name: string
  sizeBytes: number
  totalBytes: number
  updatedAt: number
} {
  const { name, fullPath, root } = resolveMemoryPath(rawName)
  const buf = Buffer.from(content, "utf8")
  if (buf.byteLength > MAX_MEMORY_FILE_BYTES) {
    throw new Error(`Memory file exceeds ${MAX_MEMORY_FILE_BYTES / 1024} KB limit`)
  }
  const currentList = listMemoryFiles()
  const existingSize = currentList.files.find((f) => f.name === name)?.sizeBytes ?? 0
  const nextTotal = currentList.totalBytes - existingSize + buf.byteLength
  if (nextTotal > MAX_MEMORY_TOTAL_BYTES) {
    throw new Error(`Memory storage quota exceeded (${MAX_MEMORY_TOTAL_BYTES / (1024 * 1024)} MB limit)`)
  }
  const tmpPath = join(root, `.tmp-${Date.now()}-${name}`)
  writeFileSync(tmpPath, buf)
  renameSync(tmpPath, fullPath)
  const st = statSync(fullPath)
  return {
    name,
    sizeBytes: st.size,
    totalBytes: nextTotal,
    updatedAt: Math.round(st.mtimeMs),
  }
}

export function writeMemoryFile(rawName: string, content: string) {
  return writeAtomicChecked(rawName, String(content ?? ""))
}

export function appendMemoryFile(rawName: string, content: string) {
  const { name, fullPath } = resolveMemoryPath(rawName)
  const addition = String(content ?? "")
  const prev = existsSync(fullPath) ? readFileSync(fullPath, "utf8") : ""
  const sepStr = prev.length > 0 && !prev.endsWith("\n") ? "\n" : ""
  return writeAtomicChecked(name, prev + sepStr + addition)
}

export function strReplaceMemoryFile(
  rawName: string,
  oldStr: string,
  newStr: string,
  replaceAll = false,
) {
  if (!oldStr) throw new Error("old_str must be non-empty")
  const existing = readMemoryFile(rawName)
  const parts = existing.content.split(oldStr)
  const count = parts.length - 1
  if (count === 0) {
    throw new Error(`old_str not found in "${existing.name}"`)
  }
  if (count > 1 && !replaceAll) {
    throw new Error(`old_str matched ${count} times in "${existing.name}"; pass replace_all=true or provide more context`)
  }
  const updated = replaceAll
    ? existing.content.split(oldStr).join(newStr)
    : existing.content.replace(oldStr, () => newStr)
  return { ...writeAtomicChecked(existing.name, updated), replacements: replaceAll ? count : 1 }
}

export function deleteMemoryFile(rawName: string): { name: string; deleted: boolean; totalBytes: number } {
  const { name, fullPath } = resolveMemoryPath(rawName)
  if (!existsSync(fullPath)) {
    throw new Error(`Memory file "${name}" not found`)
  }
  unlinkSync(fullPath)
  const after = listMemoryFiles()
  return { name, deleted: true, totalBytes: after.totalBytes }
}

export function registerMemoryMcpTools(): void {
  registerCoreMcpTool(
    {
      name: "memory_list",
      description: "List persistent cross-session FREE-CODE memory markdown files with token estimates.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    () => listMemoryFiles(),
  )

  registerCoreMcpTool(
    {
      name: "memory_read",
      description: "Read a persistent memory markdown file by filename (e.g. architecture.md).",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string", description: "Memory filename ending in .md" } },
        required: ["name"],
        additionalProperties: false,
      },
    },
    (args) => readMemoryFile(String(args.name || "")),
  )

  registerCoreMcpTool(
    {
      name: "memory_write",
      description: "Create or overwrite a persistent cross-session memory markdown file.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Lowercase filename ending in .md" },
          content: { type: "string", description: "Full markdown content" },
        },
        required: ["name", "content"],
        additionalProperties: false,
      },
    },
    (args, ctx) => {
      const res = writeMemoryFile(String(args.name || ""), String(args.content ?? ""))
      ctx.emitEvent("freecode.memory.updated", { action: "write", ...res })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "memory_append",
      description: "Append a note or finding to the end of a persistent memory markdown file.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Lowercase filename ending in .md" },
          content: { type: "string", description: "Text to append" },
        },
        required: ["name", "content"],
        additionalProperties: false,
      },
    },
    (args, ctx) => {
      const res = appendMemoryFile(String(args.name || ""), String(args.content ?? ""))
      ctx.emitEvent("freecode.memory.updated", { action: "append", ...res })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "memory_str_replace",
      description: "Replace an exact text snippet inside a persistent memory markdown file.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          old_str: { type: "string" },
          new_str: { type: "string" },
          replace_all: { type: "boolean" },
        },
        required: ["name", "old_str", "new_str"],
        additionalProperties: false,
      },
    },
    (args, ctx) => {
      const res = strReplaceMemoryFile(
        String(args.name || ""),
        String(args.old_str || ""),
        String(args.new_str ?? ""),
        Boolean(args.replace_all),
      )
      ctx.emitEvent("freecode.memory.updated", { action: "replace", ...res })
      return res
    },
  )

  registerCoreMcpTool(
    {
      name: "memory_delete",
      description: "Delete a persistent cross-session memory markdown file.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
    },
    (args, ctx) => {
      const res = deleteMemoryFile(String(args.name || ""))
      ctx.emitEvent("freecode.memory.updated", { action: "delete", ...res })
      return res
    },
  )
}
