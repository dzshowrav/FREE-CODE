import React from "react";
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import type { BootstrapState } from "../types/opencode";
import { InfinityBrandLogo } from "./ui/InfinityBrandLogo";

declare const __APP_VERSION__: string | undefined;

const ORDERED_STEPS: Array<{ id: BootstrapState["step"]; title: string }> = [
  { id: "extract_prefix", title: "Install FREE-CODE execution core ($PREFIX)" },
  { id: "provision_runtime", title: "Provision Node.js & proot runtime" },
  { id: "install_opencode", title: "Deploy FREE-CODE agent engine" },
  { id: "ready", title: "Start local engine & health check" },
];

function stepIndex(step: BootstrapState["step"]): number {
  const idx = ORDERED_STEPS.findIndex((s) => s.id === step);
  return idx === -1 ? 0 : idx;
}

export const BootstrapSplash: React.FC<{
  state: BootstrapState;
  connected?: boolean;
  onRetry: () => void;
}> = ({ state, connected = false, onRetry }) => {
  const currentIdx = stepIndex(state.step);
  const logoState = state.ready || connected ? "complete" : state.step === "error" ? "idle" : "thinking";
  const appVersion = typeof __APP_VERSION__ === "string" && __APP_VERSION__ ? __APP_VERSION__ : "1.0.11";

  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center p-5 bg-[var(--fc-bg-canvas)]">
      <div className="w-full max-w-md rounded-[24px] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-6 shadow-[var(--fc-shadow-lg)] space-y-6">
        <div className="flex flex-col items-center text-center space-y-3 pt-2">
          <InfinityBrandLogo width={200} state={logoState} showAura={true} />
          <div className="flex items-center gap-2">
            <span className="font-semibold tracking-tight text-[18px] text-[var(--fc-text-primary)]">
              FREE<span className="text-[var(--fc-accent)]">-CODE</span>
            </span>
            <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] fc-mono text-[var(--fc-text-muted)]">
              v{appVersion}
            </span>
            <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] fc-mono text-[var(--fc-text-secondary)]">
              {state.progress}%
            </span>
          </div>
        </div>

        <div className="space-y-1.5 text-center">
          <h1 className="text-[17px] font-semibold text-[var(--fc-text-primary)]">
            {state.step === "error"
              ? "Environment setup failed"
              : state.ready
                ? "Environment ready"
                : "Preparing local runtime"}
          </h1>
          <p className="text-[13px] text-[var(--fc-text-secondary)]">{state.message}</p>
        </div>

        <div
          role="progressbar"
          aria-valuenow={state.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full rounded-full bg-[var(--fc-bg-elevated)] overflow-hidden"
        >
          <div
            className={`h-full transition-all duration-300 ${
              state.step === "error" ? "bg-[var(--fc-danger)]" : "bg-[var(--fc-accent)]"
            }`}
            style={{ width: `${Math.max(4, state.progress)}%` }}
          />
        </div>

        <div className="space-y-2">
          {ORDERED_STEPS.map((s, idx) => {
            const done = state.ready || (state.step !== "error" && idx < currentIdx);
            const active = state.step !== "error" && !state.ready && idx === currentIdx;
            return (
              <div
                key={s.id}
                className="flex items-center gap-3 px-3 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)]"
              >
                {done ? (
                  <CheckCircle2 className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                ) : active ? (
                  <Loader2 className="w-4 h-4 text-[var(--fc-accent)] animate-spin shrink-0" />
                ) : (
                  <span className="w-4 h-4 rounded-full border border-[var(--fc-border)] shrink-0" />
                )}
                <span
                  className={`text-[13px] ${
                    done || active
                      ? "text-[var(--fc-text-primary)] font-medium"
                      : "text-[var(--fc-text-muted)]"
                  }`}
                >
                  {s.title}
                </span>
              </div>
            );
          })}
        </div>

        {state.error && (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/40 text-[13px] text-[var(--fc-danger)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="fc-selectable break-words">{state.error}</span>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] font-semibold text-[14px]"
            >
              <RotateCcw className="w-4 h-4" />
              Retry bootstrap
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
