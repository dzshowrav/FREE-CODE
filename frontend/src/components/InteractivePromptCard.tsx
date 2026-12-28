import React, { useMemo, useState } from "react";
import { Check, CheckCircle2, Clock, HelpCircle, SkipForward } from "lucide-react";

export interface PromptOptionItem {
  label: string;
  value: string;
  description?: string;
}

export interface PromptQuestionItem {
  id: string;
  prompt: string;
  options: PromptOptionItem[];
  multiSelect?: boolean;
  allowOther?: boolean;
}

export interface InteractivePromptItem {
  id: string;
  sessionID: string;
  questions: PromptQuestionItem[];
  answers: Record<string, string | string[]>;
  status: "pending" | "answered" | "dismissed" | "pending_async";
  createdAt: number;
  resolvedAt: number | null;
}

interface InteractivePromptCardProps {
  prompt: InteractivePromptItem;
  submitting?: boolean;
  onAnswer: (id: string, answers: Record<string, string | string[]>) => void;
  onDismiss: (id: string) => void;
}

function formatSelectionLabel(q: PromptQuestionItem, raw: string | string[] | undefined): string {
  if (!raw || (Array.isArray(raw) && raw.length === 0)) return "No response";
  if (Array.isArray(raw)) {
    return raw.map((v) => q.options.find((o) => o.value === v)?.label || v).join(", ");
  }
  return q.options.find((o) => o.value === raw)?.label || raw;
}

