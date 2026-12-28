import React, { useEffect, useState } from "react";
import { Check, HelpCircle } from "lucide-react";
import type { FormFieldInfo, PendingFormInfo } from "../types/opencode";
import { Modal } from "./ui/Modal";
import { CustomSwitch } from "./ui/CustomSwitch";

interface FormPromptDialogProps {
  form: PendingFormInfo | null;
  submitting: boolean;
  onSubmit: (form: PendingFormInfo, answer: Record<string, unknown>) => void;
  onCancel: (form: PendingFormInfo) => void;
}

export function fieldVisible(field: FormFieldInfo, answers: Record<string, unknown>): boolean {
  if (field.hidden) return false;
  if (!field.when || field.when.length === 0) return true;
  return field.when.every((cond) => {
    const current = answers[cond.key];
    if (current === undefined) return false;
    const matched = Array.isArray(current)
      ? current.includes(cond.value)
      : current === cond.value;
    return cond.op === "eq" ? matched : !matched;
  });
}

export function buildInitialAnswers(form: PendingFormInfo | null): Record<string, unknown> {
  if (!form) return {};
  const init: Record<string, unknown> = {};
  for (const field of form.fields) {
    if (field.default !== undefined) {
      init[field.key] = field.default;
    } else if (field.type === "multiselect") {
      init[field.key] = [];
    } else if (field.type === "boolean") {
      init[field.key] = false;
    } else if (field.type === "string" && field.options && field.options.length > 0 && field.required) {
      init[field.key] = field.options[0].value;
    } else {
      init[field.key] = "";
    }
  }
  return init;
}

export const FormPromptDialog: React.FC<FormPromptDialogProps> = ({
  form,
  submitting,
  onSubmit,
  onCancel,
}) => {
  const [answers, setAnswers] = useState<Record<string, unknown>>({});

  useEffect(() => {
    setAnswers(buildInitialAnswers(form));
  }, [form?.id]);

  if (!form) return null;

  const visibleFields = form.fields.filter((f) => fieldVisible(f, answers));

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {};
    for (const f of visibleFields) {
      const val = answers[f.key];
      if (f.type === "number" || f.type === "integer") {
        const num = Number(val);
        if (!Number.isNaN(num) && String(val).trim() !== "") {
          payload[f.key] = f.type === "integer" ? Math.trunc(num) : num;
        }
      } else {
        payload[f.key] = val;
      }
    }
    onSubmit(form, payload);
  };

  return (
    <Modal
      open={Boolean(form)}
      onClose={() => onCancel(form)}
      dismissible={false}
      title={form.title || "Input required"}
      subtitle="Agent paused waiting for your response"
    >
      <form noValidate onSubmit={submitForm} className="space-y-4">
        <div className="flex items-start gap-2.5 text-[12px] text-[var(--fc-text-secondary)]">
          <HelpCircle className="w-4 h-4 text-[var(--fc-accent)] shrink-0 mt-0.5" />
          <span>Choose an option or supply the requested details to let the tool continue.</span>
        </div>

        <div className="space-y-4">
          {visibleFields.map((field) => {
            const val = answers[field.key];
            const setVal = (next: unknown) =>
              setAnswers((prev) => ({ ...prev, [field.key]: next }));

            if (field.type === "boolean") {
              return (
                <CustomSwitch
                  key={field.key}
                  label={field.title || field.key}
                  description={field.description}
                  checked={Boolean(val)}
                  onChange={(checked) => setVal(checked)}
                />
              );
            }

            if (field.type === "multiselect" && field.options) {
              const selectedArr = Array.isArray(val) ? (val as string[]) : [];
              return (
                <div key={field.key} className="space-y-2">
                  {(field.title || field.description) && (
                    <div>
                      {field.title && (
                        <div className="text-[13px] font-medium text-[var(--fc-text-primary)]">
                          {field.title}
                        </div>
                      )}
                      {field.description && (
                        <div className="text-[12px] text-[var(--fc-text-secondary)]">
                          {field.description}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {field.options.map((opt) => {
                      const active = selectedArr.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="checkbox"
                          aria-checked={active}
                          onClick={() => {
                            const next = active
                              ? selectedArr.filter((v) => v !== opt.value)
                              : [...selectedArr, opt.value];
                            setVal(next);
                          }}
                          className={`fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[var(--fc-radius-md)] border text-left transition-colors ${
                            active
                              ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/45 text-[var(--fc-text-primary)]"
                              : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium">{opt.label}</div>
                            {opt.description && (
                              <div className="text-[12px] text-[var(--fc-text-secondary)]">
                                {opt.description}
                              </div>
                            )}
                          </div>
                          <span
                            className={`w-5 h-5 rounded-[6px] border flex items-center justify-center shrink-0 ${
                              active
                                ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                                : "border-[var(--fc-border)]"
                            }`}
                          >
                            {active && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            if (field.type === "string" && field.options && field.options.length > 0) {
              const selectedStr = typeof val === "string" ? val : "";
              const matchesOption = field.options.some((o) => o.value === selectedStr);
              return (
                <div key={field.key} className="space-y-2">
                  {(field.title || field.description) && (
                    <div>
                      {field.title && (
                        <div className="text-[13px] font-medium text-[var(--fc-text-primary)]">
                          {field.title}
                        </div>
                      )}
                      {field.description && (
                        <div className="text-[12px] text-[var(--fc-text-secondary)]">
                          {field.description}
                        </div>
                      )}
                    </div>
                  )}
                  <div role="radiogroup" aria-label={field.title || field.key} className="space-y-1.5">
                    {field.options.map((opt) => {
                      const active = selectedStr === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setVal(opt.value)}
                          className={`fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[var(--fc-radius-md)] border text-left transition-colors ${
                            active
                              ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/45 text-[var(--fc-text-primary)]"
                              : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium">{opt.label}</div>
                            {opt.description && (
                              <div className="text-[12px] text-[var(--fc-text-secondary)]">
                                {opt.description}
                              </div>
                            )}
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              active ? "border-[var(--fc-accent)]" : "border-[var(--fc-border)]"
                            }`}
                          >
                            {active && <span className="w-2 h-2 rounded-full bg-[var(--fc-accent)]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {field.custom && (
                    <input
                      type="text"
                      value={matchesOption ? "" : selectedStr}
                      onChange={(e) => setVal(e.target.value)}
                      placeholder={field.placeholder || "Or type a custom answer..."}
                      className="fc-focus-ring w-full min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                    />
                  )}
                </div>
              );
            }

            return (
              <div key={field.key} className="space-y-1.5">
                <label className="block text-[13px] font-medium text-[var(--fc-text-primary)]">
                  {field.title || field.key}
                </label>
                {field.description && (
                  <p className="text-[12px] text-[var(--fc-text-secondary)]">{field.description}</p>
                )}
                <input
                  type="text"
                  inputMode={field.type === "number" || field.type === "integer" ? "decimal" : "text"}
                  value={typeof val === "string" || typeof val === "number" ? String(val) : ""}
                  onChange={(e) => setVal(e.target.value)}
                  placeholder={field.placeholder || "Type your answer..."}
                  className="fc-focus-ring w-full min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                />
              </div>
            );
          })}
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => onCancel(form)}
            className="fc-tap-target fc-focus-ring px-4 py-2.5 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)] text-[14px] font-medium hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="fc-tap-target fc-focus-ring px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[14px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-50"
          >
            {submitting ? "Submitting..." : "Continue"}
          </button>
        </div>
      </form>
    </Modal>
  );
};
