import React, { useEffect, useState } from "react";
import { FileCode2, Folder, GitCompare, RefreshCw, X } from "lucide-react";
import type { FileDiffInfo, FsEntry } from "../types/opencode";
import { SegmentedControl } from "./ui/SegmentedControl";
import { BottomSheet } from "./ui/BottomSheet";

interface ArtifactPanelProps {
  open: boolean;
  onClose: () => void;
  diffs: FileDiffInfo[];
  files: FsEntry[];
  selectedFileContent: string | null;
  selectedFilePath: string | null;
  onSelectFile: (path: string) => void;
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

export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({
  open,
  onClose,
  diffs,
  files,
  selectedFileContent,
  selectedFilePath,
  onSelectFile,
  onRefresh,
}) => {
  const [tab, setTab] = useState<"diffs" | "files">("diffs");
  const [isLargeScreen, setIsLargeScreen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 900 : false,
  );

  useEffect(() => {
    const onResize = () => setIsLargeScreen(window.innerWidth >= 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  if (!open) return null;

  const content = (
    <div className="flex flex-col h-full min-h-0 space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <SegmentedControl
            ariaLabel="Artifact panel view"
            value={tab}
            onChange={setTab}
            options={[
              { value: "diffs", label: `Diffs (${diffs.length})`, icon: <GitCompare className="w-3.5 h-3.5" /> },
              { value: "files", label: `Files (${files.length})`, icon: <Folder className="w-3.5 h-3.5" /> },
            ]}
          />
        </div>
        <button
          type="button"
          aria-label="Refresh artifacts"
          onClick={onRefresh}
          className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)]"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      <div className="fc-scroll flex-1 pb-4">
        {tab === "diffs" ? (
          <DiffViewer diffs={diffs} />
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              {files.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
                  Workspace directory is empty
                </div>
              ) : (
                files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => f.type === "file" && onSelectFile(f.path)}
                    className={`fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-sm)] border text-left ${
                      selectedFilePath === f.path
                        ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/40"
                        : "bg-[var(--fc-bg-tool)] border-[var(--fc-border-subtle)] hover:bg-[var(--fc-bg-hover)]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      {f.type === "directory" ? (
                        <Folder className="w-4 h-4 text-[var(--fc-caution)] shrink-0" />
                      ) : (
                        <FileCode2 className="w-4 h-4 text-[var(--fc-text-secondary)] shrink-0" />
                      )}
                      <span className="fc-mono text-[13px] text-[var(--fc-text-primary)] truncate">{f.name}</span>
                    </span>
                    {typeof f.size === "number" && (
                      <span className="text-[11px] fc-mono text-[var(--fc-text-muted)] shrink-0">
                        {f.size} B
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>

            {selectedFilePath && selectedFileContent !== null && (
              <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] overflow-hidden">
                <div className="px-3 py-2 border-b border-[var(--fc-border-subtle)] fc-mono text-[12px] text-[var(--fc-text-primary)]">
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
      <BottomSheet
        open={open}
        onClose={onClose}
        title="Workspace & Diffs"
        subtitle="Generated edits and project files"
      >
        {content}
      </BottomSheet>
    );
  }

  return (
    <aside
      aria-label="Workspace and diffs panel"
      className="w-[380px] xl:w-[440px] shrink-0 h-full border-l border-[var(--fc-border)] bg-[var(--fc-bg-surface)] flex flex-col"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--fc-border-subtle)]">
        <span className="text-[14px] font-semibold text-[var(--fc-text-primary)]">Workspace & Diffs</span>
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
