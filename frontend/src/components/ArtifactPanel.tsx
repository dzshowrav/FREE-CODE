import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Code2,
  Eye,
  FileCode2,
  Folder,
  GitCompare,
  PackageCheck,
  Paperclip,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { ArtifactContent, ArtifactInfo, FileDiffInfo, FsEntry } from "../types/opencode";
import { SegmentedControl } from "./ui/SegmentedControl";
import { FullScreenView } from "./ui/FullScreenView";
import { PresentedFilesCard, type PresentedFileItem } from "./PresentedFilesCard";

export interface LocalPreviewArtifact {
  id: string;
  title: string;
  lang: string;
  code: string;
}

interface ArtifactPanelProps {
  open: boolean;
  onClose: () => void;
  initialTab?: "artifacts" | "outputs" | "diffs" | "files";
  diffs: FileDiffInfo[];
  presentedFiles?: PresentedFileItem[];
  onPreviewPresentedFile?: (file: PresentedFileItem) => void;
  onRemovePresentedFile?: (file: PresentedFileItem) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
  files: FsEntry[];
  currentBrowseDir: string;
  activeRootPath?: string;
  selectedFileContent: string | null;
  selectedFilePath: string | null;
  artifacts: ArtifactInfo[];
  activeArtifact: ArtifactContent | null;
  localPreview: LocalPreviewArtifact | null;
  onClearLocalPreview: () => void;
  onBrowseDir: (dirPath: string) => void;
  onSearchFiles: (query: string) => void;
  onSelectFile: (path: string) => void;
  onAttachWorkspacePath?: (entry: FsEntry) => void;
  onSelectArtifact: (id: string) => void;
  onDeleteArtifact: (id: string) => void;
  onPublishLocalPreview?: (preview: LocalPreviewArtifact) => void;
  onRefresh: () => void;
}

