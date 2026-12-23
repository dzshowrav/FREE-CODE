import React, { useId } from "react";

interface InfinityBrandLogoProps {
  /** Animation state: thinking runs infinite glide + blinking eyes + aura; complete plays settlePop */
  state?: "idle" | "thinking" | "complete";
  /** Rendered width in px (aspect ratio is 400:250 = 1.6) */
  width?: number;
  showAura?: boolean;
  className?: string;
}

export const InfinityBrandLogo: React.FC<InfinityBrandLogoProps> = ({
  state = "idle",
  width = 36,
  showAura = false,
  className = "",
}) => {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradId = `fc-grad-${rawId}`;
  const gradFlipId = `fc-grad-flip-${rawId}`;
  const glowId = `fc-glow-${rawId}`;
  const maskId = `fc-mask-${rawId}`;
  const mainId = `fc-main-${rawId}`;
  const wingId = `fc-wing-${rawId}`;
  const shadowBlId = `fc-sbl-${rawId}`;
  const shadowBr1Id = `fc-sbr1-${rawId}`;
  const shadowBr2Id = `fc-sbr2-${rawId}`;
  const eyeId = `fc-eye-${rawId}`;
  const loopId = `fc-loop-${rawId}`;

  const height = Math.round((width * 250) / 400);
  const stateClass =
    state === "thinking" ? "fc-logo-thinking" : state === "complete" ? "fc-logo-complete" : "";

  return (
    <div
      className={`fc-logo-stage relative inline-grid place-items-center shrink-0 ${stateClass} ${className}`}
      style={{ width, height }}
      aria-hidden="true"
    >
      {showAura && <div className="fc-logo-aura" />}
      <svg
        className="fc-brand-logo w-full h-full overflow-visible"
        viewBox="0 0 400 250"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="18" y1="190" x2="382" y2="60">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="34%" stopColor="#EA4335" />
            <stop offset="68%" stopColor="#FBBC05" />
            <stop offset="100%" stopColor="#34A853" />
          </linearGradient>

          <linearGradient id={gradFlipId} gradientUnits="userSpaceOnUse" x1="382" y1="60" x2="18" y2="190">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="34%" stopColor="#EA4335" />
            <stop offset="68%" stopColor="#FBBC05" />
            <stop offset="100%" stopColor="#34A853" />
          </linearGradient>

          {showAura && (
            <filter id={glowId} x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          )}

          <path
            id={mainId}
            d="M 18 206 C 58 130, 122 28, 200 28 C 246 28, 282 54, 310 96 L 288 118 C 262 78, 234 56, 200 56 C 146 56, 110 100, 56 184 C 72 178, 86 172, 98 164 L 112 184 C 84 198, 50 206, 18 206 Z"
          />
          <path
            id={wingId}
            d="M 336 122 C 354 148, 370 176, 382 200 C 356 206, 324 202, 294 192 L 308 170 C 322 176, 336 180, 348 182 C 338 168, 328 156, 318 144 Z"
          />
          <path id={shadowBlId} d="M 90 169 L 98 164 L 112 184 L 103 189 Z" />
          <path id={shadowBr1Id} d="M 336 122 L 343 132 L 325 153 L 318 144 Z" />
          <path id={shadowBr2Id} d="M 294 192 L 308 170 L 317 174 L 304 195 Z" />
          <path
            id={eyeId}
            d="M 138 106 L 164 78 L 188 119 L 188 131 L 164 172 L 138 144 C 145 135, 148 130, 148 125 C 148 120, 145 115, 138 106 Z"
          />

          <clipPath id={maskId}>
            <use href={`#${mainId}`} />
            <use href={`#${wingId}`} />
            <use href={`#${mainId}`} transform="rotate(180 200 125)" />
            <use href={`#${wingId}`} transform="rotate(180 200 125)" />
          </clipPath>

          <path
            id={loopId}
            pathLength="100"
            d="M 200 42 C 248 42, 278 66, 299 107 L 327 133 C 344 156, 358 176, 365 191 C 344 196, 320 190, 301 181 C 272 184, 240 208, 200 208 C 162 208, 132 188, 105 174 C 80 188, 56 196, 37 195 C 78 134, 134 42, 200 42 Z"
          />
        </defs>

        <g className="fc-static-ribbons">
          <use href={`#${mainId}`} fill={`url(#${gradId})`} />
          <use href={`#${wingId}`} fill={`url(#${gradId})`} />
          <use href={`#${shadowBlId}`} fill="rgba(4, 10, 28, 0.36)" />
          <use href={`#${shadowBr1Id}`} fill="rgba(4, 10, 28, 0.36)" />
          <use href={`#${shadowBr2Id}`} fill="rgba(4, 10, 28, 0.36)" />

          <g transform="rotate(180 200 125)">
            <use href={`#${mainId}`} fill={`url(#${gradFlipId})`} />
            <use href={`#${wingId}`} fill={`url(#${gradFlipId})`} />
            <use href={`#${shadowBlId}`} fill="rgba(4, 10, 28, 0.36)" />
            <use href={`#${shadowBr1Id}`} fill="rgba(4, 10, 28, 0.36)" />
            <use href={`#${shadowBr2Id}`} fill="rgba(4, 10, 28, 0.36)" />
          </g>
        </g>

        <g
          className="fc-loop-lines"
          clipPath={`url(#${maskId})`}
          filter={showAura ? `url(#${glowId})` : undefined}
        >
          <use href={`#${loopId}`} className="fc-loop-line fc-l1" stroke={`url(#${gradId})`} />
          <use
            href={`#${loopId}`}
            className="fc-loop-line fc-l2"
            stroke={`url(#${gradFlipId})`}
            transform="rotate(180 200 125)"
          />
        </g>

        <g className="fc-static-eyes">
          <use href={`#${eyeId}`} className="fc-logo-eye" fill={`url(#${gradId})`} />
          <g transform="rotate(180 200 125)">
            <use href={`#${eyeId}`} className="fc-logo-eye" fill={`url(#${gradFlipId})`} />
          </g>
        </g>
      </svg>
    </div>
  );
};
