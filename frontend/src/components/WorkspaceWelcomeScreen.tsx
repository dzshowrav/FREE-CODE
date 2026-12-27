import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Folder,
  FolderSearch,
  HardDrive,
  Pin,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type {
  CloneProgressEvent,
  StorageStatusInfo,
  WorkspaceEntry,
  WorkspaceState,
} from "../types/opencode";
import { opencodeClient } from "../api/opencodeClient";
import { nativeBridge } from "../bridge/nativeBridge";
import { InfinityBrandLogo } from "./ui/InfinityBrandLogo";
import { Modal } from "./ui/Modal";
import { DirectoryBrowserModal } from "./DirectoryBrowserModal";

interface WorkspaceWelcomeScreenProps {
  workspaceState: WorkspaceState;
  storageStatus: StorageStatusInfo;
  canDismiss?: boolean;
  onDismissToChat?: () => void;
  onWorkspaceActivated: (state: WorkspaceState) => void;
  onRequestStorageAccess: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const WorkspaceWelcomeScreen: React.FC<WorkspaceWelcomeScreenProps> = ({
  workspaceState,
  storageStatus,
  canDismiss = false,
  onDismissToChat,
  onWorkspaceActivated,
  onRequestStorageAccess,
  onToast,
}) => {
  const [logoThinking, setLogoThinking] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [openModalOpen, setOpenModalOpen] = useState(false);
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [browserTarget, setBrowserTarget] = useState<"open" | "clone" | null>(null);

  const defaultBase =
    workspaceState.activeRoot ||
    storageStatus.workspaceDir ||
    (storageStatus.sharedPath ? `${storageStatus.sharedPath}/Projects` : "/storage/emulated/0/Projects");

  const [folderName, setFolderName] = useState("my-new-project");
  const [folderPath, setFolderPath] = useState(defaultBase);
  const [opening, setOpening] = useState(false);

  const [repoUrl, setRepoUrl] = useState("");
  const [cloneDest, setCloneDest] = useState(defaultBase);
  const [cloning, setCloning] = useState(false);
  const [cloneProgress, setCloneProgress] = useState<CloneProgressEvent | null>(null);
  const [cloneError, setCloneError] = useState<string | null>(null);

  const [pickerTarget, setPickerTarget] = useState<"open" | "clone" | null>(null);

  // Sync real native Android OpenDocumentTree selection into the active modal field
  useEffect(() => {
    const onRootPicked = (e: Event) => {
      const detail = (e as CustomEvent<{
        ok?: boolean;
        path?: string;
        name?: string;
        error?: string;
      }>).detail;
      if (!detail) return;
      if (!detail.ok || !detail.path) {
        onToast(detail.error || "Could not resolve selected folder path", "caution");
        return;
      }
      if (pickerTarget === "clone") {
        setCloneDest(detail.path);
      } else {
        setFolderPath(detail.path);
        if (detail.name) setFolderName(detail.name);
      }
      onToast(`Root folder selected: "${detail.name || detail.path}"`, "success");
    };
    window.addEventListener("freecode:workspace-root-picked", onRootPicked);
    return () => window.removeEventListener("freecode:workspace-root-picked", onRootPicked);
  }, [pickerTarget, onToast]);

  // Listen to live backend git clone progress SSE events
  useEffect(() => {
    const onCloneProgress = (e: Event) => {
      const detail = (e as CustomEvent<CloneProgressEvent>).detail;
      if (detail) setCloneProgress(detail);
    };
    window.addEventListener("freecode.workspace.clone.progress", onCloneProgress);
    return () => window.removeEventListener("freecode.workspace.clone.progress", onCloneProgress);
  }, []);

  const hasFullStorage = Boolean(storageStatus.granted && storageStatus.writable !== false);
  const workspaces = workspaceState.workspaces || [];
  const visibleWorkspaces = showAll ? workspaces : workspaces.slice(0, 3);

  const triggerFolderPicker = (target: "open" | "clone") => {
    setPickerTarget(target);
    if (window.FreeCodeNative?.openWorkspaceFolderPicker || window.FreeCodeNative?.openSystemFolderPicker) {
      nativeBridge.openWorkspaceFolderPicker();
    } else {
      setBrowserTarget(target);
    }
  };

  const handleConfirmOpenFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawPath = folderPath.trim();
    const rawName = folderName.trim();
    if (!rawPath) {
      onToast("Directory path is required", "caution");
      return;
    }
    setOpening(true);
    try {
      const next = await opencodeClient.openWorkspace({
        name: rawName || undefined,
        path: rawPath,
        createIfMissing: true,
      });
      nativeBridge.setActiveWorkspace(next.activeRoot, next.activeName);
      setOpenModalOpen(false);
      onToast(`Root folder opened: "${next.activeName}"`, "success");
      onWorkspaceActivated(next);
    } catch (err) {
      // Offline fallback to native bridge
      const nativeRes = nativeBridge.setActiveWorkspace(rawPath, rawName || undefined);
      if (nativeRes.ok && nativeRes.path) {
        setOpenModalOpen(false);
        const fallbackState: WorkspaceState = {
          ...workspaceState,
          activeRoot: nativeRes.path,
          activeName: nativeRes.name || rawName || "workspace",
          firstRunCompleted: true,
          lastSelectedAt: Date.now(),
        };
        onToast(`Root folder opened: "${fallbackState.activeName}"`, "success");
        onWorkspaceActivated(fallbackState);
      } else {
        onToast(nativeRes.error || (err as Error).message || "Failed to open folder", "danger");
      }
    } finally {
      setOpening(false);
    }
  };

