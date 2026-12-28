import React from "react";
import { triggerHaptic } from "../../utils/haptics";

interface CustomSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

export const CustomSwitch: React.FC<CustomSwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        triggerHaptic("tick");
        onChange(!checked);
      }}
      className="fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-4 px-3.5 py-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] hover:bg-[var(--fc-bg-elevated)] transition-colors text-left disabled:opacity-50"
    >
      <div className="min-w-0">
        <div className="text-[15px] font-medium text-[var(--fc-text-primary)]">{label}</div>
        {description && (
          <div className="text-[13px] text-[var(--fc-text-secondary)] mt-0.5">{description}</div>
        )}
      </div>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-200 ${
          checked
            ? "bg-[var(--fc-accent)] border-[var(--fc-accent)]"
            : "bg-[var(--fc-bg-elevated)] border-[var(--fc-border)]"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </span>
    </button>
  );
};
