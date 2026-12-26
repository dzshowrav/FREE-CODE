import React, { useEffect, useState } from "react";
import type { ServiceStatusInfo } from "../types/opencode";

interface LaunchSplashProps {
  serviceStatus: ServiceStatusInfo;
  connected: boolean;
  onDismissed?: () => void;
}

/**
 * Animated warm-launch FREE CODE Splash Screen faithfully implementing
 * `/storage/emulated/0/Download/ai_studio_code (5).html`.
 * Strictly used for normal already-bootstrapped launches (never replaces BootstrapSplash).
 * Driven by real engine startup state and dismisses immediately once SSE connects.
 */
export const LaunchSplash: React.FC<LaunchSplashProps> = ({
  serviceStatus,
  connected,
  onDismissed,
}) => {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!connected) return;
    setSettled(true);
    const t = window.setTimeout(() => {
      onDismissed?.();
    }, 260);
    return () => window.clearTimeout(t);
  }, [connected, onDismissed]);

  let statusText = "Initializing workspace...";
  let progress = 28;
  if (connected) {
    statusText = "Ready";
    progress = 100;
  } else if (serviceStatus.status === "starting" || serviceStatus.status === "restarting") {
    statusText = serviceStatus.detail || "Starting local engine...";
    progress = 64;
  } else if (serviceStatus.status === "running" || serviceStatus.status === "idle") {
    statusText = "Connecting to workspace...";
    progress = 88;
  } else if (serviceStatus.status === "error") {
    statusText = serviceStatus.detail || "Engine startup warning";
    progress = 100;
  }

  return (
    <div
      className={`fc-launch-splash ${connected ? "is-done" : "is-thinking"} ${
        settled ? "just-completed" : ""
      }`}
      role="status"
      aria-label="FREE CODE loading"
      aria-live="polite"
    >
      <style>{`
        .fc-launch-splash {
          position: fixed;
          inset: 0;
          z-index: 120;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 24px;
          gap: 28px;
          background: radial-gradient(circle at 50% 42%, #171c26 0%, #0b0c0f 70%);
          color: #e8eaed;
          opacity: 1;
          transition: opacity 0.24s ease;
        }
        .fc-launch-splash.is-done {
          opacity: 0;
          pointer-events: none;
        }
        .fc-launch-logo-wrap {
          position: relative;
          width: clamp(210px, 62vw, 310px);
          aspect-ratio: 400 / 250;
          display: grid;
          place-items: center;
          animation: fcSplashEnter 0.7s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .fc-launch-aura {
          position: absolute;
          inset: -22%;
          border-radius: 50%;
          background: conic-gradient(
            from 0deg,
            rgba(66, 133, 244, 0.24),
            rgba(234, 67, 53, 0.2),
            rgba(251, 188, 5, 0.16),
            rgba(52, 168, 83, 0.22),
            rgba(66, 133, 244, 0.24)
          );
          filter: blur(36px);
          opacity: 0;
          transition: opacity 0.6s ease;
          pointer-events: none;
        }
        .fc-launch-splash.is-thinking .fc-launch-aura {
          opacity: 1;
          animation: fcAuraSpin 5s linear infinite;
        }
        .fc-launch-brand {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
          text-align: center;
          animation: fcSplashFadeUp 0.75s 0.12s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .fc-launch-title {
          font-size: clamp(21px, 5.2vw, 28px);
          font-weight: 700;
          letter-spacing: 0.08em;
          background: linear-gradient(90deg, #4285F4, #EA4335, #FBBC05, #34A853);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }
        .fc-launch-status {
          font-size: 13px;
          color: #9aa0a6;
          min-height: 18px;
          letter-spacing: 0.01em;
          max-width: 82vw;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .fc-launch-progress {
          width: min(240px, 68vw);
          height: 3px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.09);
          overflow: hidden;
          animation: fcSplashFadeUp 0.75s 0.2s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .fc-launch-progress-fill {
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, #4285F4, #EA4335, #FBBC05, #34A853);
          transition: width 0.25s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .fc-launch-svg {
          width: 100%;
          height: 100%;
          overflow: visible;
          transform-origin: center;
        }
        .fc-launch-static-ribbons {
          opacity: 1;
          transition: opacity 0.55s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .fc-launch-splash.is-thinking .fc-launch-static-ribbons {
          opacity: 0.26;
        }
        .fc-launch-eye {
          transform-box: fill-box;
          transform-origin: center;
        }
        .fc-launch-splash.is-thinking .fc-launch-eye {
          animation: fcNaturalBlink 3.8s ease-in-out infinite;
        }
        .fc-launch-loop-lines {
          opacity: 0;
          transition: opacity 0.4s ease;
        }
        .fc-launch-splash.is-thinking .fc-launch-loop-lines {
          opacity: 1;
        }
        .fc-launch-loop-line {
          fill: none;
          stroke-width: 44;
          stroke-linecap: butt;
          stroke-linejoin: round;
          stroke-dasharray: 44 56;
          stroke-dashoffset: 0;
        }
        .fc-launch-splash.is-thinking .fc-launch-loop-line.l1 {
          animation: fcInfiniteGlide 2.4s linear infinite;
        }
        .fc-launch-splash.is-thinking .fc-launch-loop-line.l2 {
          animation: fcInfiniteGlide 2.4s linear -1.2s infinite;
        }
        .fc-launch-splash.just-completed .fc-launch-svg {
          animation: fcSettlePop 0.3s cubic-bezier(0.22, 1, 0.36, 1);
        }
        @keyframes fcSplashEnter {
          from { opacity: 0; transform: scale(0.86); }
          to   { opacity: 1; transform: scale(1); }
        }
        @keyframes fcSplashFadeUp {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes fcInfiniteGlide {
          from { stroke-dashoffset: 0; }
          to   { stroke-dashoffset: -100; }
        }
        @keyframes fcNaturalBlink {
          0%, 78%, 100% { transform: scaleY(1); }
          82%           { transform: scaleY(0.08); }
          86%           { transform: scaleY(1); }
          90%           { transform: scaleY(0.08); }
          94%           { transform: scaleY(1); }
        }
        @keyframes fcAuraSpin {
          0%   { transform: rotate(0deg) scale(0.96); }
          50%  { transform: rotate(180deg) scale(1.05); }
          100% { transform: rotate(360deg) scale(0.96); }
        }
        @keyframes fcSettlePop {
          0%   { transform: scale(0.93); filter: brightness(1.22); }
          55%  { transform: scale(1.04); filter: brightness(1.06); }
          100% { transform: scale(1); filter: brightness(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .fc-launch-logo-wrap,
          .fc-launch-brand,
          .fc-launch-progress,
          .fc-launch-aura,
          .fc-launch-eye,
          .fc-launch-loop-line,
          .fc-launch-svg {
            animation: none !important;
          }
          .fc-launch-splash.is-thinking .fc-launch-static-ribbons {
            opacity: 1;
          }
          .fc-launch-splash.is-thinking .fc-launch-loop-lines {
            opacity: 0;
          }
        }
      `}</style>

      <div className="fc-launch-logo-wrap">
        <div className="fc-launch-aura" />

        <svg className="fc-launch-svg" viewBox="0 0 400 250" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="fcSplashGrad" gradientUnits="userSpaceOnUse" x1="18" y1="190" x2="382" y2="60">
              <stop offset="0%" stopColor="#4285F4" />
              <stop offset="34%" stopColor="#EA4335" />
              <stop offset="68%" stopColor="#FBBC05" />
              <stop offset="100%" stopColor="#34A853" />
            </linearGradient>

            <linearGradient id="fcSplashGradFlipped" gradientUnits="userSpaceOnUse" x1="382" y1="60" x2="18" y2="190">
              <stop offset="0%" stopColor="#4285F4" />
              <stop offset="34%" stopColor="#EA4335" />
              <stop offset="68%" stopColor="#FBBC05" />
              <stop offset="100%" stopColor="#34A853" />
            </linearGradient>

            <filter id="fcSplashLineGlow" x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <path
              id="fcSplashHalfAMain"
              d="M 18 206 C 58 130, 122 28, 200 28 C 246 28, 282 54, 310 96 L 288 118 C 262 78, 234 56, 200 56 C 146 56, 110 100, 56 184 C 72 178, 86 172, 98 164 L 112 184 C 84 198, 50 206, 18 206 Z"
            />
            <path
              id="fcSplashHalfAWing"
              d="M 336 122 C 354 148, 370 176, 382 200 C 356 206, 324 202, 294 192 L 308 170 C 322 176, 336 180, 348 182 C 338 168, 328 156, 318 144 Z"
            />
            <path id="fcSplashShadowBL" d="M 90 169 L 98 164 L 112 184 L 103 189 Z" />
            <path id="fcSplashShadowBR1" d="M 336 122 L 343 132 L 325 153 L 318 144 Z" />
            <path id="fcSplashShadowBR2" d="M 294 192 L 308 170 L 317 174 L 304 195 Z" />
            <path
              id="fcSplashChevron"
              d="M 138 106 L 164 78 L 188 119 L 188 131 L 164 172 L 138 144 C 145 135, 148 130, 148 125 C 148 120, 145 115, 138 106 Z"
            />

            <clipPath id="fcSplashLogoMask">
              <use href="#fcSplashHalfAMain" />
              <use href="#fcSplashHalfAWing" />
              <use href="#fcSplashHalfAMain" transform="rotate(180 200 125)" />
              <use href="#fcSplashHalfAWing" transform="rotate(180 200 125)" />
            </clipPath>

            <path
              id="fcSplashInfLoop"
              pathLength="100"
              d="M 200 42 C 248 42, 278 66, 299 107 L 327 133 C 344 156, 358 176, 365 191 C 344 196, 320 190, 301 181 C 272 184, 240 208, 200 208 C 162 208, 132 188, 105 174 C 80 188, 56 196, 37 195 C 78 134, 134 42, 200 42 Z"
            />
          </defs>

          <g className="fc-launch-static-ribbons">
            <use href="#fcSplashHalfAMain" fill="url(#fcSplashGrad)" />
            <use href="#fcSplashHalfAWing" fill="url(#fcSplashGrad)" />
            <use href="#fcSplashShadowBL" fill="rgba(4, 10, 28, 0.36)" />
            <use href="#fcSplashShadowBR1" fill="rgba(4, 10, 28, 0.36)" />
            <use href="#fcSplashShadowBR2" fill="rgba(4, 10, 28, 0.36)" />

            <g transform="rotate(180 200 125)">
              <use href="#fcSplashHalfAMain" fill="url(#fcSplashGradFlipped)" />
              <use href="#fcSplashHalfAWing" fill="url(#fcSplashGradFlipped)" />
              <use href="#fcSplashShadowBL" fill="rgba(4, 10, 28, 0.36)" />
              <use href="#fcSplashShadowBR1" fill="rgba(4, 10, 28, 0.36)" />
              <use href="#fcSplashShadowBR2" fill="rgba(4, 10, 28, 0.36)" />
            </g>
          </g>

          <g className="fc-launch-loop-lines" clipPath="url(#fcSplashLogoMask)" filter="url(#fcSplashLineGlow)">
            <use href="#fcSplashInfLoop" className="fc-launch-loop-line l1" stroke="url(#fcSplashGrad)" />
            <use
              href="#fcSplashInfLoop"
              className="fc-launch-loop-line l2"
              stroke="url(#fcSplashGradFlipped)"
              transform="rotate(180 200 125)"
            />
          </g>

          <g>
            <use href="#fcSplashChevron" className="fc-launch-eye" fill="url(#fcSplashGrad)" />
            <g transform="rotate(180 200 125)">
              <use href="#fcSplashChevron" className="fc-launch-eye" fill="url(#fcSplashGradFlipped)" />
            </g>
          </g>
        </svg>
      </div>

      <div className="fc-launch-brand">
        <div className="fc-launch-title">FREE CODE</div>
        <div className="fc-launch-status">{statusText}</div>
      </div>

      <div className="fc-launch-progress">
        <div className="fc-launch-progress-fill" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
};
