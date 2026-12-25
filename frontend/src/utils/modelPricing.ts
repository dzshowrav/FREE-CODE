import type { ModelInfo } from "../types/opencode";

/**
 * Mirrors OpenCode CLI's `isFreeModel()` in `packages/tui/src/component/model-options.tsx`:
 * 1) Primary rule: `model.cost` exists, is non-empty, and every tier has `input === 0`.
 * 2) Gateway fallback: when a custom gateway omits `cost`, detect explicit `:free` / `-free` suffixes.
 */
export function isFreeModel(
  model: Pick<ModelInfo, "id" | "cost"> | { id?: string; cost?: ModelInfo["cost"] },
): boolean {
  if (Array.isArray(model.cost) && model.cost.length > 0) {
    return model.cost.every((tier) => Number(tier.input) === 0);
  }
  const id = (model.id ?? "").toLowerCase();
  return /(:free|-free)$/.test(id);
}

/**
 * Formats a compact per-1M-token price label ("Free", or "$in/$out").
 * Returns `null` when the provider supplies no pricing metadata and no free suffix.
 */
export function formatModelPrice(
  model: Pick<ModelInfo, "id" | "cost"> | { id?: string; cost?: ModelInfo["cost"] },
): string | null {
  if (isFreeModel(model)) return "Free";
  if (!Array.isArray(model.cost) || model.cost.length === 0) return null;
  const primary = model.cost[0];
  const fmt = (n: number) => (n === 0 ? "$0" : n < 1 ? `$${n.toFixed(2).replace(/0$/, "")}` : `$${n.toFixed(n % 1 === 0 ? 0 : 2)}`);
  return `${fmt(primary.input)}/${fmt(primary.output)}`;
}
