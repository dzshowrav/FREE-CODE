import React, { useId } from "react";

interface TerminalLogoProps {
  size?: number | string;
  animated?: boolean;
  aura?: boolean;
  className?: string;
  title?: string;
}

/**
 * Reusable Google 4-color Terminal Logo ported from `ai_studio_code (1) (3).html`.
 * Uses unique `useId()` SVG defs per instance so multiple logos never clash in the DOM.
 * - `animated={true}`: sweeps the glowing frame trace, nudges chevron & blinks cursor.
 * - `animated={false}`: renders the crisp static 4-color terminal mark.
 * - `aura={true}`: enables the soft spinning conic-gradient halo (best for larger/busy badges).
 *
 * NOTE: Strictly for terminal/shell icons only — never replaces FREE-CODE brand logos.
 */
export const TerminalLogo: React.FC<TerminalLogoProps> = ({
  size,
  animated = true,
  aura = false,
  className = "",
  title,
}) => {
  const uid = useId().replace(/:/g, "");
  const gradId = `fc-term-grad-${uid}`;
  const glowId = `fc-term-glow-${uid}`;
  const frameId = `fc-term-frame-${uid}`;
  const chevronId = `fc-term-chev-${uid}`;
  const cursorId = `fc-term-cur-${uid}`;

  const inlineSize =
    size !== undefined
      ? {
          width: typeof size === "number" ? `${size}px` : size,
          height: typeof size === "number" ? `${size}px` : size,
        }
      : undefined;

  return (
    <span
      className={`fc-term-logo-wrap ${className}`}
      style={inlineSize}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      aria-label={title}
    >
      {aura && <span className="fc-term-logo-aura" aria-hidden="true" />}
      <svg
        className="fc-term-logo"
        viewBox="0 0 240 240"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id={gradId}
            gradientUnits="userSpaceOnUse"
            x1="30"
            y1="30"
            x2="210"
            y2="210"
          >
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="34%" stopColor="#EA4335" />
            <stop offset="68%" stopColor="#FBBC05" />
            <stop offset="100%" stopColor="#34A853" />
          </linearGradient>

          {animated && (
            <filter id={glowId} x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          )}

          <path
            id={frameId}
            pathLength="100"
            d="M 120 39.5 H 184 A 26 26 0 0 1 210 65.5 V 174.5 A 26 26 0 0 1 184 200.5 H 56 A 26 26 0 0 1 30 174.5 V 65.5 A 26 26 0 0 1 56 39.5 H 120 Z"
          />
          <path id={chevronId} d="M 70 89 L 99 120 L 70 151" />
          <path id={cursorId} d="M 109 151.5 L 171 151.5" />
        </defs>

        {animated ? (
          <>
            <use
              href={`#${frameId}`}
              className="fc-term-frame-base"
              stroke={`url(#${gradId})`}
            />
            <use
              href={`#${frameId}`}
              className="fc-term-frame-trace"
              stroke={`url(#${gradId})`}
              filter={`url(#${glowId})`}
            />
            <use
              href={`#${chevronId}`}
              className="fc-term-chevron"
              stroke={`url(#${gradId})`}
            />
            <use
              href={`#${cursorId}`}
              className="fc-term-cursor"
              stroke={`url(#${gradId})`}
            />
          </>
        ) : (
          <>
            <use
              href={`#${frameId}`}
              className="fc-term-frame-static"
              stroke={`url(#${gradId})`}
            />
            <use
              href={`#${chevronId}`}
              className="fc-term-chevron-static"
              stroke={`url(#${gradId})`}
            />
            <use
              href={`#${cursorId}`}
              className="fc-term-cursor-static"
              stroke={`url(#${gradId})`}
            />
          </>
        )}
      </svg>
    </span>
  );
};

/** Static compact wrapper compatible with `Icon: React.FC<{ className?: string }>` slots. */
export const TerminalGlyph: React.FC<{ className?: string }> = ({ className }) => (
  <TerminalLogo animated={false} className={className} />
);
