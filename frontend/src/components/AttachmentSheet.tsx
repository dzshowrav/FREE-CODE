import React, { useEffect, useState } from "react";
import {
  ArrowUpLeft,
  ChevronRight,
  Copy,
  File as FileIcon,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Paperclip,
  ShieldCheck,
} from "lucide-react";
import type { LocalDirListing, PickedAttachment, StorageStatusInfo } from "../types/opencode";
import { nativeBridge } from "../bridge/nativeBridge";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

interface AttachmentSheetProps {
  open: boolean;
  onClose: () => void;
  storageStatus: StorageStatusInfo;
  onAttach: (att: PickedAttachment) => void;
  onError: (msg: string) => void;
}

export const AttachmentSheet: React.FC<AttachmentSheetProps> = ({
  open,
  onClose,
  storageStatus,
  onAttach,
  onError,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : true,
  );
  const [pathInput, setPathInput] = useState("");
  const [browsePath, setBrowsePath] = useState(storageStatus.workspaceDir || "");
  const [listing, setListing] = useState<LocalDirListing | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    const startDir = browsePath || storageStatus.workspaceDir;
    setListing(nativeBridge.listLocalDirectory(startDir));
  }, [open, browsePath, storageStatus.workspaceDir, storageStatus.granted]);

  const handleAttachPath = (rawPath: string) => {
    const trimmed = rawPath.trim();
    if (!trimmed) {
      onError("Enter a file or folder path to attach");
      return;
    }
    const res = nativeBridge.resolveLocalPathAttachment(trimmed);
    if (res.ok && res.attachment) {
      onAttach(res.attachment);
      setPathInput("");
      onClose();
    } else {
      onError(res.error || "Unable to attach path");
    }
  };

  const handleAddToWorkspace = (rawPath: string) => {
    const res = nativeBridge.copyIntoWorkspace(rawPath);
    if (res.ok && res.attachment) {
      onAttach(res.attachment);
      onClose();
    } else if (res.ok) {
      onClose();
    } else {
      onError(res.error || "Unable to copy into workspace");
    }
  };

  const quickRoots = [
    { label: "Workspace", path: storageStatus.workspaceDir },
    { label: "Shared Storage", path: storageStatus.sharedPath },
    { label: "Downloads", path: `${storageStatus.sharedPath}/Download` },
    { label: "~/storage", path: storageStatus.homeStoragePath },
    { label: "Home Dir", path: storageStatus.homeDir },
  ];

  const body = (
    <div className="space-y-4 pb-4">
      {/* Polished Hero Action Cards */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            onClose();
            nativeBridge.openSystemFilePicker();
          }}
          className="fc-focus-ring flex flex-col items-start gap-2 p-3.5 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50 hover:bg-[var(--fc-bg-hover)] text-left"
        >
          <span className="w-9 h-9 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] flex items-center justify-center">
            <Paperclip className="w-4.5 h-4.5 text-[var(--fc-accent)]" />
          </span>
          <div>
            <div className="text-[13.5px] font-semibold text-[var(--fc-text-primary)]">Choose Files</div>
            <div className="text-[11px] text-[var(--fc-text-muted)]">Any type, up to 20 MB</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            nativeBridge.openSystemFolderPicker();
          }}
          className="fc-focus-ring flex flex-col items-start gap-2 p-3.5 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] hover:border-[var(--fc-accent)]/50 hover:bg-[var(--fc-bg-hover)] text-left"
        >
          <span className="w-9 h-9 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] flex items-center justify-center">
            <FolderPlus className="w-4.5 h-4.5 text-[var(--fc-accent)]" />
          </span>
          <div>
            <div className="text-[13.5px] font-semibold text-[var(--fc-text-primary)]">Choose Folder</div>
            <div className="text-[11px] text-[var(--fc-text-muted)]">Mount path or stage files</div>
          </div>
        </button>
      </div>

      {/* Full File Access banner if restricted */}
      {!storageStatus.granted && (
        <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/35 p-3 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <HardDrive className="w-4 h-4 text-[var(--fc-caution)] shrink-0 mt-0.5" />
            <div className="text-[12px] text-[var(--fc-text-primary)]">
              <div className="font-semibold">All-Files Access not granted</div>
              <div className="text-[var(--fc-text-secondary)]">
                Grant full device storage access to browse &amp; attach any file or folder in /storage/emulated/0.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => nativeBridge.requestStorageAccess()}
            className="fc-tap-target fc-focus-ring shrink-0 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12px] font-semibold"
          >
            Grant
          </button>
        </div>
      )}

      {/* Direct Path Entry */}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          handleAttachPath(pathInput);
        }}
        className="space-y-1.5"
      >
        <div className="text-[12px] font-medium text-[var(--fc-text-secondary)]">
          Attach direct file or folder path
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="/storage/emulated/0/Download/..."
            aria-label="Local file or folder path"
            className="fc-focus-ring flex-1 min-h-[44px] px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] fc-mono"
          />
          <button
            type="submit"
            disabled={!pathInput.trim()}
            className="fc-tap-target fc-focus-ring px-3.5 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold disabled:opacity-40"
          >
            Attach
          </button>
        </div>
      </form>

      {/* Quick Storage Roots + Live Directory Browser */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-[var(--fc-text-secondary)]">
            Browse Device & Workspace
          </span>
          {storageStatus.granted && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--fc-accent)]">
              <ShieldCheck className="w-3.5 h-3.5" /> Full access
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {quickRoots.map((root) => (
            <button
              key={root.label}
              type="button"
              onClick={() => setBrowsePath(root.path)}
              className={`fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[11px] font-medium border transition-colors ${
                listing?.path === root.path
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/40"
                  : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)] hover:text-[var(--fc-text-primary)]"
              }`}
            >
              {root.label}
            </button>
          ))}
        </div>

        {listing && (
          <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--fc-border-subtle)] bg-[var(--fc-bg-elevated)]">
              <div className="flex items-center gap-1.5 min-w-0">
                {listing.parent && (
                  <button
                    type="button"
                    aria-label="Up one folder"
                    onClick={() => setBrowsePath(listing.parent)}
                    className="p-1 rounded hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-secondary)] shrink-0"
                  >
                    <ArrowUpLeft className="w-4 h-4" />
                  </button>
                )}
                <span className="fc-mono text-[11px] text-[var(--fc-text-secondary)] truncate">
                  {listing.path}
                </span>
              </div>
              {listing.readable && (
                <button
                  type="button"
                  onClick={() => handleAttachPath(listing.path)}
                  className="fc-focus-ring shrink-0 px-2.5 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] text-[11px] font-semibold"
                >
                  Attach folder
                </button>
              )}
            </div>

            <div className="fc-scroll max-h-52 divide-y divide-[var(--fc-border-subtle)]">
              {!listing.readable ? (
                <div className="px-3 py-5 text-center text-[12px] text-[var(--fc-text-muted)]">
                  Cannot read this directory. Grant All-Files Access or use Choose Files / Choose Folder above.
                </div>
              ) : listing.entries.length === 0 ? (
                <div className="px-3 py-5 text-center text-[12px] text-[var(--fc-text-muted)]">
                  Directory is empty
                </div>
              ) : (
                listing.entries.map((entry) => (
                  <div
                    key={entry.path}
                    className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[var(--fc-bg-hover)]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (entry.kind === "directory") {
                          setBrowsePath(entry.path);
                        } else {
                          handleAttachPath(entry.path);
                        }
                      }}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left py-1"
                    >
                      {entry.kind === "directory" ? (
                        <Folder className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                      ) : (
                        <FileIcon className="w-4 h-4 text-[var(--fc-text-secondary)] shrink-0" />
                      )}
                      <span className="text-[13px] text-[var(--fc-text-primary)] truncate">
                        {entry.name}
                      </span>
                      {entry.kind === "directory" && (
                        <ChevronRight className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0 ml-auto" />
                      )}
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {listing.path !== storageStatus.workspaceDir && (
                        <button
                          type="button"
                          aria-label={`Add ${entry.name} to workspace`}
                          title="Copy into workspace & attach"
                          onClick={() => handleAddToWorkspace(entry.path)}
                          className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Attach ${entry.name}`}
                        onClick={() => handleAttachPath(entry.path)}
                        className="fc-focus-ring shrink-0 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 text-[11px] font-semibold text-[var(--fc-accent)]"
                      >
                        {entry.kind === "directory" ? (
                          <FolderOpen className="w-3.5 h-3.5 inline mr-1" />
                        ) : null}
                        Attach
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="Attach File or Folder"
        subtitle="Attach any file, folder, or local filesystem path (up to 20 MB)"
      >
        {body}
      </FullScreenView>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Attach File or Folder"
      subtitle="Attach any file, folder, or local filesystem path (up to 20 MB)"
      maxWidthClass="max-w-xl"
    >
      {body}
    </Modal>
  );
};
