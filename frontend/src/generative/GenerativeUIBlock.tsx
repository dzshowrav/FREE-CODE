import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Check,
  Folder,
  FolderOpen,
  FileText,
  MapPin,
  Play,
  Sparkles,
} from "lucide-react";
import { parseDil, type DilElementNode, type DilNode, type DilPropValue } from "./dilParser";
import { CustomSwitch } from "../components/ui/CustomSwitch";

interface GenerativeUIBlockProps {
  code: string;
  onSubmit?: (summary: string) => void;
}

type WidgetStateMap = Record<string, string | number | boolean | string[]>;

function strProp(props: Record<string, DilPropValue>, key: string, fallback = ""): string {
  const v = props[key];
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return fallback;
}

function numProp(props: Record<string, DilPropValue>, key: string, fallback: number): number {
  const v = props[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return fallback;
}

function arrProp(props: Record<string, DilPropValue>, key: string): DilPropValue[] {
  const v = props[key];
  return Array.isArray(v) ? v : [];
}

function fieldKey(node: DilElementNode): string {
  return strProp(node.props, "name") || strProp(node.props, "id") || strProp(node.props, "label") || node.path;
}

const CustomSliderWidget: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (val: number) => void;
}> = ({ label, value, min, max, step, unit = "", onChange }) => {
  const clamped = Math.min(max, Math.max(min, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  const updateFromClientX = (track: HTMLDivElement, clientX: number) => {
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.min(max, Math.max(min, Number(snapped.toFixed(4)))));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[12.5px]">
        <span className="font-medium text-[var(--fc-text-primary)]">{label}</span>
        <span className="fc-mono text-[12px] font-semibold text-[var(--fc-accent)]">
          {clamped}
          {unit}
        </span>
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clamped}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          updateFromClientX(e.currentTarget, e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromClientX(e.currentTarget, e.clientX);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            onChange(Math.min(max, clamped + step));
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(Math.max(min, clamped - step));
          }
        }}
        className="fc-focus-ring relative flex items-center h-7 cursor-pointer touch-none select-none rounded-full"
      >
        <div className="w-full h-1.5 rounded-full bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] overflow-hidden">
          <div className="h-full bg-[var(--fc-accent)]" style={{ width: `${pct}%` }} />
        </div>
        <div
          aria-hidden="true"
          className="w-4 h-4 rounded-full bg-[var(--fc-accent)] border-2 border-[var(--fc-bg-surface)] shadow-[var(--fc-shadow-sm)] absolute pointer-events-none"
          style={{ left: `calc(${pct}% - 8px)` }}
        />
      </div>
      <div className="flex justify-between text-[10.5px] fc-mono text-[var(--fc-text-muted)]">
        <span>
          {min}
          {unit}
        </span>
        <span>
          {max}
          {unit}
        </span>
      </div>
    </div>
  );
};

