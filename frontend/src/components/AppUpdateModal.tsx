import React from "react";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { AppUpdateState } from "../types/opencode";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { triggerHaptic } from "../utils/haptics";

interface AppUpdateModalProps {
  open: boolean;
  state: AppUpdateState | null;
  onClose: () => void;
  onCheckNow: () => void;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstall: () => void;
  onOpenInstallPermission: () => void;
  onSkipVersion: (version: string) => void;
  onClearCache?: () => void;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds < 60) return `${Math.round(seconds)}s left`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${s}s left`;
}

function formatPublishedDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  open,
  state,
  onClose,
  onCheckNow,
  onDownload,
  onCancelDownload,
  onInstall,
  onOpenInstallPermission,
  onSkipVersion,
  onClearCache,
}) => {
  if (!open || !state) return null;

  const pct =
    state.assetSize > 0
      ? Math.min(100, Math.max(0, Math.round((state.downloadedBytes / state.assetSize) * 100)))
      : 0;
  const dateLabel = formatPublishedDate(state.publishedAt);
  const hasNewer =
    Boolean(state.latestVersion) &&
    ["available", "downloading", "verifying", "permission_needed", "ready_to_install"].includes(
      state.status,
    );
  const canSkip =
    Boolean(state.latestVersion) &&
    state.status !== "downloading" &&
    state.status !== "verifying" &&
    state.status !== "up_to_date" &&
    state.status !== "idle" &&
    state.latestVersion !== state.skippedVersion;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="FREE-CODE App Update"
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && state.status !== "verifying") {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-[460px] rounded-t-[var(--fc-radius-xl)] sm:rounded-[var(--fc-radius-xl)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)] overflow-hidden fc-animate-enter">
        {/* Header */}
        <div className="flex items-start gap-3 p-4 pb-3 border-b border-[var(--fc-border)]">
          <div className="w-9 h-9 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 flex items-center justify-center shrink-0">
            {state.status === "up_to_date" ? (
              <CheckCircle2 className="w-5 h-5 text-[var(--fc-accent)]" />
            ) : state.status === "error" ? (
              <AlertTriangle className="w-5 h-5 text-[var(--fc-danger)]" />
            ) : (
              <ArrowUpCircle className="w-5 h-5 text-[var(--fc-accent)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-bold text-[var(--fc-text-primary)] truncate">
                {state.status === "up_to_date"
                  ? "You're up to date"
                  : state.status === "checking"
                    ? "Checking for updates…"
                    : state.status === "ready_to_install"
                      ? state.targetEdition
                        ? `Ready to switch to ${state.targetEdition.charAt(0).toUpperCase() + state.targetEdition.slice(1)}`
                        : "Ready to install"
                      : state.status === "permission_needed"
                        ? "Install permission needed"
                        : state.status === "downloading"
                          ? state.targetEdition
                            ? `Downloading ${state.targetEdition.charAt(0).toUpperCase() + state.targetEdition.slice(1)} edition…`
                            : "Downloading update…"
                          : state.status === "verifying"
                            ? "Verifying package…"
                            : state.status === "error"
                              ? "Update error"
                              : state.targetEdition
                                ? `Switching to ${state.targetEdition.charAt(0).toUpperCase() + state.targetEdition.slice(1)} edition`
                                : "Update available"}
              </h2>
              {(state.targetEdition || state.currentEdition) && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-secondary)] text-[10px] font-semibold uppercase tracking-wide">
                  {state.targetEdition || state.currentEdition}
                </span>
              )}
              {state.isPreRelease && state.latestVersion && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[var(--fc-caution)] text-[10px] font-semibold">
                  <Sparkles className="w-2.5 h-2.5" />
                  Pre-release
                </span>
              )}
            </div>

            <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[11.5px] fc-mono text-[var(--fc-text-secondary)]">
              <span>v{state.currentVersion}</span>
              {state.latestVersion && state.latestVersion !== state.currentVersion && (
                <>
                  <span className="text-[var(--fc-text-muted)]">→</span>
                  <span className="font-semibold text-[var(--fc-accent)]">
                    v{state.latestVersion}
                  </span>
                </>
              )}
              {state.assetSize > 0 && hasNewer && (
                <>
                  <span className="text-[var(--fc-text-muted)]">·</span>
                  <span>{formatBytes(state.assetSize)}</span>
                </>
              )}
              {dateLabel && hasNewer && (
                <>
                  <span className="text-[var(--fc-text-muted)]">·</span>
                  <span>{dateLabel}</span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close update dialog"
            onClick={() => {
              triggerHaptic("tap");
              onClose();
            }}
            className="fc-focus-ring p-1.5 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3">
          {/* Verification badge */}
          {hasNewer && (
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11.5px] text-[var(--fc-text-secondary)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
              <span className="truncate">
                {state.assetSha256
                  ? "Signed APK · SHA-256 verified before install"
                  : "Signed APK · Signature verified before install"}
              </span>
            </div>
          )}

          {/* Downloading progress */}
          {state.status === "downloading" && (
            <div className="space-y-1.5">
              <div className="w-full h-2 rounded-full bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--fc-accent)] transition-[width] duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11.5px] fc-mono text-[var(--fc-text-secondary)]">
                <span>
                  {pct}% · {formatBytes(state.downloadedBytes)}
                  {state.assetSize > 0 ? ` / ${formatBytes(state.assetSize)}` : ""}
                </span>
                <span>
                  {state.speedBytesPerSec > 0 ? `${formatBytes(state.speedBytesPerSec)}/s` : ""}
                  {state.etaSeconds >= 0 ? ` · ${formatEta(state.etaSeconds)}` : ""}
                </span>
              </div>
            </div>
          )}

          {/* Verifying spinner */}
          {state.status === "verifying" && (
            <div className="flex items-center gap-2.5 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--fc-accent)] shrink-0" />
              <span>Verifying SHA-256 checksum & signing certificate…</span>
            </div>
          )}

          {/* Permission needed callout */}
          {state.status === "permission_needed" && (
            <div className="p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[12.5px] text-[var(--fc-text-primary)] space-y-1">
              <div className="font-semibold">Allow &ldquo;Install unknown apps&rdquo;</div>
              <p className="text-[12px] text-[var(--fc-text-secondary)] leading-snug">
                Android requires one-time permission so FREE-CODE can open the system installer.
                After turning it on, return here to continue automatically.
              </p>
            </div>
          )}

          {/* Error callout */}
          {state.status === "error" && state.error && (
            <div className="p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/40 text-[12px] text-[var(--fc-danger)] break-words">
              {state.error}
            </div>
          )}

          {/* Changelog */}
          {state.changelog && (hasNewer || state.status === "up_to_date") && (
            <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-hidden">
              <div className="px-3 py-1.5 border-b border-[var(--fc-border)] text-[11px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
                Release Notes
              </div>
              <div className="max-h-[42dvh] overflow-y-auto fc-scroll p-3 text-[12.5px]">
                <MarkdownRenderer text={state.changelog} />
              </div>
            </div>
          )}

          {/* Up to date message */}
          {state.status === "up_to_date" && !state.changelog && (
            <p className="text-[13px] text-[var(--fc-text-secondary)]">
              FREE-CODE v{state.currentVersion} is the latest available release.
            </p>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center gap-2 flex-wrap px-4 py-3 border-t border-[var(--fc-border)] bg-[var(--fc-bg-elevated)]/50">
          {canSkip && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("tap");
                onSkipVersion(state.latestVersion);
                onClose();
              }}
              className="fc-focus-ring px-2.5 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
            >
              Skip v{state.latestVersion}
            </button>
          )}

          {state.cachedApkSize > 0 && onClearCache && state.status !== "downloading" && state.status !== "verifying" && (
            <button
              type="button"
              aria-label="Clear cached update APK"
              title="Clear cached APK"
              onClick={() => {
                triggerHaptic("tap");
                onClearCache();
              }}
              className="fc-focus-ring p-2 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] hover:bg-[var(--fc-danger-soft)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          {state.releaseUrl && (
            <a
              href={state.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="fc-focus-ring inline-flex items-center gap-1 px-2.5 py-2 rounded-[var(--fc-radius-sm)] text-[12px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              GitHub
            </a>
          )}

          <div className="flex-1" />

          {state.status === "downloading" ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("reject");
                onCancelDownload();
              }}
              className="fc-focus-ring px-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-danger-soft)] border border-[var(--fc-danger)]/40 text-[var(--fc-danger)] text-[12.5px] font-semibold"
            >
              Cancel
            </button>
          ) : state.status === "permission_needed" ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("confirm");
                onOpenInstallPermission();
              }}
              className="fc-focus-ring px-3.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold hover:bg-[var(--fc-accent-hover)]"
            >
              Grant Permission
            </button>
          ) : state.status === "ready_to_install" ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("confirm");
                onInstall();
              }}
              className="fc-focus-ring inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold hover:bg-[var(--fc-accent-hover)]"
            >
              <ArrowUpCircle className="w-4 h-4" />
              Install v{state.latestVersion}
            </button>
          ) : state.status === "available" ||
            (state.status === "error" &&
              state.downloadUrl &&
              [
                "download_failed",
                "verify_failed",
                "low_space",
                "range_reset",
                "missing_apk",
                "install_intent_failed",
              ].includes(state.errorCode || "")) ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("confirm");
                onDownload();
              }}
              className="fc-focus-ring inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold hover:bg-[var(--fc-accent-hover)]"
            >
              <Download className="w-4 h-4" />
              {state.status === "error" ? "Retry Download" : "Download & Update"}
            </button>
          ) : (
            <button
              type="button"
              disabled={state.status === "checking" || state.status === "verifying"}
              onClick={() => {
                triggerHaptic("tap");
                onCheckNow();
              }}
              className="fc-focus-ring px-3.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] text-[12.5px] font-semibold hover:bg-[var(--fc-bg-hover)] disabled:opacity-50"
            >
              {state.status === "checking" ? "Checking…" : "Check Again"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