export const InteractivePromptCard: React.FC<InteractivePromptCardProps> = ({
  prompt,
  submitting = false,
  onAnswer,
  onDismiss,
}) => {
  const [singleMap, setSingleMap] = useState<Record<string, string>>({});
  const [multiMap, setMultiMap] = useState<Record<string, string[]>>({});
  const [otherMap, setOtherMap] = useState<Record<string, string>>({});

  const isResolved = prompt.status === "answered" || prompt.status === "dismissed";

  const builtAnswers = useMemo(() => {
    const out: Record<string, string | string[]> = {};
    for (const q of prompt.questions) {
      const otherText = (otherMap[q.id] || "").trim();
      if (q.multiSelect) {
        const picked = [...(multiMap[q.id] || [])];
        if (q.allowOther && otherText) picked.push(otherText);
        if (picked.length > 0) out[q.id] = picked;
      } else {
        if (q.allowOther && otherText) {
          out[q.id] = otherText;
        } else if (singleMap[q.id]) {
          out[q.id] = singleMap[q.id];
        }
      }
    }
    return out;
  }, [prompt.questions, singleMap, multiMap, otherMap]);

  const canSubmit = prompt.questions.every((q) => {
    const v = builtAnswers[q.id];
    return Array.isArray(v) ? v.length > 0 : Boolean(v);
  });

  if (isResolved) {
    return (
      <div className="my-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2 shadow-[var(--fc-shadow-sm)]">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fc-text-secondary)]">
            {prompt.status === "answered" ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fc-success)]" />
            ) : (
              <SkipForward className="w-3.5 h-3.5 text-[var(--fc-text-muted)]" />
            )}
            <span>
              {prompt.status === "answered" ? "Answered" : "Skipped"}
            </span>
          </div>
          <span className="text-[10.5px] fc-mono text-[var(--fc-text-muted)]">
            {prompt.id}
          </span>
        </div>
        {prompt.status === "answered" && (
          <div className="space-y-1">
            {prompt.questions.map((q) => (
              <div key={q.id} className="text-[12px] leading-snug">
                <span className="text-[var(--fc-text-secondary)]">{q.prompt}: </span>
                <span className="font-semibold text-[var(--fc-text-primary)]">
                  {formatSelectionLabel(q, prompt.answers[q.id])}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Interactive question card"
      className="my-2 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-accent)]/40 p-3.5 space-y-3.5 shadow-[var(--fc-shadow-sm)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fc-accent)]">
          <HelpCircle className="w-3.5 h-3.5" />
          <span>Input needed</span>
        </div>
        {prompt.status === "pending_async" && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-caution-soft)] text-[10.5px] font-medium text-[var(--fc-caution)]">
            <Clock className="w-3 h-3" />
            Async · submits as reply
          </span>
        )}
      </div>

      {prompt.questions.map((q) => {
        const currentMulti = multiMap[q.id] || [];
        const currentSingle = singleMap[q.id] || "";
        const otherVal = otherMap[q.id] || "";

        return (
          <div key={q.id} className="space-y-2">
            <div className="text-[13.5px] font-semibold text-[var(--fc-text-primary)]">
              {q.prompt}
              {q.multiSelect && (
                <span className="ml-1.5 text-[11px] font-normal text-[var(--fc-text-muted)]">
                  (select one or more)
                </span>
              )}
            </div>

            <div
              role={q.multiSelect ? "group" : "radiogroup"}
              aria-label={q.prompt}
              className="space-y-1.5"
            >
              {q.options.map((opt) => {
                const selected = q.multiSelect
                  ? currentMulti.includes(opt.value)
                  : !otherVal.trim() && currentSingle === opt.value;

                return (
                  <button
                    key={opt.value}
                    type="button"
                    role={q.multiSelect ? "checkbox" : "radio"}
                    aria-checked={selected}
                    disabled={submitting}
                    onClick={() => {
                      if (q.multiSelect) {
                        setMultiMap((prev) => {
                          const list = prev[q.id] || [];
                          const next = list.includes(opt.value)
                            ? list.filter((v) => v !== opt.value)
                            : [...list, opt.value];
                          return { ...prev, [q.id]: next };
                        });
                      } else {
                        setOtherMap((prev) => ({ ...prev, [q.id]: "" }));
                        setSingleMap((prev) => ({ ...prev, [q.id]: opt.value }));
                      }
                    }}
                    className={`fc-focus-ring w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[var(--fc-radius-md)] border text-left transition-colors ${
                      selected
                        ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-text-primary)]"
                        : "bg-[var(--fc-bg-tool)] border-[var(--fc-border)] text-[var(--fc-text-primary)] hover:border-[var(--fc-accent)]/50"
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 shrink-0 flex items-center justify-center border transition-colors ${
                        q.multiSelect ? "rounded-[4px]" : "rounded-full"
                      } ${
                        selected
                          ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                          : "border-[var(--fc-border-strong)] bg-[var(--fc-bg-canvas)]"
                      }`}
                    >
                      {selected && (
                        q.multiSelect ? (
                          <Check className="w-3 h-3" strokeWidth={3} />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--fc-text-on-accent)]" />
                        )
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium leading-tight">
                        {opt.label}
                      </span>
                      {opt.description && (
                        <span className="block text-[11.5px] text-[var(--fc-text-secondary)] mt-0.5">
                          {opt.description}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            {q.allowOther && (
              <input
                type="text"
                disabled={submitting}
                value={otherVal}
                onChange={(e) => {
                  const val = e.target.value;
                  setOtherMap((prev) => ({ ...prev, [q.id]: val }));
                  if (!q.multiSelect && val.trim()) {
                    setSingleMap((prev) => ({ ...prev, [q.id]: "" }));
                  }
                }}
                placeholder="Other (type your answer)..."
                aria-label={`Other answer for ${q.prompt}`}
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
              />
            )}
          </div>
        );
      })}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={submitting}
          onClick={() => onDismiss(prompt.id)}
          className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[12px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
        >
          Skip
        </button>
        <button
          type="button"
          disabled={submitting || !canSubmit}
          onClick={() => onAnswer(prompt.id, builtAnswers)}
          className="fc-focus-ring px-3.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold disabled:opacity-45"
        >
          {submitting ? "Sending..." : "Submit"}
        </button>
      </div>
    </div>
  );
};