  const handleConfirmClone = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = repoUrl.trim();
    const dest = cloneDest.trim();
    if (!url || !dest) {
      setCloneError("Repository URL and destination path are required.");
      return;
    }
    setCloneError(null);
    setCloning(true);
    setLogoThinking(true);
    try {
      const res = await opencodeClient.cloneRepository({ url, destDir: dest });
      if (!res.ok || !res.state) {
        setCloneError(res.error || "Clone failed");
        onToast(res.error || "Clone failed", "danger");
        return;
      }
      nativeBridge.setActiveWorkspace(res.state.activeRoot, res.state.activeName);
      setCloneModalOpen(false);
      setRepoUrl("");
      onToast(`Cloned "${res.repoName || res.state.activeName}"`, "success");
      onWorkspaceActivated(res.state);
    } catch (err) {
      const msg = (err as Error).message || "Clone failed";
      setCloneError(msg);
      onToast(msg, "danger");
    } finally {
      setCloning(false);
      setLogoThinking(false);
      setCloneProgress(null);
    }
  };

  const handleSelectWorkspace = async (ws: WorkspaceEntry) => {
    try {
      const next = await opencodeClient.selectWorkspace({ id: ws.id, path: ws.path });
      nativeBridge.setActiveWorkspace(next.activeRoot, next.activeName);
      onToast(`Selected root: "${next.activeName}"`, "success");
      onWorkspaceActivated(next);
    } catch {
      const nativeRes = nativeBridge.setActiveWorkspace(ws.path, ws.name);
      if (nativeRes.ok && nativeRes.path) {
        onWorkspaceActivated({
          ...workspaceState,
          activeRoot: nativeRes.path,
          activeName: nativeRes.name || ws.name,
          firstRunCompleted: true,
        });
        onToast(`Selected root: "${ws.name}"`, "success");
      } else {
        onToast(nativeRes.error || `Cannot access ${ws.path}`, "danger");
      }
    }
  };

  const handleTogglePin = async (ws: WorkspaceEntry) => {
    try {
      const next = await opencodeClient.updateWorkspace(ws.id, { pinned: !ws.pinned });
      onWorkspaceActivated(next);
    } catch (err) {
      onToast((err as Error).message || "Pin update failed", "danger");
    }
  };

  const handleRemoveEntry = async (ws: WorkspaceEntry) => {
    try {
      const next = await opencodeClient.deleteWorkspace(ws.id);
      onWorkspaceActivated(next);
      onToast(`Removed "${ws.name}" from list (files kept on disk)`, "info");
    } catch (err) {
      onToast((err as Error).message || "Remove failed", "danger");
    }
  };

  return (
    <div
      className="min-h-screen w-full bg-[#FAF7F2] text-[#29251F] flex flex-col items-center justify-center px-4 py-8 overflow-y-auto"
      style={{
        paddingTop: "max(32px, env(safe-area-inset-top))",
        paddingBottom: "max(32px, env(safe-area-inset-bottom))",
      }}
    >
      <main className="w-full max-w-[390px] flex flex-col items-center">
        {/* Brand Header & Animated Logo (matches prototype 1:1) */}
        <header className="flex flex-col items-center mb-7 text-center">
          <button
            type="button"
            aria-label="Toggle FREE CODE logo animation"
            onClick={() => setLogoThinking((v) => !v)}
            className="fc-focus-ring rounded-full mb-3.5 cursor-pointer bg-transparent border-0 p-0"
          >
            <InfinityBrandLogo
              width={104}
              showAura
              state={logoThinking || cloning ? "thinking" : "idle"}
            />
          </button>
          <h1 className="text-[20px] font-semibold tracking-[0.03em] text-[#29251F]">
            FREE CODE
          </h1>
        </header>

        {/* Action Buttons Stack (exact prototype proportions) */}
        <div className="w-full flex flex-col gap-[10px]">
          <button
            type="button"
            onClick={() => {
              setFolderPath(defaultBase);
              setOpenModalOpen(true);
            }}
            className="fc-focus-ring w-full h-[40px] px-3.5 rounded-[6px] bg-[#E96824] hover:bg-[#C94F16] active:bg-[#B94412] text-white text-[13.5px] font-medium inline-flex items-center justify-center gap-2 shadow-[0_1px_3px_rgba(233,104,36,0.28)] transition-colors"
          >
            <Folder className="w-4 h-4 shrink-0" />
            Open Folder
          </button>

          <button
            type="button"
            onClick={() => {
              setCloneDest(defaultBase);
              setCloneError(null);
              setCloneModalOpen(true);
            }}
            className="fc-focus-ring w-full h-[40px] px-3.5 rounded-[6px] bg-[#FFFFFF] border border-[#E8DED3] hover:bg-[#FFF0E5] hover:border-[#E96824] active:bg-[#FFE4D1] text-[#29251F] text-[13.5px] font-medium inline-flex items-center justify-center gap-2 shadow-[0_1px_2px_rgba(41,37,31,0.04)] transition-colors"
          >
            <Copy className="w-4 h-4 shrink-0" />
            Clone Repository
          </button>
        </div>

        {/* Compact Full-Storage Access Status / Grant Strip */}
        <div className="w-full mt-3.5">
          {!hasFullStorage ? (
            <div className="w-full rounded-[6px] border border-[#D69A32]/45 bg-[#FFF0E5] px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert className="w-4 h-4 text-[#C94F16] shrink-0" />
                <span className="text-[11.5px] text-[#29251F] leading-tight">
                  Grant full storage access so AI can work across device folders
                </span>
              </div>
              <button
                type="button"
                onClick={onRequestStorageAccess}
                className="fc-focus-ring px-2.5 py-1 rounded-[4px] bg-[#E96824] text-white text-[11px] font-semibold shrink-0 hover:bg-[#C94F16]"
              >
                Grant
              </button>
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setStorageModalOpen(true)}
                className="fc-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#EAE2D9] text-[11px] font-medium text-[#756D64] hover:border-[#E96824]"
              >
                <span className="w-2 h-2 rounded-full bg-[#39845B]" />
                All storage ready
              </button>
            </div>
          )}
        </div>

        {/* Workspaces Section (matches prototype 1:1) */}
        <section className="w-full mt-7 pt-5 border-t border-[#EAE2D9]">
          <h2 className="text-[13px] font-semibold text-[#756D64] mb-2.5">
            Workspaces
          </h2>

          {visibleWorkspaces.length === 0 ? (
            <button
              type="button"
              onClick={() =>
                void handleSelectWorkspace({
                  id: "ws_default",
                  name: "workspace",
                  path: storageStatus.workspaceDir || "/workspace",
                  source: "default",
                  lastOpenedAt: Date.now(),
                  pinned: false,
                  exists: true,
                  writable: true,
                })
              }
              className="fc-focus-ring w-full text-left bg-[#FFFFFF] border border-[#EAE2D9] hover:bg-[#FFF0E5] hover:border-[#E96824] rounded-[6px] px-3.5 py-2.5 shadow-[0_1px_2px_rgba(41,37,31,0.03)]"
            >
              <div className="text-[13.5px] font-medium text-[#29251F] mb-0.5">
                workspace
              </div>
              <div className="text-[12.5px] text-[#756D64] truncate">
                {storageStatus.workspaceDir || "~/workspace"}
              </div>
            </button>
          ) : (
            <div className="flex flex-col gap-2">
              {visibleWorkspaces.map((ws) => {
                const isSelected = ws.path === workspaceState.activeRoot;
                return (
                  <div
                    key={ws.id}
                    className={`flex items-center rounded-[6px] border transition-colors shadow-[0_1px_2px_rgba(41,37,31,0.03)] ${
                      isSelected
                        ? "bg-[#FFE4D1] border-[#E96824]"
                        : "bg-[#FFFFFF] border-[#EAE2D9] hover:bg-[#FFF0E5] hover:border-[#E96824]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectWorkspace(ws)}
                      className="fc-focus-ring flex-1 min-w-0 text-left px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-[13.5px] font-medium text-[#29251F] truncate">
                          {ws.name}
                        </span>
                        {ws.pinned && <Pin className="w-3 h-3 text-[#E96824] shrink-0" />}
                      </div>
                      <div className="text-[12.5px] text-[#756D64] truncate">
                        {ws.path}
                      </div>
                    </button>
                    <div className="flex items-center pr-1.5 gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`${ws.pinned ? "Unpin" : "Pin"} ${ws.name}`}
                        onClick={() => void handleTogglePin(ws)}
                        className="fc-focus-ring p-1.5 rounded text-[#A69B90] hover:text-[#E96824]"
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove workspace ${ws.name}`}
                        onClick={() => void handleRemoveEntry(ws)}
                        className="fc-focus-ring p-1.5 rounded text-[#A69B90] hover:text-[#C94B43]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {workspaces.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="fc-focus-ring block mx-auto mt-3.5 px-2.5 py-1 rounded-[4px] text-[12.5px] font-medium text-[#D65A1C] hover:bg-[#FFF0E5] hover:text-[#C94F16]"
            >
              {showAll ? "Show Less" : "Show More..."}
            </button>
          )}

          {canDismiss && onDismissToChat && (
            <button
              type="button"
              onClick={onDismissToChat}
              className="fc-focus-ring block mx-auto mt-3 px-2.5 py-1 rounded-[4px] text-[12px] font-medium text-[#756D64] hover:text-[#29251F]"
            >
              Back to Chat
            </button>
          )}
        </section>
      </main>

      {/* Open Folder Modal (exact prototype fields + left orange + picker) */}
      <Modal
        open={openModalOpen}
        onClose={() => setOpenModalOpen(false)}
        title="Open Folder"
      >
        <form noValidate onSubmit={(e) => void handleConfirmOpenFolder(e)} className="space-y-3.5">
          <div>
            <label
              htmlFor="fc-ws-folder-name"
              className="block text-[12px] font-medium text-[#756D64] mb-1.5"
            >
              Folder Name
            </label>
            <input
              id="fc-ws-folder-name"
              type="text"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              className="fc-focus-ring w-full bg-[#FFFFFF] border border-[#E8DED3] rounded-[4px] px-2.5 py-2 text-[13px] text-[#29251F]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="fc-ws-folder-path"
                className="text-[12px] font-medium text-[#756D64]"
              >
                Directory Path
              </label>
              <button
                type="button"
                onClick={() => setBrowserTarget("open")}
                className="fc-focus-ring inline-flex items-center gap-1 text-[11px] font-medium text-[#D65A1C] hover:underline"
              >
                <FolderSearch className="w-3 h-3" />
                Browse
              </button>
            </div>
            <div className="flex items-stretch w-full bg-[#FFFFFF] border border-[#E8DED3] focus-within:border-[#E96824] rounded-[4px] overflow-hidden">
              <button
                type="button"
                aria-label="Select root folder from File Manager"
                onClick={() => triggerFolderPicker("open")}
                className="w-[38px] shrink-0 inline-flex items-center justify-center bg-[#E96824] hover:bg-[#C94F16] active:bg-[#B94412] text-white"
              >
                <Plus className="w-4 h-4" strokeWidth={2.5} />
              </button>
              <input
                id="fc-ws-folder-path"
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                className="flex-1 min-w-0 bg-transparent px-2.5 py-2 text-[13px] text-[#29251F] outline-none fc-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setOpenModalOpen(false)}
              className="fc-focus-ring h-[34px] px-3.5 rounded-[6px] bg-[#FFFFFF] border border-[#E8DED3] text-[13px] font-medium text-[#29251F]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={opening}
              className="fc-focus-ring h-[34px] px-3.5 rounded-[6px] bg-[#E96824] hover:bg-[#C94F16] text-white text-[13px] font-medium disabled:opacity-60"
            >
              {opening ? "Opening..." : "Open"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Clone Repository Modal (exact prototype fields + live progress) */}
      <Modal
        open={cloneModalOpen}
        onClose={() => !cloning && setCloneModalOpen(false)}
        title="Clone Repository"
      >
        <form noValidate onSubmit={(e) => void handleConfirmClone(e)} className="space-y-3.5">
          <div>
            <label
              htmlFor="fc-ws-repo-url"
              className="block text-[12px] font-medium text-[#756D64] mb-1.5"
            >
              Repository URL
            </label>
            <input
              id="fc-ws-repo-url"
              type="text"
              placeholder="https://github.com/owner/repo.git"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              className="fc-focus-ring w-full bg-[#FFFFFF] border border-[#E8DED3] rounded-[4px] px-2.5 py-2 text-[13px] text-[#29251F] fc-mono"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="fc-ws-clone-dest"
                className="text-[12px] font-medium text-[#756D64]"
              >
                Local Destination
              </label>
              <button
                type="button"
                onClick={() => setBrowserTarget("clone")}
                className="fc-focus-ring inline-flex items-center gap-1 text-[11px] font-medium text-[#D65A1C] hover:underline"
              >
                <FolderSearch className="w-3 h-3" />
                Browse
              </button>
            </div>
            <div className="flex items-stretch w-full bg-[#FFFFFF] border border-[#E8DED3] focus-within:border-[#E96824] rounded-[4px] overflow-hidden">
              <button
                type="button"
                aria-label="Select destination folder from File Manager"
                onClick={() => triggerFolderPicker("clone")}
                className="w-[38px] shrink-0 inline-flex items-center justify-center bg-[#E96824] hover:bg-[#C94F16] active:bg-[#B94412] text-white"
              >
                <Plus className="w-4 h-4" strokeWidth={2.5} />
              </button>
              <input
                id="fc-ws-clone-dest"
                type="text"
                value={cloneDest}
                onChange={(e) => setCloneDest(e.target.value)}
                className="flex-1 min-w-0 bg-transparent px-2.5 py-2 text-[13px] text-[#29251F] outline-none fc-mono"
              />
            </div>
          </div>

          {cloneProgress && (
            <div className="space-y-1">
              <div className="w-full h-1.5 rounded-full bg-[#EAE2D9] overflow-hidden">
                <div
                  className="h-full bg-[#E96824] transition-all"
                  style={{ width: `${Math.max(4, Math.min(100, cloneProgress.percent))}%` }}
                />
              </div>
              <div className="text-[11px] fc-mono text-[#756D64] truncate">
                {cloneProgress.line}
              </div>
            </div>
          )}

          {cloneError && (
            <div className="p-2 rounded-[4px] bg-[#C94B43]/10 border border-[#C94B43]/30 text-[11.5px] text-[#C94B43]">
              {cloneError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={cloning}
              onClick={() => setCloneModalOpen(false)}
              className="fc-focus-ring h-[34px] px-3.5 rounded-[6px] bg-[#FFFFFF] border border-[#E8DED3] text-[13px] font-medium text-[#29251F]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={cloning}
              className="fc-focus-ring h-[34px] px-3.5 rounded-[6px] bg-[#E96824] hover:bg-[#C94F16] text-white text-[13px] font-medium disabled:opacity-60"
            >
              {cloning ? "Cloning..." : "Clone"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Storage Access Details Modal */}
      <Modal
        open={storageModalOpen}
        onClose={() => setStorageModalOpen(false)}
        title="Device Storage Access"
        subtitle={`Android API ${storageStatus.apiLevel || "—"}`}
      >
        <div className="space-y-3 text-[12px] text-[#29251F]">
          <div className="flex items-center gap-2 p-2.5 rounded-[6px] bg-[#39845B]/10 border border-[#39845B]/30">
            <CheckCircle2 className="w-4 h-4 text-[#39845B] shrink-0" />
            <span>
              Full storage ready (readable={String(storageStatus.readable ?? true)}, writable=
              {String(storageStatus.writable ?? true)})
            </span>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-[#756D64] flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5" />
              Accessible Roots
            </div>
            <div className="fc-mono text-[11px] bg-[#F3EEE6] rounded p-2 space-y-0.5">
              <div>{storageStatus.sharedPath || "/storage/emulated/0"}</div>
              <div>{storageStatus.homeStoragePath || "~/storage"}</div>
              {(storageStatus.sdCards || []).map((sd) => (
                <div key={sd}>{sd}</div>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-[#756D64]">OS-Restricted (Non-Root Android)</div>
            <div className="fc-mono text-[10.5px] text-[#756D64] bg-[#F3EEE6] rounded p-2 space-y-0.5">
              {(
                storageStatus.osRestricted || [
                  "/data/data/<other-app>",
                  "/storage/emulated/0/Android/data/<other-app> (Android 11+)",
                  "/storage/emulated/0/Android/obb/<other-app> (Android 11+)",
                ]
              ).map((r) => (
                <div key={r}>{r}</div>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onRequestStorageAccess}
              className="fc-focus-ring px-3 py-1.5 rounded-[6px] border border-[#E8DED3] bg-[#FFFFFF] text-[12px] font-medium"
            >
              Manage Permission
            </button>
            <button
              type="button"
              onClick={() => setStorageModalOpen(false)}
              className="fc-focus-ring px-3 py-1.5 rounded-[6px] bg-[#E96824] text-white text-[12px] font-medium"
            >
              Done
            </button>
          </div>
        </div>
      </Modal>

      {/* Custom DZ Ember Directory Browser Fallback */}
      <DirectoryBrowserModal
        open={browserTarget !== null}
        initialPath={browserTarget === "clone" ? cloneDest : folderPath}
        sdCards={storageStatus.sdCards || []}
        onClose={() => setBrowserTarget(null)}
        onSelect={(path, name) => {
          if (browserTarget === "clone") {
            setCloneDest(path);
          } else {
            setFolderPath(path);
            setFolderName(name);
          }
          onToast(`Root folder selected: "${name}"`, "success");
        }}
        onToast={onToast}
      />
    </div>
  );
};
