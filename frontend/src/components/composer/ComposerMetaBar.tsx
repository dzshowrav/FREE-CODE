import React, { useEffect, useId, useRef, useState } from "react";
import { triggerHaptic } from "../../utils/haptics";
import {
  Check,
  ChevronDown,
  GitBranch,
  Monitor,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Shield,
} from "lucide-react";
import { Modal } from "../ui/Modal";

const GoogleShellIcon: React.FC<{ busy: boolean }> = ({ busy }) => {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      aria-hidden="true"
      className={busy ? "fc-google-shell-busy" : ""}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="35%" stopColor="#EA4335" />
          <stop offset="70%" stopColor="#FBBC05" />
          <stop offset="100%" stopColor="#34A853" />
          {busy && (
            <animateTransform
              attributeName="gradientTransform"
              type="rotate"
              from="0 0.5 0.5"
              to="360 0.5 0.5"
              dur="2.2s"
              repeatCount="indefinite"
            />
          )}
        </linearGradient>
      </defs>
      <path
        d="M5 7l6 5-6 5"
        stroke={`url(#${gradId})`}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="12.5"
        y1="17"
        x2="19.5"
        y2="17"
        stroke={`url(#${gradId})`}
        strokeWidth="2.6"
        strokeLinecap="round"
        className="fc-google-shell-cursor"
      />
    </svg>
  );
};

export type ComposerPermissionMode = "full" | "ask" | "readonly";

interface ComposerMetaBarProps {
  environmentLabel: string;
  permissionMode: ComposerPermissionMode;
  onChangePermissionMode: (mode: ComposerPermissionMode) => void;
  gitBranch: string;
  gitBranches: string[];
  gitIsRepo: boolean;
  gitDirty: boolean;
  onCheckoutBranch: (branch: string, create?: boolean) => void;
  onRefreshBranches: () => void;
  running: boolean;
  activeShellCount: number;
  onClickRadial: () => void;
  onOpenEnvironment?: () => void;
}

const PERM_META: Record<
  ComposerPermissionMode,
  { label: string; sub: string; cls: string; Icon: React.FC<{ className?: string }> }
> = {
  full: {
    label: "Full",
    sub: "Auto-approve all tools",
    cls: "text-[#C9853B] border-[#C9853B]/35 bg-[#FBF4EC]",
    Icon: ShieldAlert,
  },
  ask: {
    label: "Ask",
    sub: "Confirm shell, edits & tools",
    cls: "text-[#2563EB] border-[#2563EB]/25 bg-[#EFF6FF]",
    Icon: ShieldCheck,
  },
  readonly: {
    label: "Read Only",
    sub: "Inspect only (blocks edits & shell)",
    cls: "text-[var(--fc-text-secondary)] border-[var(--fc-border)] bg-[var(--fc-bg-surface)]",
    Icon: Shield,
  },
};

