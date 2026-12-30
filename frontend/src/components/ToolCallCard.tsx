import React, { useEffect, useRef, useState } from "react";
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
  Wrench,
} from "lucide-react";
import { TerminalGlyph } from "./ui/TerminalLogo";
import type { ToolPart } from "../types/opencode";

interface ToolCallCardProps {
  tool: ToolPart;
  onInspectDiff?: () => void;
  onOpenSubagent?: (sessionId: string) => void;
}

function toolMeta(name: string) {
  const lower = name.toLowerCase();
  if (lower === "shell" || lower === "bash" || lower === "execute") {
    return { Icon: TerminalGlyph, kind: "shell" };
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
  if (lower.includes("tool_search") || lower.includes("call_deferred_tool")) {
    return { Icon: Search, kind: "deferred" };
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
  const trackRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const { Icon, kind } = toolMeta(tool.name);

  useEffect(() => {
    const track = trackRef.current;
    const card = cardRef.current;
    const view = viewRef.current;
    const body = bodyRef.current;
    if (!track || !card || !view || !body) return;
    if (!expanded) {
      track.style.height = "";
      track.dataset.fcDistance = "0";
      body.style.transform = "";
      return;
    }
    const measure = () => {
      const dist = Math.max(0, body.offsetHeight - view.clientHeight);
      track.dataset.fcDistance = String(dist);
      track.style.height = dist > 0 ? `${card.offsetHeight + dist}px` : "";
    };
    const raf = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
    };
  }, [expanded, tool.state.content, tool.state.error, tool.state.input]);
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

  const isWorking = status === "running" || status === "streaming";

  return (
    <div ref={trackRef} className="fc-card-track" data-fc-distance="0">
      <div
        ref={cardRef}
        className={`fc-card relative rounded-[var(--fc-radius-md)] border ${
          isWorking
            ? "bg-transparent border-transparent"
            : "bg-[var(--fc-bg-tool)] border-[var(--fc-border)] overflow-hidden"
        }`}
        style={{
          touchAction: "pan-y",
          ["--fc-work-radius" as string]: "var(--fc-radius-md)",
          ["--fc-work-inner-bg" as string]: "var(--fc-bg-tool)",
        }}
      >
        {isWorking && <span className="fc-work-ring fc-work-ring-inset is-working" aria-hidden="true" />}
        <div
          className={`relative z-[1] flex items-center ${
            isWorking ? "rounded-[calc(var(--fc-radius-md)-1px)] overflow-hidden" : ""
          }`}
        >
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => {
              const next = !expanded;
              const track = trackRef.current;
              const scroller = track?.closest(".fc-scroll") as HTMLElement | null;
              if (!next && track && scroller) {
                const gap =
                  track.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
                if (gap < 0) scroller.scrollTop += gap;
              }
              setExpanded(next);
            }}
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
            {kind === "deferred" && (
              <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[9.5px] font-semibold text-[var(--fc-accent)] shrink-0">
                Deferred MCP
              </span>
            )}
            <span
              className={`fc-mono text-[12px] text-[var(--fc-text-primary)] truncate flex-1 ${
                isWorking ? "fc-work-shimmer" : ""
              }`}
            >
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

        <div
          ref={viewRef}
          hidden={!expanded}
          className={`relative z-[1] fc-card-view border-t border-[var(--fc-border-subtle)] ${
            isWorking ? "rounded-b-[calc(var(--fc-radius-md)-1px)]" : ""
          }`}
        >
          <div ref={bodyRef} className="fc-card-body px-3.5 py-3 space-y-3">
            {expanded && tool.state.input !== undefined && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)] mb-1">
                  Input
                </div>
                <pre className="fc-selectable fc-mono text-[12px] leading-relaxed p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)] overflow-x-auto overflow-y-hidden whitespace-pre">
                  {typeof tool.state.input === "string"
                    ? tool.state.input
                    : JSON.stringify(tool.state.input, null, 2)}
                </pre>
              </div>
            )}

            {expanded && (outputText || errorText) && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)] mb-1">
                  {errorText ? "Error" : "Output"}
                </div>
                <pre
                  className={`fc-selectable fc-mono text-[12px] leading-relaxed p-2.5 rounded-[var(--fc-radius-sm)] border overflow-x-auto overflow-y-hidden whitespace-pre ${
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
        </div>
      </div>
    </div>
  );
};
