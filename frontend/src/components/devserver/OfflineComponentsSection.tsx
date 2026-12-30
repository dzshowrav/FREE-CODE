import React, { useMemo, useState } from "react";
import { Download, HardDrive, Loader2, Package, Sparkles, Trash2 } from "lucide-react";
import { opencodeClient } from "../../api/opencodeClient";
import { nativeBridge, type OfflineComponentItem, type OfflineComponentsSnapshot } from "../../bridge/nativeBridge";
import { triggerHaptic } from "../../utils/haptics";
import { ConfirmActionModal } from "../ui/ConfirmActionModal";

export function formatBytesCompact(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b === 0) return "0 MB";
  if (b < 1024 * 1024) {
    const kb = b / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = b / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export const RECOMMENDED_LAMP_IDS = ["apache2", "php-core", "mariadb", "adminer"] as const;

export async function loadOfflineComponentsSnapshot(): Promise<OfflineComponentsSnapshot | null> {
  try {
    const apiSnap = await opencodeClient.getOfflineComponents();
    if (apiSnap && apiSnap.ok && (apiSnap.components.length > 0 || apiSnap.schemaVersion >= 3)) {
      return apiSnap;
    }
  } catch {
    // Fallback to direct Android JS bridge
  }
  return nativeBridge.listOfflineComponents();
}

export async function runExtractOfflineComponent(id: string) {
  try {
    const res = await opencodeClient.extractOfflineComponent(id);
    if (res && (res.ok || (res.error && !res.error.includes("unavailable")))) {
      return res;
    }
  } catch {
    // Fallback to direct Android JS bridge
  }
  return nativeBridge.extractOfflineComponent(id);
}

export async function runRemoveOfflineComponent(id: string) {
  try {
    const res = await opencodeClient.removeOfflineComponent(id);
    if (res && (res.ok || (res.error && !res.error.includes("unavailable")))) {
      return res;
    }
  } catch {
    // Fallback to direct Android JS bridge
  }
  return nativeBridge.removeOfflineComponent(id);
}

const CATEGORY_ORDER: Array<{ id: string; label: string }> = [
  { id: "webserver", label: "Web Servers" },
  { id: "php", label: "PHP Core" },
  { id: "database", label: "Databases" },
  { id: "dbui", label: "DB Controllers" },
];

interface OfflineComponentsSectionProps {
  snapshot: OfflineComponentsSnapshot | null;
  compact?: boolean;
  onRefresh: () => Promise<void> | void;
  onDownloadFallback?: (componentId: string) => Promise<void> | void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const OfflineComponentsSection: React.FC<OfflineComponentsSectionProps> = ({
  snapshot,
  compact = false,
  onRefresh,
  onDownloadFallback,
  onToast,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [batchPct, setBatchPct] = useState(0);
  const [removeTarget, setRemoveTarget] = useState<OfflineComponentItem | null>(null);

  const visibleComponents = useMemo(
    () => (snapshot?.components ?? []).filter((c) => !c.hidden && c.category !== "browser"),
    [snapshot],
  );

  const pendingRecommended = useMemo(
    () =>
      RECOMMENDED_LAMP_IDS.map((id) => visibleComponents.find((c) => c.id === id))
        .filter((c): c is OfflineComponentItem => Boolean(c && c.bundledInApk && !c.installed)),
    [visibleComponents],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, OfflineComponentItem[]>();
    for (const c of visibleComponents) {
      const key = CATEGORY_ORDER.some((g) => g.id === c.category) ? c.category : "other";
      const list = map.get(key) ?? [];
      list.push(c);
      map.set(key, list);
    }
    return map;
  }, [visibleComponents]);

  if (!snapshot || visibleComponents.length === 0) return null;

  const notify = (msg: string, tone: "info" | "success" | "caution" | "danger" = "info") =>
    onToast?.(msg, tone);

  const handleExtractOne = async (comp: OfflineComponentItem) => {
    setBusyId(comp.id);
    setBatchLabel(`Extracting ${comp.label}...`);
    setBatchPct(35);
    triggerHaptic("confirm");
    try {
      const res = await runExtractOfflineComponent(comp.id);
      if (res.ok) {
        setBatchPct(100);
        notify(
          res.alreadyInstalled
            ? `${comp.label} is already installed.`
            : `Extracted ${comp.label} (${formatBytesCompact(res.extractedBytes ?? comp.uncompressedBytes)})`,
          "success",
        );
        await onRefresh();
      } else {
        notify(res.error || `Failed to extract ${comp.label}`, "danger");
      }
    } finally {
      setBusyId(null);
      setBatchLabel(null);
      setBatchPct(0);
    }
  };

  const handleExtractRecommended = async () => {
    if (pendingRecommended.length === 0) return;
    setBusyId("recommended");
    triggerHaptic("confirm");
    let okCount = 0;
    try {
      for (let i = 0; i < pendingRecommended.length; i++) {
        const comp = pendingRecommended[i];
        setBatchLabel(`Extracting ${comp.label} (${i + 1}/${pendingRecommended.length})...`);
        setBatchPct(Math.round(((i + 0.5) / pendingRecommended.length) * 100));
        const res = await runExtractOfflineComponent(comp.id);
        if (!res.ok) {
          notify(res.error || `Failed on ${comp.label}`, "danger");
          break;
        }
        okCount++;
      }
      if (okCount > 0) {
        setBatchPct(100);
        notify(`Extracted ${okCount} recommended component${okCount === 1 ? "" : "s"}!`, "success");
        await onRefresh();
      }
    } finally {
      setBusyId(null);
      setBatchLabel(null);
      setBatchPct(0);
    }
  };

  const confirmRemove = async () => {
    const target = removeTarget;
    setRemoveTarget(null);
    if (!target) return;
    setBusyId(target.id);
    triggerHaptic("confirm");
    try {
      const res = await runRemoveOfflineComponent(target.id);
      if (res.ok) {
        notify(
          `Removed ${target.label} · freed ${formatBytesCompact(res.freedBytes ?? target.installedBytes)}. DB data & projects kept safe.`,
          "success",
        );
        await onRefresh();
      } else {
        notify(res.error || `Could not remove ${target.label}`, "danger");
      }
    } finally {
      setBusyId(null);
    }
  };

  const totalInstalledBytes = snapshot.totalInstalledBytes ?? 0;

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <Package className={`${compact ? "w-3.5 h-3.5" : "w-4 h-4"} text-[var(--fc-accent)] shrink-0`} />
          <span className={`${compact ? "text-[10.5px] uppercase tracking-wide font-semibold text-[var(--fc-text-muted)]" : "text-[14px] font-semibold text-[var(--fc-text-primary)]"}`}>
            Offline Components
          </span>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[9.5px] font-semibold text-[var(--fc-text-secondary)]">
          <HardDrive className="w-2.5 h-2.5" />
          Disk: {formatBytesCompact(totalInstalledBytes)}
        </span>
      </div>

      {pendingRecommended.length > 0 && (
        <button
          type="button"
          disabled={busyId !== null}
          onClick={() => void handleExtractRecommended()}
          className="fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[10.5px] font-semibold disabled:opacity-60"
        >
          {busyId === "recommended" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          Extract Recommended (PHP + MariaDB)
        </button>
      )}

      {batchLabel && (
        <div className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] p-2 space-y-1">
          <div className="flex items-center justify-between text-[10px] font-medium text-[var(--fc-text-primary)]">
            <span className="truncate">{batchLabel}</span>
            <span className="fc-mono">{batchPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--fc-bg-hover)] overflow-hidden">
            <div className="h-full bg-[var(--fc-accent)] transition-all duration-200" style={{ width: `${batchPct}%` }} />
          </div>
        </div>
      )}

      <div className={compact ? "space-y-2" : "space-y-2.5"}>
        {CATEGORY_ORDER.filter((g) => (grouped.get(g.id)?.length ?? 0) > 0).map((group) => (
          <div key={group.id} className="space-y-1">
            <div className="text-[9.5px] font-semibold uppercase tracking-wide text-[var(--fc-text-muted)]">
              {group.label}
            </div>
            <div className={compact ? "space-y-1" : "grid grid-cols-1 sm:grid-cols-2 gap-1.5"}>
              {(grouped.get(group.id) ?? []).map((comp) => {
                const isBusy = busyId === comp.id;
                const sizeLabel = formatBytesCompact(comp.installed ? comp.installedBytes || comp.uncompressedBytes : comp.uncompressedBytes || comp.compressedBytes);
                const blocked = comp.blockedBy.length > 0;
                return (
                  <div
                    key={comp.id}
                    className="rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-elevated)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          comp.installed ? "bg-emerald-500" : "bg-[var(--fc-text-muted)]/40"
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[var(--fc-text-primary)] truncate">
                          {comp.label}
                        </div>
                        <div className="text-[9.5px] fc-mono text-[var(--fc-text-muted)] truncate">
                          {comp.installed
                            ? blocked
                              ? `${sizeLabel} · used by ${comp.blockedBy.join(", ")}`
                              : `${sizeLabel} · installed`
                            : comp.bundledInApk
                              ? `Offline · ${sizeLabel}`
                              : "Online download"}
                        </div>
                      </div>
                    </div>

                    {comp.installed ? (
                      comp.managed ? (
                        <button
                          type="button"
                          disabled={busyId !== null || blocked}
                          title={blocked ? `Required by: ${comp.blockedBy.join(", ")}` : `Remove ${comp.label}`}
                          onClick={() => setRemoveTarget(comp)}
                          className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-danger)]/35 bg-[var(--fc-danger-soft)] text-[var(--fc-danger)] text-[10px] font-semibold shrink-0 disabled:opacity-40"
                        >
                          {isBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Trash2 className="w-2.5 h-2.5" />}
                          Remove
                        </button>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-emerald-500/15 text-emerald-500 text-[9.5px] font-semibold shrink-0">
                          Ready
                        </span>
                      )
                    ) : comp.bundledInApk ? (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleExtractOne(comp)}
                        className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[var(--fc-accent)] text-[10px] font-semibold shrink-0 disabled:opacity-50"
                      >
                        {isBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Package className="w-2.5 h-2.5" />}
                        Extract · {sizeLabel}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId !== null || !onDownloadFallback}
                        onClick={() => {
                          if (!onDownloadFallback) return;
                          setBusyId(comp.id);
                          void Promise.resolve(onDownloadFallback(comp.id)).finally(() => setBusyId(null));
                        }}
                        className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[var(--fc-text-primary)] text-[10px] font-semibold shrink-0 disabled:opacity-50"
                      >
                        {isBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Download className="w-2.5 h-2.5" />}
                        Download
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <ConfirmActionModal
        open={Boolean(removeTarget)}
        title={`Remove ${removeTarget?.label ?? "component"}?`}
        description={`Frees ${formatBytesCompact(removeTarget?.installedBytes || removeTarget?.uncompressedBytes || 0)}. DB data & projects stay safe.`}
        tone="caution"
        primaryLabel="Remove Component"
        primaryTone="danger"
        onCancel={() => setRemoveTarget(null)}
        onPrimary={() => void confirmRemove()}
      />
    </div>
  );
};
