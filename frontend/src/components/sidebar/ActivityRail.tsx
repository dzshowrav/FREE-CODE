import React from "react";
import {
  FolderGit2,
  GitBranch,
  Layers,
  MessageSquare,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { triggerHaptic } from "../../utils/haptics";
import { TerminalGlyph } from "../ui/TerminalLogo";

export type SidebarPanelView = "chats" | "files" | "github" | "devserver" | "studio" | "security";

interface ActivityRailProps {
  activeView: SidebarPanelView;
  onSelectView: (view: SidebarPanelView) => void;
  onOpenHub?: () => void;
  onOpenTerminal?: () => void;
  onOpenDevServer?: () => void;
  devServerRunning?: boolean;
  devServerError?: boolean;
  onOpenSettings?: () => void;
  settingsActive?: boolean;
  hasRunningChat?: boolean;
  hasPendingPrompt?: boolean;
  gitChangeCount?: number;
  ciFailed?: boolean;
  hasAppUpdate?: boolean;
  isMobileDrawer?: boolean;
}

interface RailButtonProps {
  label: string;
  active?: boolean;
  onClick: () => void;
  Icon: React.FC<{ className?: string }>;
  badgeCount?: number;
  dotTone?: "accent" | "danger" | "none";
  dotPulse?: boolean;
  dotLabel?: string;
}

const RailButton: React.FC<RailButtonProps> = ({
  label,
  active = false,
  onClick,
  Icon,
  badgeCount = 0,
  dotTone = "none",
  dotPulse = false,
  dotLabel,
}) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={active}
    onClick={() => {
      triggerHaptic("tick");
      onClick();
    }}
    className={`fc-focus-ring relative w-[36px] h-[36px] md:w-[40px] md:h-[40px] rounded-[var(--fc-radius-md)] inline-flex items-center justify-center transition-colors shrink-0 ${
      active
        ? "bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]"
        : "text-[var(--fc-text-secondary)] hover:text-[var(--fc-text-primary)] hover:bg-[var(--fc-bg-hover)]"
    }`}
  >
    {active && (
      <span
        aria-hidden="true"
        className="absolute -left-[4px] top-1/2 -translate-y-1/2 w-[3px] h-[18px] rounded-r bg-[var(--fc-accent)]"
      />
    )}
    <Icon className="w-[18px] h-[18px]" />
    {badgeCount > 0 ? (
      <span
        aria-label={`${badgeCount} pending changes`}
        className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[9.5px] font-bold leading-[16px] text-center"
      >
        {badgeCount > 99 ? "99+" : badgeCount}
      </span>
    ) : dotTone !== "none" ? (
      <span
        aria-label={dotLabel}
        className={`absolute top-1 right-1 w-2 h-2 rounded-full ring-2 ring-[var(--fc-bg-elevated)] ${
          dotTone === "danger" ? "bg-[var(--fc-danger)]" : "bg-[var(--fc-accent)]"
        } ${dotPulse ? "animate-pulse" : ""}`}
      />
    ) : null}
  </button>
);

/**
 * VS Code-style vertical Activity Rail (Layer 1 of the double-layered sidebar, next19.md Phase 1).
 * Replaces the old bottom rolling shutter so every workspace area is 1-tap reachable.
 */
export const ActivityRail: React.FC<ActivityRailProps> = ({
  activeView,
  onSelectView,
  onOpenHub,
  onOpenTerminal,
  onOpenDevServer,
  devServerRunning = false,
  devServerError = false,
  onOpenSettings,
  settingsActive = false,
  hasRunningChat = false,
  hasPendingPrompt = false,
  gitChangeCount = 0,
  ciFailed = false,
  hasAppUpdate = false,
  isMobileDrawer = false,
}) => {
  return (
    <nav
      aria-label="Workspace activity rail"
      className="w-[44px] md:w-[48px] shrink-0 h-full bg-[var(--fc-bg-elevated)] border-r border-[var(--fc-border)] flex flex-col items-center gap-1 py-2 overflow-y-auto fc-scroll"
      style={
        isMobileDrawer
          ? {
              paddingTop: "calc(10px + var(--fc-safe-top))",
              paddingBottom: "calc(10px + var(--fc-safe-bottom))",
            }
          : undefined
      }
    >
      <RailButton
        label="Chats"
        Icon={MessageSquare}
        active={!settingsActive && activeView === "chats"}
        dotTone={hasPendingPrompt || hasRunningChat ? "accent" : "none"}
        dotPulse={hasPendingPrompt || hasRunningChat}
        dotLabel={hasPendingPrompt ? "Waiting for your input" : "Active session running"}
        onClick={() => onSelectView("chats")}
      />

      <RailButton
        label="Files"
        Icon={FolderGit2}
        active={!settingsActive && activeView === "files"}
        onClick={() => onSelectView("files")}
      />

      <RailButton
        label="GitHub"
        Icon={GitBranch}
        active={!settingsActive && activeView === "github"}
        badgeCount={gitChangeCount}
        dotTone={gitChangeCount === 0 && ciFailed ? "danger" : "none"}
        dotLabel="CI check failing"
        onClick={() => onSelectView("github")}
      />

      {onOpenHub && (
        <RailButton
          label="Tools, MCP & Skills"
          Icon={Layers}
          onClick={onOpenHub}
        />
      )}

      {onOpenTerminal && (
        <RailButton
          label="Terminal"
          Icon={TerminalGlyph}
          onClick={onOpenTerminal}
        />
      )}

      <RailButton
        label="Dev Server"
        Icon={Server}
        active={!settingsActive && activeView === "devserver"}
        dotTone={devServerRunning ? "accent" : devServerError ? "danger" : "none"}
        dotPulse={devServerRunning}
        dotLabel={devServerRunning ? "Dev Server running" : devServerError ? "Dev Server needs attention" : undefined}
        onClick={() => {
          if (onOpenDevServer) onOpenDevServer();
          else onSelectView("devserver");
        }}
      />

      <RailButton
        label="Studio & Inspector"
        Icon={Sparkles}
        active={!settingsActive && activeView === "studio"}
        onClick={() => onSelectView("studio")}
      />

      <div className="flex-1 min-h-[12px]" />

      <RailButton
        label="Security & Rules"
        Icon={ShieldCheck}
        active={!settingsActive && activeView === "security"}
        onClick={() => onSelectView("security")}
      />

      {onOpenSettings && (
        <RailButton
          label="Settings"
          Icon={SettingsIcon}
          active={settingsActive}
          dotTone={hasAppUpdate ? "accent" : "none"}
          dotLabel="Update available"
          onClick={onOpenSettings}
        />
      )}
    </nav>
  );
};
