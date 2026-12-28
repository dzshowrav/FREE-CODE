import React, { useState } from "react";
import { ShieldAlert, FileWarning } from "lucide-react";
import { TerminalGlyph } from "./ui/TerminalLogo";
import type { PermissionReplyDecision, PermissionRequest } from "../types/opencode";
import { Modal } from "./ui/Modal";

interface PermissionDialogProps {
  request: PermissionRequest | null;
  submitting: boolean;
  onReply: (request: PermissionRequest, decision: PermissionReplyDecision, message?: string) => void;
}

export const PermissionDialog: React.FC<PermissionDialogProps> = ({
  request,
  submitting,
  onReply,
}) => {
  const [denyReason, setDenyReason] = useState("");

  if (!request) return null;

  const isShell = request.action === "shell";
  const ActionIcon = isShell ? TerminalGlyph : FileWarning;

  return (
    <Modal
      open={true}
      onClose={() => {
        if (!submitting) onReply(request, "reject", denyReason.trim() || undefined);
      }}
      dismissible={false}
      title="Execution approval required"
      subtitle="Review the requested operation before FREE-CODE allows the agent to proceed."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 p-3.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/35">
          <ShieldAlert className="w-5 h-5 text-[var(--fc-caution)] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--fc-text-primary)]">
              <ActionIcon className="w-4 h-4 text-[var(--fc-caution)]" />
              <span className="uppercase tracking-wide">{request.action}</span>
            </div>
            {request.message && (
              <p className="text-[13px] text-[var(--fc-text-secondary)] mt-1">{request.message}</p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[12px] font-medium text-[var(--fc-text-secondary)]">Target resources</div>
          <div className="fc-selectable fc-mono p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)] overflow-x-auto space-y-1">
            {request.resources.map((res, idx) => (
              <div key={idx} className="whitespace-pre-wrap break-all">
                {res}
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="fc-perm-note" className="block text-[12px] font-medium text-[var(--fc-text-secondary)]">
            Optional guidance if denying
          </label>
          <input
            id="fc-perm-note"
            type="text"
            value={denyReason}
            onChange={(e) => setDenyReason(e.target.value)}
            placeholder="e.g., Inspect files first instead of deleting"
            className="fc-focus-ring w-full min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => onReply(request, "reject", denyReason.trim() || "Denied by user")}
            className="fc-tap-target fc-focus-ring flex-1 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/40 text-[var(--fc-danger)] font-medium text-[14px] hover:opacity-90 disabled:opacity-50"
          >
            Deny
          </button>
          {request.save && request.save.length > 0 && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => onReply(request, "always")}
              className="fc-tap-target fc-focus-ring flex-1 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] font-medium text-[14px] hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
            >
              Always allow
            </button>
          )}
          <button
            type="button"
            disabled={submitting}
            onClick={() => onReply(request, "once")}
            className="fc-tap-target fc-focus-ring flex-1 px-4 py-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] font-semibold text-[14px] hover:bg-[var(--fc-accent-hover)] disabled:opacity-50"
          >
            {submitting ? "Sending..." : "Approve once"}
          </button>
        </div>
      </div>
    </Modal>
  );
};
