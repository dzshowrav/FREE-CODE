import React, { useEffect, useState } from "react";
import {
  Check,
  HelpCircle,
  Maximize2,
  MessageSquarePlus,
  ShieldAlert,
  FileWarning,
  X,
} from "lucide-react";
import { TerminalGlyph } from "../ui/TerminalLogo";
import type {
  PendingFormInfo,
  PermissionReplyDecision,
  PermissionRequest,
} from "../../types/opencode";
import { CustomSwitch } from "../ui/CustomSwitch";
import { buildInitialAnswers, fieldVisible } from "../FormPromptDialog";
import { InteractivePromptCard, type InteractivePromptItem } from "../InteractivePromptCard";
import { triggerHaptic } from "../../utils/haptics";

interface ComposerActionDockProps {
  pendingPermissions?: PermissionRequest[];
  replyingPermission?: boolean;
  onReplyPermission?: (
    request: PermissionRequest,
    decision: PermissionReplyDecision,
    message?: string,
  ) => void;
  onExpandPermission?: (request: PermissionRequest) => void;
  onDismissPermission?: (request: PermissionRequest) => void;
  pendingForms?: PendingFormInfo[];
  submittingForm?: boolean;
  onSubmitForm?: (form: PendingFormInfo, answer: Record<string, unknown>) => void;
  onCancelForm?: (form: PendingFormInfo) => void;
  onExpandForm?: (form: PendingFormInfo) => void;
  onDismissForm?: (form: PendingFormInfo) => void;
  activePrompt?: InteractivePromptItem | null;
  pendingPromptCount?: number;
  submittingPrompt?: boolean;
  onAnswerPrompt?: (id: string, answers: Record<string, string | string[]>) => void;
  onDismissPrompt?: (id: string) => void;
}

/**
 * Non-blocking docked sheet perched directly above `QueueTray` and the composer.
 * Replaces full-screen dimmed modals for mid-chat approvals, forms, and questions
 * so the user can keep reading and scrolling the conversation underneath.
 */
