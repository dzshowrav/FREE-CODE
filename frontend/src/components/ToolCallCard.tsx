import React, { useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronRight,
  FileText,
  GitCompare,
  ListChecks,
  Loader2,
  Search,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import type { ToolPart } from "../types/opencode";

interface ToolCallCardProps {
  tool: ToolPart;
  onInspectDiff?: () => void;
  onOpenSubagent?: (sessionId: string) => void;
}

function toolMeta(name: string) {
  const lower = name.toLowerCase();
  if (lower === "shell" || lower === "bash" || lower === "execute") {
    return { Icon: Terminal, kind: "shell" };
  }
  if (lower === "grep" || lower === "glob" || lower === "websearch" || lower === "session_search") {
    return { Icon: Search, kind: "search" };
  }
  if (lower === "read" || lower === "write" || lower === "edit" || lower === "patch") {
    return { Icon: FileText, kind: "file" };
  }
  if (lower === "subagent") {
    return { Icon: Bot, kind: "subagent" };
  }
  if (lower === "todowrite") {
    return { Icon: ListChecks, kind: "todo" };
  }
  if (lower.includes("artifact")) {
    return { Icon: Sparkles, kind: "artifact" };
  }
  if (lower.includes("skill")) {
    return { Icon: BookOpen, kind: "skill" };
  }
  return { Icon: Wrench, kind: "tool" };
}

function summarizeTool(tool: ToolPart): string {
  const input = (tool.state.input ?? {}) as Record<string, unknown>;
  if (typeof input.description === "string") return input.description;
  if (typeof input.command === "string") return input.command;
  if (typeof input.path === "string") return input.path;
  if (typeof input.pattern === "string") return input.pattern;
  if (typeof input.query === "string") return input.query;
  if (typeof input.title === "string") return input.title;
  if (tool.name.toLowerCase() === "todowrite" && Array.isArray(input.todos)) {
    const done = input.todos.filter((t: any) => t?.status === "completed").length;
    return `${done}/${input.todos.length} tasks completed`;
  }
  return tool.name;
}

export const ToolCallCard: React.FC<ToolCallCardProps> = ({
  tool,
  onInspectDiff,
  onOpenSubagent,
}) => {
  const [expanded, setExpanded] = useState(false);
  const { Icon } = toolMeta(tool.name);
  const status = tool.state.status;
  const summary = summarizeTool(tool);
  const hasDiff = Array.isArray(tool.state.metadata?.files) && tool.state.metadata.files.length > 0;

  const subagentSessionId =
    tool.name.toLowerCase() === "subagent"
      ? (tool.state.metadata?.sessionID as string | undefined) ||
        ((tool.state.output as { sessionID?: string } | undefined)?.sessionID)
      : undefined;

  const outputText = (tool.state.content ?? [])
    .map((c) => c.text)
    .filter((t): t is string => Boolean(t && !t.includes("<tool-repair>")))
    .join("\n")
    .trim();

  const errorText = tool.state.error?.message
    ? tool.state.error.message.replace(/<tool-repair>[\s\S]*?<\/tool-repair>/g, "").trim()
    : "";

  return (
    <div className="my-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] overflow-hidden" style={{ touchAction: "pan-y" }}>
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          style={{ touchAction: "pan-y" }}
          className="fc-tap-target fc-focus-ring flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 text-left hover:bg-[var(--fc-bg-hover)] transition-colors"
        >
          <ChevronRight
            className={`w-4 h-4 text-[var(--fc-text-muted)] shrink-0 transition-transform duration-150 ${
              expanded ? "rotate-90" : ""
            }`}
          />
          <Icon className="w-4 h-4 text-[var(--fc-text-secondary)] shrink-0" />
          <span className="text-[12px] font-semibold uppercase tracking-wide text-[var(--fc-text-secondary)] shrink-0">
            {tool.name}
          </span>
          <span className="fc-mono text-[12px] text-[var(--fc-text-primary)] truncate flex-1">
            {summary}
          </span>
          <span className="shrink-0 ml-1" aria-label={`Tool status: ${status}`}>
            {status === "completed" ? (
              <CheckCircle2 className="w-4 h-4 text-[var(--fc-accent)]" />
            ) : status === "error" ? (
              <AlertCircle className="w-4 h-4 text-[var(--fc-danger)]" />
            ) : (
              <Loader2 className="w-4 h-4 text-[var(--fc-text-secondary)] animate-spin" />
            )}
          </span>
        </button>

        {hasDiff && onInspectDiff && (
          <button
            type="button"
            onClick={onInspectDiff}
            className="fc-tap-target fc-focus-ring px-3 py-2 border-l border-[var(--fc-border-subtle)] text-[12px] font-medium text-[var(--fc-accent)] hover:bg-[var(--fc-bg-hover)] inline-flex items-center gap-1.5 shrink-0"
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Diff</span>
          </button>
        )}

        {subagentSessionId && onOpenSubagent && (
          <button
            type="button"
            onClick={() => onOpenSubagent(subagentSessionId)}
            className="fc-tap-target fc-focus-ring px-3 py-2 border-l border-[var(--fc-border-subtle)] text-[12px] font-medium text-[var(--fc-accent)] hover:bg-[var(--fc-bg-hover)] inline-flex items-center gap-1 shrink-0"
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Inspect</span>
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-[var(--fc-border-subtle)] px-3.5 py-3 space-y-3">
          {tool.state.input !== undefined && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)] mb-1">
                Input
              </div>
              <pre className="fc-selectable fc-mono text-[12px] leading-relaxed p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)] overflow-x-auto whitespace-pre-wrap break-words">
                {typeof tool.state.input === "string"
                  ? tool.state.input
                  : JSON.stringify(tool.state.input, null, 2)}
              </pre>
            </div>
          )}

          {(outputText || errorText) && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)] mb-1">
                {errorText ? "Error" : "Output"}
              </div>
              <pre
                className={`fc-selectable fc-mono text-[12px] leading-relaxed p-2.5 rounded-[var(--fc-radius-sm)] border overflow-x-auto whitespace-pre-wrap break-words max-h-72 fc-scroll ${
                  errorText
                    ? "bg-[var(--fc-danger-soft)] border-[var(--fc-danger)]/35 text-[var(--fc-danger)]"
                    : "bg-[var(--fc-bg-canvas)] border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)]"
                }`}
              >
                {errorText || outputText}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
