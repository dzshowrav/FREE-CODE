import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { BottomSheet } from "./BottomSheet";

export interface ComboboxOption {
  value: string;
  label: string;
  group?: string;
  meta?: string;
}

interface SelectComboboxProps {
  value: string;
  options: ComboboxOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  label: string;
  emptyMessage?: string;
}

export const SelectCombobox: React.FC<SelectComboboxProps> = ({
  value,
  options,
  onChange,
  placeholder = "Select option",
  label,
  emptyMessage = "No matching options",
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : true,
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = setTimeout(() => searchRef.current?.focus(), 40);
    const onOutside = (e: MouseEvent) => {
      if (!isMobile && containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onEsc);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open, isMobile]);

  const selected = options.find((o) => o.value === value);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.group?.toLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  const listBody = (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={searchRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search models or providers..."
          aria-label={`Search ${label}`}
          className="fc-focus-ring w-full min-h-[44px] pl-9 pr-3 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
        />
      </div>
      <div role="listbox" aria-label={label} className="fc-scroll max-h-[52dvh] md:max-h-72 space-y-1 pr-1">
        {filtered.length === 0 ? (
          <div className="py-6 text-center text-[13px] text-[var(--fc-text-muted)]">{emptyMessage}</div>
        ) : (
          filtered.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-[var(--fc-radius-sm)] text-left transition-colors ${
                  active
                    ? "bg-[var(--fc-accent-soft)] text-[var(--fc-text-primary)] border border-[var(--fc-accent)]/40"
                    : "hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-primary)] border border-transparent"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-medium truncate">{opt.label}</div>
                  {(opt.group || opt.meta) && (
                    <div className="text-[12px] text-[var(--fc-text-secondary)] truncate">
                      {[opt.group, opt.meta].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </div>
                {active && <Check className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="fc-tap-target fc-focus-ring w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] hover:bg-[var(--fc-bg-elevated)] text-left transition-colors"
      >
        <div className="min-w-0">
          <div className="text-[14px] font-medium text-[var(--fc-text-primary)] truncate">
            {selected ? selected.label : placeholder}
          </div>
          {selected?.group && (
            <div className="text-[11px] text-[var(--fc-text-secondary)] truncate">{selected.group}</div>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-[var(--fc-text-secondary)] shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && isMobile && (
        <BottomSheet open={open} onClose={() => setOpen(false)} title={label}>
          {listBody}
        </BottomSheet>
      )}

      {open && !isMobile && (
        <div className="fc-animate-enter absolute left-0 right-0 mt-1.5 z-40 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)]">
          {listBody}
        </div>
      )}
    </div>
  );
};
