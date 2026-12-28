import React, { useMemo } from "react";
import { Bot, Command, Sparkles } from "lucide-react";
import { TerminalLogo } from "./ui/TerminalLogo";
import type { AgentInfo, CommandInfo, SkillInfo } from "../types/opencode";

export interface BuiltinSlashCommand {
  name: string;
  description: string;
  source: "server" | "client" | "skill" | "agent";
  argsHint?: string;
}

export const CLIENT_SLASH_COMMANDS: BuiltinSlashCommand[] = [
  { name: "new", description: "Start a new workspace session", source: "client" },
  { name: "compact", description: "Compact & summarize current context window", source: "client" },
  { name: "fork", description: "Fork current conversation into a child branch", source: "client" },
  { name: "undo", description: "Revert the last turn and staged file changes", source: "client" },
  { name: "redo", description: "Restore the reverted changes", source: "client" },
  { name: "rename", description: "Rename current session", source: "client", argsHint: "<title>" },
  { name: "shell", description: "Execute a shell command in workspace", source: "client", argsHint: "<cmd>" },
  { name: "models", description: "Pick AI model & provider", source: "client" },
  { name: "agents", description: "Switch agent mode or inspect subagents", source: "client" },
  { name: "mcps", description: "Manage MCP servers & resources", source: "client" },
  { name: "skills", description: "Browse & activate skills", source: "client" },
  { name: "plugins", description: "Manage FREE-CODE plugins", source: "client" },
  { name: "artifacts", description: "Open artifacts, diffs & workspace files", source: "client" },
  { name: "usage", description: "Inspect token, context window & cost HUD", source: "client" },
  { name: "sessions", description: "Open session switcher", source: "client" },
  { name: "settings", description: "Open settings & keystore", source: "client" },
  { name: "export", description: "Export current session JSON", source: "client" },
  { name: "restart", description: "Restart local FREE-CODE engine", source: "client" },
  { name: "remember", description: "Save zero-token memory (--me, --scope, --hard)", source: "client", argsHint: "<text>" },
  { name: "search", description: "Offline FTS5 search over memory & history", source: "client", argsHint: "<words>" },
  { name: "skill", description: "Save manual skill draft: /skill save <name>", source: "client", argsHint: "save <name>" },
  { name: "memory", description: "Undo or inspect memory git history (/memory undo)", source: "client", argsHint: "undo" },
  { name: "command", description: "Open command palette (Ctrl+K)", source: "client" },
  { name: "help", description: "Show all available slash commands", source: "client" },
];

interface SlashCommandSheetProps {
  mode: "slash" | "mention" | "skill" | null;
  query: string;
  serverCommands: CommandInfo[];
  agents: AgentInfo[];
  skills: SkillInfo[];
  onPickSlash: (cmd: BuiltinSlashCommand) => void;
  onPickMention: (name: string) => void;
  onPickSkill?: (name: string) => void;
}

