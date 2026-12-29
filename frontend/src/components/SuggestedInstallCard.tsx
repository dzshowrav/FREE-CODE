import React, { useState } from "react";
import { Plug, Server, ShieldAlert, Sparkles, X } from "lucide-react";
import { opencodeClient } from "../api/opencodeClient";
import { Modal } from "./ui/Modal";

export interface SuggestedInstallItem {
  id: string;
  sessionID: string;
  kind: "mcp" | "skill" | "plugin";
  name: string;
  url: string;
  reason: string;
  installCommand?: string;
  mcpConfig?: Record<string, unknown>;
  createdAt: number;
}

interface SuggestedInstallCardProps {
  suggestion: SuggestedInstallItem;
  onDismiss: (id: string) => void;
  onInstalled?: () => void;
  onToast?: (message: string, tone?: "info" | "success" | "caution" | "danger") => void;
}

function kindMeta(kind: "mcp" | "skill" | "plugin") {
  if (kind === "skill") return { label: "Skill", Icon: Sparkles };
  if (kind === "plugin") return { label: "Plugin", Icon: Plug };
  return { label: "MCP", Icon: Server };
}

export const SuggestedInstallCard: React.FC<SuggestedInstallCardProps> = ({
  suggestion,
  onDismiss,
  onInstalled,
  onToast,
}) => {
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewWarning, setReviewWarning] = useState(
    "Verify the upstream source repository and scripts before trusting any third-party package.",
  );
  const [reviewEnvHints, setReviewEnvHints] = useState<string[]>([]);
  const [reviewReadme, setReviewReadme] = useState<string | undefined>();
  const [resolvedInstallCommand, setResolvedInstallCommand] = useState<string | undefined>(
    suggestion.installCommand,
  );
  const [resolvedMcpConfig, setResolvedMcpConfig] = useState<Record<string, unknown> | undefined>(
    suggestion.mcpConfig,
  );
  const [installing, setInstalling] = useState(false);

  const { label, Icon } = kindMeta(suggestion.kind);

  const openSecurityReview = () => {
    setReviewOpen(true);
    setReviewLoading(true);
    setReviewReadme(undefined);
    setReviewEnvHints([]);
    setResolvedInstallCommand(suggestion.installCommand);
    setResolvedMcpConfig(suggestion.mcpConfig);
    void opencodeClient
      .inspectMarketplaceItem(suggestion.url)
      .then((res) => {
        if (res.warning) setReviewWarning(res.warning);
        if (Array.isArray(res.envHints)) setReviewEnvHints(res.envHints);
        if (res.readmePreview) setReviewReadme(res.readmePreview);
        if (!suggestion.mcpConfig && res.suggestedMcpConfig) {
          setResolvedMcpConfig(res.suggestedMcpConfig);
          setResolvedInstallCommand(res.suggestedInstallCommand || suggestion.installCommand);
        }
      })
      .catch(() => {
        // Keep conservative default warning when offline
      })
      .finally(() => setReviewLoading(false));
  };

  const confirmInstall = async () => {
    setInstalling(true);
    try {
      await opencodeClient.installMarketplaceItem({
        id: suggestion.id,
        kind: suggestion.kind,
        url: suggestion.url,
        installCommand: resolvedInstallCommand ?? suggestion.installCommand,
        mcpConfig: resolvedMcpConfig ?? suggestion.mcpConfig,
      });
      setReviewOpen(false);
      onToast?.(`Installed ${suggestion.name}`, "success");
      onInstalled?.();
      onDismiss(suggestion.id);
    } catch (err) {
      onToast?.(`Install failed: ${(err as Error).message}`, "danger");
    } finally {
      setInstalling(false);
    }
  };

  return (
    <>
      <div className="my-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] p-3 space-y-2 shadow-[var(--fc-shadow-sm)]">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent-soft)] border border-[var(--fc-accent)]/30 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-[var(--fc-accent)]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] font-semibold text-[var(--fc-text-primary)] truncate">
                {suggestion.name}
              </span>
              <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10px] font-semibold text-[var(--fc-text-secondary)]">
                {label}
              </span>
              <span className="px-1.5 py-0.5 rounded-[var(--fc-radius-pill)] bg-[#39845B]/12 border border-[#39845B]/35 text-[9.5px] font-semibold text-[#39845B]">
                Review Required
              </span>
            </div>
            {suggestion.reason && (
              <div className="text-[12px] text-[var(--fc-text-secondary)] mt-0.5">
                {suggestion.reason}
              </div>
            )}
            <div className="text-[10.5px] fc-mono text-[var(--fc-text-muted)] truncate mt-0.5">
              {suggestion.url}
            </div>
          </div>
          <button
            type="button"
            aria-label={`Dismiss suggestion ${suggestion.name}`}
            onClick={() => onDismiss(suggestion.id)}
            className="fc-focus-ring p-1 rounded-[var(--fc-radius-sm)] text-[var(--fc-text-muted)] hover:text-[var(--fc-text-primary)] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={openSecurityReview}
            className="fc-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--fc-radius-sm)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[11.5px] font-semibold hover:bg-[var(--fc-accent-hover)]"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Review & Install
          </button>
        </div>
      </div>

      {/* Mandatory Security Review Modal before any install */}
      <Modal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Security Review Before Install"
        subtitle={suggestion.name}
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 p-3 rounded-[var(--fc-radius-md)] bg-[var(--fc-caution-soft)] border border-[var(--fc-caution)]/40 text-[12px] text-[var(--fc-text-primary)]">
            <ShieldAlert className="w-4 h-4 text-[var(--fc-caution)] shrink-0 mt-0.5" />
            <span>{reviewWarning}</span>
          </div>

          <div className="space-y-1 text-[12px]">
            <div className="font-semibold text-[var(--fc-text-secondary)]">Source URL</div>
            <div className="fc-selectable fc-mono text-[11px] break-all p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)]">
              {suggestion.url}
            </div>
          </div>

          {suggestion.installCommand && (
            <div className="space-y-1 text-[12px]">
              <div className="font-semibold text-[var(--fc-text-secondary)]">Command</div>
              <div className="fc-selectable fc-mono text-[11px] break-all p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-primary)]">
                {suggestion.installCommand}
              </div>
            </div>
          )}

          {reviewEnvHints.length > 0 && (
            <div className="space-y-1 text-[12px]">
              <div className="font-semibold text-[var(--fc-text-secondary)]">Detected Env / API Keys</div>
              <div className="flex flex-wrap gap-1.5">
                {reviewEnvHints.map((env) => (
                  <span
                    key={env}
                    className="px-2 py-0.5 rounded-[var(--fc-radius-pill)] bg-[var(--fc-bg-elevated)] border border-[var(--fc-border)] text-[10.5px] fc-mono text-[var(--fc-text-primary)]"
                  >
                    {env}
                  </span>
                ))}
              </div>
            </div>
          )}

          {reviewLoading ? (
            <div className="text-[12px] text-[var(--fc-text-muted)]">Inspecting upstream README...</div>
          ) : reviewReadme ? (
            <div className="space-y-1 text-[12px]">
              <div className="font-semibold text-[var(--fc-text-secondary)]">Upstream README Preview</div>
              <pre className="fc-selectable fc-mono text-[10.5px] max-h-40 overflow-auto whitespace-pre-wrap break-words p-2 rounded-[var(--fc-radius-sm)] bg-[var(--fc-bg-tool)] border border-[var(--fc-border-subtle)] text-[var(--fc-text-secondary)]">
                {reviewReadme}
              </pre>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReviewOpen(false)}
              className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[13px] font-medium text-[var(--fc-text-primary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={installing}
              onClick={() => void confirmInstall()}
              className="fc-tap-target fc-focus-ring px-4 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[13px] font-semibold hover:bg-[var(--fc-accent-hover)] disabled:opacity-60"
            >
              {installing ? "Installing..." : "Install & Trust"}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
};
