import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Copy,
  FolderOpen,
  Laptop,
  Link2,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Zap,
} from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";
import { CustomSwitch } from "./ui/CustomSwitch";

export type RemoteSyncTab = "machines" | "pair_push" | "spaces_rpc";

interface RemoteSyncModalProps {
  open: boolean;
  initialTab?: RemoteSyncTab;
  activeSessionId?: string | null;
  onClose: () => void;
  onToast: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

export const RemoteSyncModal: React.FC<RemoteSyncModalProps> = ({
  open,
  initialTab = "machines",
  activeSessionId,
  onClose,
  onToast,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 900 : true,
  );
  const [tab, setTab] = useState<RemoteSyncTab>(initialTab);
  const [busy, setBusy] = useState(false);

  // Machines
  const [machines, setMachines] = useState<Array<{ id: string; status: Record<string, unknown> }>>([]);
  const [machineName, setMachineName] = useState("");
  const [machineReachUrl, setMachineReachUrl] = useState("");
  const [inviteJoin, setInviteJoin] = useState<{ name: string; join: string; expires: number } | null>(null);
  const [updateMode, setUpdateMode] = useState<"drain" | "force">("drain");
  const [machineDirPath, setMachineDirPath] = useState("");
  const [machineEntries, setMachineEntries] = useState<Array<{ path: string; type: "file" | "directory" }>>([]);
  const [machineTicket, setMachineTicket] = useState<string>("");

  // Pairing & Push
  const [pairCode, setPairCode] = useState<{ code: string; expires_in: number } | null>(null);
  const [redeemCodeInput, setRedeemCodeInput] = useState("");
  const [pushInfo, setPushInfo] = useState<{
    settings: { paused: boolean; until?: number };
    devices: Array<Record<string, unknown>>;
    sessions: Record<string, { level: "all" | "attention" | "none"; until?: number }>;
  }>({ settings: { paused: false }, devices: [], sessions: {} });

  // Spaces & RPC
  const [spaceName, setSpaceName] = useState("freecode");
  const [spaceKey, setSpaceKey] = useState("");
  const [spaceValue, setSpaceValue] = useState("");
  const [spaceCursor, setSpaceCursor] = useState("");
  const [spaceResult, setSpaceResult] = useState("");
  const [rpcId, setRpcId] = useState("");
  const [rpcMethod, setRpcMethod] = useState("");
  const [rpcInput, setRpcInput] = useState("{}");
  const [rpcResult, setRpcResult] = useState("");

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const refreshMachines = useCallback(async () => {
    setMachines(await opencodeClient.listMachines());
  }, []);

  const refreshPush = useCallback(async () => {
    setPushInfo(await opencodeClient.getPushSettings());
  }, []);

  useEffect(() => {
    if (!open) return;
    if (tab === "machines") void refreshMachines();
    if (tab === "pair_push") void refreshPush();
  }, [open, tab, refreshMachines, refreshPush]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${label} copied`, "success");
    } catch {
      onToast("Copy failed", "caution");
    }
  };

  const content = (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 flex items-center gap-1.5 px-3 py-2 border-b border-[var(--fc-border)] overflow-x-auto">
        {(
          [
            { id: "machines", label: "Machines", icon: Laptop },
            { id: "pair_push", label: "Pair & Push", icon: Bell },
            { id: "spaces_rpc", label: "Spaces & RPC", icon: Zap },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`fc-tap-target fc-focus-ring shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-pill)] text-[12.5px] font-medium border ${
              tab === id
                ? "bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] border-transparent"
                : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto fc-scroll p-3.5 space-y-3">
        {tab === "machines" && (
          <>
            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                  Add / invite remote machine
                </div>
                <button
                  type="button"
                  aria-label="Refresh machines"
                  onClick={() => void refreshMachines()}
                  className="fc-tap-target fc-focus-ring p-1.5 rounded-[var(--fc-radius-md)] text-[var(--fc-text-muted)]"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                value={machineName}
                onChange={(e) => setMachineName(e.target.value)}
                placeholder="Machine name (e.g. gpu-box)"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)]"
              />
              <input
                type="text"
                value={machineReachUrl}
                onChange={(e) => setMachineReachUrl(e.target.value)}
                placeholder="Reach URL (https://... or http://...)"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (!machineName.trim() || !machineReachUrl.trim()) {
                    onToast("Enter machine name and reach URL", "caution");
                    return;
                  }
                  setBusy(true);
                  try {
                    const inv = await opencodeClient.addMachine({
                      name: machineName.trim(),
                      reach: [{ type: "url", url: machineReachUrl.trim() }],
                    });
                    setInviteJoin({ name: inv.name, join: inv.join, expires: inv.expires });
                    setMachineName("");
                    onToast(`Invite created for ${inv.name}`, "success");
                    await refreshMachines();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : "Failed to add machine", "danger");
                  } finally {
                    setBusy(false);
                  }
                }}
                className="fc-tap-target fc-focus-ring w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>Create invite</span>
              </button>
              {inviteJoin && (
                <div className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--fc-text-primary)]">
                      Join string ({inviteJoin.name})
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText(inviteJoin.join, "Join string")}
                      className="fc-focus-ring inline-flex items-center gap-1 text-[11.5px] text-[var(--fc-accent)]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </button>
                  </div>
                  <div className="text-[11px] fc-mono break-all fc-selectable text-[var(--fc-text-secondary)]">
                    {inviteJoin.join}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between px-1">
              <span className="text-[12px] font-medium text-[var(--fc-text-secondary)]">
                Worker update mode
              </span>
              <div className="flex gap-1">
                {(["drain", "force"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setUpdateMode(m)}
                    className={`fc-tap-target fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[11.5px] border ${
                      updateMode === m
                        ? "border-[var(--fc-accent)] text-[var(--fc-accent)] bg-[var(--fc-accent)]/10"
                        : "border-[var(--fc-border)] text-[var(--fc-text-secondary)] bg-[var(--fc-bg-surface)]"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {machines.length === 0 ? (
                <div className="p-4 text-center text-[13px] text-[var(--fc-text-muted)] rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)]">
                  No paired machines yet (requires machines feature flag on server).
                </div>
              ) : (
                machines.map((m) => {
                  const statusType = String(m.status?.type || "unknown");
                  return (
                    <div
                      key={m.id}
                      className="p-3 rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2">
                          <Server className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                          <span className="text-[13.5px] font-medium text-[var(--fc-text-primary)] truncate">
                            {m.id}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] fc-mono text-[var(--fc-text-secondary)]">
                          {statusType}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await opencodeClient.updateMachineWorker(m.id, { mode: updateMode });
                              onToast(`Worker update sent to ${m.id}`, "success");
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : "Update failed", "danger");
                            }
                          }}
                          className="fc-tap-target fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12px] text-[var(--fc-text-primary)]"
                        >
                          Update worker
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await opencodeClient.removeMachine(m.id);
                              onToast(`Removed ${m.id}`, "success");
                              await refreshMachines();
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : "Remove failed", "danger");
                            }
                          }}
                          className="fc-tap-target fc-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--fc-radius-md)] border border-[var(--fc-danger)]/40 text-[12px] text-[var(--fc-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] flex items-center gap-1.5">
                <FolderOpen className="w-4 h-4 text-[var(--fc-text-secondary)]" />
                <span>Remote file browser & ticket</span>
              </div>
              <input
                type="text"
                value={machineDirPath}
                onChange={(e) => setMachineDirPath(e.target.value)}
                placeholder="gpu:/work or gpu:/work/a.png"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] fc-mono text-[var(--fc-text-primary)]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setMachineEntries(await opencodeClient.listMachineDirectory(machineDirPath.trim()));
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : "List failed", "danger");
                    }
                  }}
                  className="fc-tap-target fc-focus-ring flex-1 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)]"
                >
                  List dir
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const t = await opencodeClient.createMachineFileTicket(machineDirPath.trim());
                      setMachineTicket(JSON.stringify(t, null, 2));
                      onToast("File ticket issued", "success");
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : "Ticket failed", "danger");
                    }
                  }}
                  className="fc-tap-target fc-focus-ring flex-1 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)]"
                >
                  File ticket
                </button>
              </div>
              {machineEntries.length > 0 && (
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {machineEntries.map((ent) => (
                    <div
                      key={ent.path}
                      className="text-[11.5px] fc-mono text-[var(--fc-text-secondary)] truncate"
                    >
                      [{ent.type === "directory" ? "DIR" : "FILE"}] {ent.path}
                    </div>
                  ))}
                </div>
              )}
              {machineTicket && (
                <pre className="p-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] text-[11px] fc-mono whitespace-pre-wrap fc-selectable text-[var(--fc-text-secondary)]">
                  {machineTicket}
                </pre>
              )}
            </div>
          </>
        )}

        {tab === "pair_push" && (
          <>
            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2.5">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[var(--fc-accent)]" />
                <span>Device pairing</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const code = await opencodeClient.createPairingCode();
                    setPairCode(code);
                    onToast("Pairing code generated", "success");
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : "Pairing unavailable", "danger");
                  }
                }}
                className="fc-tap-target fc-focus-ring w-full py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold"
              >
                Generate pairing code
              </button>
              {pairCode && (
                <div className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] flex items-center justify-between">
                  <div>
                    <div className="text-[16px] fc-mono font-semibold text-[var(--fc-text-primary)]">
                      {pairCode.code}
                    </div>
                    <div className="text-[11px] text-[var(--fc-text-muted)]">
                      Expires in {pairCode.expires_in}s
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(pairCode.code, "Pairing code")}
                    className="fc-tap-target fc-focus-ring p-2 text-[var(--fc-accent)]"
                    aria-label="Copy pairing code"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={redeemCodeInput}
                  onChange={(e) => setRedeemCodeInput(e.target.value)}
                  placeholder="Redeem code..."
                  className="flex-1 min-w-0 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] fc-mono text-[var(--fc-text-primary)]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await opencodeClient.redeemPairingCode(redeemCodeInput.trim());
                      setRedeemCodeInput("");
                      onToast("Pairing code redeemed", "success");
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : "Invalid code", "danger");
                    }
                  }}
                  className="fc-tap-target fc-focus-ring px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)]"
                >
                  Redeem
                </button>
              </div>
            </div>

            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-3">
              <CustomSwitch
                checked={pushInfo.settings.paused}
                onChange={async (paused) => {
                  try {
                    await opencodeClient.setPushGlobalSettings({ paused });
                    onToast(paused ? "Push paused" : "Push resumed", "success");
                    await refreshPush();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : "Update failed", "danger");
                  }
                }}
                label="Pause all push notifications"
                description="Pause or resume notifications across all registered devices"
              />

              {activeSessionId && (
                <div className="pt-2 border-t border-[var(--fc-border-subtle)] space-y-1.5">
                  <div className="text-[11.5px] text-[var(--fc-text-secondary)]">
                    Active session bell override
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {(["all", "attention", "none"] as const).map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={async () => {
                          try {
                            await opencodeClient.setPushSessionBell(activeSessionId, { level });
                            onToast(`Session bell: ${level}`, "success");
                            await refreshPush();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : "Failed", "danger");
                          }
                        }}
                        className={`fc-tap-target fc-focus-ring px-3 py-1 rounded-[var(--fc-radius-pill)] text-[12px] border ${
                          pushInfo.sessions[activeSessionId]?.level === level
                            ? "border-[var(--fc-accent)] text-[var(--fc-accent)] bg-[var(--fc-accent)]/10"
                            : "border-[var(--fc-border)] text-[var(--fc-text-secondary)] bg-[var(--fc-bg-elevated)]"
                        }`}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-1">
                {pushInfo.devices.length === 0 ? (
                  <div className="text-[12.5px] text-[var(--fc-text-muted)]">
                    No push devices registered.
                  </div>
                ) : (
                  pushInfo.devices.map((d) => {
                    const id = String(d.id || "");
                    const paused = Boolean(d.paused);
                    return (
                      <div
                        key={id}
                        className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[var(--fc-text-primary)] truncate">
                            {String(d.name || id)} ({String(d.platform || "")})
                          </div>
                          <div className="text-[10.5px] fc-mono text-[var(--fc-text-muted)] truncate">
                            {paused ? "paused" : "active"} · {id}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              await opencodeClient.updatePushDevice(id, { paused: !paused });
                              await refreshPush();
                            }}
                            className="fc-tap-target fc-focus-ring px-2 py-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[11px] text-[var(--fc-text-primary)]"
                          >
                            {paused ? "Resume" : "Pause"}
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove device ${id}`}
                            onClick={async () => {
                              await opencodeClient.removePushDevice(id);
                              await refreshPush();
                            }}
                            className="fc-tap-target fc-focus-ring p-1.5 text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}

        {tab === "spaces_rpc" && (
          <>
            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                Space Sync KV
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={spaceName}
                  onChange={(e) => setSpaceName(e.target.value)}
                  placeholder="Space name"
                  className="px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] fc-mono text-[var(--fc-text-primary)]"
                />
                <input
                  type="text"
                  value={spaceKey}
                  onChange={(e) => setSpaceKey(e.target.value)}
                  placeholder="Key (for write/delete)"
                  className="px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] fc-mono text-[var(--fc-text-primary)]"
                />
              </div>
              <input
                type="text"
                value={spaceValue}
                onChange={(e) => setSpaceValue(e.target.value)}
                placeholder="Value (empty deletes key)"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] text-[var(--fc-text-primary)]"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await opencodeClient.syncSpaces([
                        { space: spaceName.trim(), ...(spaceCursor ? { cursor: spaceCursor } : {}) },
                      ]);
                      setSpaceResult(JSON.stringify(res, null, 2));
                      const first = res.pages?.[0];
                      if (first && typeof first.cursor === "string") setSpaceCursor(first.cursor);
                      onToast("Space synced", "success");
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : "Sync failed", "danger");
                    }
                  }}
                  className="fc-tap-target fc-focus-ring flex-1 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] text-[var(--fc-text-primary)]"
                >
                  Sync
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!spaceKey.trim()) return onToast("Enter a key", "caution");
                    try {
                      const res = await opencodeClient.writeSpace([
                        {
                          space: spaceName.trim(),
                          key: spaceKey.trim(),
                          value: spaceValue === "" ? null : spaceValue,
                        },
                      ]);
                      setSpaceResult(JSON.stringify(res, null, 2));
                      onToast("Space updated", "success");
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : "Write failed", "danger");
                    }
                  }}
                  className="fc-tap-target fc-focus-ring flex-1 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold"
                >
                  Write / Del
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await opencodeClient.resetSpaces();
                      setSpaceCursor("");
                      onToast("Space epoch reset", "info");
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : "Reset failed", "danger");
                    }
                  }}
                  className="fc-tap-target fc-focus-ring px-3 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-danger)]/40 text-[12px] text-[var(--fc-danger)]"
                >
                  Reset
                </button>
              </div>
              {spaceResult && (
                <pre className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] text-[11px] fc-mono whitespace-pre-wrap fc-selectable text-[var(--fc-text-secondary)] max-h-48 overflow-y-auto">
                  {spaceResult}
                </pre>
              )}
            </div>

            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)]">
                Plugin RPC caller
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={rpcId}
                  onChange={(e) => setRpcId(e.target.value)}
                  placeholder="rpcID"
                  className="px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] fc-mono text-[var(--fc-text-primary)]"
                />
                <input
                  type="text"
                  value={rpcMethod}
                  onChange={(e) => setRpcMethod(e.target.value)}
                  placeholder="method"
                  className="px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[16px] sm:text-[13px] fc-mono text-[var(--fc-text-primary)]"
                />
              </div>
              <textarea
                rows={3}
                value={rpcInput}
                onChange={(e) => setRpcInput(e.target.value)}
                aria-label="RPC JSON input"
                className="w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[12px] fc-mono text-[var(--fc-text-primary)]"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const parsed = rpcInput.trim() ? JSON.parse(rpcInput) : undefined;
                    const res = await opencodeClient.callPluginRpc(
                      rpcId.trim(),
                      rpcMethod.trim(),
                      parsed,
                    );
                    setRpcResult(JSON.stringify(res, null, 2));
                    onToast("RPC call completed", "success");
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : "RPC failed", "danger");
                  }
                }}
                className="fc-tap-target fc-focus-ring w-full py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[12.5px] font-medium text-[var(--fc-text-primary)]"
              >
                Invoke RPC
              </button>
              {rpcResult && (
                <pre className="p-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-tool)] text-[11px] fc-mono whitespace-pre-wrap fc-selectable text-[var(--fc-text-secondary)] max-h-48 overflow-y-auto">
                  {rpcResult}
                </pre>
              )}
            </div>

            <div className="rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border)] p-3 space-y-1 text-[11px] fc-mono text-[var(--fc-text-muted)]">
              <div className="truncate">Tunnel WS: {opencodeClient.getBrowserTunnelWebSocketUrl()}</div>
              <div className="truncate">Machine WS: {opencodeClient.getMachineLinkWebSocketUrl()}</div>
              <div className="truncate">
                Client MCP WS: {opencodeClient.getMcpClientWebSocketUrl("client")}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        title="Remote, Pairing & Sync"
        subtitle="Machines, push notifications, spaces, and RPC"
        onClose={onClose}
      >
        {content}
      </FullScreenView>
    );
  }

  return (
    <Modal open={open} title="Remote, Pairing & Sync" onClose={onClose} maxWidthClass="max-w-3xl">
      <div className="h-[72vh] min-h-0">{content}</div>
    </Modal>
  );
};
