import React from "react";
import { AlertTriangle, Trash2, Undo2 } from "lucide-react";
import { Modal } from "./Modal";

interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  description: string;
  tone?: "caution" | "danger";
  primaryLabel: string;
  primaryTone?: "danger" | "caution" | "accent";
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  cancelLabel?: string;
  onCancel: () => void;
  busy?: boolean;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  open,
  title,
  description,
  tone = "caution",
  primaryLabel,
  primaryTone = "danger",
  onPrimary,
  secondaryLabel,
  onSecondary,
  cancelLabel = "Cancel",
  onCancel,
  busy = false,
}) => {
  const Icon = tone === "danger" ? Trash2 : primaryLabel.toLowerCase().includes("undo") ? Undo2 : AlertTriangle;

  const primaryClass =
    primaryTone === "danger"
      ? "bg-[var(--fc-danger)] text-white hover:opacity-90"
      : primaryTone === "caution"
        ? "bg-[var(--fc-caution)] text-white hover:opacity-90"
        : "bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] hover:bg-[var(--fc-accent-hover)]";

  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidthClass="max-w-sm">
      <div className="space-y-4">
        <div
          className={`flex items-start gap-3 p-3.5 rounded-[var(--fc-radius-md)] border text-[13.5px] leading-snug ${
            tone === "danger"
              ? "bg-[var(--fc-danger-soft)] border-[var(--fc-danger)]/35 text-[var(--fc-danger)]"
              : "bg-[var(--fc-caution-soft)] border-[var(--fc-caution)]/35 text-[var(--fc-caution)]"
          }`}
        >
          <Icon className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="text-[var(--fc-text-primary)]">{description}</p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onPrimary}
            className={`fc-tap-target fc-focus-ring w-full py-2.5 px-4 rounded-[var(--fc-radius-md)] text-[13.5px] font-semibold transition-opacity disabled:opacity-50 ${primaryClass}`}
          >
            {busy ? "Working..." : primaryLabel}
          </button>

          {secondaryLabel && onSecondary && (
            <button
              type="button"
              disabled={busy}
              onClick={onSecondary}
              className="fc-tap-target fc-focus-ring w-full py-2.5 px-4 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[13px] font-medium text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
            >
              {secondaryLabel}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="fc-tap-target fc-focus-ring w-full py-2 px-4 rounded-[var(--fc-radius-md)] text-[13px] font-medium text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
};
