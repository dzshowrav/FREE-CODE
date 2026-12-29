import React, { useMemo, useState } from "react";
import { Lexer, type Token, type Tokens } from "marked";
import { Check, Copy, ExternalLink, Sparkles } from "lucide-react";
const MermaidBlock = React.lazy(() =>
  import("./MermaidBlock").then((m) => ({ default: m.MermaidBlock })),
);
import { GenerativeUIBlock } from "../generative/GenerativeUIBlock";

interface MarkdownRendererProps {
  text: string;
  onOpenCodeAsArtifact?: (code: string, lang: string) => void;
  onSubmitGenerativeUI?: (summary: string) => void;
}

const FencedCodeBlock: React.FC<{
  text: string;
  lang?: string;
  onOpenCodeAsArtifact?: (code: string, lang: string) => void;
}> = ({ text, lang, onOpenCodeAsArtifact }) => {
  const [copied, setCopied] = useState(false);
  const cleanLang = (lang || "text").trim().split(/\s+/)[0] || "text";
  const isPreviewable = ["html", "htm", "svg", "markdown", "md"].includes(cleanLang.toLowerCase());

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable inside some test environments
    }
  };

  return (
    <div className="my-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--fc-border-subtle)] bg-[var(--fc-bg-surface)]">
        <span className="fc-mono text-[11px] font-medium uppercase tracking-wider text-[var(--fc-text-secondary)]">
          {cleanLang}
        </span>
        <div className="flex items-center gap-1.5">
          {onOpenCodeAsArtifact && (isPreviewable || text.length > 80) && (
            <button
              type="button"
              onClick={() => onOpenCodeAsArtifact(text, cleanLang)}
              className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] text-[11px] font-medium text-[var(--fc-accent)] hover:bg-[var(--fc-accent-soft)]"
            >
              <Sparkles className="w-3 h-3" />
              <span>{isPreviewable ? "Preview" : "Artifact"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] hover:text-[var(--fc-text-primary)]"
          >
            {copied ? <Check className="w-3 h-3 text-[var(--fc-accent)]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>
      <pre className="fc-selectable fc-mono fc-scroll-x p-3 text-[12.5px] leading-relaxed whitespace-pre text-[var(--fc-text-primary)]">
        <code>{text}</code>
      </pre>
    </div>
  );
};

function renderInline(tokens: Token[] | undefined, keyPrefix: string): React.ReactNode {
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (tok.type) {
      case "text": {
        const t = tok as Tokens.Text;
        if (t.tokens && t.tokens.length > 0) {
          return <React.Fragment key={key}>{renderInline(t.tokens, key)}</React.Fragment>;
        }
        return <React.Fragment key={key}>{t.text}</React.Fragment>;
      }
      case "escape":
        return <React.Fragment key={key}>{(tok as Tokens.Escape).text}</React.Fragment>;
      case "br":
        return <br key={key} />;
      case "strong":
        return (
          <strong key={key} className="font-semibold text-[var(--fc-text-primary)]">
            {renderInline((tok as Tokens.Strong).tokens, key)}
          </strong>
        );
      case "em":
        return (
          <em key={key} className="italic">
            {renderInline((tok as Tokens.Em).tokens, key)}
          </em>
        );
      case "del":
        return (
          <del key={key} className="line-through text-[var(--fc-text-muted)]">
            {renderInline((tok as Tokens.Del).tokens, key)}
          </del>
        );
      case "codespan":
        return (
          <code
            key={key}
            className="fc-mono px-1.5 py-0.5 mx-0.5 rounded-[5px] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[13px] text-[var(--fc-accent)]"
          >
            {(tok as Tokens.Codespan).text}
          </code>
        );
      case "link": {
        const l = tok as Tokens.Link;
        const safeHref = /^(https?:|mailto:)/i.test(l.href) ? l.href : undefined;
        return safeHref ? (
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-[var(--fc-accent)] underline underline-offset-2 hover:opacity-85 break-all"
          >
            <span>{renderInline(l.tokens, key) || l.text}</span>
            <ExternalLink className="w-3 h-3 shrink-0 inline" />
          </a>
        ) : (
          <span key={key} className="text-[var(--fc-accent)] underline">
            {renderInline(l.tokens, key) || l.text}
          </span>
        );
      }
      case "image": {
        const img = tok as Tokens.Image;
        return (
          <span
            key={key}
            className="inline-flex items-center px-2 py-0.5 rounded bg-[var(--fc-bg-tool)] text-[12px] text-[var(--fc-text-secondary)]"
          >
            [Image: {img.text || img.href}]
          </span>
        );
      }
      default:
        return (
          <React.Fragment key={key}>
            {"raw" in tok && typeof tok.raw === "string" ? tok.raw : ""}
          </React.Fragment>
        );
    }
  });
}

function alignClass(align?: "center" | "left" | "right" | null): string {
  if (align === "center") return "text-center";
  if (align === "right") return "text-right";
  return "text-left";
}

