import React from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex w-full p-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] gap-1 overflow-x-auto"
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className={`fc-focus-ring flex-1 min-h-[40px] px-2 sm:px-3 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] sm:text-[13px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              selected
                ? "bg-[var(--fc-bg-surface)] text-[var(--fc-text-primary)] shadow-sm border border-[var(--fc-border)]"
                : "text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
