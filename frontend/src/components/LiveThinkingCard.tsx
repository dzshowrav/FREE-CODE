import React, { useEffect, useState } from "react";
import { InfinityBrandLogo } from "./ui/InfinityBrandLogo";

interface LiveThinkingCardProps {
  running: boolean;
  modelLabel: string;
  agentLabel?: string;
  activeStepLabel: string;
  startedAt?: number;
  completedDurationSec?: number;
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
  startedAt,
  completedDurationSec,
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [justCompleted, setJustCompleted] = useState(false);

  useEffect(() => {
    if (!running) {
      if (completedDurationSec !== undefined) {
        setJustCompleted(true);
        const timer = setTimeout(() => setJustCompleted(false), 750);
        return () => clearTimeout(timer);
      }
      return;
    }

    const origin = startedAt || Date.now();
    setElapsed((Date.now() - origin) / 1000);
    const id = setInterval(() => {
      setElapsed((Date.now() - origin) / 1000);
    }, 100);
    return () => clearInterval(id);
  }, [running, startedAt, completedDurationSec]);

  if (!running && completedDurationSec === undefined) return null;

  const nowStr = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  return (
    <div
      className="rounded-[18px] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] px-4 py-3 space-y-1.5"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--fc-text-muted)]">
        <span className="truncate">
          {modelLabel}
          {agentLabel ? ` · ${agentLabel}` : ""}
          {` • ${nowStr}`}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <InfinityBrandLogo
          width={36}
          state={running ? "thinking" : justCompleted ? "complete" : "idle"}
        />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium text-[var(--fc-text-primary)] truncate">
            {running
              ? activeStepLabel || "Thinking & planning next action..."
              : `Thought for ${Math.max(1, Math.round(completedDurationSec ?? elapsed))}s`}
          </div>
          {running && (
            <div className="text-[12px] fc-mono text-[var(--fc-text-muted)] tabular-nums">
              {formatDuration(elapsed)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
