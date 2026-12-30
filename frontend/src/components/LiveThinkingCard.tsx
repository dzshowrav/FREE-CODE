import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { InfinityBrandLogo } from "./ui/InfinityBrandLogo";
import { MarkdownRenderer } from "./MarkdownRenderer";

interface LiveThinkingCardProps {
  running: boolean;
  modelLabel: string;
  agentLabel?: string;
  activeStepLabel: string;
  reasoningText?: string;
  timestampMs?: number;
  completedDurationSec?: number;
  onOpenCodeAsArtifact?: (code: string, lang: string) => void;
}

function formatDuration(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = (clamped % 60).toFixed(1).padStart(4, "0");
  return `${m}m${s}s`;
}

export const LiveThinkingCard: React.FC<LiveThinkingCardProps> = ({
  running,
  modelLabel,
  agentLabel,
  activeStepLabel,
  reasoningText,
  timestampMs,
  completedDurationSec,
  onOpenCodeAsArtifact,
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [justCompleted, setJustCompleted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const wasRunningRef = useRef(running);

  useEffect(() => {
    if (running) {
      wasRunningRef.current = true;
      const origin = timestampMs || Date.now();
      setElapsed(Math.max(0, (Date.now() - origin) / 1000));
      const id = setInterval(() => {
        setElapsed(Math.max(0, (Date.now() - origin) / 1000));
      }, 100);
      return () => clearInterval(id);
    }

    if (wasRunningRef.current && completedDurationSec !== undefined) {
      wasRunningRef.current = false;
      setJustCompleted(true);
      const timer = setTimeout(() => setJustCompleted(false), 750);
      return () => clearTimeout(timer);
    }
  }, [running, timestampMs, completedDurationSec]);

  const hasReasoning = Boolean(reasoningText && reasoningText.trim().length > 0);
  const timeStr = new Date(timestampMs || Date.now()).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

  const headline = running
    ? activeStepLabel || "Thinking & planning..."
    : hasReasoning
      ? `Thought for ${Math.max(1, Math.round(completedDurationSec ?? elapsed))}s`
      : completedDurationSec !== undefined
        ? `Responded in ${Math.max(1, Math.round(completedDurationSec))}s`
        : "Responded";

  return (
    <div
      className="relative my-1.5"
      style={{
        ["--fc-work-radius" as string]: "16px",
        ["--fc-work-inner-bg" as string]: "var(--fc-bg-surface)",
      }}
    >
      {running && <span className="fc-work-ambient is-working" aria-hidden="true" />}
      {running && <span className="fc-work-ring is-working" aria-hidden="true" />}
      <div
        className={`relative z-[2] rounded-[16px] border overflow-hidden ${
          running ? "bg-transparent border-transparent" : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)]"
        }`}
        style={{ touchAction: "pan-y" }}
        aria-live={running ? "polite" : "off"}
      >
        {running && <span className="fc-work-wash is-working" aria-hidden="true" />}
        <button
          type="button"
          disabled={!hasReasoning}
          aria-expanded={hasReasoning ? expanded : undefined}
          onClick={() => hasReasoning && setExpanded((v) => !v)}
          style={{ touchAction: "pan-y" }}
          className={`relative z-[1] w-full px-3.5 py-2.5 text-left transition-colors ${
            hasReasoning ? "hover:bg-[var(--fc-bg-hover)] cursor-pointer" : "cursor-default"
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--fc-text-muted)] mb-1">
            <span className="truncate fc-mono">
              {modelLabel}
              {agentLabel ? ` · ${agentLabel}` : ""}
              {` • ${timeStr}`}
            </span>
            {hasReasoning && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--fc-text-secondary)] shrink-0">
                <span>{expanded ? "Hide" : "Reasoning"}</span>
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <InfinityBrandLogo
              width={34}
              state={running ? "thinking" : justCompleted ? "complete" : "idle"}
            />
            <div className="min-w-0 flex-1">
              <div
                className={`text-[13.5px] font-medium text-[var(--fc-text-primary)] truncate ${
                  running ? "fc-work-shimmer" : ""
                }`}
              >
                {headline}
              </div>
              {running && (
                <div className="text-[11.5px] fc-mono text-[var(--fc-text-muted)] tabular-nums">
                  {formatDuration(elapsed)}
                </div>
              )}
            </div>
          </div>
        </button>

        {hasReasoning && expanded && (
          <div className="relative z-[1] border-t border-[var(--fc-border-subtle)] bg-[var(--fc-bg-tool)]/60 px-3.5 py-2.5 text-[13px] text-[var(--fc-text-secondary)] max-h-[42dvh] overflow-y-auto fc-scroll fc-selectable">
            <MarkdownRenderer
              text={reasoningText!}
              onOpenCodeAsArtifact={onOpenCodeAsArtifact}
            />
          </div>
        )}
      </div>
    </div>
  );
};
