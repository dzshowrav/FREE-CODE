import React, { useEffect, useState } from "react";
import { Check, ChevronDown, BookOpen, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import type { ModelInfo } from "../types/opencode";
import { CustomSwitch } from "./ui/CustomSwitch";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";
import { SelectCombobox } from "./ui/SelectCombobox";
import { MemoryManagerPanel } from "./MemoryManagerPanel";

export interface SystemInstructionPreset {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
}

interface SystemInstructionsModalProps {
  open: boolean;
  onClose: () => void;
  presets: SystemInstructionPreset[];
  activePresetId: string | null;
  onSelectPreset: (id: string | null) => void;
  onUpsertPreset: (preset: SystemInstructionPreset) => void;
  onDeletePreset: (id: string) => void;
  models?: ModelInfo[];
}

export const SystemInstructionsModal: React.FC<SystemInstructionsModalProps> = ({
  open,
  onClose,
  presets,
  activePresetId,
  onSelectPreset,
  onUpsertPreset,
  onDeletePreset,
  models = [],
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : true,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [tab, setTab] = useState<"instructions" | "agents_md" | "memory" | "efficiency">("instructions");

  // Phase 7: Token-efficiency & global AGENTS.md live-synced state
  const [effAuto, setEffAuto] = useState(true);
  const [effBackground, setEffBackground] = useState(true);
  const [effKeepTokens, setEffKeepTokens] = useState(8000);
  const [effBuffer, setEffBuffer] = useState("");
  const [effMaxSteps, setEffMaxSteps] = useState(30);
  const [effCompModel, setEffCompModel] = useState("");
  const [agentsMd, setAgentsMd] = useState("");
  const [agentsMdPath, setAgentsMdPath] = useState("~/.config/opencode/AGENTS.md");
  const [effSaving, setEffSaving] = useState(false);
  const [effMsg, setEffMsg] = useState<string | null>(null);
  // Phase 6 (next7.md): On-demand ui_guide preview
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTopic, setGuideTopic] = useState<"all" | "mermaid" | "freecode-ui">("all");
  const [guideText, setGuideText] = useState("");
  const [guideTokens, setGuideTokens] = useState(0);
  const [guideLoading, setGuideLoading] = useState(false);

  const activePreset = presets.find((p) => p.id === activePresetId) ?? null;
  const [draftTitle, setDraftTitle] = useState(activePreset?.title ?? "");
  const [draftContent, setDraftContent] = useState(activePreset?.content ?? "");
  const [creatingNew, setCreatingNew] = useState(!activePreset);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (open) {
      const current = presets.find((p) => p.id === activePresetId) ?? null;
      if (current) {
        setCreatingNew(false);
        setDraftTitle(current.title);
        setDraftContent(current.content);
      } else {
        setCreatingNew(true);
        setDraftTitle("");
        setDraftContent("");
      }
      setMenuOpen(false);
      void opencodeClient
        .getEfficiencyConfig()
        .then((cfg) => {
          setEffAuto(cfg.auto);
          setEffBackground(cfg.background);
          setEffKeepTokens(cfg.keepTokens);
          setEffBuffer(cfg.buffer || "");
          setEffMaxSteps(cfg.maxSteps);
          setEffCompModel(cfg.compactionModel || "");
          setAgentsMd(cfg.agentsMd || "");
          setAgentsMdPath(cfg.agentsMdPath || "~/.config/opencode/AGENTS.md");
        })
        .catch(() => {
          // Offline / test env keeps safe frugal defaults
        });
    }
  }, [open, activePresetId, presets.length]);

  const handleSaveEfficiency = async (override?: {
    auto?: boolean;
    background?: boolean;
    keepTokens?: number;
    buffer?: string;
    maxSteps?: number;
    compactionModel?: string;
    agentsMd?: string;
  }) => {
    setEffSaving(true);
    setEffMsg(null);
    try {
      const saved = await opencodeClient.saveEfficiencyConfig({
        auto: override?.auto ?? effAuto,
        background: override?.background ?? effBackground,
        keepTokens: override?.keepTokens ?? effKeepTokens,
        buffer: override?.buffer ?? effBuffer,
        maxSteps: override?.maxSteps ?? effMaxSteps,
        compactionModel: override?.compactionModel ?? effCompModel,
        agentsMd: override?.agentsMd ?? agentsMd,
      });
      setEffAuto(saved.auto);
      setEffBackground(saved.background);
      setEffKeepTokens(saved.keepTokens);
      setEffBuffer(saved.buffer || "");
      setEffMaxSteps(saved.maxSteps);
      setEffCompModel(saved.compactionModel || "");
      setAgentsMd(saved.agentsMd);
      setEffMsg("Saved & synced with FREE-CODE engine");
      setTimeout(() => setEffMsg(null), 1800);
    } catch (err) {
      setEffMsg(`Save failed: ${(err as Error).message}`);
    } finally {
      setEffSaving(false);
    }
  };

  const loadUiGuide = async (topic: "all" | "mermaid" | "freecode-ui") => {
    setGuideTopic(topic);
    setGuideLoading(true);
    try {
      const res = await opencodeClient.getUiGuide(topic);
      setGuideText(res.markdown || "");
      setGuideTokens(res.estTokens || 0);
    } catch (err) {
      const msg = (err as Error)?.message?.trim();
      setGuideText(
        msg
          ? `Could not load UI guide (${msg}). If you just updated the app, restart engine or tap Repair / Sync Runtime in Settings.`
          : "Could not load UI guide (server offline).",
      );
      setGuideTokens(0);
    } finally {
      setGuideLoading(false);
    }
  };

  const agentsMdLines = agentsMd ? agentsMd.split(/\r?\n/).length : 0;

  const persistChange = (titleVal: string, contentVal: string) => {
    const id = creatingNew || !activePreset ? `instr_${Date.now()}` : activePreset.id;
    const preset: SystemInstructionPreset = {
      id,
      title: titleVal.trim() || "Untitled instruction",
      content: contentVal,
      updatedAt: Date.now(),
    };
    setCreatingNew(false);
    onUpsertPreset(preset);
    onSelectPreset(id);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1200);
  };

  const handleSelectOption = (id: string | null) => {
    setMenuOpen(false);
    if (id === null) {
      setCreatingNew(true);
      setDraftTitle("");
      setDraftContent("");
      onSelectPreset(null);
      return;
    }
    const found = presets.find((p) => p.id === id);
    if (found) {
      setCreatingNew(false);
      setDraftTitle(found.title);
      setDraftContent(found.content);
      onSelectPreset(found.id);
    }
  };

  const headerRight = (
    <span className="text-[12px] font-medium text-[var(--fc-accent)] inline-flex items-center gap-1 pr-1">
      {savedFlag && <Check className="w-3.5 h-3.5" />}
      <span>{savedFlag ? "Saved" : activePreset && activePreset.content.trim() ? "Active" : ""}</span>
    </span>
  );

  const body = (
    <div className="flex flex-col h-full min-h-[60vh] space-y-3">
      {/* 4-Tab Switcher: Instructions | AGENTS.md | Memory | Token Budget */}
      <div className="grid grid-cols-4 gap-1 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] p-1 border border-[var(--fc-border)] shrink-0">
        {[
          { id: "instructions" as const, label: "Instructions" },
          { id: "agents_md" as const, label: "AGENTS.md" },
          { id: "memory" as const, label: "Memory" },
          { id: "efficiency" as const, label: "Token Budget" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`fc-focus-ring py-1.5 px-1 rounded-[var(--fc-radius-sm)] text-[11px] font-semibold transition-colors truncate ${
              tab === t.id
                ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border border-[var(--fc-accent)]/35"
                : "text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)] border border-transparent"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {effMsg && (
        <div className="px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] text-[12px] font-medium text-[var(--fc-accent)]">
          {effMsg}
        </div>
      )}

      {tab === "agents_md" && (
        <div className="flex flex-col flex-1 min-h-0 gap-2.5">
          <div className="flex items-center justify-between gap-2 text-[11.5px]">
            <span className="fc-mono text-[var(--fc-text-muted)] truncate">{agentsMdPath}</span>
            <span
              className={`shrink-0 px-2 py-0.5 rounded-[var(--fc-radius-pill)] font-semibold border ${
                agentsMdLines > 30
                  ? "bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/40"
                  : "bg-[#39845B]/12 text-[#39845B] border-[#39845B]/35"
              }`}
            >
              {agentsMdLines} lines{agentsMdLines > 30 ? " (keep < 30)" : ""}
            </span>
          </div>
          <textarea
            value={agentsMd}
            onChange={(e) => setAgentsMd(e.target.value)}
            aria-label="Global AGENTS.md content"
            placeholder="# Lean token-efficiency rules (keep under 30 lines)"
            className="fc-focus-ring fc-mono flex-1 min-h-[240px] w-full p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] resize-none leading-relaxed"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--fc-text-muted)]">
              Sent on every request — shorter saves tokens.
            </span>
            <button
              type="button"
              disabled={effSaving}
              onClick={() => void handleSaveEfficiency()}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {effSaving ? "Saving..." : "Save AGENTS.md"}
            </button>
          </div>
        </div>
      )}

      {tab === "efficiency" && (
        <div className="flex-1 min-h-0 overflow-y-auto space-y-3.5 pr-0.5">
          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-3">
            <CustomSwitch
              label="Auto compaction"
              description="Summarize older context automatically before hitting the model limit"
              checked={effAuto}
              onChange={setEffAuto}
            />
            <CustomSwitch
              label="Background summary"
              description="Pre-generate compaction summary ahead of time so chat never pauses"
              checked={effBackground}
              onChange={setEffBackground}
            />
          </div>

          <div className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-3">
            <div className="space-y-1">
              <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
                Keep recent tokens
              </div>
              <input
                type="text"
                inputMode="numeric"
                value={String(effKeepTokens)}
                onChange={(e) => {
                  const n = Number(e.target.value.replace(/[^0-9]/g, ""));
                  setEffKeepTokens(Number.isFinite(n) && n > 0 ? n : 8000);
                }}
                aria-label="Keep recent tokens"
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
              />
              <div className="text-[11px] text-[var(--fc-text-muted)]">
                Frugal default: 8000 (upstream default is 15000).
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
                Max steps per agent
              </div>
              <input
                type="text"
                inputMode="numeric"
                value={String(effMaxSteps)}
                onChange={(e) => {
                  const n = Number(e.target.value.replace(/[^0-9]/g, ""));
                  setEffMaxSteps(Number.isFinite(n) && n > 0 ? n : 30);
                }}
                aria-label="Max steps per agent"
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono"
              />
              <div className="text-[11px] text-[var(--fc-text-muted)]">
                Caps runaway loops on build, explore &amp; general agents (default 30).
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
                Compaction buffer (optional)
              </div>
              <input
                type="text"
                value={effBuffer}
                onChange={(e) => setEffBuffer(e.target.value)}
                placeholder='e.g. "20%"'
                aria-label="Compaction buffer"
                className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] fc-mono placeholder:text-[var(--fc-text-muted)]"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">
                Compaction summary model (optional)
              </div>
              <SelectCombobox
                label="Compaction summary model"
                value={effCompModel}
                onChange={setEffCompModel}
                placeholder="Session default model"
                emptyMessage="No models loaded — sync providers first"
                options={[
                  { value: "", label: "Session default", meta: "Use active chat model" },
                  ...models
                    .filter((m) => m.enabled && (!m.type || m.type === "chat"))
                    .map((m) => ({
                      value: `${m.providerID}/${m.id}`,
                      label: m.name || m.id,
                      group:
                        m.providerID.toLowerCase() === "opencode" ? "FREE-CODE" : m.providerID,
                      meta: `${m.providerID}/${m.id}`,
                    })),
                  ...(effCompModel &&
                  !models.some((m) => `${m.providerID}/${m.id}` === effCompModel)
                    ? [{ value: effCompModel, label: effCompModel, meta: "Current configured value" }]
                    : []),
                ]}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setEffAuto(true);
                setEffBackground(true);
                setEffKeepTokens(8000);
                setEffMaxSteps(30);
                setEffBuffer("");
                void handleSaveEfficiency({
                  auto: true,
                  background: true,
                  keepTokens: 8000,
                  maxSteps: 30,
                  buffer: "",
                });
              }}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12px] font-medium text-[var(--fc-text-secondary)]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to frugal defaults
            </button>
            <button
              type="button"
              disabled={effSaving}
              onClick={() => void handleSaveEfficiency()}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {effSaving ? "Saving..." : "Apply & Sync"}
            </button>
          </div>

          {/* Phase 6: On-demand UI Guide viewer */}
          <div className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)] inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                  On-Demand UI Guide
                </div>
                <div className="text-[11px] text-[var(--fc-text-secondary)]">
                  Loaded only via <span className="fc-mono">ui_guide</span> tool — saves tokens every turn
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !guideOpen;
                  setGuideOpen(next);
                  if (next && !guideText) void loadUiGuide(guideTopic);
                }}
                className="fc-focus-ring px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] text-[11.5px] font-semibold text-[var(--fc-text-primary)] shrink-0"
              >
                {guideOpen ? "Hide UI Guide" : "View UI Guide"}
              </button>
            </div>
            {guideOpen && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["all", "mermaid", "freecode-ui"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => void loadUiGuide(t)}
                      className={`fc-focus-ring px-2.5 py-1 rounded-[var(--fc-radius-pill)] text-[11px] font-medium border ${
                        guideTopic === t
                          ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)]/50 text-[var(--fc-accent)]"
                          : "bg-[var(--fc-bg-tool)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                  {guideTokens > 0 && (
                    <span className="ml-auto text-[10.5px] fc-mono text-[var(--fc-text-muted)]">
                      ~{guideTokens} tok saved/turn
                    </span>
                  )}
                </div>
                <pre className="fc-selectable fc-mono text-[10.5px] max-h-56 overflow-auto whitespace-pre-wrap break-words p-2.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-secondary)]">
                  {guideLoading ? "Loading UI guide..." : guideText}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "memory" && (
        <div className="flex-1 overflow-y-auto fc-scroll pb-4">
          <MemoryManagerPanel />
        </div>
      )}

      {tab === "instructions" && (
        <>
      {/* Custom Dropdown Selector */}
      <div className="relative">
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-label="Choose system instruction preset"
          onClick={() => setMenuOpen((v) => !v)}
          className="fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[14px] text-[var(--fc-text-primary)]"
        >
          <span className="truncate font-medium">
            {creatingNew || !activePreset
              ? "+ Create new instruction"
              : activePreset.title || "Untitled instruction"}
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--fc-text-muted)] shrink-0 transition-transform ${
              menuOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {menuOpen && (
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)] overflow-hidden py-1">
            <button
              type="button"
              onClick={() => handleSelectOption(null)}
              className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left text-[13.5px] font-medium text-[var(--fc-accent)] hover:bg-[var(--fc-bg-hover)]"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Create new instruction</span>
            </button>
            {presets.map((p) => {
              const selected = !creatingNew && p.id === activePresetId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectOption(p.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13.5px] hover:bg-[var(--fc-bg-hover)] ${
                    selected ? "bg-[var(--fc-bg-active)] text-[var(--fc-text-primary)] font-semibold" : "text-[var(--fc-text-primary)]"
                  }`}
                >
                  <span className="truncate">{p.title || "Untitled instruction"}</span>
                  {selected && <Check className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Title + Delete Row */}
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draftTitle}
          onChange={(e) => {
            setDraftTitle(e.target.value);
            if (!creatingNew && activePreset) {
              persistChange(e.target.value, draftContent);
            }
          }}
          placeholder="Title"
          aria-label="Instruction title"
          className="fc-focus-ring flex-1 min-h-[44px] px-3.5 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
        />
        {activePreset && !creatingNew && (
          <button
            type="button"
            aria-label="Delete instruction"
            onClick={() => {
              onDeletePreset(activePreset.id);
              setCreatingNew(true);
              setDraftTitle("");
              setDraftContent("");
            }}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-muted)] hover:text-[var(--fc-danger)] hover:border-[var(--fc-danger)]/40 shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Full-height Textarea */}
      <textarea
        value={draftContent}
        onChange={(e) => {
          setDraftContent(e.target.value);
          persistChange(draftTitle, e.target.value);
        }}
        placeholder="Optional tone and style instructions for the model"
        aria-label="System instruction content"
        className="fc-focus-ring flex-1 min-h-[260px] w-full p-3.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] resize-none leading-relaxed"
      />

      {/* Active Toggle Note + Footer */}
      <div className="flex items-center justify-between gap-2 pt-1 text-[12px] text-[var(--fc-text-muted)]">
        <span>Instructions are saved locally and injected globally into FREE-CODE.</span>
        {activePreset && activePreset.content.trim() && (
          <button
            type="button"
            onClick={() => handleSelectOption(null)}
            className="shrink-0 text-[var(--fc-accent)] font-medium hover:underline"
          >
            Turn off
          </button>
        )}
      </div>
        </>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <FullScreenView
        open={open}
        onClose={onClose}
        title="System instructions"
        headerActions={headerRight}
      >
        {body}
      </FullScreenView>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="System instructions"
      subtitle="Applied globally across all sessions via FREE-CODE instructions"
      maxWidthClass="max-w-xl"
    >
      {body}
    </Modal>
  );
};
