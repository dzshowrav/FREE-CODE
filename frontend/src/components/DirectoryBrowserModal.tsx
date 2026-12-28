import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Folder, FolderPlus, HardDrive, RefreshCw } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { nativeBridge } from "../bridge/nativeBridge";
import { Modal } from "./ui/Modal";

interface DirectoryBrowserModalProps {
  open: boolean;
  initialPath: string;
  sdCards?: string[];
  onClose: () => void;
  onSelect: (path: string, name: string) => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const DirectoryBrowserModal: React.FC<DirectoryBrowserModalProps> = ({
  open,
  initialPath,
  sdCards = [],
  onClose,
  onSelect,
  onToast,
}) => {
  const [currentPath, setCurrentPath] = useState(initialPath || "/storage/emulated/0");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [dirs, setDirs] = useState<Array<{ name: string; path: string }>>([]);
  const [quickRoots, setQuickRoots] = useState<Array<{ label: string; path: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");

  const loadDir = useCallback(async (target: string) => {
    setLoading(true);
    setError(null);
    try {
      const apiRes = await opencodeClient.browseWorkspaceDirs(target);
      setCurrentPath(apiRes.path);
      setParentPath(apiRes.parent);
      setDirs(apiRes.dirs || []);
      setQuickRoots(apiRes.quickRoots || []);
    } catch {
      // Fallback directly to Android native bridge when server is offline
      const nativeRes = nativeBridge.listLocalDirectory(target);
      setCurrentPath(nativeRes.path || target);
      setParentPath(nativeRes.parent && nativeRes.parent !== nativeRes.path ? nativeRes.parent : null);
      setDirs(
        (nativeRes.entries || [])
          .filter((e) => e.kind === "directory")
          .map((e) => ({ name: e.name, path: e.path })),
      );
      setQuickRoots([
        { label: "Internal Storage", path: "/storage/emulated/0" },
        { label: "Downloads", path: "/storage/emulated/0/Download" },
        ...sdCards.map((p, i) => ({ label: sdCards.length > 1 ? `SD ${i + 1}` : "SD Card", path: p })),
      ]);
      if (!nativeRes.readable) {
        setError("Directory unreadable — grant Full Storage Access if needed.");
      }
    } finally {
      setLoading(false);
    }
  }, [sdCards]);

  useEffect(() => {
    if (open) {
      setCreating(false);
      setNewFolderName("");
      void loadDir(initialPath || "/storage/emulated/0");
    }
  }, [open, initialPath, loadDir]);

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    const res = nativeBridge.createWorkspaceDirectory(currentPath, clean);
    if (res.ok && res.path) {
      setNewFolderName("");
      setCreating(false);
      onToast?.(`Created folder "${res.name || clean}"`, "success");
      void loadDir(res.path);
    } else {
      onToast?.(res.error || "Could not create folder", "danger");
    }
  };

  const currentName = currentPath.split("/").filter(Boolean).pop() || "storage";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Browse Directories"
      subtitle={currentPath}
    >
      <div className="space-y-3">
        {/* Quick storage jump chips */}
        {quickRoots.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {quickRoots.map((q) => (
              <button
                key={q.path}
                type="button"
                onClick={() => void loadDir(q.path)}
                className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:border-[var(--fc-accent)] hover:text-[var(--fc-accent)]"
              >
                <HardDrive className="w-3 h-3" />
                {q.label}
              </button>
            ))}
          </div>
        )}

        {/* Nav toolbar */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!parentPath}
            onClick={() => parentPath && void loadDir(parentPath)}
            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] text-[var(--fc-text-primary)] disabled:opacity-40"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Up
          </button>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] text-[var(--fc-text-primary)]"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
            New Folder
          </button>
          <button
            type="button"
            aria-label="Refresh directory"
            onClick={() => void loadDir(currentPath)}
            className="ml-auto fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {creating && (
          <form noValidate onSubmit={handleCreateFolder} className="flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name..."
              aria-label="New folder name"
              className="fc-focus-ring flex-1 min-w-0 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)]"
            />
            <button
              type="submit"
              className="fc-focus-ring px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
            >
              Create
            </button>
          </form>
        )}

        {error && (
          <div className="p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[11.5px] text-[var(--fc-caution)]">
            {error}
          </div>
        )}

        <div className="max-h-60 overflow-y-auto fc-scroll space-y-1 border border-[var(--fc-border)] rounded-[var(--fc-radius-md)] p-1.5 bg-[var(--fc-bg-canvas)]">
          {loading ? (
            <div className="py-6 text-center text-[12px] text-[var(--fc-text-muted)]">Loading...</div>
          ) : dirs.length === 0 ? (
            <div className="py-6 text-center text-[12px] text-[var(--fc-text-muted)]">No subfolders</div>
          ) : (
            dirs.map((d) => (
              <button
                key={d.path}
                type="button"
                onClick={() => void loadDir(d.path)}
                className="fc-focus-ring w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--fc-radius-sm)] hover:bg-[var(--fc-accent-soft)] text-left"
              >
                <Folder className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                <span className="text-[12.5px] font-medium text-[var(--fc-text-primary)] truncate">
                  {d.name}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="fc-focus-ring px-3.5 py-2 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12.5px] font-medium text-[var(--fc-text-primary)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSelect(currentPath, currentName);
              onClose();
            }}
            className="fc-focus-ring px-3.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold"
          >
            Select Folder
          </button>
        </div>
      </div>
    </Modal>
  );
};
