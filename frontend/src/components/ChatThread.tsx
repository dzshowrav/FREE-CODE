import React, { useEffect, useRef, useState } from "react";
import { ArrowUp, Folder, Paperclip, Square, X, Sparkles } from "lucide-react";
import type { PickedAttachment, SessionMessage } from "../types/opencode";
import { ToolCallCard } from "./ToolCallCard";
import { ThreadSkeleton } from "./ui/Skeleton";

interface ChatThreadProps {
  messages: SessionMessage[];
  loading: boolean;
  running: boolean;
  activeModelLabel: string;
  attachments: PickedAttachment[];
  onRemoveAttachment: (index: number) => void;
  onAttachFile: () => void;
  onSend: (text: string) => void;
  onInterrupt: () => void;
  onOpenDiffPanel: () => void;
  onOpenModelPicker: () => void;
}

function renderFormattedText(text: string): React.ReactNode {
  // Lightweight inline/fenced code splitter preserving readable editorial typography
  const segments = text.split(/(```[\s\S]*?```)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith("```") && seg.endsWith("```")) {
      const inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
      return (
        <pre
          key={idx}
          className="fc-selectable fc-mono my-2.5 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] text-[13px] leading-relaxed overflow-x-auto whitespace-pre"
        >
          <code>{inner}</code>
        </pre>
      );
    }
    return (
      <span key={idx} className="whitespace-pre-wrap break-words">
        {seg}
      </span>
    );
  });
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  messages,
  loading,
  running,
  activeModelLabel,
  attachments,
  onRemoveAttachment,
  onAttachFile,
  onSend,
  onInterrupt,
  onOpenDiffPanel,
  onOpenModelPicker,
}) => {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, running]);

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed && attachments.length === 0) return;
    setDraft("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    onSend(trimmed);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="fc-scroll flex-1 px-4 py-4">
        {loading ? (
          <ThreadSkeleton />
        ) : messages.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-md mx-auto px-4 space-y-3">
            <div className="w-11 h-11 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-[var(--fc-accent)]" />
            </div>
            <h2 className="text-[18px] font-semibold text-[var(--fc-text-primary)]">
              Ready in local workspace
            </h2>
            <p className="text-[14px] text-[var(--fc-text-secondary)]">
              Ask FREE-CODE to inspect code, edit files with diff previews, or run commands inside the Termux execution sandbox.
            </p>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-5 pb-4">
            {messages.map((msg) => {
              if (msg.type === "user") {
                return (
                  <div key={msg.id} className="fc-animate-enter flex justify-end">
                    <div className="max-w-[88%] sm:max-w-[78%] rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-user)] border border-[var(--fc-border)] px-4 py-3 text-[15px] text-[var(--fc-text-primary)]">
                      {msg.files && msg.files.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {msg.files.map((f, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-secondary)]"
                            >
                              {f.mime === "application/x-directory" && (
                                <Folder className="w-3 h-3 text-[var(--fc-accent)] shrink-0" />
                              )}
                              <span>{f.name || f.filename || "attachment"}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="fc-selectable">{renderFormattedText(msg.text)}</div>
                    </div>
                  </div>
                );
              }

              if (msg.type === "assistant") {
                return (
                  <div key={msg.id} className="fc-animate-enter space-y-1.5">
                    <div className="flex items-center gap-2 text-[11px] font-medium text-[var(--fc-text-muted)]">
                      <span className="uppercase tracking-wider text-[var(--fc-accent)]">FREE-CODE</span>
                      <span>·</span>
                      <span className="fc-mono">{msg.model.id}</span>
                    </div>
                    <div className="fc-selectable text-[15px] leading-relaxed text-[var(--fc-text-primary)]">
                      {msg.content.map((part, idx) => {
                        if (part.type === "tool") {
                          return (
                            <ToolCallCard
                              key={part.id || idx}
                              tool={part}
                              onInspectDiff={onOpenDiffPanel}
                            />
                          );
                        }
                        if (part.type === "reasoning") {
                          return (
                            <details
                              key={idx}
                              className="my-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border-subtle)] px-3 py-2 text-[13px] text-[var(--fc-text-secondary)]"
                            >
                              <summary className="cursor-pointer font-medium select-none">Reasoning</summary>
                              <div className="mt-1.5 whitespace-pre-wrap">{part.text}</div>
                            </details>
                          );
                        }
                        return <div key={idx}>{renderFormattedText(part.text)}</div>;
                      })}
                      {msg.error && (
                        <div className="mt-2 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/35 text-[13px] text-[var(--fc-danger)]">
                          {msg.error.message || msg.error.type}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              if (msg.type === "system" || msg.type === "synthetic") {
                return (
                  <div key={msg.id} className="text-center text-[12px] text-[var(--fc-text-muted)] py-1">
                    {msg.description || msg.text}
                  </div>
                );
              }

              return null;
            })}

            {running && (
              <div className="flex items-center gap-2 text-[13px] text-[var(--fc-text-secondary)] py-1">
                <span className="inline-block w-2 h-2 rounded-full bg-[var(--fc-accent)] animate-pulse" />
                <span>Agent running...</span>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-[var(--fc-border)] bg-[var(--fc-bg-surface)] px-3 py-2.5">
        <div className="max-w-3xl mx-auto space-y-2">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((att, idx) => (
                <span
                  key={idx}
                  title={att.path || att.uri}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
                >
                  {att.kind === "directory" && (
                    <Folder className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
                  )}
                  <span className="truncate max-w-[180px]">{att.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    onClick={() => onRemoveAttachment(idx)}
                    className="p-0.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] px-2.5 py-1.5 focus-within:border-[var(--fc-border-focus)] transition-colors">
            <button
              type="button"
              aria-label="Attach file"
              onClick={onAttachFile}
              className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="Ask FREE-CODE to build, edit, or run..."
              aria-label="Message prompt"
              className="flex-1 min-h-[44px] max-h-[140px] py-2.5 bg-transparent text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] resize-none outline-none leading-snug"
            />

            {running ? (
              <button
                type="button"
                aria-label="Stop running task"
                onClick={onInterrupt}
                className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] text-[var(--fc-danger)] border border-[var(--fc-danger)]/40 shrink-0"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Send message"
                disabled={!draft.trim() && attachments.length === 0}
                onClick={submit}
                className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] hover:bg-[var(--fc-accent-hover)] disabled:opacity-40 shrink-0 transition-colors"
              >
                <ArrowUp className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between px-1 text-[12px] text-[var(--fc-text-muted)]">
            <button
              type="button"
              onClick={onOpenModelPicker}
              className="fc-focus-ring rounded px-1.5 py-0.5 hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-secondary)] truncate max-w-[70%]"
            >
              Model: <span className="text-[var(--fc-text-primary)] font-medium">{activeModelLabel}</span>
            </button>
            <span className="hidden sm:inline">Enter to send · Shift+Enter newline</span>
          </div>
        </div>
      </div>
    </div>
  );
};
