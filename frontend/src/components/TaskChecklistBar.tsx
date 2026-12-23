import React, { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Circle, Loader2, ListChecks, XCircle } from "lucide-react";
import type { TodoItem } from "../types/opencode";

interface TaskChecklistBarProps {
  todos: TodoItem[];
  activeSubagents: Array<{ id: string; title?: string; busy?: boolean }>;
  onOpenSubagent: (sessionId: string) => void;
}

export const TaskChecklistBar: React.FC<TaskChecklistBarProps> = ({
  todos,
  activeSubagents,
  onOpenSubagent,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (todos.length === 0 && activeSubagents.length === 0) return null;

  const doneCount = todos.filter((t) => t.status === "completed").length;
  const inProgress = todos.find((t) => t.status === "in_progress");
  const summaryText = inProgress
    ? inProgress.content
    : activeSubagents.length > 0
      ? `${activeSubagents.length} subagent${activeSubagents.length > 1 ? "s" : ""} active`
      : `${doneCount}/${todos.length} tasks completed`;

  return (
    <div className="border-b border-[var(--fc-border-subtle)] bg-[var(--fc-bg-surface)]/95 px-3 py-1.5 shrink-0">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="fc-focus-ring w-full flex items-center justify-between gap-2 py-1 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0" />
          )}
          <ListChecks className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
          <span className="text-[12px] font-medium text-[var(--fc-text-primary)] truncate">
            {summaryText}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {todos.length > 0 && (
            <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] fc-mono text-[11px] text-[var(--fc-text-secondary)]">
              {doneCount}/{todos.length}
            </span>
          )}
          {activeSubagents.length > 0 && (
            <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] text-[11px] font-medium text-[var(--fc-accent)]">
              {activeSubagents.length} subagent
            </span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="mt-1.5 pt-2 border-t border-[var(--fc-border-subtle)] space-y-2 max-h-48 fc-scroll pb-1">
          {todos.map((item, idx) => (
            <div key={idx} className="flex items-start gap-2 text-[12.5px]">
              {item.status === "completed" ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0 mt-0.5" />
              ) : item.status === "in_progress" ? (
                <Loader2 className="w-3.5 h-3.5 text-[var(--fc-caution)] animate-spin shrink-0 mt-0.5" />
              ) : item.status === "cancelled" ? (
                <XCircle className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
              ) : (
                <Circle className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 mt-0.5" />
              )}
              <span
                className={
                  item.status === "cancelled"
                    ? "line-through text-[var(--fc-text-muted)]"
                    : item.status === "completed"
                      ? "text-[var(--fc-text-secondary)]"
                      : "text-[var(--fc-text-primary)]"
                }
              >
                {item.content}
              </span>
            </div>
          ))}

          {activeSubagents.length > 0 && (
            <div className="pt-1 space-y-1">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                Subagents
              </div>
              {activeSubagents.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onOpenSubagent(sub.id)}
                  className="fc-focus-ring w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-left hover:bg-[var(--fc-bg-hover)]"
                >
                  <span className="text-[12px] font-medium text-[var(--fc-text-primary)] truncate">
                    {sub.title || sub.id}
                  </span>
                  <span className="text-[11px] text-[var(--fc-accent)] shrink-0">
                    {sub.busy ? "Running · Open" : "Open"}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