function renderBlocks(
  tokens: Token[],
  keyPrefix: string,
  onOpenCodeAsArtifact?: (code: string, lang: string) => void,
  onSubmitGenerativeUI?: (summary: string) => void,
): React.ReactNode {
  return tokens.map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (tok.type) {
      case "space":
        return null;

      case "heading": {
        const h = tok as Tokens.Heading;
        const sizeCls =
          h.depth === 1
            ? "text-[18px] font-bold mt-3 mb-1.5"
            : h.depth === 2
              ? "text-[16.5px] font-semibold mt-3 mb-1.5"
              : h.depth === 3
                ? "text-[15.5px] font-semibold mt-2.5 mb-1"
                : "text-[14.5px] font-semibold mt-2 mb-1";
        return (
          <div key={key} role="heading" aria-level={h.depth} className={`${sizeCls} text-[var(--fc-text-primary)]`}>
            {renderInline(h.tokens, key)}
          </div>
        );
      }

      case "paragraph": {
        const p = tok as Tokens.Paragraph;
        return (
          <p key={key} className="my-1.5 leading-relaxed break-words">
            {renderInline(p.tokens, key)}
          </p>
        );
      }

      case "text": {
        const t = tok as Tokens.Text;
        return (
          <p key={key} className="my-1 leading-relaxed break-words">
            {t.tokens ? renderInline(t.tokens, key) : t.text}
          </p>
        );
      }

      case "code": {
        const c = tok as Tokens.Code;
        const langName = (c.lang || "").trim().split(/\s+/)[0].toLowerCase();
        if (langName === "mermaid") {
          return (
            <React.Suspense
              key={key}
              fallback={
                <div className="my-2 p-3 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[12px] text-[var(--fc-text-muted)]">
                  Loading diagram...
                </div>
              }
            >
              <MermaidBlock code={c.text} />
            </React.Suspense>
          );
        }
        if (langName === "freecode-ui" || langName === "dil" || langName === "openui") {
          return <GenerativeUIBlock key={key} code={c.text} onSubmit={onSubmitGenerativeUI} />;
        }
        return (
          <FencedCodeBlock
            key={key}
            text={c.text}
            lang={c.lang}
            onOpenCodeAsArtifact={onOpenCodeAsArtifact}
          />
        );
      }

      case "blockquote": {
        const bq = tok as Tokens.Blockquote;
        return (
          <blockquote
            key={key}
            className="my-2 pl-3.5 border-l-2 border-[var(--fc-accent)]/60 text-[var(--fc-text-secondary)] italic space-y-1"
          >
            {renderBlocks(bq.tokens, key, onOpenCodeAsArtifact, onSubmitGenerativeUI)}
          </blockquote>
        );
      }

      case "list": {
        const list = tok as Tokens.List;
        const Tag = list.ordered ? "ol" : "ul";
        const cls = list.ordered
          ? "my-2 pl-5 list-decimal space-y-1 marker:text-[var(--fc-text-muted)]"
          : "my-2 pl-5 list-disc space-y-1 marker:text-[var(--fc-accent)]";
        return (
          <Tag key={key} start={list.ordered && typeof list.start === "number" ? list.start : undefined} className={cls}>
            {list.items.map((item, j) => (
              <li key={`${key}-li-${j}`} className={item.task ? "list-none -ml-4 flex items-start gap-2" : "break-words"}>
                {item.task && (
                  <span
                    aria-hidden="true"
                    className={`mt-1 w-4 h-4 rounded-[4px] border inline-flex items-center justify-center shrink-0 text-[10px] ${
                      item.checked
                        ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-[var(--fc-text-on-accent)]"
                        : "border-[var(--fc-border)] bg-[var(--fc-bg-tool)]"
                    }`}
                  >
                    {item.checked ? "✓" : ""}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  {renderBlocks(item.tokens, `${key}-item-${j}`, onOpenCodeAsArtifact, onSubmitGenerativeUI)}
                </div>
              </li>
            ))}
          </Tag>
        );
      }

      case "table": {
        const t = tok as Tokens.Table;
        return (
          <div
            key={key}
            className="my-2.5 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] fc-scroll-x"
          >
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-[var(--fc-bg-surface)] border-b border-[var(--fc-border)]">
                  {t.header.map((cell, ci) => (
                    <th
                      key={`${key}-th-${ci}`}
                      className={`px-3 py-2 font-semibold text-[var(--fc-text-primary)] whitespace-nowrap ${alignClass(t.align[ci])}`}
                    >
                      {renderInline(cell.tokens, `${key}-h-${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((row, ri) => (
                  <tr
                    key={`${key}-tr-${ri}`}
                    className="border-b border-[var(--fc-border-subtle)] last:border-b-0 even:bg-[var(--fc-bg-surface)]/45"
                  >
                    {row.map((cell, ci) => (
                      <td
                        key={`${key}-td-${ri}-${ci}`}
                        className={`px-3 py-2 text-[var(--fc-text-primary)] align-top ${alignClass(t.align[ci])}`}
                      >
                        {renderInline(cell.tokens, `${key}-c-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "hr":
        return <hr key={key} className="my-3 border-0 border-t border-[var(--fc-border-subtle)]" />;

      case "html":
        return (
          <pre
            key={key}
            className="fc-mono my-1.5 text-[12px] text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words"
          >
            {(tok as Tokens.HTML).text}
          </pre>
        );

      default:
        return (
          <div key={key} className="whitespace-pre-wrap break-words">
            {"raw" in tok && typeof tok.raw === "string" ? tok.raw : ""}
          </div>
        );
    }
  });
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  text,
  onOpenCodeAsArtifact,
  onSubmitGenerativeUI,
}) => {
  const tokens = useMemo(() => {
    try {
      return Lexer.lex(text, { gfm: true, breaks: true });
    } catch {
      return [{ type: "text", raw: text, text } as Token];
    }
  }, [text]);

  return (
    <div className="fc-markdown text-[14.5px] leading-relaxed text-[var(--fc-text-primary)] space-y-0.5">
      {renderBlocks(tokens, "md", onOpenCodeAsArtifact, onSubmitGenerativeUI)}
    </div>
  );
};