const CustomSelectWidget: React.FC<{
  label: string;
  options: Array<{ label: string; value: string }>;
  value: string;
  onChange: (val: string) => void;
}> = ({ label, options, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <div className="relative space-y-1">
      {label && (
        <div className="text-[12px] font-medium text-[var(--fc-text-secondary)]">{label}</div>
      )}
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="fc-focus-ring w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[13px] text-[var(--fc-text-primary)] hover:border-[var(--fc-border-strong)]"
      >
        <span className="truncate">{current?.label || "Select..."}</span>
        <ChevronDown className={`w-4 h-4 text-[var(--fc-text-muted)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="listbox"
          className="mt-1 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] shadow-[var(--fc-shadow-md)] p-1 space-y-0.5 max-h-48 overflow-y-auto"
        >
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={opt.value === value}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={`fc-focus-ring w-full flex items-center justify-between px-2.5 py-1.5 rounded-[var(--fc-radius-sm)] text-[12.5px] text-left ${
                opt.value === value
                  ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] font-semibold"
                  : "text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
              }`}
            >
              <span>{opt.label}</span>
              {opt.value === value && <Check className="w-3.5 h-3.5" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

interface TreeItem {
  name: string;
  type?: "folder" | "file";
  children?: TreeItem[];
}

const FolderTreeWidget: React.FC<{ items: TreeItem[]; depth?: number }> = ({ items, depth = 0 }) => {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  return (
    <div className="space-y-0.5">
      {items.map((item, i) => {
        const key = `${depth}-${i}-${item.name}`;
        const isDir = item.type === "folder" || Array.isArray(item.children);
        const isOpen = !closed.has(key);
        return (
          <div key={key}>
            <button
              type="button"
              onClick={() => {
                if (!isDir) return;
                setClosed((prev) => {
                  const next = new Set(prev);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                });
              }}
              style={{ paddingLeft: `${depth * 14 + 6}px` }}
              className={`w-full flex items-center gap-1.5 py-1 pr-2 rounded-[var(--fc-radius-sm)] text-[12px] fc-mono text-left ${
                isDir ? "hover:bg-[var(--fc-bg-hover)] text-[var(--fc-text-primary)] font-medium" : "text-[var(--fc-text-secondary)] cursor-default"
              }`}
            >
              {isDir ? (
                <>
                  {isOpen ? <ChevronDown className="w-3 h-3 shrink-0" /> : <ChevronRight className="w-3 h-3 shrink-0" />}
                  {isOpen ? (
                    <FolderOpen className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
                  )}
                </>
              ) : (
                <>
                  <span className="w-3 shrink-0" />
                  <FileText className="w-3.5 h-3.5 text-[var(--fc-text-muted)] shrink-0" />
                </>
              )}
              <span className="truncate">{item.name}</span>
            </button>
            {isDir && isOpen && item.children && item.children.length > 0 && (
              <FolderTreeWidget items={item.children} depth={depth + 1} />
            )}
          </div>
        );
      })}
    </div>
  );
};

export const GenerativeUIBlock: React.FC<GenerativeUIBlockProps> = ({ code, onSubmit }) => {
  const [view, setView] = useState<"interactive" | "source">("interactive");
  const [copied, setCopied] = useState(false);
  const [stateMap, setStateMap] = useState<WidgetStateMap>({});
  const [tabSelections, setTabSelections] = useState<Record<string, number>>({});

  const ast = useMemo(() => parseDil(code), [code]);

  const setVal = (key: string, val: string | number | boolean | string[]) => {
    setStateMap((prev) => ({ ...prev, [key]: val }));
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in test env
    }
  };

  const handleSubmitAction = (actionLabel: string) => {
    if (!onSubmit) return;
    const entries = Object.entries(stateMap);
    if (entries.length === 0) {
      onSubmit(actionLabel);
      return;
    }
    const lines = entries.map(([k, v]) => `- **${k}**: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
    onSubmit(`${actionLabel}\n${lines.join("\n")}`);
  };

  const renderNode = (node: DilNode, key: string): React.ReactNode => {
    if (node.type === "text") {
      return (
        <p key={key} className="text-[13.5px] leading-relaxed text-[var(--fc-text-primary)]">
          {node.value}
        </p>
      );
    }

    const { tag, props, children, path } = node;
    const k = fieldKey(node);

    switch (tag) {
      case "Stack":
        return (
          <div key={key} className="flex flex-col gap-3">
            {children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );

      case "Row":
        return (
          <div key={key} className="flex flex-wrap items-center gap-2">
            {children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );

      case "Grid": {
        const cols = Math.min(3, Math.max(1, numProp(props, "cols", 2)));
        return (
          <div
            key={key}
            className={`grid gap-2.5 ${cols === 3 ? "grid-cols-1 sm:grid-cols-3" : cols === 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}
          >
            {children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );
      }

      case "Card":
      case "Box":
      case "Form": {
        const title = strProp(props, "title");
        return (
          <div
            key={key}
            className="rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3.5 space-y-2.5 shadow-[var(--fc-shadow-sm)]"
          >
            {title && (
              <div className="text-[13.5px] font-semibold text-[var(--fc-text-primary)]">{title}</div>
            )}
            {children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );
      }

      case "Heading":
        return (
          <div key={key} className="text-[15px] font-bold text-[var(--fc-text-primary)]">
            {strProp(props, "text") || children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );

      case "Text":
        return (
          <div key={key} className="text-[13px] text-[var(--fc-text-secondary)] leading-relaxed">
            {strProp(props, "text") || children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );

      case "Badge":
        return (
          <span
            key={key}
            className="inline-flex items-center px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/35 text-[11px] font-semibold text-[var(--fc-accent)]"
          >
            {strProp(props, "label") || strProp(props, "text") || children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </span>
        );

      case "Callout":
        return (
          <div
            key={key}
            className="rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 p-3 text-[12.5px] text-[var(--fc-text-primary)] space-y-1"
          >
            {strProp(props, "title") && <div className="font-semibold text-[var(--fc-accent)]">{strProp(props, "title")}</div>}
            <div>{strProp(props, "text") || children.map((c, i) => renderNode(c, `${key}-${i}`))}</div>
          </div>
        );

      case "Divider":
        return <hr key={key} className="border-0 border-t border-[var(--fc-border-subtle)] my-1" />;

      case "Tabs": {
        const tabs = children.filter((c): c is DilElementNode => c.type === "element");
        const activeIdx = tabSelections[path] ?? 0;
        const current = tabs[activeIdx] ?? tabs[0];
        return (
          <div key={key} className="space-y-2.5">
            <div role="tablist" className="flex items-center gap-1 overflow-x-auto fc-scroll-x">
              {tabs.map((tab, idx) => (
                <button
                  key={`${key}-t-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIdx}
                  onClick={() => setTabSelections((p) => ({ ...p, [path]: idx }))}
                  className={`fc-focus-ring shrink-0 px-3 py-1.5 rounded-[var(--fc-radius-pill)] text-[12px] font-medium border transition-colors ${
                    idx === activeIdx
                      ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border-[var(--fc-accent)]/40"
                      : "bg-[var(--fc-bg-surface)] text-[var(--fc-text-secondary)] border-[var(--fc-border)]"
                  }`}
                >
                  {strProp(tab.props, "label") || strProp(tab.props, "title") || `Tab ${idx + 1}`}
                </button>
              ))}
            </div>
            {current && (
              <div role="tabpanel" className="space-y-2">
                {current.children.map((c, i) => renderNode(c, `${key}-p-${i}`))}
              </div>
            )}
          </div>
        );
      }

      case "RadioCards": {
        const label = strProp(props, "label");
        const options = arrProp(props, "options").map((o) =>
          typeof o === "object" && o !== null && !Array.isArray(o)
            ? { label: String(o.label ?? o.value ?? ""), value: String(o.value ?? o.label ?? ""), desc: o.desc ? String(o.desc) : undefined }
            : { label: String(o), value: String(o), desc: undefined },
        );
        const cur = typeof stateMap[k] === "string" ? (stateMap[k] as string) : strProp(props, "value", options[0]?.value || "");
        return (
          <div key={key} role="radiogroup" aria-label={label || k} className="space-y-1.5">
            {label && <div className="text-[12px] font-semibold text-[var(--fc-text-primary)]">{label}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {options.map((opt) => {
                const selected = cur === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setVal(k, opt.value)}
                    className={`fc-focus-ring text-left p-2.5 rounded-[var(--fc-radius-md)] border transition-colors ${
                      selected
                        ? "bg-[var(--fc-accent-soft)] border-[var(--fc-accent)] text-[var(--fc-text-primary)]"
                        : "bg-[var(--fc-bg-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px] font-semibold">
                      <span>{opt.label}</span>
                      <span
                        className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                          selected ? "border-[var(--fc-accent)] bg-[var(--fc-accent)]" : "border-[var(--fc-border-strong)]"
                        }`}
                      />
                    </div>
                    {opt.desc && <div className="text-[11px] text-[var(--fc-text-muted)] mt-0.5">{opt.desc}</div>}
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case "CheckboxGroup": {
        const label = strProp(props, "label");
        const options = arrProp(props, "options").map((o) => String(o));
        const selected = Array.isArray(stateMap[k])
          ? (stateMap[k] as string[])
          : arrProp(props, "value").map((v) => String(v));
        return (
          <div key={key} className="space-y-1.5">
            {label && <div className="text-[12px] font-semibold text-[var(--fc-text-primary)]">{label}</div>}
            <div className="space-y-1.5">
              {options.map((opt) => {
                const checked = selected.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => {
                      const next = checked ? selected.filter((x) => x !== opt) : [...selected, opt];
                      setVal(k, next);
                    }}
                    className="fc-focus-ring w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[12.5px] text-left hover:bg-[var(--fc-bg-hover)]"
                  >
                    <span
                      className={`w-4 h-4 rounded-[4px] border flex items-center justify-center text-[10px] shrink-0 ${
                        checked
                          ? "bg-[var(--fc-accent)] border-[var(--fc-accent)] text-white"
                          : "border-[var(--fc-border-strong)] bg-[var(--fc-bg-canvas)]"
                      }`}
                    >
                      {checked ? "✓" : ""}
                    </span>
                    <span className="text-[var(--fc-text-primary)]">{opt}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case "Slider": {
        const label = strProp(props, "label", k);
        const min = numProp(props, "min", 0);
        const max = numProp(props, "max", 100);
        const step = numProp(props, "step", 1);
        const cur = typeof stateMap[k] === "number" ? (stateMap[k] as number) : numProp(props, "value", min);
        return (
          <CustomSliderWidget
            key={key}
            label={label}
            min={min}
            max={max}
            step={step}
            unit={strProp(props, "unit")}
            value={cur}
            onChange={(v) => setVal(k, v)}
          />
        );
      }

      case "Toggle": {
        const label = strProp(props, "label", k);
        const cur = typeof stateMap[k] === "boolean" ? (stateMap[k] as boolean) : Boolean(props.checked ?? props.value);
        return (
          <CustomSwitch
            key={key}
            label={label}
            description={strProp(props, "desc") || strProp(props, "description")}
            checked={cur}
            onChange={(v) => setVal(k, v)}
          />
        );
      }

      case "Input": {
        const label = strProp(props, "label");
        const cur = typeof stateMap[k] === "string" ? (stateMap[k] as string) : strProp(props, "value");
        return (
          <div key={key} className="space-y-1">
            {label && <div className="text-[12px] font-medium text-[var(--fc-text-secondary)]">{label}</div>}
            <input
              type="text"
              value={cur}
              placeholder={strProp(props, "placeholder")}
              onChange={(e) => setVal(k, e.target.value)}
              className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)]"
            />
          </div>
        );
      }

      case "Textarea": {
        const label = strProp(props, "label");
        const cur = typeof stateMap[k] === "string" ? (stateMap[k] as string) : strProp(props, "value");
        return (
          <div key={key} className="space-y-1">
            {label && <div className="text-[12px] font-medium text-[var(--fc-text-secondary)]">{label}</div>}
            <textarea
              rows={numProp(props, "rows", 3)}
              value={cur}
              placeholder={strProp(props, "placeholder")}
              onChange={(e) => setVal(k, e.target.value)}
              className="fc-focus-ring w-full px-3 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] text-[var(--fc-text-primary)] placeholder:text-[var(--fc-text-muted)] resize-y"
            />
          </div>
        );
      }

      case "Select": {
        const options = arrProp(props, "options").map((o) =>
          typeof o === "object" && o !== null && !Array.isArray(o)
            ? { label: String(o.label ?? o.value ?? ""), value: String(o.value ?? o.label ?? "") }
            : { label: String(o), value: String(o) },
        );
        const cur = typeof stateMap[k] === "string" ? (stateMap[k] as string) : strProp(props, "value", options[0]?.value || "");
        return (
          <CustomSelectWidget
            key={key}
            label={strProp(props, "label")}
            options={options}
            value={cur}
            onChange={(v) => setVal(k, v)}
          />
        );
      }

      case "Button": {
        const label = strProp(props, "label") || children.map((c) => (c.type === "text" ? c.value : "")).join(" ").trim() || "Submit";
        return (
          <button
            key={key}
            type="button"
            onClick={() => handleSubmitAction(strProp(props, "action", label))}
            className="fc-tap-target fc-focus-ring inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold hover:bg-[var(--fc-accent-hover)] transition-colors"
          >
            <span>{label}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        );
      }

      case "Progress": {
        const val = Math.min(100, Math.max(0, numProp(props, "value", 0)));
        return (
          <div key={key} className="space-y-1">
            {strProp(props, "label") && (
              <div className="flex justify-between text-[12px] text-[var(--fc-text-secondary)]">
                <span>{strProp(props, "label")}</span>
                <span className="fc-mono font-semibold text-[var(--fc-accent)]">{val}%</span>
              </div>
            )}
            <div className="w-full h-2 rounded-full bg-[var(--fc-bg-elevated)] overflow-hidden border border-[var(--fc-border-subtle)]">
              <div className="h-full bg-[var(--fc-accent)] transition-all" style={{ width: `${val}%` }} />
            </div>
          </div>
        );
      }

      case "Table": {
        const headers = arrProp(props, "headers").map((h) => String(h));
        const rows = arrProp(props, "rows").filter(Array.isArray) as DilPropValue[][];
        return (
          <div key={key} className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] overflow-hidden fc-scroll-x">
            <table className="w-full border-collapse text-[12.5px]">
              {headers.length > 0 && (
                <thead>
                  <tr className="bg-[var(--fc-bg-secondary)] border-b border-[var(--fc-border)]">
                    {headers.map((h, hi) => (
                      <th key={hi} className="px-3 py-2 text-left font-semibold text-[var(--fc-text-primary)] whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri} className="border-b border-[var(--fc-border-subtle)] last:border-b-0">
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-3 py-1.5 text-[var(--fc-text-primary)]">
                        {String(cell ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "BarChart":
      case "LineChart": {
        const title = strProp(props, "title");
        const data = arrProp(props, "data")
          .filter((d): d is Record<string, DilPropValue> => typeof d === "object" && d !== null && !Array.isArray(d))
          .map((d) => ({ label: String(d.label ?? ""), value: Number(d.value ?? 0) || 0 }));
        const maxVal = Math.max(1, ...data.map((d) => d.value));
        const w = 320;
        const h = 130;
        const pad = 22;
        return (
          <div key={key} className="space-y-1.5">
            {title && <div className="text-[12.5px] font-semibold text-[var(--fc-text-primary)]">{title}</div>}
            <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)]">
              {tag === "BarChart" ? (
                data.map((d, idx) => {
                  const bw = (w - pad * 2) / Math.max(1, data.length);
                  const bh = (d.value / maxVal) * (h - pad * 2);
                  const x = pad + idx * bw + bw * 0.16;
                  const y = h - pad - bh;
                  return (
                    <g key={idx}>
                      <rect x={x} y={y} width={bw * 0.68} height={bh} rx={4} fill="#E96824" />
                      <text x={x + bw * 0.34} y={h - 6} textAnchor="middle" fontSize="9" fill="#756D64">
                        {d.label}
                      </text>
                    </g>
                  );
                })
              ) : (
                <>
                  <polyline
                    fill="none"
                    stroke="#E96824"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={data
                      .map((d, idx) => {
                        const x = pad + (idx / Math.max(1, data.length - 1)) * (w - pad * 2);
                        const y = h - pad - (d.value / maxVal) * (h - pad * 2);
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />
                  {data.map((d, idx) => {
                    const x = pad + (idx / Math.max(1, data.length - 1)) * (w - pad * 2);
                    const y = h - pad - (d.value / maxVal) * (h - pad * 2);
                    return (
                      <g key={idx}>
                        <circle cx={x} cy={y} r="3.5" fill="#E96824" />
                        <text x={x} y={h - 6} textAnchor="middle" fontSize="9" fill="#756D64">
                          {d.label}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}
            </svg>
          </div>
        );
      }

      case "FolderTree": {
        const items = arrProp(props, "items") as unknown as TreeItem[];
        return (
          <div key={key} className="rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)] p-2">
            <FolderTreeWidget items={items} />
          </div>
        );
      }

      case "ArchFlow": {
        const nodes = arrProp(props, "nodes").map((n) =>
          typeof n === "object" && n !== null && !Array.isArray(n)
            ? { label: String(n.label ?? ""), sub: n.sub ? String(n.sub) : undefined }
            : { label: String(n), sub: undefined },
        );
        return (
          <div key={key} className="flex flex-wrap items-center gap-2">
            {nodes.map((n, i) => (
              <React.Fragment key={i}>
                <div className="px-3 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-accent)]/40 bg-[var(--fc-accent-soft)] text-center">
                  <div className="text-[12px] font-semibold text-[var(--fc-text-primary)]">{n.label}</div>
                  {n.sub && <div className="text-[10.5px] text-[var(--fc-text-secondary)]">{n.sub}</div>}
                </div>
                {i < nodes.length - 1 && <ArrowRight className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />}
              </React.Fragment>
            ))}
          </div>
        );
      }

      case "GeoCard":
      case "MapView": {
        const label = strProp(props, "label", "Location");
        const lat = strProp(props, "lat", "0.0000");
        const lng = strProp(props, "lng", "0.0000");
        return (
          <div key={key} className="flex items-center gap-3 p-3 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-tool)]">
            <div className="w-10 h-10 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5 text-[var(--fc-accent)]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">{label}</div>
              <div className="text-[11px] fc-mono text-[var(--fc-text-secondary)]">
                {lat}, {lng}
              </div>
            </div>
          </div>
        );
      }

      default:
        return (
          <div key={key} className="space-y-1.5">
            {children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        );
    }
  };

  return (
    <div className="my-2.5 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-canvas)] border border-[var(--fc-border)] overflow-hidden shadow-[var(--fc-shadow-sm)]">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--fc-border-subtle)] bg-[var(--fc-bg-secondary)]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
          <span className="text-[11.5px] font-semibold text-[var(--fc-text-primary)]">
            Interactive UI
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy UI markup"
            className="fc-focus-ring inline-flex items-center gap-1 px-2 py-1 rounded-[var(--fc-radius-sm)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:bg-[var(--fc-bg-hover)]"
          >
            {copied ? <Check className="w-3 h-3 text-[var(--fc-accent)]" /> : <Copy className="w-3 h-3" />}
            <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
          </button>
          <div
            role="group"
            aria-label="Interactive UI view mode"
            className="inline-flex items-center rounded-[var(--fc-radius-pill)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={view === "source"}
              aria-label="Show UI markup source"
              onClick={() => setView("source")}
              className={`fc-focus-ring inline-flex items-center justify-center w-7 h-6 rounded-[var(--fc-radius-pill)] ${
                view === "source" ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]" : "text-[var(--fc-text-secondary)]"
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-pressed={view === "interactive"}
              aria-label="Show interactive UI"
              onClick={() => setView("interactive")}
              className={`fc-focus-ring inline-flex items-center justify-center w-7 h-6 rounded-[var(--fc-radius-pill)] ${
                view === "interactive" ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]" : "text-[var(--fc-text-secondary)]"
              }`}
            >
              <Play className="w-3 h-3 fill-current" />
            </button>
          </div>
        </div>
      </div>

      {view === "source" ? (
        <pre className="fc-selectable fc-mono fc-scroll-x p-3 text-[12px] leading-relaxed whitespace-pre text-[var(--fc-text-primary)] bg-[var(--fc-bg-tool)]">
          <code>{code}</code>
        </pre>
      ) : (
        <div className="p-3.5 space-y-3">{ast.map((node, i) => renderNode(node, `dil-${i}`))}</div>
      )}
    </div>
  );
};
