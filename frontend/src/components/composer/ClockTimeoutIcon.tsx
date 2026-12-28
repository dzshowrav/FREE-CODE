import React from "react";

interface ClockTimeoutIconProps {
  /** Fraction elapsed from 0 (fresh) to 1 (expired) */
  progress: number;
  /** Optional CSS color (defaults to DZ Ember accent) */
  color?: string;
}

/**
 * Animated SVG clock countdown icon for active toast notifications inside the composer tray,
 * faithfully matching `ai_studio_code (9).html` styled with DZ Ember tokens.
 */
export const ClockTimeoutIcon: React.FC<ClockTimeoutIconProps> = ({
  progress,
  color = "var(--fc-accent)",
}) => {
  const clamped = Math.max(0, Math.min(1, progress));
  return (
    <svg
      viewBox="0 0 16 16"
      className="w-[11px] h-[11px] block overflow-visible shrink-0"
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        fill="none"
        stroke={color}
        strokeOpacity="0.22"
        strokeWidth="1.6"
      />
      <circle
        cx="8"
        cy="8"
        r="6"
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray="100"
        strokeDashoffset={(clamped * 100).toFixed(2)}
        style={{ transform: "rotate(-90deg)", transformOrigin: "8px 8px" }}
      />
      <line
        x1="8"
        y1="8"
        x2="8"
        y2="4.1"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        style={{ transform: `rotate(${(clamped * 360).toFixed(1)}deg)`, transformOrigin: "8px 8px" }}
      />
      <circle cx="8" cy="8" r="1" fill={color} />
    </svg>
  );
};