export const ComposerMetaBar: React.FC<ComposerMetaBarProps> = ({
  environmentLabel,
  permissionMode,
  onChangePermissionMode,
  gitBranch,
  gitBranches,
  gitIsRepo,
  gitDirty,
  onCheckoutBranch,
  onRefreshBranches,
  running,
  activeShellCount,
  onClickRadial,
  onOpenEnvironment,
}) => {
  const [openMenu, setOpenMenu] = useState<"perm" | "branch" | null>(null);
  const [newBranch, setNewBranch] = useState("");
  const [pendingSwitch, setPendingSwitch] = useState<{ branch: string; create: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const curPerm = PERM_META[permissionMode];
  const PermIcon = curPerm.Icon;
  const isBusy = running || activeShellCount > 0;

  return (
    <div ref={wrapRef} className="relative mt-1.5">
      {/* Custom Upward Popover for Permission Mode */}
      {openMenu === "perm" && (
        <div
          role="listbox"
          aria-label="Permission mode"
          className="absolute left-0 bottom-[calc(100%+6px)] z-40 min-w-[200px] rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] p-1 shadow-[var(--fc-shadow-lg)] space-y-0.5 fc-animate-enter"
        >
          <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            Permissions
          </div>
          {(["full", "ask", "readonly"] as ComposerPermissionMode[]).map((mode) => {
            const meta = PERM_META[mode];
            const selected = mode === permissionMode;
            return (
              <button
                key={mode}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  triggerHaptic("tick");
                  onChangePermissionMode(mode);
                  setOpenMenu(null);
                }}
                className={`fc-focus-ring w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--fc-radius-sm)] text-left transition-colors ${
                  selected
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
                    : "text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
                }`}
              >
                <div>
                  <div className="text-[12px] font-semibold">{meta.label}</div>
                  <div className="text-[10.5px] text-[var(--fc-text-muted)]">{meta.sub}</div>
                </div>
                {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      {/* Custom Upward Popover for Git Branch Switcher */}
      {openMenu === "branch" && (
        <div
          role="listbox"
          aria-label="Git branches"
          className="absolute right-0 bottom-[calc(100%+6px)] z-40 min-w-[220px] max-w-[90vw] rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] p-1.5 shadow-[var(--fc-shadow-lg)] space-y-1 fc-animate-enter"
        >
          <div className="flex items-center justify-between px-2 pt-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
              Branch {gitDirty ? "(dirty)" : ""}
            </span>
          </div>
          {!gitIsRepo ? (
            <div className="px-2 py-2 text-[11.5px] text-[var(--fc-text-muted)]">
              Workspace is not a git repository yet.
            </div>
          ) : (
            <>
              <div className="max-h-40 overflow-y-auto space-y-0.5">
                {gitBranches.map((br) => (
                  <button
                    key={br}
                    type="button"
                    role="option"
                    aria-selected={br === gitBranch}
                    onClick={() => {
                      if (br !== gitBranch && gitDirty) {
                        setPendingSwitch({ branch: br, create: false });
                      } else if (br !== gitBranch) {
                        onCheckoutBranch(br, false);
                      }
                      setOpenMenu(null);
                    }}
                    className={`fc-focus-ring w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] text-[12px] fc-mono text-left ${
                      br === gitBranch
                        ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] font-semibold"
                        : "text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
                    }`}
                  >
                    <span className="truncate">{br}</span>
                    {br === gitBranch && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newBranch.trim();
                  if (!clean) return;
                  onCheckoutBranch(clean, true);
                  setNewBranch("");
                  setOpenMenu(null);
                }}
                className="flex items-center gap-1 pt-1 border-t border-[var(--fc-border-subtle)]"
              >
                <input
                  type="text"
                  value={newBranch}
                  onChange={(e) => setNewBranch(e.target.value)}
                  placeholder="new-branch"
                  aria-label="New git branch name"
                  className="fc-focus-ring flex-1 min-w-0 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
                />
                <button
                  type="submit"
                  aria-label="Create branch"
                  className="fc-focus-ring inline-flex items-center justify-center w-7 h-7 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto fc-scroll-x">
        <button
          type="button"
          onClick={onOpenEnvironment}
          aria-label="Execution environment"
          className="fc-focus-ring h-[26px] px-2.5 rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[11px] font-medium text-[var(--fc-text-secondary)] inline-flex items-center gap-1 shrink-0 shadow-[var(--fc-shadow-sm)]"
        >
          <Monitor className="w-3 h-3 shrink-0" />
          <span>{environmentLabel}</span>
          <ChevronDown className="w-2.5 h-2.5 opacity-70" />
        </button>

        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={openMenu === "perm"}
          aria-label="Change permission mode"
          onClick={() => setOpenMenu((m) => (m === "perm" ? null : "perm"))}
          className={`fc-focus-ring h-[26px] px-2.5 rounded-[var(--fc-radius-pill)] border text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors ${curPerm.cls}`}
        >
          <PermIcon className="w-3 h-3 shrink-0" />
          <span>{curPerm.label}</span>
          <ChevronDown className="w-2.5 h-2.5 opacity-70" />
        </button>

        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={openMenu === "branch"}
          aria-label="Switch git branch"
          onClick={() => {
            if (openMenu !== "branch") onRefreshBranches();
            setOpenMenu((m) => (m === "branch" ? null : "branch"));
          }}
          className="fc-focus-ring h-[26px] px-2.5 rounded-[var(--fc-radius-pill)] border border-[var(--fc-border-subtle)] bg-[var(--fc-bg-secondary)] text-[11px] font-medium text-[var(--fc-text-secondary)] inline-flex items-center gap-1 shrink-0 ml-auto hover:bg-[var(--fc-bg-hover)]"
        >
          <GitBranch className="w-3 h-3 shrink-0" />
          <span className="fc-mono max-w-[96px] truncate">{gitBranch || "no-git"}</span>
          {gitDirty && <span className="w-1.5 h-1.5 rounded-full bg-[var(--fc-accent)] shrink-0" />}
          <ChevronDown className="w-2.5 h-2.5 opacity-70" />
        </button>

        <button
          type="button"
          onClick={onClickRadial}
          aria-label={isBusy ? "View active running tasks" : "Open terminal"}
          className={`fc-focus-ring w-[26px] h-[26px] rounded-full border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] inline-flex items-center justify-center shrink-0 shadow-[var(--fc-shadow-sm)] ${
            isBusy ? "fc-google-shell-btn-busy border-transparent" : ""
          }`}
        >
          <GoogleShellIcon busy={isBusy} />
        </button>
      </div>

      {/* Custom dirty-tree confirmation modal before switching git branches */}
      <Modal
        open={pendingSwitch !== null}
        onClose={() => setPendingSwitch(null)}
        title="Uncommitted changes detected"
        subtitle={pendingSwitch ? `Switch branch to ${pendingSwitch.branch}?` : undefined}
      >
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--fc-text-secondary)]">
            Your working tree has uncommitted changes. Switching branches may fail or carry edits over to{" "}
            <span className="fc-mono font-semibold text-[var(--fc-text-primary)]">
              {pendingSwitch?.branch}
            </span>
            .
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingSwitch(null)}
              className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[13px] font-medium text-[var(--fc-text-primary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (pendingSwitch) onCheckoutBranch(pendingSwitch.branch, pendingSwitch.create);
                setPendingSwitch(null);
              }}
              className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold"
            >
              Switch anyway
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
