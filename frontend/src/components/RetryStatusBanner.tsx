import React, { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, Square, Repeat } from "lucide-react";

export interface RetryStateInfo {
  sessionId: string;
  attempt: number;
  at: number;
  errorType?: string;
  errorMessage?: string;
}

interface RetryStatusBannerProps {
  retry: RetryStateInfo;
  onStop: () => void;
  onSwitchModel: () => void;
}

function classifyRetryLimit(errorType?: string, errorMessage?: string): string {
  const hay = `${errorType || ""} ${errorMessage || ""}`.toLowerCase();
  if (/timeout|timed out|etimedout/.test(hay)) return "Timeout retry (max 3)";
  if (/enotfound|eai_again|enetunreach|ehostunreach|enetdown/.test(hay)) {
    return "Network unreachable (auto-reconnect)";
  }
  return "Max 10 retries";
}

export const RetryStatusBanner: React.FC<RetryStatusBannerProps> = ({
  retry,
  onStop,
  onSwitchModel,
}) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [retry.attempt, retry.at]);

  const remainSec = Math.max(0, Math.ceil((retry.at - now) / 1000));
  const policyLabel = classifyRetryLimit(retry.errorType, retry.errorMessage);
  const reason =
    retry.errorMessage ||
    retry.errorType ||
    "Upstream provider interrupted or rate-limited this request.";

  return (
    <div
      role="status"
      aria-live="polite"
      className="my-2 rounded-[var(--fc-radius-lg)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/45 p-3.5 space-y-2.5 fc-animate-enter"
    >
      <div className="flex items-start gap-2.5">
        <div className="w-7 h-7 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-caution)]/35 flex items-center justify-center shrink-0">
          <RefreshCw className="w-3.5 h-3.5 text-[var(--fc-caution)] animate-spin" />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[var(--fc-text-primary)]">
            <span>Retrying request · Attempt {retry.attempt}</span>
            <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[10.5px] font-medium text-[var(--fc-text-secondary)]">
              {policyLabel}
            </span>
          </div>
          <div className="flex items-start gap-1.5 text-[12px] text-[var(--fc-text-secondary)]">
            <AlertTriangle className="w-3.5 h-3.5 text-[var(--fc-caution)] shrink-0 mt-0.5" />
            <span className="fc-selectable break-words">{reason}</span>
          </div>
          <div className="text-[11.5px] fc-mono text-[var(--fc-text-muted)]">
            {remainSec > 0 ? `Next attempt in ${remainSec}s` : "Starting next attempt..."}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pl-9">
        <button
          type="button"
          onClick={onStop}
          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-strong)] text-[12px] font-semibold text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
        >
          <Square className="w-3 h-3 fill-current" />
          Stop retrying
        </button>
        <button
          type="button"
          onClick={onSwitchModel}
          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-inverse)] text-[12px] font-semibold hover:bg-[var(--fc-accent-hover)]"
        >
          <Repeat className="w-3 h-3" />
          Switch model
        </button>
      </div>
    </div>
  );
};
