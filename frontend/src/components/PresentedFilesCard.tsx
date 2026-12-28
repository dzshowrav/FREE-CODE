import React from "react";
import { Copy, Download, Eye, FileCode2, FileText, Image, Share2, Trash2 } from "lucide-react";
import { nativeBridge } from "../bridge/nativeBridge";
import { opencodeClient } from "../api/opencodeClient";

export interface PresentedFileItem {
  id: string;
  sessionID: string;
  path: string;
  name: string;
  title: string;
  description?: string;
  mime: string;
  sizeBytes: number;
  createdAt: number;
}

interface PresentedFilesCardProps {
  files: PresentedFileItem[];
  onPreview?: (file: PresentedFileItem) => void;
  onRemove?: (file: PresentedFileItem) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function pickIcon(mime: string, name: string) {
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|svg|gif)$/i.test(name)) return Image;
  if (/\.(html?|js|mjs|ts|tsx|css|json|py|php|sh)$/i.test(name)) return FileCode2;
  return FileText;
}

export const PresentedFilesCard: React.FC<PresentedFilesCardProps> = ({
  files,
  onPreview,
  onRemove,
  onToast,
}) => {
  if (!files || files.length === 0) return null;

  return (
    <div className="space-y-2 my-2">
      {files.map((file) => {
        const Icon = pickIcon(file.mime, file.name);
        return (
          <div
            key={file.id}
            className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2 shadow-[var(--fc-shadow-sm)]"
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4 text-[var(--fc-accent)]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                  {file.title || file.name}
                </div>
                <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate">
                  {file.name} · {formatSize(file.sizeBytes)}
                </div>
                {file.description && (
                  <div className="text-[12px] text-[var(--fc-text-secondary)] mt-0.5 line-clamp-2">
                    {file.description}
                  </div>
                )}
              </div>
              {onRemove && (
                <button
                  type="button"
                  aria-label={`Remove output ${file.name}`}
                  onClick={() => onRemove(file)}
                  className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {onPreview && (
                <button
                  type="button"
                  onClick={() => onPreview(file)}
                  className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold"
                >
                  <Eye className="w-3 h-3" />
                  Preview
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const res = nativeBridge.saveFileToDownloads(file.path);
                  if (res.ok) {
                    onToast?.(`Saved to ${res.location}`, "success");
                    return;
                  }
                  try {
                    const ok = await opencodeClient.downloadPresentedFile(file.path, file.name);
                    onToast?.(
                      ok ? `Downloaded ${file.name}` : res.error || "Save failed",
                      ok ? "success" : "caution",
                    );
                  } catch {
                    onToast?.(res.error || "Save failed", "caution");
                  }
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-primary)] text-[11.5px] font-medium"
              >
                <Download className="w-3 h-3" />
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  const ok = nativeBridge.shareLocalFile(file.path, file.mime);
                  if (!ok) {
                    const opened = nativeBridge.openLocalFile(file.path, file.mime);
                    onToast?.(
                      opened ? `Opened ${file.name}` : "Share requires the Android runtime",
                      opened ? "info" : "caution",
                    );
                  }
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-primary)] text-[11.5px] font-medium"
              >
                <Share2 className="w-3 h-3" />
                Share
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await nativeBridge.writeClipboard(file.path);
                  onToast?.(ok ? "Copied file path" : "Copy failed", ok ? "success" : "caution");
                }}
                className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] text-[11.5px] font-medium"
              >
                <Copy className="w-3 h-3" />
                Path
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
