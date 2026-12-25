import React, { useEffect, useState } from "react";
import { Check, ChevronDown, Plus, Trash2 } from "lucide-react";
import { FullScreenView } from "./ui/FullScreenView";
import { Modal } from "./ui/Modal";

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
}

export const SystemInstructionsModal: React.FC<SystemInstructionsModalProps> = ({
  open,
  onClose,
  presets,
  activePresetId,
  onSelectPreset,
  onUpsertPreset,
  onDeletePreset,
}) => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : true,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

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
    }
  }, [open, activePresetId, presets.length]);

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
