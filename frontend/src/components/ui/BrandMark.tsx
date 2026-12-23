import React from "react";
import { InfinityBrandLogo } from "./InfinityBrandLogo";

export const BrandMark: React.FC<{
  size?: number;
  showWordmark?: boolean;
  state?: "idle" | "thinking" | "complete";
}> = ({ size = 28, showWordmark = true, state = "idle" }) => {
  const logoWidth = Math.max(32, Math.round(size * 1.35));
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <InfinityBrandLogo width={logoWidth} state={state} />
      {showWordmark && (
        <span className="font-semibold tracking-tight text-[15px] text-[var(--fc-text-primary)]">
          FREE<span className="text-[var(--fc-accent)]">-CODE</span>
        </span>
      )}
    </div>
  );
};