export const ComposerActionDock: React.FC<ComposerActionDockProps> = ({
  pendingPermissions = [],
  replyingPermission = false,
  onReplyPermission,
  onExpandPermission,
  onDismissPermission,
  pendingForms = [],
  submittingForm = false,
  onSubmitForm,
  onCancelForm,
  onExpandForm,
  onDismissForm,
  activePrompt = null,
  pendingPromptCount = 0,
  submittingPrompt = false,
  onAnswerPrompt,
  onDismissPrompt,
}) => {
  const perm = pendingPermissions[0] ?? null;
  const form = !perm ? (pendingForms[0] ?? null) : null;
  const prompt = !perm && !form ? activePrompt : null;

  const [showNote, setShowNote] = useState(false);
  const [denyReason, setDenyReason] = useState("");
  const [formAnswers, setFormAnswers] = useState<Record<string, unknown>>({});

  useEffect(() => {
    setShowNote(false);
    setDenyReason("");
    if (perm?.id) triggerHaptic("tap");
  }, [perm?.id]);

  useEffect(() => {
    setFormAnswers(buildInitialAnswers(form));
  }, [form?.id]);

  if (!perm && !form && !prompt) return null;

  if (perm) {
    const isShell = perm.action === "shell";
    const ActionIcon = isShell ? TerminalGlyph : FileWarning;
    const canAlways = Boolean(perm.save && perm.save.length > 0);
    return (
      <div
        role="region"
        aria-label="Execution approval"
        className="mb-1.5 rounded-[var(--fc-radius-lg)] border border-[var(--fc-caution)]/50 bg-[var(--fc-bg-surface)] shadow-[var(--fc-shadow-md)] overflow-hidden fc-animate-enter"
      >
        <div className="max-h-[40dvh] overflow-y-auto fc-scroll p-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-[var(--fc-caution)] shrink-0" />
            <ActionIcon className="w-3.5 h-3.5 text-[var(--fc-caution)] shrink-0" />
            <span className="text-[11.5px] font-bold uppercase tracking-wide text-[var(--fc-text-primary)] truncate">
              {perm.action} · Approve?
            </span>
            {pendingPermissions.length > 1 && (
              <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10px] fc-mono text-[var(--fc-text-secondary)] shrink-0">
                1/{pendingPermissions.length}
              </span>
            )}
            <div className="flex-1" />
            {onExpandPermission && (
              <button
                type="button"
                aria-label="Expand approval dialog"
                title="Expand"
                onClick={() => onExpandPermission(perm)}
                className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onDismissPermission && (
              <button
                type="button"
                aria-label="Dismiss approval card"
                title="Dismiss"
                onClick={() => {
                  triggerHaptic("tap");
                  onDismissPermission(perm);
                }}
                className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {perm.message && (
            <div className="text-[11.5px] text-[var(--fc-text-secondary)] leading-snug">
              {perm.message}
            </div>
          )}

          <div className="fc-selectable fc-mono max-h-[72px] overflow-y-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] px-2.5 py-1.5 text-[11.5px] text-[var(--fc-text-primary)] space-y-0.5">
            {perm.resources.map((res, idx) => (
              <div key={idx} className="whitespace-pre-wrap break-all">
                {res}
              </div>
            ))}
          </div>

          {showNote && (
            <input
              type="text"
              aria-label="Optional guidance if denying"
              value={denyReason}
              onChange={(e) => setDenyReason(e.target.value)}
              placeholder="Optional reason / alternative instruction..."
              className="fc-focus-ring w-full h-[34px] px-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
          )}

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={replyingPermission}
              onClick={() => {
                triggerHaptic("reject");
                onReplyPermission?.(perm, "reject", denyReason.trim() || "Denied by user");
              }}
              className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/40 text-[var(--fc-danger)] text-[11.5px] font-semibold hover:opacity-90 disabled:opacity-50"
            >
              Deny
            </button>
            <button
              type="button"
              aria-pressed={showNote}
              onClick={() => setShowNote((v) => !v)}
              className={`fc-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--fc-radius-sm)] border text-[11px] font-medium transition-colors ${
                showNote
                  ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40 text-[var(--fc-accent)]"
                  : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
              }`}
            >
              <MessageSquarePlus className="w-3 h-3" />
              Note
            </button>
            <div className="flex-1" />
            {canAlways && (
              <button
                type="button"
                disabled={replyingPermission}
                onClick={() => {
                  triggerHaptic("confirm");
                  onReplyPermission?.(perm, "always");
                }}
                className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[11.5px] font-medium hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
              >
                Always
              </button>
            )}
            <button
              type="button"
              disabled={replyingPermission}
              onClick={() => {
                triggerHaptic("confirm");
                onReplyPermission?.(perm, "once");
              }}
              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-50"
            >
              {replyingPermission ? "Sending…" : "Allow"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (form) {
    const visibleFields = form.fields.filter((f) => fieldVisible(f, formAnswers));
    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const payload: Record<string, unknown> = {};
      for (const f of visibleFields) {
        const val = formAnswers[f.key];
        if (f.type === "number" || f.type === "integer") {
          const num = Number(val);
          if (!Number.isNaN(num) && String(val).trim() !== "") {
            payload[f.key] = f.type === "integer" ? Math.trunc(num) : num;
          }
        } else {
          payload[f.key] = val;
        }
      }
      triggerHaptic("confirm");
      onSubmitForm?.(form, payload);
    };

    return (
      <div
        role="region"
        aria-label={form.title || "Input required"}
        className="mb-1.5 rounded-[var(--fc-radius-lg)] border border-[var(--fc-accent)]/45 bg-[var(--fc-bg-surface)] shadow-[var(--fc-shadow-md)] overflow-hidden fc-animate-enter"
      >
        <form
          noValidate
          onSubmit={handleSubmit}
          className="max-h-[40dvh] overflow-y-auto fc-scroll p-2.5 space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <HelpCircle className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
            <span className="text-[12px] font-semibold text-[var(--fc-text-primary)] truncate">
              {form.title || "Input required"}
            </span>
            {pendingForms.length > 1 && (
              <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10px] fc-mono text-[var(--fc-text-secondary)] shrink-0">
                1/{pendingForms.length}
              </span>
            )}
            <div className="flex-1" />
            {onExpandForm && (
              <button
                type="button"
                aria-label="Expand input form"
                title="Expand"
                onClick={() => onExpandForm(form)}
                className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onDismissForm && (
              <button
                type="button"
                aria-label="Dismiss input form"
                title="Dismiss"
                onClick={() => {
                  triggerHaptic("tap");
                  onDismissForm(form);
                }}
                className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-2">
            {visibleFields.map((field) => {
              const val = formAnswers[field.key];
              const setVal = (next: unknown) =>
                setFormAnswers((prev) => ({ ...prev, [field.key]: next }));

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
                  <div key={field.key} className="space-y-1">
                    {field.title && (
                      <div className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">
                        {field.title}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {field.options.map((opt) => {
                        const active = selectedArr.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setVal(
                                active
                                  ? selectedArr.filter((v) => v !== opt.value)
                                  : [...selectedArr, opt.value],
                              )
                            }
                            className={`fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-pill)] border text-[11px] font-medium transition-colors ${
                              active
                                ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                                : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-primary)] hover:border-[var(--fc-accent)]/50"
                            }`}
                          >
                            {active && <Check className="w-2.5 h-2.5" />}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              if (field.options && field.options.length > 0) {
                return (
                  <div key={field.key} className="space-y-1">
                    {field.title && (
                      <div className="text-[11.5px] font-medium text-[var(--fc-text-secondary)]">
                        {field.title}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {field.options.map((opt) => {
                        const active = val === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setVal(opt.value)}
                            className={`fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] border text-[11px] font-medium transition-colors ${
                              active
                                ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                                : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)] text-[var(--fc-text-primary)] hover:border-[var(--fc-accent)]/50"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              return (
                <div key={field.key} className="space-y-1">
                  {field.title && (
                    <label className="block text-[11.5px] font-medium text-[var(--fc-text-secondary)]">
                      {field.title}
                    </label>
                  )}
                  <input
                    type={
                      field.type === "number" || field.type === "integer"
                        ? "number"
                        : "text"
                    }
                    value={String(val ?? "")}
                    placeholder={field.description || field.title || field.key}
                    onChange={(e) => setVal(e.target.value)}
                    className="fc-focus-ring w-full h-[34px] px-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={submittingForm}
              onClick={() => {
                triggerHaptic("reject");
                onCancelForm?.(form);
              }}
              className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingForm}
              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-50"
            >
              {submittingForm ? "Submitting…" : "Submit"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Interactive question"
      className="mb-1.5 max-h-[40dvh] overflow-y-auto fc-scroll"
    >
      {pendingPromptCount > 1 && (
        <div className="flex justify-end mb-1">
          <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[10px] fc-mono text-[var(--fc-text-secondary)]">
            1/{pendingPromptCount} questions
          </span>
        </div>
      )}
      <InteractivePromptCard
        prompt={prompt!}
        submitting={submittingPrompt}
        onAnswer={(id, ans) => onAnswerPrompt?.(id, ans)}
        onDismiss={(id) => onDismissPrompt?.(id)}
      />
    </div>
  );
};
