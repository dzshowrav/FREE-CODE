import React, { useEffect, useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Maximize2,
  Minus,
  Play,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Modal } from "./ui/Modal";

interface MermaidBlockProps {
  code: string;
  streaming?: boolean;
}

function detectDiagramType(src: string): string {
  const firstLine = src
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("%%"));
  if (!firstLine) return "diagram";
  const m = firstLine.match(/^([a-zA-Z0-9_-]+)/);
  return m ? m[1] : "diagram";
}

function isDarkMode(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-theme") === "dark";
}

let mermaidPromise: Promise<typeof import("mermaid")> | null = null;
function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid");
  }
  return mermaidPromise;
}

export const MermaidBlock: React.FC<MermaidBlockProps> = ({ code, streaming = false }) => {
  const [view, setView] = useState<"diagram" | "source">("diagram");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);

  const rawId = useId();
  const renderId = useMemo(
    () => `fc-mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    [rawId],
  );
  const diagramType = useMemo(() => detectDiagramType(code), [code]);

  useEffect(() => {
    if (streaming) return;
    const trimmed = code.trim();
    if (!trimmed) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setRendering(true);
      try {
        const mod = await loadMermaid();
        const mermaid = mod.default;
        const dark = isDarkMode();
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif',
          themeVariables: dark
            ? {
                background: "#1A1613",
                primaryColor: "#2C241E",
                primaryBorderColor: "#E96824",
                primaryTextColor: "#F5EFE8",
                secondaryColor: "#241E19",
                tertiaryColor: "#1F1A16",
                lineColor: "#FFB47D",
                textColor: "#F5EFE8",
                mainBkg: "#2C241E",
                nodeBorder: "#E96824",
                clusterBkg: "#201B16",
                clusterBorder: "#4A3D31",
                edgeLabelBackground: "#1A1613",
              }
            : {
                background: "#FFFFFF",
                primaryColor: "#FFF0E5",
                primaryBorderColor: "#E96824",
                primaryTextColor: "#29251F",
                secondaryColor: "#FAF7F2",
                tertiaryColor: "#F3EEE6",
                lineColor: "#C94F16",
                textColor: "#29251F",
                mainBkg: "#FFF0E5",
                nodeBorder: "#E96824",
                clusterBkg: "#FAF7F2",
                clusterBorder: "#DCD0C3",
                edgeLabelBackground: "#FFFFFF",
              },
        });
        const uniqueId = `${renderId}-${Date.now().toString(36)}`;
        const result = await mermaid.render(uniqueId, trimmed);
        if (!cancelled) {
          setSvg(result.svg);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg.slice(0, 320));
          setSvg(null);
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, renderId, streaming]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in test env
    }
  };

  return (
    <>
      <div className="my-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] overflow-hidden shadow-[var(--fc-shadow-sm)]">
        {/* Top bar matching reference screenshots: Mermaid label + Copy + Source/Diagram toggle + Expand */}
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--fc-border-subtle)] bg-[var(--fc-bg-secondary)]">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full bg-[var(--fc-accent)] shrink-0"
            />
            <span className="text-[11.5px] font-semibold text-[var(--fc-text-primary)]">
              Mermaid
            </span>
            <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] text-[10px] fc-mono text-[var(--fc-text-secondary)] truncate">
              {diagramType}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy Mermaid source"
              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] hover:text-[var(--fc-text-primary)]"
            >
              {copied ? (
                <Check className="w-3 h-3 text-[var(--fc-accent)]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
            </button>

            <div
              role="group"
              aria-label="Mermaid view mode"
              className="inline-flex items-center rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={view === "source"}
                aria-label="Show Mermaid source code"
                onClick={() => setView("source")}
                className={`fc-focus-ring inline-flex items-center justify-center w-7 h-6 rounded-[var(--fc-radius-pill)] transition-colors ${
                  view === "source"
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                    : "text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={view === "diagram"}
                aria-label="Show rendered Mermaid diagram"
                onClick={() => setView("diagram")}
                className={`fc-focus-ring inline-flex items-center justify-center w-7 h-6 rounded-[var(--fc-radius-pill)] transition-colors ${
                  view === "diagram"
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                    : "text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
                }`}
              >
                <Play className="w-3 h-3 fill-current" />
              </button>
            </div>

            {svg && (
              <button
                type="button"
                aria-label="Expand Mermaid diagram"
                onClick={() => {
                  setZoom(1);
                  setExpanded(true);
                }}
                className="fc-focus-ring inline-flex items-center justify-center w-7 h-7 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] hover:text-[var(--fc-text-primary)]"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {view === "source" || streaming ? (
          <pre className="fc-selectable fc-mono fc-scroll-x p-3 text-[12px] leading-relaxed whitespace-pre text-[var(--fc-text-primary)] bg-[var(--fc-bg-tool)]">
            <code>{code}</code>
          </pre>
        ) : error ? (
          <div className="p-3 space-y-2 bg-[var(--fc-caution-soft)]">
            <div className="flex items-start gap-2 text-[12px] text-[var(--fc-text-primary)]">
              <AlertTriangle className="w-4 h-4 text-[var(--fc-caution)] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-semibold">Diagram syntax error</div>
                <pre className="fc-selectable fc-mono text-[11px] text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
                  {error}
                </pre>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setView("source")}
              className="fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[11.5px] font-medium text-[var(--fc-text-primary)]"
            >
              Inspect source code
            </button>
          </div>
        ) : svg ? (
          <div
            className="p-3 overflow-auto overscroll-contain flex justify-center bg-[var(--fc-bg-surface)] [&_svg]:max-w-full [&_svg]:h-auto"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <div className="p-4 text-center text-[12px] text-[var(--fc-text-muted)]">
            {rendering ? "Rendering Mermaid diagram..." : "Preparing diagram..."}
          </div>
        )}
      </div>

      <Modal
        open={expanded}
        onClose={() => setExpanded(false)}
        title={`Mermaid · ${diagramType}`}
        subtitle="Pinch, scroll, or use zoom controls"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              aria-label="Zoom out diagram"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="fc-focus-ring inline-flex items-center justify-center w-8 h-8 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)]"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="min-w-[46px] text-center text-[12px] fc-mono text-[var(--fc-text-secondary)]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in diagram"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              className="fc-focus-ring inline-flex items-center justify-center w-8 h-8 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset diagram zoom"
              onClick={() => setZoom(1)}
              className="fc-focus-ring inline-flex items-center justify-center w-8 h-8 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] text-[var(--fc-text-primary)]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="max-h-[65dvh] overflow-auto overscroll-contain rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] p-4">
            {svg && (
              <div
                style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            )}
          </div>
        </div>
      </Modal>
    </>
  );
};
