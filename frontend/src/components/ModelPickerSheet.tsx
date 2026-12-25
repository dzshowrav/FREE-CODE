import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import type { ModelInfo, ProviderInfo } from "../types/opencode";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

interface ModelPickerSheetProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderInfo[];
  models: ModelInfo[];
  activeModelRef: string;
  onSelectModel: (ref: string) => void;
}

export const ModelPickerSheet: React.FC<ModelPickerSheetProps> = ({
  open,
  onClose,
  providers,
  models,
  activeModelRef,
  onSelectModel,
}) => {
  const [query, setQuery] = useState("");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : true,
  );
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setProviderFilter("all");
      return;
    }
    const timer = setTimeout(() => searchRef.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [open]);

  const providerNames = useMemo(
    () => new Map(providers.map((p) => [p.id, p.name || p.id])),
    [providers],
  );

  const chatModels = useMemo(
    () => models.filter((m) => m.enabled && (!m.type || m.type === "chat")),
    [models],
  );

  const availableProviders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of chatModels) {
      counts.set(m.providerID, (counts.get(m.providerID) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([id, count]) => ({
      id,
      name: providerNames.get(id) || id,
      count,
    }));
  }, [chatModels, providerNames]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chatModels
      .filter((m) => {
        if (providerFilter !== "all" && m.providerID !== providerFilter) return false;
        if (!q) return true;
        const pName = (providerNames.get(m.providerID) || m.providerID).toLowerCase();
        const fullRef = `${m.providerID}/${m.id}`.toLowerCase();
        return (
          (m.name || "").toLowerCase().includes(q) ||
          fullRef.includes(q) ||
          pName.includes(q)
        );
      })
      .sort((a, b) => {
        const refA = `${a.providerID}/${a.id}`;
        const refB = `${b.providerID}/${b.id}`;
        if (refA === activeModelRef) return -1;
        if (refB === activeModelRef) return 1;
        return 0;
      });
  }, [chatModels, providerFilter, query, providerNames, activeModelRef]);

  const body = (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden gap-3 pb-1">
      <div className="relative shrink-0">
        <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={searchRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search model name or provider..."
          aria-label="Search models"
          className="fc-focus-ring w-full min-h-[44px] pl-9 pr-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
        />
      </div>

      {availableProviders.length > 1 && (
        <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setProviderFilter("all")}
            className={`fc-focus-ring shrink-0 px-3 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-medium border transition-colors ${
              providerFilter === "all"
                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/40"
                : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
            }`}
          >
            All ({chatModels.length})
          </button>
          {availableProviders.map((prov) => (
            <button
              key={prov.id}
              type="button"
              onClick={() => setProviderFilter(prov.id)}
              className={`fc-focus-ring shrink-0 px-3 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-medium border transition-colors ${
                providerFilter === prov.id
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/40"
                  : "bg-[var(--fc-bg-elevated)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
              }`}
            >
              {prov.name} ({prov.count})
            </button>
          ))}
        </div>
      )}

      <div
        role="listbox"
        aria-label="Available models"
        className="fc-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain md:max-h-[55dvh] space-y-1.5 pr-0.5"
      >
        {filtered.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-[var(--fc-text-muted)]">
            {chatModels.length === 0
              ? "No enabled models found. Add a provider API key in Settings and tap Sync."
              : "No models match your search."}
          </div>
        ) : (
          filtered.map((m) => {
            const ref = `${m.providerID}/${m.id}`;
            const active = ref === activeModelRef;
            const pName = providerNames.get(m.providerID) || m.providerID;
            return (
              <button
                key={ref}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onSelectModel(ref);
                  onClose();
                }}
                className={`fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[var(--fc-radius-md)] text-left transition-colors ${
                  active
                    ? "bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/45"
                    : "bg-[var(--fc-bg-elevated)]/60 hover:bg-[var(--fc-bg-hover)] border border-[var(--fc-border-subtle)]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium text-[var(--fc-text-primary)] truncate">
                    {m.name || m.id}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--fc-text-secondary)] truncate mt-0.5">
                    <span>{pName}</span>
                    <span>·</span>
                    <span className="fc-mono truncate">{m.id}</span>
                    {m.limit?.context ? (
                      <>
                        <span>·</span>
                        <span className="shrink-0">{Math.round(m.limit.context / 1000)}k ctx</span>
                      </>
                    ) : null}
                  </div>
                </div>
                {active && <Check className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="Switch Session Model"
        subtitle={`${chatModels.length} live models`}
        scrollable={false}
      >
        {body}
      </FullScreenView>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Switch Session Model"
      subtitle={`${chatModels.length} live models`}
      maxWidthClass="max-w-xl"
    >
      {body}
    </Modal>
  );
};