export const SlashCommandSheet: React.FC<SlashCommandSheetProps> = ({
  mode,
  query,
  serverCommands,
  agents,
  skills,
  onPickSlash,
  onPickMention,
  onPickSkill,
}) => {
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (mode === "skill") {
      return skills
        .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.description || "").toLowerCase().includes(q))
        .slice(0, 12);
    }
    if (mode === "mention") {
      return agents
        .filter((a) => !a.hidden && (!q || a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q)))
        .slice(0, 10);
    }
    if (mode === "slash") {
      const merged: BuiltinSlashCommand[] = [];
      const seen = new Set<string>();
      for (const sc of serverCommands) {
        const cleanName = sc.name.toLowerCase() === "opencode" ? "freecode" : sc.name;
        if (!seen.has(cleanName)) {
          seen.add(cleanName);
          const cleanDesc = (sc.description || "Server command")
            .replace(/opencode/gi, "FREE-CODE")
            .replace(/termux/gi, "FREE-CODE");
          merged.push({
            name: cleanName,
            description: cleanDesc,
            source: "server",
          });
        }
      }
      for (const sk of skills) {
        const key = `skill:${sk.name}`;
        if (!seen.has(sk.name) && !seen.has(key)) {
          merged.push({
            name: sk.name,
            description: sk.description || "Activate skill",
            source: "skill",
          });
        }
      }
      for (const bc of CLIENT_SLASH_COMMANDS) {
        if (!seen.has(bc.name)) {
          seen.add(bc.name);
          merged.push(bc);
        }
      }
      return merged
        .filter(
          (item) =>
            !q ||
            item.name.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q),
        )
        .slice(0, 14);
    }
    return [];
  }, [mode, query, serverCommands, agents, skills]);

  if (!mode || items.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label={mode === "slash" ? "Slash commands" : mode === "skill" ? "Skills" : "Agent mentions"}
      className="mb-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-bg-surface)] border border-[var(--fc-border)] shadow-[var(--fc-shadow-lg)] max-h-56 fc-scroll divide-y divide-[var(--fc-border-subtle)]"
    >
      {mode === "skill"
        ? (items as SkillInfo[]).map((sk) => (
            <button
              key={sk.name}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPickSkill?.(sk.name)}
              className="fc-focus-ring w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--fc-bg-hover)]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[var(--fc-caution)] shrink-0" />
                <span className="fc-mono text-[13px] font-semibold text-[var(--fc-text-primary)] shrink-0">
                  ${sk.name}
                </span>
                {sk.description && (
                  <span className="text-[12px] text-[var(--fc-text-secondary)] truncate">
                    {sk.description}
                  </span>
                )}
              </div>
              <span className="text-[10.5px] uppercase tracking-wider text-[var(--fc-text-muted)] shrink-0">
                skill
              </span>
            </button>
          ))
        : mode === "mention"
        ? (items as AgentInfo[]).map((agent) => (
            <button
              key={agent.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPickMention(agent.name || agent.id)}
              className="fc-focus-ring w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--fc-bg-hover)]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Bot className="w-4 h-4 text-[var(--fc-accent)] shrink-0" />
                <span className="fc-mono text-[13px] font-semibold text-[var(--fc-text-primary)]">
                  @{agent.name || agent.id}
                </span>
                {agent.description && (
                  <span className="text-[12px] text-[var(--fc-text-secondary)] truncate">
                    {agent.description}
                  </span>
                )}
              </div>
              <span className="text-[10.5px] uppercase tracking-wider text-[var(--fc-text-muted)] shrink-0">
                {agent.mode}
              </span>
            </button>
          ))
        : (items as BuiltinSlashCommand[]).map((cmd) => (
            <button
              key={`${cmd.source}-${cmd.name}`}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPickSlash(cmd)}
              className="fc-focus-ring w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[var(--fc-bg-hover)]"
            >
              <div className="flex items-center gap-2 min-w-0">
                {cmd.source === "server" ? (
                  <TerminalLogo size={14} animated={false} />
                ) : cmd.source === "skill" ? (
                  <Sparkles className="w-3.5 h-3.5 text-[var(--fc-caution)] shrink-0" />
                ) : (
                  <Command className="w-3.5 h-3.5 text-[var(--fc-text-secondary)] shrink-0" />
                )}
                <span className="fc-mono text-[13px] font-semibold text-[var(--fc-text-primary)] shrink-0">
                  /{cmd.name}
                  {cmd.argsHint ? ` ${cmd.argsHint}` : ""}
                </span>
                <span className="text-[12px] text-[var(--fc-text-secondary)] truncate">
                  {cmd.description}
                </span>
              </div>
              <span className="text-[10px] uppercase tracking-wider text-[var(--fc-text-muted)] shrink-0">
                {cmd.source}
              </span>
            </button>
          ))}
    </div>
  );
};
