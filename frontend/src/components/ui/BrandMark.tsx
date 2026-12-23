import React from "react";

export const BrandMark: React.FC<{ size?: number; showWordmark?: boolean }> = ({
  size = 28,
  showWordmark = true,
}) => (
  <div className="inline-flex items-center gap-2.5 select-none">
    <svg
      width={size}
      height={size}
      viewBox="0 0 108 108"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="108" height="108" rx="24" fill="#16202A" />
      <path
        d="M41 34L27 54L41 74"
        stroke="#14B88A"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M67 34L81 54L67 74"
        stroke="#14B88A"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M54 41L63 54L54 67L45 54Z" fill="#E9EEF5" />
    </svg>
    {showWordmark && (
      <span className="font-semibold tracking-tight text-[15px] text-[var(--fc-text-primary)]">
        FREE<span className="text-[var(--fc-accent)]">-CODE</span>
      </span>
    )}
  </div>
);