const DiffViewer: React.FC<{ diffs: FileDiffInfo[] }> = ({ diffs }) => {
  if (diffs.length === 0) {
    return (
      <div className="py-10 text-center text-[13px] text-[var(--fc-text-muted)]">
        No file edits recorded in this session yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {diffs.map((d, idx) => (
        <div
          key={`${d.file}-${idx}`}
          className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--fc-border-subtle)] bg-[var(--fc-bg-surface)]">
            <span className="fc-mono text-[12px] font-medium text-[var(--fc-text-primary)] truncate">
              {d.file}
            </span>
            <div className="flex items-center gap-2 text-[11px] fc-mono shrink-0">
              <span className="text-[var(--fc-diff-add-text)]">+{d.additions}</span>
              <span className="text-[var(--fc-diff-del-text)]">-{d.deletions}</span>
            </div>
          </div>
          <div className="fc-selectable fc-mono text-[12px] leading-relaxed overflow-x-auto py-1">
            {d.patch.split("\n").map((line, i) => {
              const isAdd = line.startsWith("+") && !line.startsWith("+++");
              const isDel = line.startsWith("-") && !line.startsWith("---");
              const cls = isAdd
                ? "bg-[var(--fc-diff-add-bg)] text-[var(--fc-diff-add-text)]"
                : isDel
                  ? "bg-[var(--fc-diff-del-bg)] text-[var(--fc-diff-del-text)]"
                  : "text-[var(--fc-text-secondary)]";
              return (
                <div key={i} className={`px-3 whitespace-pre ${cls}`}>
                  {line || " "}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

function buildPreviewHtml(code: string, lang: string): string {
  const lower = lang.toLowerCase();
  if (lower === "html" || lower === "htm") return code;
  if (lower === "svg") {
    return `<!doctype html><html><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#0e1116;color:#e9eef5;">${code}</body></html>`;
  }
  return `<!doctype html><html><body style="margin:0;padding:16px;font-family:system-ui,sans-serif;background:#0e1116;color:#e9eef5;"><pre style="white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,monospace;font-size:13px;">${code
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")}</pre></body></html>`;
}

export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({
  open,
  onClose,
  initialTab = "artifacts",
  diffs,
  presentedFiles = [],
  onPreviewPresentedFile,
  onRemovePresentedFile,
  onToast,
  files,
  currentBrowseDir,
  activeRootPath,
  selectedFileContent,
  selectedFilePath,
  artifacts,
  activeArtifact,
  localPreview,
  onClearLocalPreview,
  onBrowseDir,
  onSearchFiles,
  onSelectFile,
  onAttachWorkspacePath,
  onSelectArtifact,
  onDeleteArtifact,
  onPublishLocalPreview,
  onRefresh,
}) => {
  const [tab, setTab] = useState<"artifacts" | "outputs" | "diffs" | "files">(initialTab);
  const [artifactViewMode, setArtifactViewMode] = useState<"preview" | "source">("preview");
  const [fileQuery, setFileQuery] = useState("");
  const [isLargeScreen, setIsLargeScreen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 900 : false,
  );

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const onResize = () => setIsLargeScreen(window.innerWidth >= 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  if (!open) return null;

  const parentDir = currentBrowseDir.includes("/")
    ? currentBrowseDir.split("/").slice(0, -1).join("/")
    : "";

  const activeServerEntryHtml =
    activeArtifact &&
    (activeArtifact.files[activeArtifact.info.entry] || Object.values(activeArtifact.files)[0] || "");

  const content = (
    <div className="flex flex-col h-full min-h-0 space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <SegmentedControl
            ariaLabel="Artifact panel view"
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            options={[
              {
                value: "artifacts",
                label: `Artifacts (${artifacts.length + (localPreview ? 1 : 0)})`,
                icon: <Sparkles className="w-3.5 h-3.5" />,
              },
              {
                value: "outputs",
                label: `Outputs (${presentedFiles.length})`,
                icon: <PackageCheck className="w-3.5 h-3.5" />,
              },
              {
                value: "diffs",
                label: `Diffs (${diffs.length})`,
                icon: <GitCompare className="w-3.5 h-3.5" />,
              },
              {
                value: "files",
                label: `Files (${files.length})`,
                icon: <Folder className="w-3.5 h-3.5" />,
              },
            ]}
          />
        </div>
        <button
          type="button"
          aria-label="Refresh artifacts"
          onClick={onRefresh}
          className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] shrink-0"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      <div className="fc-scroll flex-1 pb-4">
        {tab === "artifacts" ? (
          <div className="space-y-3">
            {localPreview && (
              <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-accent)]/40 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--fc-border-subtle)] bg-[var(--fc-bg-surface)]">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                      {localPreview.title}
                    </div>
                    <div className="text-[11px] fc-mono text-[var(--fc-text-muted)]">
                      {localPreview.lang} · scratch preview
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setArtifactViewMode((m) => (m === "preview" ? "source" : "preview"))
                      }
                      className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] font-medium text-[var(--fc-text-primary)]"
                    >
                      {artifactViewMode === "preview" ? (
                        <>
                          <Code2 className="w-3 h-3" /> Source
                        </>
                      ) : (
                        <>
                          <Eye className="w-3 h-3" /> Preview
                        </>
                      )}
                    </button>
                    {onPublishLocalPreview && (
                      <button
                        type="button"
                        onClick={() => onPublishLocalPreview(localPreview)}
                        className="fc-focus-ring px-2 py-1 rounded bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/40 text-[11px] font-medium text-[var(--fc-accent)]"
                      >
                        Save
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Close scratch artifact"
                      onClick={onClearLocalPreview}
                      className="fc-focus-ring p-1 text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {artifactViewMode === "preview" ? (
                  <iframe
                    title={localPreview.title}
                    sandbox="allow-scripts"
                    srcDoc={buildPreviewHtml(localPreview.code, localPreview.lang)}
                    className="w-full h-72 bg-[#0e1116] border-0"
                  />
                ) : (
                  <pre className="fc-selectable fc-mono text-[12px] p-3 max-h-72 overflow-auto whitespace-pre">
                    {localPreview.code}
                  </pre>
                )}
              </div>
            )}

            {artifacts.length === 0 && !localPreview ? (
              <div className="py-10 text-center text-[13px] text-[var(--fc-text-muted)] space-y-1">
                <div>No published artifacts yet.</div>
                <div className="text-[12px]">
                  Tap &ldquo;Preview / Artifact&rdquo; on any HTML, SVG, or code block in chat.
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {artifacts.map((art) => {
                  const selected = activeArtifact?.info.id === art.id;
                  return (
                    <div
                      key={art.id}
                      className={`rounded-[var(--fc-radius-md)] border overflow-hidden ${
                        selected
                          ? "bg-[var(--fc-accent-soft)]/40 border-[var(--fc-accent)]/45"
                          : "bg-[var(--fc-bg-tool)] border-[var(--fc-border)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => onSelectArtifact(art.id)}
                          className="fc-focus-ring flex-1 min-w-0 text-left"
                        >
                          <div className="text-[13.5px] font-medium text-[var(--fc-text-primary)] truncate">
                            {art.title}
                          </div>
                          <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] truncate">
                            {art.entry} · {art.provider}
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete artifact ${art.title}`}
                          onClick={() => onDeleteArtifact(art.id)}
                          className="fc-tap-target fc-focus-ring p-1.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {selected && activeArtifact && (
                        <div className="border-t border-[var(--fc-border-subtle)] bg-[var(--fc-bg-canvas)]">
                          {activeArtifact.info.entry.endsWith(".html") ||
                          activeArtifact.info.entry.endsWith(".svg") ? (
                            <iframe
                              title={activeArtifact.info.title}
                              sandbox="allow-scripts"
                              srcDoc={buildPreviewHtml(
                                activeServerEntryHtml || "",
                                activeArtifact.info.entry.endsWith(".svg") ? "svg" : "html",
                              )}
                              className="w-full h-72 border-0 bg-[#0e1116]"
                            />
                          ) : (
                            <pre className="fc-selectable fc-mono text-[12px] p-3 max-h-72 overflow-auto whitespace-pre">
                              {activeServerEntryHtml}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : tab === "outputs" ? (
          <div className="space-y-3">
            {presentedFiles.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[var(--fc-text-muted)] space-y-1">
                <div>No presented output files yet.</div>
                <div className="text-[12px]">
                  Files shared via the AI <span className="fc-mono">present_files</span> tool appear here live.
                </div>
              </div>
            ) : (
              <PresentedFilesCard
                files={presentedFiles}
                onPreview={onPreviewPresentedFile}
                onRemove={onRemovePresentedFile}
                onToast={onToast}
              />
            )}
          </div>
        ) : tab === "diffs" ? (
          <DiffViewer diffs={diffs} />
        ) : (
          <div className="space-y-3">
            {/* Subdirectory navigation + file search */}
            <div className="flex items-center gap-2">
              {currentBrowseDir && (
                <button
                  type="button"
                  onClick={() => onBrowseDir(parentDir)}
                  className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)] shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Up</span>
                </button>
              )}
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[var(--fc-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={fileQuery}
                  onChange={(e) => {
                    const v = e.target.value;
                    setFileQuery(v);
                    if (v.trim()) {
                      onSearchFiles(v.trim());
                    } else {
                      onBrowseDir(currentBrowseDir);
                    }
                  }}
                  placeholder="Search workspace files..."
                  aria-label="Search workspace files"
                  className="fc-focus-ring w-full min-h-[38px] pl-8 pr-3 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
                />
              </div>
            </div>

            {!fileQuery.trim() && (currentBrowseDir || activeRootPath) && (
              <div className="text-[11px] fc-mono text-[var(--fc-text-muted)] px-1 truncate">
                {currentBrowseDir ? `${activeRootPath || ""}/${currentBrowseDir}` : activeRootPath}
              </div>
            )}

            <div className="space-y-1">
              {files.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
                  Directory is empty
                </div>
              ) : (
                files.map((f) => (
                  <div
                    key={f.path}
                    className={`flex items-center gap-1 rounded-[var(--fc-radius-sm)] border ${
                      selectedFilePath === f.path
                        ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40"
                        : "bg-[var(--fc-bg-tool)] border-[var(--fc-border-subtle)] hover:bg-[var(--fc-bg-hover)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (f.type === "directory") {
                          setFileQuery("");
                          onBrowseDir(f.path);
                        } else {
                          onSelectFile(f.path);
                        }
                      }}
                      className="fc-tap-target fc-focus-ring flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 text-left"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {f.type === "directory" ? (
                          <Folder className="w-4 h-4 text-[var(--fc-caution)] shrink-0" />
                        ) : (
                          <FileCode2 className="w-4 h-4 text-[var(--fc-text-secondary)] shrink-0" />
                        )}
                        <span className="fc-mono text-[13px] text-[var(--fc-text-primary)] truncate">
                          {f.name}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        {typeof f.size === "number" && (
                          <span className="text-[11px] fc-mono text-[var(--fc-text-muted)]">
                            {f.size} B
                          </span>
                        )}
                        {f.type === "directory" && (
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--fc-text-muted)]" />
                        )}
                      </span>
                    </button>

                    {onAttachWorkspacePath && (
                      <button
                        type="button"
                        aria-label={`Attach ${f.name}`}
                        onClick={() => onAttachWorkspacePath(f)}
                        className="fc-tap-target fc-focus-ring px-2.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-accent)] shrink-0"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {selectedFilePath && selectedFileContent !== null && (
              <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] overflow-hidden">
                <div className="px-3 py-2 border-b border-[var(--fc-border-subtle)] fc-mono text-[12px] text-[var(--fc-text-primary)] truncate">
                  {selectedFilePath}
                </div>
                <pre className="fc-selectable fc-mono text-[12px] p-3 overflow-x-auto max-h-64 fc-scroll whitespace-pre">
                  {selectedFileContent}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (!isLargeScreen) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="Artifacts, Diffs & Files"
        subtitle="Live HTML/code previews, edits & recursive explorer"
        headerActions={
          <button
            type="button"
            aria-label="Refresh artifacts"
            onClick={onRefresh}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] shrink-0"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
      >
        {content}
      </FullScreenView>
    );
  }

  return (
    <aside
      aria-label="Artifacts and workspace panel"
      className="w-[400px] xl:w-[460px] shrink-0 h-full border-l border-[var(--fc-border)] bg-[var(--fc-bg-surface)] flex flex-col"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--fc-border-subtle)]">
        <span className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
          Artifacts & Workspace
        </span>
        <button
          type="button"
          aria-label="Close panel"
          onClick={onClose}
          className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0 p-4">{content}</div>
    </aside>
  );
};
