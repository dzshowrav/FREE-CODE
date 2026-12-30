import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PermissionDialog } from "../components/PermissionDialog";
import { ToolCallCard } from "../components/ToolCallCard";
import { LiveThinkingCard } from "../components/LiveThinkingCard";
import { SelectCombobox } from "../components/ui/SelectCombobox";
import { CustomSwitch } from "../components/ui/CustomSwitch";
import { ConfirmActionModal } from "../components/ui/ConfirmActionModal";
import { SessionDrawer } from "../components/SessionDrawer";
import { SettingsScreen } from "../components/SettingsScreen";
import { AppUpdateModal } from "../components/AppUpdateModal";
import { GitHubAuthCard } from "../components/github/GitHubAuthCard";
import { SourceControlTab } from "../components/github/SourceControlTab";
import { HistoryTab } from "../components/github/HistoryTab";
import { GitHubPanel } from "../components/github/GitHubPanel";
import { ModelPickerSheet } from "../components/ModelPickerSheet";
import { AttachmentSheet } from "../components/AttachmentSheet";
import { FormPromptDialog } from "../components/FormPromptDialog";
import { MarkdownRenderer } from "../components/MarkdownRenderer";
import { WorkspaceHubModal } from "../components/WorkspaceHubModal";
import { CustomClipboardBar } from "../components/ui/CustomClipboardBar";
import { DevServerPanel } from "../components/devserver/DevServerPanel";
import { RetryStatusBanner } from "../components/RetryStatusBanner";
import { LaunchSplash } from "../components/LaunchSplash";
import { MarketplaceView } from "../components/MarketplaceView";
import { SkillsLibraryView } from "../components/SkillsLibraryView";
import { PluginsLibraryView } from "../components/PluginsLibraryView";
import { LibraryHubView } from "../components/LibraryHubView";
import { buildInstallByAiPrompt } from "../utils/installByAiPrompt";
import { SuggestedInstallCard } from "../components/SuggestedInstallCard";
import { QueueTray, loadPersistedTrayToasts, STORAGE_TRAY_TOASTS } from "../components/composer/QueueTray";
import { ComposerActionDock } from "../components/composer/ComposerActionDock";
import { ErrorBoundary } from "../components/ui/ErrorBoundary";
import { ComposerMetaBar } from "../components/composer/ComposerMetaBar";
import { SystemInstructionsModal } from "../components/SystemInstructionsModal";
import { RuntimeControlModal } from "../components/RuntimeControlModal";
import { TerminalDrawer } from "../components/TerminalDrawer";
import { SessionInspectorModal } from "../components/SessionInspectorModal";
import { SecurityCredentialsModal } from "../components/SecurityCredentialsModal";
import { DevToolsModal } from "../components/DevToolsModal";
import { StudioMediaModal } from "../components/StudioMediaModal";
import { RemoteSyncModal } from "../components/RemoteSyncModal";
import { ArtifactPanel } from "../components/ArtifactPanel";
import { ContextUsageModal } from "../components/ContextUsageModal";
import { ChatThread } from "../components/ChatThread";
import { SlashCommandSheet } from "../components/SlashCommandSheet";
import { BootstrapSplash } from "../components/BootstrapSplash";
import { WorkspaceWelcomeScreen } from "../components/WorkspaceWelcomeScreen";
import { DirectoryBrowserModal } from "../components/DirectoryBrowserModal";
import { formatModelPrice, isFreeModel } from "../utils/modelPricing";
import {
  resolveHapticKind,
  setHapticIntensity,
  triggerHaptic,
} from "../utils/haptics";
import { nativeBridge } from "../bridge/nativeBridge";
import {
  isFormNotFoundError,
  isPermissionNotFoundError,
  opencodeClient,
} from "../api/opencodeClient";
import { ACTIVE_EVENT_SET, ACTIVE_OPENCODE_EVENTS, EVENT_INVALIDATION_MAP } from "../sync/opencodeEvents";
import { App } from "../App";
import fs from "node:fs";
import path from "node:path";

function assertZeroNativeStockChrome(container: HTMLElement) {
  expect(container.querySelectorAll("select")).toHaveLength(0);
  expect(container.querySelectorAll("dialog")).toHaveLength(0);
  expect(container.querySelectorAll("datalist")).toHaveLength(0);
  expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
  expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(0);
  expect(container.querySelectorAll('input[type="date"]')).toHaveLength(0);
  expect(container.querySelectorAll('input[type="color"]')).toHaveLength(0);
  expect(container.querySelectorAll('input[type="range"]')).toHaveLength(0);
}

describe("FREE-CODE custom UI & DOM audit", () => {
  it("renders App with zero native select/dialog/checkbox/radio/date/color chrome", () => {
    const { container } = render(<App />);
    assertZeroNativeStockChrome(container);
  });

  it("renders custom PermissionDialog and submits approve/deny", () => {
    const onReply = vi.fn();
    const { container } = render(
      <PermissionDialog
        request={{
          id: "per_123",
          sessionID: "ses_1",
          action: "shell",
          resources: ["rm -rf /tmp/test"],
          save: ["rm *"],
        }}
        submitting={false}
        onReply={onReply}
      />,
    );
    assertZeroNativeStockChrome(container);
    expect(screen.getByText("rm -rf /tmp/test")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve once" }));
    expect(onReply).toHaveBeenCalledWith(
      expect.objectContaining({ id: "per_123" }),
      "once",
    );
  });

  it("renders ToolCallCard collapsed by default and expands to show IO", () => {
    const { container } = render(
      <ToolCallCard
        tool={{
          type: "tool",
          id: "call_1",
          name: "shell",
          state: {
            status: "completed",
            input: { command: "echo hi" },
            content: [{ type: "text", text: "hi\n" }],
          },
        }}
      />,
    );
    assertZeroNativeStockChrome(container);
    expect(screen.queryByText("Input")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Input")).toBeInTheDocument();
    expect(screen.getByText("Output")).toBeInTheDocument();
  });

  it("renders searchable SelectCombobox without native select", () => {
    const onChange = vi.fn();
    const { container } = render(
      <SelectCombobox
        label="Select model"
        value="anthropic/claude-sonnet"
        options={[
          { value: "anthropic/claude-sonnet", label: "Claude Sonnet", group: "Anthropic" },
          { value: "openai/gpt-5", label: "GPT-5", group: "OpenAI" },
        ]}
        onChange={onChange}
      />,
    );
    assertZeroNativeStockChrome(container);
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.change(screen.getByLabelText("Search Select model"), { target: { value: "gpt" } });
    fireEvent.click(screen.getByRole("option", { name: /GPT-5/ }));
    expect(onChange).toHaveBeenCalledWith("openai/gpt-5");
  });

  it("renders CustomSwitch with role=switch and zero native checkbox", () => {
    const onChange = vi.fn();
    const { container } = render(
      <CustomSwitch checked={false} onChange={onChange} label="Keep CPU awake" />,
    );
    assertZeroNativeStockChrome(container);
    const sw = screen.getByRole("switch");
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("renders SettingsScreen with Sync, daemon recovery controls, and zero native chrome", () => {
    const onRefreshData = vi.fn();
    const onRebootstrap = vi.fn();
    const { container } = render(
      <SettingsScreen
        theme="dark"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{
          status: "error",
          label: "Error",
          detail: "Port unreachable",
          port: 4096,
          wakeLockHeld: false,
        }}
        storageStatus={{
          granted: false,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          homeDir: "/home",
          workspaceDir: "/workspace",
          apiLevel: 33,
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={onRebootstrap}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        providers={[]}
        models={[]}
        integrations={[{ id: "anthropic", name: "Anthropic", methods: [{ id: "key", type: "key" }] }]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        savedProviders={[]}
        onSaveProviderKey={vi.fn().mockResolvedValue(undefined)}
        onDeleteProviderKey={vi.fn()}
        logs={["opencode process launched"]}
        onRefreshData={onRefreshData}
      />,
    );
    assertZeroNativeStockChrome(container);
    expect(screen.getByText(/Agent daemon is error/i)).toBeInTheDocument();
    expect(screen.getAllByText(/opencode process launched/).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: "Refresh provider and daemon state" }));
    expect(onRefreshData).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Repair / Sync Runtime" })[0]);
    expect(onRebootstrap).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Full Clean Reset" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Clean Reset & Re-download" }));
    expect(onRebootstrap).toHaveBeenCalledTimes(2);
  });

  it("renders ModelPickerSheet with provider filter pills and zero nested modal clipping", () => {
    const onSelectModel = vi.fn();
    render(
      <ModelPickerSheet
        open
        onClose={vi.fn()}
        providers={[
          { id: "openrouter", name: "OpenRouter", activation: "enabled" },
          { id: "opencode", name: "OpenCode", activation: "enabled" },
        ]}
        models={[
          {
            id: "nvidia/nemotron-3.5-super",
            modelID: "nvidia/nemotron-3.5-super",
            providerID: "openrouter",
            name: "Nemotron 3.5 Super",
            status: "active",
            enabled: true,
            limit: { context: 131072, output: 8192 },
          },
          {
            id: "big-pickle",
            modelID: "big-pickle",
            providerID: "opencode",
            name: "SubQ Savant 1.4 Free",
            status: "active",
            enabled: true,
            limit: { context: 64000, output: 4096 },
          },
        ]}
        activeModelRef="openrouter/nvidia/nemotron-3.5-super"
        onSelectModel={onSelectModel}
      />,
    );
    assertZeroNativeStockChrome(document.body);
    fireEvent.click(screen.getByRole("button", { name: /FREE-CODE \(1\)/ }));
    expect(screen.queryByText("Nemotron 3.5 Super")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /SubQ Savant 1\.4 Free/ }));
    expect(onSelectModel).toHaveBeenCalledWith("opencode/big-pickle");
  });

  it("renders AttachmentSheet for file, folder, and direct path attachments with zero native chrome", () => {
    const onAttach = vi.fn();
    render(
      <AttachmentSheet
        open
        onClose={vi.fn()}
        storageStatus={{
          granted: true,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          homeDir: "/home",
          workspaceDir: "/workspace",
          apiLevel: 33,
        }}
        onAttach={onAttach}
        onError={vi.fn()}
      />,
    );
    assertZeroNativeStockChrome(document.body);
    const input = screen.getByLabelText("Local file or folder path");
    fireEvent.change(input, { target: { value: "/storage/emulated/0/Download/demo.txt" } });
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    expect(onAttach).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "demo.txt",
        uri: "file:///storage/emulated/0/Download/demo.txt",
      }),
    );
  });

  it("renders FormPromptDialog for websearch/question prompts with zero native chrome", () => {
    const onSubmit = vi.fn();
    render(
      <FormPromptDialog
        form={{
          id: "frm_123",
          sessionID: "ses_1",
          title: "Web Search",
          fields: [
            {
              key: "choice",
              type: "string",
              description: "Allow OpenCode to search the web?",
              required: true,
              options: [
                { value: "allow", label: "Allow search via OpenCode Web Search" },
                { value: "disable", label: "Disable web search" },
              ],
            },
          ],
        }}
        submitting={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    assertZeroNativeStockChrome(document.body);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ id: "frm_123" }),
      { choice: "allow" },
    );
  });

  it("renders MarkdownRenderer GFM tables, inline code, and code blocks", () => {
    const onOpenArt = vi.fn();
    const { container } = render(
      <MarkdownRenderer
        text={[
          "## Tool Matrix",
          "",
          "| Tool | Status |",
          "|---|---|",
          "| `write` | Works |",
          "",
          "```html",
          "<h1>Hello</h1>",
          "```",
        ].join("\n")}
        onOpenCodeAsArtifact={onOpenArt}
      />,
    );
    assertZeroNativeStockChrome(container);
    expect(container.querySelector("table")).toBeInTheDocument();
    expect(screen.getByText("Tool Matrix")).toBeInTheDocument();
    expect(screen.getByText("write")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(onOpenArt).toHaveBeenCalledWith("<h1>Hello</h1>", "html");
  });

  it("keeps focus on search input inside BottomSheet while typing across re-renders", () => {
    const Wrapper: React.FC = () => {
      const [tick, setTick] = React.useState(0);
      return (
        <div>
          <span data-testid="tick">{tick}</span>
          <ModelPickerSheet
            open
            onClose={() => setTick((t) => t + 1)}
            providers={[{ id: "openrouter", name: "OpenRouter", activation: "enabled" }]}
            models={[
              {
                id: "deepseek-chat",
                modelID: "deepseek-chat",
                providerID: "openrouter",
                name: "DeepSeek Chat",
                status: "active",
                enabled: true,
                limit: { context: 128000, output: 8192 },
              },
            ]}
            activeModelRef="openrouter/deepseek-chat"
            onSelectModel={vi.fn()}
          />
        </div>
      );
    };
    render(<Wrapper />);
    const input = screen.getByLabelText("Search models") as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "d" } });
    fireEvent.change(input, { target: { value: "de" } });
    expect(document.activeElement).toBe(input);
  });

  it("renders ChatThread with Token HUD, TaskChecklistBar, LiveThinkingCard, and Slash Commands", () => {
    const onRunSlash = vi.fn();
    const { container } = render(
      <ChatThread
        messages={[
          {
            id: "msg_1",
            type: "assistant",
            agent: "build",
            model: { id: "claude-sonnet", providerID: "anthropic" },
            content: [
              {
                type: "tool",
                id: "call_todo",
                name: "todowrite",
                state: {
                  status: "completed",
                  metadata: {
                    todos: [
                      { content: "Parse markdown", status: "completed" },
                      { content: "Build HUD", status: "in_progress" },
                    ],
                  },
                },
              },
              { type: "text", text: "Done checking!" },
            ],
            tokens: { input: 42100, output: 500, reasoning: 0, cache: { read: 0, write: 0 } },
            cost: 0.012,
            time: { created: 1000, completed: 4000 },
          },
        ]}
        loading={false}
        running={false}
        activeModelLabel="anthropic/claude-sonnet"
        activeAgentId="build"
        agents={[{ id: "build", name: "build", mode: "primary", hidden: false }]}
        availableVariants={["low", "high"]}
        onSelectVariant={vi.fn()}
        onCycleAgent={vi.fn()}
        contextUsed={42100}
        contextLimit={128000}
        sessionTokens={{ input: 42100, output: 500, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0.012}
        activeSubagents={[]}
        serverCommands={[{ name: "review", description: "review git diff" }]}
        skills={[]}
        attachments={[]}
        onRemoveAttachment={vi.fn()}
        onAttachFile={vi.fn()}
        onSend={vi.fn()}
        onRunSlashCommand={onRunSlash}
        onInterrupt={vi.fn()}
        onOpenDiffPanel={vi.fn()}
        onOpenModelPicker={vi.fn()}
        onOpenContextModal={vi.fn()}
        onOpenHub={vi.fn()}
        onOpenSubagent={vi.fn()}
        onOpenCodeAsArtifact={vi.fn()}
        onForkAtMessage={vi.fn()}
        onRevertToMessage={vi.fn()}
      />,
    );
    assertZeroNativeStockChrome(container);
    // Token/Context HUD pill moved from ChatThread composer bottom to App.tsx top-right header
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    const slashSrc = fs.readFileSync(path.resolve(__dirname, "../components/SlashCommandSheet.tsx"), "utf8");
    expect(screen.queryByRole("button", { name: "Inspect token and context usage" })).not.toBeInTheDocument();
    expect(appSrc).toContain('aria-label="Inspect token and context usage"');
    expect(appSrc).toContain('aria-label="System instructions"');
    expect(appSrc).not.toContain('activeSession?.title || "FREE-CODE"');
    expect(appSrc).toContain("connectionConnected={sseConnected}");
    expect(appSrc).not.toContain('aria-label="Open capabilities hub"');
    expect(appSrc).not.toContain('aria-label="Open command palette"');
    expect(appSrc).not.toContain('aria-label="Toggle files and diffs panel"');
    expect(appSrc).toContain('case "command":');
    expect(slashSrc).toContain('name: "command"');
    expect(screen.getByText("Build HUD")).toBeInTheDocument();
    const textarea = screen.getByLabelText("Message prompt");
    fireEvent.change(textarea, { target: { value: "/rev" } });
    expect(screen.getByRole("listbox", { name: "Slash commands" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("/review"));
    expect(onRunSlash).toHaveBeenCalledWith(expect.objectContaining({ name: "review" }), "");
  });

  it("renders WorkspaceHubModal, ArtifactPanel, ContextUsageModal, and Infinity BootstrapSplash with zero native chrome", () => {
    const onBrowseDir = vi.fn();
    render(
      <>
        <BootstrapSplash
          state={{
            step: "provision_runtime",
            stepLabel: "Provision",
            message: "Installing runtime",
            progress: 45,
            ready: false,
            error: null,
          }}
          onRetry={vi.fn()}
        />
        <WorkspaceHubModal
          open
          initialTab="mcp"
          onClose={vi.fn()}
          mcpServers={[{ name: "fs", status: { status: "connected" }, title: "Filesystem MCP" }]}
          mcpResources={{ resources: [], templates: [] }}
          skills={[]}
          plugins={[]}
          agents={[]}
          activeAgentId="build"
          onRefresh={vi.fn()}
          onSyncMcpJson={vi.fn().mockResolvedValue(1)}
          onAddMcp={vi.fn().mockResolvedValue(undefined)}
          onToggleMcp={vi.fn().mockResolvedValue(undefined)}
          onRemoveMcp={vi.fn().mockResolvedValue(undefined)}
          onRunSkill={vi.fn().mockResolvedValue(undefined)}
          onCheckPluginUpdates={vi.fn().mockResolvedValue(undefined)}
          onUpdatePlugins={vi.fn().mockResolvedValue(undefined)}
          onAddPluginPackage={vi.fn().mockResolvedValue(undefined)}
          onSelectAgent={vi.fn().mockResolvedValue(undefined)}
          onMentionAgent={vi.fn()}
        />
        <ArtifactPanel
          open
          initialTab="files"
          onClose={vi.fn()}
          diffs={[]}
          files={[{ name: "src", path: "src", type: "directory" }]}
          currentBrowseDir=""
          selectedFileContent={null}
          selectedFilePath={null}
          artifacts={[]}
          activeArtifact={null}
          localPreview={null}
          onClearLocalPreview={vi.fn()}
          onBrowseDir={onBrowseDir}
          onSearchFiles={vi.fn()}
          onSelectFile={vi.fn()}
          onSelectArtifact={vi.fn()}
          onDeleteArtifact={vi.fn()}
          onRefresh={vi.fn()}
        />
        <ContextUsageModal
          open
          onClose={vi.fn()}
          contextLimit={128000}
          sessionTokens={{ input: 1000, output: 200, reasoning: 50, cache: { read: 0, write: 0 } }}
          sessionCost={0.005}
          contextUsage={null}
          usageLimits={null}
          running={false}
          compacting={false}
          compactionError={null}
          onCompact={vi.fn()}
          onRefresh={vi.fn()}
        />
      </>,
    );
    assertZeroNativeStockChrome(document.body);
    expect(screen.getByText("Filesystem MCP")).toBeInTheDocument();
    expect(screen.getByText("Scan mcp.json")).toBeInTheDocument();
    fireEvent.click(screen.getByText("src"));
    expect(onBrowseDir).toHaveBeenCalledWith("src");
  });

  it("renders unified collapsible Reasoning inside LiveThinkingCard without duplicate header", () => {
    const { container } = render(
      <ChatThread
        messages={[
          {
            id: "msg_think",
            type: "assistant",
            agent: "build",
            model: { id: "claude-sonnet-4", providerID: "anthropic" },
            content: [
              { type: "reasoning", text: "Checking package.json dependencies first." },
              { type: "text", text: "All dependencies verified." },
            ],
            tokens: { input: 1200, output: 150, reasoning: 300, cache: { read: 0, write: 0 } },
            cost: 0.002,
            time: { created: 1000, completed: 4200 },
          },
        ]}
        loading={false}
        running={false}
        activeModelLabel="anthropic/claude-sonnet-4"
        activeAgentId="build"
        agents={[{ id: "build", name: "build", mode: "primary", hidden: false }]}
        availableVariants={[]}
        onSelectVariant={vi.fn()}
        onCycleAgent={vi.fn()}
        contextUsed={1200}
        contextLimit={128000}
        sessionTokens={{ input: 1200, output: 150, reasoning: 300, cache: { read: 0, write: 0 } }}
        sessionCost={0.002}
        activeSubagents={[]}
        serverCommands={[]}
        skills={[]}
        attachments={[]}
        onRemoveAttachment={vi.fn()}
        onAttachFile={vi.fn()}
        onSend={vi.fn()}
        onRunSlashCommand={vi.fn()}
        onInterrupt={vi.fn()}
        onOpenDiffPanel={vi.fn()}
        onOpenModelPicker={vi.fn()}
        onOpenContextModal={vi.fn()}
        onOpenHub={vi.fn()}
        onOpenSubagent={vi.fn()}
        onOpenCodeAsArtifact={vi.fn()}
        onForkAtMessage={vi.fn()}
        onRevertToMessage={vi.fn()}
      />,
    );
    assertZeroNativeStockChrome(container);
    expect(screen.getAllByText(/Thought for 3s/)).toHaveLength(1);
    expect(screen.queryByText("Checking package.json dependencies first.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Thought for 3s/i }));
    expect(screen.getByText("Checking package.json dependencies first.")).toBeInTheDocument();
  });

  it("displays active compaction status and error inside ContextUsageModal", () => {
    const { rerender } = render(
      <ContextUsageModal
        open
        onClose={vi.fn()}
        contextLimit={128000}
        sessionTokens={{ input: 5000, output: 1000, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0.01}
        contextUsage={null}
        usageLimits={null}
        running={false}
        compacting={true}
        compactionError={null}
        onCompact={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    expect(screen.getByText("Compacting...")).toBeInTheDocument();
    rerender(
      <ContextUsageModal
        open
        onClose={vi.fn()}
        contextLimit={128000}
        sessionTokens={{ input: 5000, output: 1000, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0.01}
        contextUsage={null}
        usageLimits={null}
        running={false}
        compacting={false}
        compactionError="Provider key required for compaction"
        onCompact={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    expect(screen.getByText("Provider key required for compaction")).toBeInTheDocument();
  });

  it("displays live streaming compactionDelta inside ContextUsageModal", () => {
    render(
      <ContextUsageModal
        open
        onClose={vi.fn()}
        contextLimit={128000}
        sessionTokens={{ input: 5000, output: 1000, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0.01}
        contextUsage={null}
        usageLimits={null}
        running={false}
        compacting={true}
        compactionDelta="Summarizing earlier tool outputs..."
        compactionError={null}
        onCompact={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    expect(screen.getByText("Summarizing earlier tool outputs...")).toBeInTheDocument();
  });

  it("covers all 119 active backend SSE events with zero stale event names in App.tsx", () => {
    const schemaDir = path.resolve(process.cwd(), "../opencode/packages/schema/src");
    const appPath = path.resolve(process.cwd(), "src/App.tsx");
    const schemaFiles = fs.readdirSync(schemaDir).filter((f) => f.endsWith(".ts"));
    const backendEvents = new Set<string>();
    const re = /(?:Event\.)?(?:durable|ephemeral)\(\s*\{[^}]*type:\s*"([^"]+)"/gs;
    for (const file of schemaFiles) {
      const text = fs.readFileSync(path.join(schemaDir, file), "utf8");
      for (const m of text.matchAll(re)) {
        if (m[1]) backendEvents.add(m[1]);
      }
    }
    const missingFromRegistry = [...backendEvents].filter((e) => !ACTIVE_EVENT_SET.has(e));
    const extraInRegistry = ACTIVE_OPENCODE_EVENTS.filter((e) => !backendEvents.has(e));
    expect(missingFromRegistry).toEqual([]);
    expect(extraInRegistry).toEqual([]);
    for (const ev of ACTIVE_OPENCODE_EVENTS) {
      expect(Array.isArray(EVENT_INVALIDATION_MAP[ev])).toBe(true);
    }

    // Include built-in freecode-core-mcp custom SSE events from backend source of truth
    const coreMcpSrc = fs.readFileSync(
      path.resolve(process.cwd(), "../opencode-runtime/src/freecode-core-mcp.ts"),
      "utf8",
    );
    const coreEventsBlock = coreMcpSrc.match(/CORE_SSE_EVENTS\s*=\s*\[([\s\S]*?)\]/)?.[1] || "";
    const coreEvents = new Set([...coreEventsBlock.matchAll(/"(freecode\.[^"]+)"/g)].map((m) => m[1]));

    const appText = fs.readFileSync(appPath, "utf8");
    const appEventMatches = [...appText.matchAll(/evType\s*===\s*"([^"]+)"|ev\.type\s*===\s*"([^"]+)"/g)].map(
      (m) => m[1] || m[2],
    );
    const staleInApp = appEventMatches.filter((e) => !backendEvents.has(e) && !coreEvents.has(e));
    expect(staleInApp).toEqual([]);
  });

  it("renders WorkspaceHubModal Tools tab with full live registered tools list", () => {
    render(
      <WorkspaceHubModal
        open
        initialTab="tools"
        onClose={vi.fn()}
        tools={[
          { name: "read", description: "Read a file or directory", parameters: { path: "string" } },
          { name: "shell", description: "Run shell commands in workspace", parameters: { command: "string" } },
        ]}
        mcpServers={[]}
        mcpResources={{ resources: [], templates: [] }}
        skills={[]}
        plugins={[]}
        agents={[]}
        activeAgentId="build"
        onRefresh={vi.fn()}
        onAddMcp={vi.fn().mockResolvedValue(undefined)}
        onToggleMcp={vi.fn().mockResolvedValue(undefined)}
        onRemoveMcp={vi.fn().mockResolvedValue(undefined)}
        onRunSkill={vi.fn().mockResolvedValue(undefined)}
        onCheckPluginUpdates={vi.fn().mockResolvedValue(undefined)}
        onUpdatePlugins={vi.fn().mockResolvedValue(undefined)}
        onAddPluginPackage={vi.fn().mockResolvedValue(undefined)}
        onSelectAgent={vi.fn().mockResolvedValue(undefined)}
        onMentionAgent={vi.fn()}
      />,
    );
    assertZeroNativeStockChrome(document.body);
    expect(screen.getByText("read")).toBeInTheDocument();
    expect(screen.getByText("shell")).toBeInTheDocument();
    fireEvent.click(screen.getByText("read"));
    expect(screen.getByText(/"path": "string"/)).toBeInTheDocument();
  });

  it("supports SystemInstructionsModal presets and inline user message Edit CRUD", () => {
    const onUpsert = vi.fn();
    const onEdit = vi.fn();
    render(
      <>
        <SystemInstructionsModal
          open
          onClose={vi.fn()}
          presets={[{ id: "p1", title: "Concise", content: "Be concise.", updatedAt: 100 }]}
          activePresetId="p1"
          onSelectPreset={vi.fn()}
          onUpsertPreset={onUpsert}
          onDeletePreset={vi.fn()}
        />
        <ChatThread
          messages={[
            { id: "usr_1", type: "user", text: "Original prompt", time: { created: 1000 } },
          ]}
          loading={false}
          running={false}
          activeModelLabel="anthropic/claude-sonnet-4"
          activeAgentId="build"
          agents={[]}
          availableVariants={[]}
          onSelectVariant={vi.fn()}
          onCycleAgent={vi.fn()}
          contextUsed={0}
          contextLimit={128000}
          sessionTokens={{ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }}
          sessionCost={0}
          activeSubagents={[]}
          serverCommands={[]}
          skills={[]}
          attachments={[]}
          onRemoveAttachment={vi.fn()}
          onAttachFile={vi.fn()}
          onSend={vi.fn()}
          onRunSlashCommand={vi.fn()}
          onInterrupt={vi.fn()}
          onOpenDiffPanel={vi.fn()}
          onOpenModelPicker={vi.fn()}
          onOpenContextModal={vi.fn()}
          onOpenHub={vi.fn()}
          onOpenSubagent={vi.fn()}
          onOpenCodeAsArtifact={vi.fn()}
          onForkAtMessage={vi.fn()}
          onRevertToMessage={vi.fn()}
          onEditUserMessage={onEdit}
        />
      </>,
    );
    assertZeroNativeStockChrome(document.body);
    expect(screen.getByDisplayValue("Concise")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
    const editBox = screen.getByLabelText("Edit message");
    fireEvent.change(editBox, { target: { value: "Updated prompt" } });
    fireEvent.click(screen.getByRole("button", { name: "Save & resend" }));
    expect(onEdit).toHaveBeenCalledWith("usr_1", "Updated prompt");
  });

  it("renders Phase 2 RuntimeControlModal, SessionInspectorModal, and SecurityCredentialsModal with zero native chrome", () => {
    render(
      <>
        <RuntimeControlModal
          open
          initialTab="terminal"
          activeSessionId="ses_test"
          onClose={vi.fn()}
          onToast={vi.fn()}
        />
        <SessionInspectorModal
          open
          initialTab="queue"
          activeSessionId="ses_test"
          onClose={vi.fn()}
          onToast={vi.fn()}
        />
        <SecurityCredentialsModal
          open
          initialTab="credentials"
          onClose={vi.fn()}
          onToast={vi.fn()}
        />
      </>,
    );
    assertZeroNativeStockChrome(document.body);
    expect(screen.getByText("Terminal, Shells & Jobs")).toBeInTheDocument();
    expect(screen.getByText("Session Inspector")).toBeInTheDocument();
    expect(screen.getByText("Credentials & Permissions")).toBeInTheDocument();
  });

  it("renders Phase 3 DevToolsModal (Git, Config, Automations, Runtime) with zero native chrome", () => {
    render(
      <DevToolsModal
        open
        initialTab="vcs"
        onClose={vi.fn()}
        onToast={vi.fn()}
      />,
    );
    assertZeroNativeStockChrome(document.body);
    expect(screen.getByText("DevTools, Git & Config")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Runtime" }));
    expect(screen.getByText("FREE-CODE Sandbox Runtime Inspector")).toBeInTheDocument();
  });

  it("renders Phase 4 StudioMediaModal & RemoteSyncModal with zero native chrome", () => {
    render(
      <>
        <StudioMediaModal
          open
          initialTab="studio"
          activeSessionId="ses_test"
          models={[{ id: "m1", providerID: "p1", name: "Test Model" } as never]}
          onClose={vi.fn()}
          onToast={vi.fn()}
        />
        <RemoteSyncModal
          open
          initialTab="machines"
          activeSessionId="ses_test"
          onClose={vi.fn()}
          onToast={vi.fn()}
        />
      </>,
    );
    assertZeroNativeStockChrome(document.body);
    expect(screen.getByText("Studio, Blobs & Voice")).toBeInTheDocument();
    expect(screen.getByText("Remote, Pairing & Sync")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Blobs & Media" }));
    expect(screen.getByText("No stored blobs found.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    expect(screen.getByText("No voice models reported by server.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pair & Push" }));
    expect(screen.getByText("Device pairing")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Spaces & RPC" }));
    expect(screen.getByText("Space Sync KV")).toBeInTheDocument();
  });

  it("covers all 214 backend HTTP/WS endpoints in opencodeClient.ts", () => {
    const groupsDir = path.resolve(process.cwd(), "../opencode/packages/protocol/src/groups");
    const clientPath = path.resolve(process.cwd(), "src/api/opencodeClient.ts");
    const clientText = fs.readFileSync(clientPath, "utf8");
    const constMap = new Map<string, string>();
    const collectFiles = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) files.push(...collectFiles(full));
        else if (e.name.endsWith(".ts")) files.push(full);
      }
      return files;
    };
    const files = collectFiles(groupsDir);
    for (const f of files) {
      const text = fs.readFileSync(f, "utf8");
      for (const m of text.matchAll(/export const ([A-Z0-9_]+)\s*=\s*"([^"]+)"/g)) {
        constMap.set(m[1], m[2]);
      }
    }
    const routeList: Array<{ id: string; rawPath: string }> = [];
    const epRe = /HttpApiEndpoint\.(?:get|post|put|patch|delete)\(\s*"([^"]+)"\s*,\s*(?:"([^"]+)"|`([^`]+)`|([A-Z0-9_]+))/g;
    for (const f of files) {
      const text = fs.readFileSync(f, "utf8");
      const localVars = new Map(constMap);
      for (const m of text.matchAll(/(?:export )?const ([A-Za-z0-9_]+)\s*=\s*"([^"]+)"/g)) {
        localVars.set(m[1], m[2]);
      }
      for (const m of text.matchAll(epRe)) {
        let p = m[2] || m[3] || localVars.get(m[4] || "") || "";
        p = p.replace(/\$\{([A-Za-z0-9_]+)\}/g, (_, k: string) => localVars.get(k) || "");
        if (p) routeList.push({ id: m[1], rawPath: p });
      }
    }
    const normalizedClient = clientText.replace(/\$\{[^}]+\}/g, ":p");
    const missing = routeList.filter((ep) => {
      if (ep.rawPath === "/api/event") return !clientText.includes("/api/event");
      const base = ep.rawPath
        .replace(/:[^/]+/g, ":p")
        .replace(/\/\*$/, "");
      return !normalizedClient.includes(base);
    });
    expect(missing).toEqual([]);
    expect(routeList.length).toBeGreaterThanOrEqual(210);
  });

  it("queries session messages with limit <= 200 matching opencode schema", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await opencodeClient.listMessages("ses_test123");
    const requestedUrl = String(fetchSpy.mock.calls[0]?.[0] ?? "");
    expect(requestedUrl).toContain("limit=200");
    fetchSpy.mockRestore();
  });

  it("sends schema-exact sessionID/name payloads for MCP App endpoints and renders version badge", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    await opencodeClient.readMcpAppResource("srv", "ses_1", "ui://view");
    await opencodeClient.callMcpAppTool("srv", "ses_1", "ping", { ok: true });
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      sessionID: "ses_1",
      uri: "ui://view",
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
      sessionID: "ses_1",
      name: "ping",
      arguments: { ok: true },
    });
    fetchSpy.mockRestore();

    render(
      <BootstrapSplash
        state={{
          step: "check",
          stepLabel: "Check",
          message: "Checking",
          progress: 10,
          ready: false,
          error: null,
        }}
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByText(/^v\d+\.\d+\.\d+$/)).toBeInTheDocument();
  });

  it("sends application/octet-stream Uint8Array for writeFileText (fixes HTTP 415 on MCP add)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { path: "/tmp/opencode.json" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await opencodeClient.writeFileText("/tmp/opencode.json", '{"mcp":{}}\n');
    const init = fetchSpy.mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);
    expect(headers.get("Content-Type")).toBe("application/octet-stream");
    expect(ArrayBuffer.isView(init?.body)).toBe(true);
    expect(new TextDecoder().decode(init?.body as Uint8Array)).toBe('{"mcp":{}}\n');
    fetchSpy.mockRestore();
  });

  it("gives ModelPickerSheet a single independent scrollable listbox container", () => {
    render(
      <ModelPickerSheet
        open
        onClose={vi.fn()}
        providers={[{ id: "openrouter", name: "OpenRouter" } as never]}
        models={Array.from({ length: 20 }, (_, i) => ({
          id: `m-${i}`,
          providerID: "openrouter",
          name: `Model ${i}`,
          enabled: true,
          type: "chat",
        })) as never}
        activeModelRef="openrouter/m-0"
        onSelectModel={vi.fn()}
      />,
    );
    const listbox = screen.getByRole("listbox", { name: "Available models" });
    expect(listbox.className).toContain("overflow-y-auto");
    expect(listbox.className).toContain("min-h-0");
    expect(listbox.className).toContain("overscroll-contain");
  });

  it("supports Phase 2 Delete buttons (user & AI), ConfirmActionModal, live tok/s HUD, and deleteSessionMessage API", async () => {
    const onDelete = vi.fn();
    const onPrimary = vi.fn();
    const onSecondary = vi.fn();
    render(
      <>
        <ChatThread
          messages={[
            { id: "usr_p2", type: "user", text: "Hello", time: { created: 1000 } },
            {
              id: "ast_p2",
              type: "assistant",
              agent: "build",
              model: { id: "m1", providerID: "p1" },
              content: [{ type: "text", text: "Streaming reply" }],
              time: { created: 1000, completed: 2000 },
            },
          ]}
          loading={false}
          running={true}
          liveStreamStats={{ estimatedOutputTokens: 400, tokensPerSec: 42 }}
          activeModelLabel="p1/m1"
          activeAgentId="build"
          agents={[]}
          availableVariants={[]}
          onSelectVariant={vi.fn()}
          onCycleAgent={vi.fn()}
          contextUsed={1000}
          contextLimit={10000}
          sessionTokens={{ input: 1000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }}
          sessionCost={0.01}
          activeSubagents={[]}
          serverCommands={[]}
          skills={[]}
          attachments={[]}
          onRemoveAttachment={vi.fn()}
          onAttachFile={vi.fn()}
          onSend={vi.fn()}
          onRunSlashCommand={vi.fn()}
          onInterrupt={vi.fn()}
          onOpenDiffPanel={vi.fn()}
          onOpenModelPicker={vi.fn()}
          onOpenContextModal={vi.fn()}
          onOpenHub={vi.fn()}
          onOpenSubagent={vi.fn()}
          onOpenCodeAsArtifact={vi.fn()}
          onForkAtMessage={vi.fn()}
          onRevertToMessage={vi.fn()}
          onDeleteMessage={onDelete}
        />
        <ConfirmActionModal
          open
          tone="caution"
          title="Undo from this message?"
          description="Choose instant undo or stage with Redo."
          primaryLabel="Undo now"
          primaryTone="caution"
          secondaryLabel="Undo (keep Redo)"
          onPrimary={onPrimary}
          onSecondary={onSecondary}
          onCancel={vi.fn()}
        />
      </>,
    );
    assertZeroNativeStockChrome(document.body);
    // Live tok/s HUD now lives inside App.tsx top-right header pill
    const appSrcP2 = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    expect(appSrcP2).toContain("liveStreamStats!.tokensPerSec");
    expect(appSrcP2).toContain("tok/s");
    fireEvent.click(screen.getByRole("button", { name: "Delete user message" }));
    expect(onDelete).toHaveBeenCalledWith("usr_p2", "user");
    fireEvent.click(screen.getByRole("button", { name: "Delete response" }));
    expect(onDelete).toHaveBeenCalledWith("ast_p2", "assistant");
    fireEvent.click(screen.getByRole("button", { name: "Undo now" }));
    expect(onPrimary).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Undo (keep Redo)" }));
    expect(onSecondary).toHaveBeenCalledTimes(1);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ deleted: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await opencodeClient.deleteSessionMessage("ses_1", "msg_1");
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain(
      "/api/experimental/session/ses_1/message/msg_1",
    );
    expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe("DELETE");
    fetchSpy.mockRestore();
  });

  it("supports next19.md double-layer ActivityRail sidebar (zero rolling shutter) & ToolCallCard sticky-track scrolling", () => {
    const onOpenSettings = vi.fn();
    const onOpenTerminal = vi.fn();
    const { container } = render(
      <>
        <SessionDrawer
          openMobile={false}
          onCloseMobile={vi.fn()}
          collapsedDesktop={false}
          onToggleCollapseDesktop={vi.fn()}
          sessions={[]}
          activeSessionId={null}
          runningSessions={new Set()}
          gitChangeCount={3}
          hasAppUpdate={true}
          onSelectSession={vi.fn()}
          onNewSession={vi.fn()}
          onDeleteSession={vi.fn()}
          onOpenTerminal={onOpenTerminal}
          onOpenSettings={onOpenSettings}
          onOpenInstructions={vi.fn()}
        />
        <ToolCallCard
          tool={{
            type: "tool",
            id: "tc_sticky",
            name: "read",
            state: {
              status: "completed",
              input: { path: "README.md" },
              content: [{ type: "text", text: "Hello sticky card" }],
            },
          }}
        />
      </>,
    );
    assertZeroNativeStockChrome(document.body);
    // Rolling bottom shutter must be completely gone
    expect(container.querySelector("#fc-sidebar-shutter")).toBeNull();
    // Activity Rail renders 1-tap items + live badges
    expect(screen.getByRole("navigation", { name: "Workspace activity rail" })).toBeTruthy();
    expect(screen.getByLabelText("3 pending changes")).toBeTruthy();
    expect(screen.getByLabelText("Update available")).toBeTruthy();
    // Switch Layer 2 panel seamlessly
    fireEvent.click(screen.getByRole("button", { name: "GitHub" }));
    expect(screen.getByText("Connect GitHub")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Security & Rules" }));
    // System instructions moved to top-right main header (no duplicate row in Security & Rules)
    expect(screen.queryByText("System instructions")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Terminal" }));
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".fc-card-track")).not.toBeNull();
    expect(container.querySelector(".fc-card-view")).not.toBeNull();
    expect(container.querySelector(".fc-card-body")).not.toBeNull();
  });

  it("supports next19.md Phase 2 GitHubAuthCard Device Flow, PAT, gh import, connected & needs_reauth states", async () => {
    const startSpy = vi.spyOn(opencodeClient, "startGithubDeviceFlow").mockResolvedValue({
      flowId: "ghdf_test_1",
      userCode: "ABCD-1234",
      verificationUri: "https://github.com/login/device",
      expiresIn: 900,
      interval: 5,
    });
    const cancelSpy = vi.spyOn(opencodeClient, "cancelGithubDeviceFlow").mockResolvedValue(true);
    const patSpy = vi.spyOn(opencodeClient, "loginGithubWithPat").mockResolvedValue({
      connected: true,
      status: "connected",
      activeAccount: {
        id: "1",
        login: "dzshowrav",
        name: "Showrav",
        email: "dev@example.com",
        avatarUrl: "",
        scopes: ["repo", "workflow"],
        source: "pat",
        status: "connected",
        updatedAt: Date.now(),
      },
      accounts: [
        {
          id: "1",
          login: "dzshowrav",
          name: "Showrav",
          email: "dev@example.com",
          avatarUrl: "",
          scopes: ["repo", "workflow"],
          source: "pat",
          status: "connected",
          updatedAt: Date.now(),
        },
      ],
      oauthConfigured: true,
      oauthClientIdHint: "Ov23li…1234",
      ghCliAvailable: true,
      updatedAt: Date.now(),
    });
    const onChange = vi.fn();

    const { rerender, baseElement } = render(
      <GitHubAuthCard status={null} onStatusChange={onChange} />,
    );
    assertZeroNativeStockChrome(baseElement);
    expect(screen.getByText("Connect GitHub")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue with GitHub" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import from terminal gh" })).toBeTruthy();

    // Start OAuth Device Flow -> code card appears -> Cancel cleanly
    fireEvent.click(screen.getByRole("button", { name: "Continue with GitHub" }));
    await waitFor(() => expect(screen.getByText("ABCD-1234")).toBeTruthy());
    expect(screen.getByRole("button", { name: /Copy & Open GitHub/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith("ghdf_test_1"));

    // Switch to PAT mode -> Show/Hide toggle -> submit
    fireEvent.click(screen.getByRole("button", { name: /Use PAT/i }));
    const patInput = screen.getByLabelText("GitHub Personal Access Token") as HTMLInputElement;
    expect(patInput.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(patInput.type).toBe("text");
    fireEvent.change(patInput, { target: { value: "ghp_testtoken1234567890" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Token" }));
    await waitFor(() => expect(patSpy).toHaveBeenCalledWith("ghp_testtoken1234567890"));
    expect(onChange).toHaveBeenCalled();

    // Connected + needs_reauth view
    rerender(
      <GitHubAuthCard
        status={{
          connected: false,
          status: "needs_reauth",
          activeAccount: {
            id: "1",
            login: "dzshowrav",
            name: "Showrav",
            email: "dev@example.com",
            avatarUrl: "",
            scopes: ["repo", "workflow"],
            source: "gh-cli",
            status: "needs_reauth",
            updatedAt: Date.now(),
          },
          accounts: [
            {
              id: "1",
              login: "dzshowrav",
              name: "Showrav",
              email: "dev@example.com",
              avatarUrl: "",
              scopes: ["repo", "workflow"],
              source: "gh-cli",
              status: "needs_reauth",
              updatedAt: Date.now(),
            },
          ],
          oauthConfigured: true,
          oauthClientIdHint: "Ov23li…1234",
          ghCliAvailable: true,
          updatedAt: Date.now(),
        }}
        onStatusChange={onChange}
      />,
    );
    expect(screen.getByText("@dzshowrav")).toBeTruthy();
    expect(screen.getByText("Reconnect required")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reconnect GitHub" })).toBeTruthy();
    expect(screen.getByText("repo")).toBeTruthy();
    expect(screen.getByText("workflow")).toBeTruthy();
    assertZeroNativeStockChrome(baseElement);

    startSpy.mockRestore();
    cancelSpy.mockRestore();
    patSpy.mockRestore();
  });

  it("supports next19.md Phase 3 SourceControlTab & HistoryTab (init, AI Write, stage/commit, discard guard)", async () => {
    const aiSpy = vi.spyOn(opencodeClient, "generateGitCommitMessage").mockResolvedValue({
      message: "feat(src): update app.tsx",
      source: "deterministic",
    });
    const stageSpy = vi.spyOn(opencodeClient, "stageGitPaths").mockResolvedValue({
      isRepo: true,
      branch: "main",
      upstream: "origin/main",
      ahead: 1,
      behind: 0,
      remoteUrl: "https://github.com/dzshowrav/FREE-CODE.git",
      ownerRepo: "dzshowrav/FREE-CODE",
      staged: [{ path: "src/app.tsx", code: "M", group: "staged" }],
      unstaged: [],
      untracked: [],
      conflicts: [],
      totalChanges: 1,
      dirty: true,
      branches: ["main", "feat/git"],
      updatedAt: Date.now(),
    });
    const commitSpy = vi.spyOn(opencodeClient, "commitGitChanges").mockResolvedValue({
      hash: "abc1234",
      status: {
        isRepo: true,
        branch: "main",
        upstream: "origin/main",
        ahead: 2,
        behind: 0,
        remoteUrl: "https://github.com/dzshowrav/FREE-CODE.git",
        ownerRepo: "dzshowrav/FREE-CODE",
        staged: [],
        unstaged: [],
        untracked: [],
        conflicts: [],
        totalChanges: 0,
        dirty: false,
        branches: ["main", "feat/git"],
        updatedAt: Date.now(),
      },
    });
    const onStatus = vi.fn();

    // Non-git folder shows friendly init CTA
    const { rerender, baseElement } = render(
      <SourceControlTab
        status={null}
        stashes={[]}
        onStatusChange={onStatus}
        onRefresh={vi.fn()}
      />,
    );
    expect(screen.getByText("Not a Git repository")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Initialize Git Repository" })).toBeTruthy();
    assertZeroNativeStockChrome(baseElement);

    // Active repo view with staged + unstaged files
    rerender(
      <>
        <SourceControlTab
          status={{
            isRepo: true,
            branch: "main",
            upstream: "origin/main",
            ahead: 1,
            behind: 2,
            remoteUrl: "https://github.com/dzshowrav/FREE-CODE.git",
            ownerRepo: "dzshowrav/FREE-CODE",
            staged: [{ path: "src/app.tsx", code: "M", group: "staged" }],
            unstaged: [{ path: "src/utils.ts", code: "M", group: "unstaged" }],
            untracked: [],
            conflicts: [],
            totalChanges: 2,
            dirty: true,
            branches: ["main", "feat/git"],
            updatedAt: Date.now(),
          }}
          stashes={[{ index: 0, ref: "stash@{0}", message: "WIP backup" }]}
          onStatusChange={onStatus}
          onRefresh={vi.fn()}
        />
        <HistoryTab
          commits={[
            {
              hash: "abc1234567890",
              shortHash: "abc1234",
              author: "Showrav",
              email: "dev@example.com",
              dateIso: "2026-12-28T10:00:00Z",
              relativeTime: "2m ago",
              subject: "feat: ship double-layer sidebar",
            },
          ]}
          onRefresh={vi.fn()}
        />
      </>,
    );
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText("Pull (2)")).toBeTruthy();
    expect(screen.getByText("Push (1)")).toBeTruthy();
    expect(screen.getByText("feat: ship double-layer sidebar")).toBeTruthy();
    expect(screen.getByText("abc1234")).toBeTruthy();

    // Stage unstaged file
    fireEvent.click(screen.getByRole("button", { name: "Stage utils.ts" }));
    await waitFor(() => expect(stageSpy).toHaveBeenCalledWith(["src/utils.ts"]));

    // AI Write commit message + Commit
    fireEvent.click(screen.getByRole("button", { name: "AI Write" }));
    await waitFor(() => expect(aiSpy).toHaveBeenCalled());
    await waitFor(() =>
      expect((screen.getByLabelText("Commit message") as HTMLTextAreaElement).value).toBe(
        "feat(src): update app.tsx",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    await waitFor(() => expect(commitSpy).toHaveBeenCalledWith("feat(src): update app.tsx"));

    // Custom ConfirmActionModal opens on Discard (zero window.confirm)
    fireEvent.click(screen.getByRole("button", { name: "Discard utils.ts" }));
    await waitFor(() => expect(screen.getByText("Discard changes?")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    assertZeroNativeStockChrome(baseElement);

    aiSpy.mockRestore();
    stageSpy.mockRestore();
    commitSpy.mockRestore();
  });

  it("supports next19.md Phase 5 GitHubPanel (6 tabs + 1-tap Ask AI shortcuts for PR, Issue & failing CI)", async () => {
    const prSpy = vi.spyOn(opencodeClient, "listGithubPrs").mockResolvedValue([
      {
        number: 12,
        title: "Add double-layer sidebar",
        state: "open",
        draft: false,
        author: "dzshowrav",
        headRef: "feat/sidebar",
        baseRef: "main",
        htmlUrl: "https://github.com/dzshowrav/FREE-CODE/pull/12",
        body: "Replaces shutter",
        comments: 0,
        createdAt: "2026-12-28T00:00:00Z",
        updatedAt: "2026-12-28T00:00:00Z",
      },
    ]);
    const prFilesSpy = vi.spyOn(opencodeClient, "getGithubPrFiles").mockResolvedValue([
      { filename: "ActivityRail.tsx", status: "added", additions: 120, deletions: 0, patch: "" },
    ]);
    const issueSpy = vi.spyOn(opencodeClient, "listGithubIssues").mockResolvedValue([
      {
        number: 5,
        title: "Fix horizontal scroll overflow",
        state: "open",
        author: "alice",
        labels: ["bug"],
        htmlUrl: "https://github.com/dzshowrav/FREE-CODE/issues/5",
        body: "Overflows at 360px",
        comments: 1,
        createdAt: "2026-12-28T00:00:00Z",
        updatedAt: "2026-12-28T00:00:00Z",
      },
    ]);
    const ciRunsSpy = vi.spyOn(opencodeClient, "listGithubCiRuns").mockResolvedValue([
      {
        id: 9001,
        name: "Android CI",
        workflowId: 1,
        headBranch: "main",
        headSha: "abc1234",
        status: "completed",
        conclusion: "failure",
        event: "push",
        htmlUrl: "https://github.com/dzshowrav/FREE-CODE/actions/runs/9001",
        runNumber: 88,
        createdAt: "2026-12-28T00:00:00Z",
        updatedAt: "2026-12-28T00:00:00Z",
      },
    ]);
    const ciJobsSpy = vi.spyOn(opencodeClient, "listGithubCiJobs").mockResolvedValue([
      {
        id: 42,
        name: "Build APK",
        status: "completed",
        conclusion: "failure",
        startedAt: "2026-12-28T00:00:00Z",
        completedAt: "2026-12-28T00:05:00Z",
        steps: [],
      },
    ]);
    const ciLogsSpy = vi.spyOn(opencodeClient, "getGithubCiJobLogs").mockResolvedValue({
      jobId: 42,
      log: "FAILED: Unresolved reference foo",
    });
    const reposSpy = vi.spyOn(opencodeClient, "listGithubRepos").mockResolvedValue([
      {
        id: 1,
        name: "FREE-CODE",
        fullName: "dzshowrav/FREE-CODE",
        description: "Android AI coding workspace",
        private: false,
        defaultBranch: "main",
        htmlUrl: "https://github.com/dzshowrav/FREE-CODE",
        cloneUrl: "https://github.com/dzshowrav/FREE-CODE.git",
        stars: 12,
        openIssues: 1,
        language: "TypeScript",
        updatedAt: "2026-12-28T00:00:00Z",
      },
    ]);

    const onAskAi = vi.fn();
    const onCiFail = vi.fn();

    const { baseElement } = render(
      <GitHubPanel
        auth={{
          connected: true,
          status: "connected",
          activeAccount: {
            id: "1",
            login: "dzshowrav",
            name: "Showrav",
            email: "dev@example.com",
            avatarUrl: "",
            scopes: ["repo", "workflow"],
            source: "device",
            status: "connected",
            updatedAt: Date.now(),
          },
          accounts: [],
          oauthConfigured: true,
          oauthClientIdHint: "Ov23li…1234",
          ghCliAvailable: true,
          updatedAt: Date.now(),
        }}
        onAuthChange={vi.fn()}
        gitStatus={{
          isRepo: true,
          branch: "feat/sidebar",
          upstream: "origin/feat/sidebar",
          ahead: 0,
          behind: 0,
          remoteUrl: "https://github.com/dzshowrav/FREE-CODE.git",
          ownerRepo: "dzshowrav/FREE-CODE",
          staged: [],
          unstaged: [],
          untracked: [],
          conflicts: [],
          totalChanges: 0,
          dirty: false,
          branches: ["main", "feat/sidebar"],
          updatedAt: Date.now(),
        }}
        gitCommits={[]}
        gitStashes={[]}
        onGitStatusChange={vi.fn()}
        onRefreshGit={vi.fn()}
        onCiFailureChange={onCiFail}
        onAskAi={onAskAi}
      />,
    );

    expect(screen.getByText("@dzshowrav")).toBeTruthy();
    expect(screen.getByText("dzshowrav/FREE-CODE")).toBeTruthy();

    // PRs tab + Ask AI to review
    fireEvent.click(screen.getByRole("tab", { name: "PRs" }));
    await waitFor(() => expect(screen.getByText("#12 Add double-layer sidebar")).toBeTruthy());
    fireEvent.click(screen.getByText("#12 Add double-layer sidebar"));
    await waitFor(() => expect(prFilesSpy).toHaveBeenCalledWith(12, "dzshowrav/FREE-CODE"));
    fireEvent.click(screen.getByRole("button", { name: /Ask AI to review/i }));
    expect(onAskAi).toHaveBeenCalledWith(expect.stringContaining("Review GitHub PR #12"));

    // Issues tab + Ask AI to solve
    fireEvent.click(screen.getByRole("tab", { name: "Issues" }));
    await waitFor(() => expect(screen.getByText("#5 Fix horizontal scroll overflow")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Ask AI to solve/i }));
    expect(onAskAi).toHaveBeenCalledWith(expect.stringContaining("Issue #5"));

    // CI tab + ciFailed callback + Ask AI to fix failure
    fireEvent.click(screen.getByRole("tab", { name: "CI" }));
    await waitFor(() => expect(screen.getByText("Android CI #88")).toBeTruthy());
    expect(onCiFail).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByText("Android CI #88"));
    await waitFor(() => expect(screen.getByText("Build APK")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Ask AI to fix failure/i }));
    await waitFor(() =>
      expect(onAskAi).toHaveBeenCalledWith(expect.stringContaining("Unresolved reference foo")),
    );

    // Repos tab
    fireEvent.click(screen.getByRole("tab", { name: "Repos" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Clone" })).toBeTruthy());
    assertZeroNativeStockChrome(baseElement);

    prSpy.mockRestore();
    prFilesSpy.mockRestore();
    issueSpy.mockRestore();
    ciRunsSpy.mockRestore();
    ciJobsSpy.mockRestore();
    ciLogsSpy.mockRestore();
    reposSpy.mockRestore();
  });

  it("supports Phase 4 Agents CRUD UI, Saved Rules Add/Edit/Delete UI, and fallback tools endpoint", async () => {
    render(
      <>
        <WorkspaceHubModal
          open
          initialTab="agents"
          onClose={vi.fn()}
          mcpServers={[]}
          mcpResources={{ resources: [], templates: [] }}
          skills={[]}
          plugins={[]}
          agents={[
            { id: "build", name: "Build", mode: "primary", description: "Default", hidden: false },
            { id: "reviewer", name: "Reviewer", mode: "subagent", description: "Reviews code", hidden: false },
          ]}
          activeAgentId="build"
          onRefresh={vi.fn()}
          onAddMcp={vi.fn().mockResolvedValue(undefined)}
          onToggleMcp={vi.fn().mockResolvedValue(undefined)}
          onRemoveMcp={vi.fn().mockResolvedValue(undefined)}
          onRunSkill={vi.fn().mockResolvedValue(undefined)}
          onCheckPluginUpdates={vi.fn().mockResolvedValue(undefined)}
          onUpdatePlugins={vi.fn().mockResolvedValue(undefined)}
          onAddPluginPackage={vi.fn().mockResolvedValue(undefined)}
          onSelectAgent={vi.fn().mockResolvedValue(undefined)}
          onMentionAgent={vi.fn()}
        />
        <SecurityCredentialsModal
          open
          initialTab="permissions"
          onClose={vi.fn()}
          onToast={vi.fn()}
        />
      </>,
    );
    assertZeroNativeStockChrome(document.body);
    expect(screen.getByText("FREE-CODE Capabilities Hub")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete agent reviewer" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete agent build" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /New agent/i }));
    expect(screen.getByLabelText("Agent ID")).toBeInTheDocument();
    expect(screen.getByLabelText("Rule action")).toBeInTheDocument();
    expect(screen.getByLabelText("Rule resource pattern")).toBeInTheDocument();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: "perm_1", action: "shell", resource: "git *" } }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ name: "read" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    await opencodeClient.createSavedPermission({ action: "shell", resource: "git *" });
    const tools = await opencodeClient.listExperimentalTools();
    expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("/api/permission/saved");
    expect(tools).toEqual([{ name: "read" }]);
    fetchSpy.mockRestore();
  });

  it("supports Phase 5 NaraRouter preset, CustomProviderDrawer CRUD, :online toggle & zero native chrome", async () => {
    const onToggleWebSearch = vi.fn();
    render(
      <>
        <SettingsScreen
          theme="dark"
          onChangeTheme={vi.fn()}
          motionPref="full"
          onChangeMotionPref={vi.fn()}
          serviceStatus={{ status: "running", label: "Running", detail: "OK", port: 4096, wakeLockHeld: false }}
          storageStatus={{
            granted: true,
            sharedPath: "/storage/emulated/0",
            homeStoragePath: "~/storage",
            homeDir: "/home",
            workspaceDir: "/home/workspace",
            apiLevel: 33,
          }}
          syncing={false}
          onRestartServer={vi.fn()}
          onRebootstrap={vi.fn()}
          onRequestStorageAccess={vi.fn()}
          onToggleWakeLock={vi.fn()}
          providers={[]}
          models={[]}
          integrations={[]}
          activeModelRef="nararouter/auto/bynara"
          onSelectModel={vi.fn()}
          savedProviders={[{ providerId: "nararouter", maskedHint: "sk-n••••abcd" }]}
          onSaveProviderKey={vi.fn(async () => {})}
          onDeleteProviderKey={vi.fn()}
          logs={[]}
          onRefreshData={vi.fn()}
          customProviders={[
            {
              id: "nararouter",
              name: "NaraRouter",
              protocol: "openai-chat",
              baseURL: "https://router.bynara.id/v1",
              env: ["NARAROUTER_API_KEY"],
              headers: {},
              headerKeys: [],
              modelIds: ["auto/bynara"],
              isPreset: true,
              mcpEnabled: true,
              mcpUrl: "https://router.bynara.id/mcp",
            },
          ]}
        />
        <ChatThread
          messages={[]}
          loading={false}
          running={false}
          activeModelLabel="nararouter/auto/bynara"
          activeAgentId="build"
          agents={[]}
          availableVariants={["none", "minimal", "low", "medium", "high", "xhigh", "max"]}
          activeVariant="medium"
          onSelectVariant={vi.fn()}
          webSearchEnabled={false}
          onToggleWebSearch={onToggleWebSearch}
          onCycleAgent={vi.fn()}
          contextUsed={0}
          contextLimit={128000}
          sessionTokens={{ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }}
          sessionCost={0}
          activeSubagents={[]}
          serverCommands={[]}
          skills={[]}
          attachments={[]}
          onRemoveAttachment={vi.fn()}
          onAttachFile={vi.fn()}
          onSend={vi.fn()}
          onRunSlashCommand={vi.fn()}
          onInterrupt={vi.fn()}
          onOpenDiffPanel={vi.fn()}
          onOpenModelPicker={vi.fn()}
          onOpenContextModal={vi.fn()}
          onOpenHub={vi.fn()}
          onOpenSubagent={vi.fn()}
          onOpenCodeAsArtifact={vi.fn()}
          onForkAtMessage={vi.fn()}
          onRevertToMessage={vi.fn()}
        />
      </>,
    );

    expect(screen.getByText("NaraRouter (router.bynara.id)")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /NaraRouter MCP Server/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const onlineBtn = screen.getByRole("button", { name: /Toggle NaraRouter web search/i });
    fireEvent.click(onlineBtn);
    expect(onToggleWebSearch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Add Gateway/i }));
    expect(screen.getByText("Add Custom Provider / Gateway")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Load NaraRouter Preset/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /OpenAI Responses/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Anthropic Messages/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Fetch Live Models/i })).toBeInTheDocument();
    assertZeroNativeStockChrome(document.body);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: "nararouter" }, mcpEnabled: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, status: 200, url: "https://router.bynara.id/v1/models", latencyMs: 42, models: [{ id: "auto/bynara" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    await opencodeClient.setupNaraRouter({ enableMcp: true });
    const disc = await opencodeClient.discoverCustomProviderModels({
      baseURL: "https://router.bynara.id/v1",
      protocol: "openai-chat",
    });
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("/api/experimental/nararouter/setup");
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("/api/experimental/provider/custom/discover");
    expect(disc.models[0]?.id).toBe("auto/bynara");
    fetchSpy.mockRestore();
  });

  it("supports Phase 6 DZ Ember Light default theme, local fonts, CustomClipboardBar & FREE-CODE rebrand", () => {
    const tokensCss = fs.readFileSync(path.resolve(__dirname, "../styles/tokens.css"), "utf8");
    expect(tokensCss).toContain("#FAF7F2");
    expect(tokensCss).toContain("#E96824");
    expect(tokensCss).toContain("#29251F");
    expect(tokensCss).toContain('font-family: "Inter"');
    expect(tokensCss).toContain('font-family: "Roboto Mono"');

    localStorage.clear();
    const appView = render(<App />);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    appView.unmount();

    const { container } = render(
      <div>
        <CustomClipboardBar />
        <textarea aria-label="Test editable input" defaultValue="hello world" />
        <SlashCommandSheet
          mode="slash"
          query=""
          serverCommands={[{ name: "opencode", description: "Report opencode bug" } as never]}
          agents={[]}
          skills={[]}
          onPickSlash={vi.fn()}
          onPickMention={vi.fn()}
        />
      </div>,
    );
    const ta = screen.getByLabelText("Test editable input");
    fireEvent.contextMenu(ta, { clientX: 120, clientY: 200 });
    expect(screen.getByRole("toolbar", { name: "FREE-CODE clipboard actions" })).toBeInTheDocument();
    expect(screen.getByText("/freecode")).toBeInTheDocument();
    expect(screen.getByText("Report FREE-CODE bug")).toBeInTheDocument();
    assertZeroNativeStockChrome(container);
  });

  it("supports Phase 7 full-screen TerminalDrawer extra keys, switcher, custom settings & zero native chrome", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { container } = render(
      <TerminalDrawer open={true} onClose={vi.fn()} onToast={vi.fn()} />,
    );
    expect(screen.getByRole("dialog", { name: "FREE-CODE Terminal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Terminal key ESC" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Terminal key CTRL" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Terminal key PGDN" })).toBeInTheDocument();

    const ctrlBtn = screen.getByRole("button", { name: "Terminal key CTRL" });
    fireEvent.pointerDown(ctrlBtn);
    expect(ctrlBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Open terminal settings" }));
    expect(screen.getByText("FREE-CODE Terminal Settings")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Terminal Key Logging/i })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Plugin Error Notifications/i })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Crash Report Notifications/i })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Soft Keyboard Enabled/i })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Soft Keyboard Only If No Hardware/i })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Terminal Margin Adjustment/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(screen.getByRole("button", { name: "Debug" })).toHaveAttribute("aria-pressed", "true");
    assertZeroNativeStockChrome(container);

    const saved = JSON.parse(localStorage.getItem("freecode:terminalPrefs") || "{}");
    expect(saved.logLevel).toBe("debug");
    fetchSpy.mockRestore();
  });

  it("enforces noValidate on every <form> and zero native stock tags across all components", () => {
    const componentsDir = path.resolve(__dirname, "../components");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (full.endsWith(".tsx")) out.push(full);
      }
      return out;
    };
    const missingNoValidate: string[] = [];
    const stockTags: string[] = [];
    const formRe = /<form\b([^>]*)>/gs;
    const stockRe = /<(select|dialog|datalist)\b|type="(checkbox|radio|date|color|range)"/g;
    for (const file of walk(componentsDir)) {
      const src = fs.readFileSync(file, "utf8");
      let m: RegExpExecArray | null;
      while ((m = formRe.exec(src))) {
        if (!/\bnoValidate\b/.test(m[1])) {
          missingNoValidate.push(path.relative(componentsDir, file));
        }
      }
      while ((m = stockRe.exec(src))) {
        stockTags.push(`${path.relative(componentsDir, file)}: ${m[0]}`);
      }
    }
    expect(missingNoValidate).toEqual([]);
    expect(stockTags).toEqual([]);
  });

  it("auto-marks free models like OpenCode CLI (cost input===0 + :free/-free fallback) with Free filter & badges", () => {
    expect(isFreeModel({ id: "gpt-4o", cost: [{ input: 2.5, output: 10 }] })).toBe(false);
    expect(isFreeModel({ id: "big-pickle", cost: [{ input: 0, output: 0 }] })).toBe(true);
    expect(
      isFreeModel({
        id: "tiered-model",
        cost: [
          { input: 0, output: 0 },
          { tier: { type: "context", size: 200000 }, input: 1.5, output: 5 },
        ],
      }),
    ).toBe(false);
    expect(isFreeModel({ id: "google/gemini-2.5-flash:free" })).toBe(true);
    expect(isFreeModel({ id: "deepseek-r1-free" })).toBe(true);
    expect(formatModelPrice({ id: "claude-sonnet", cost: [{ input: 3, output: 15 }] })).toBe("$3/$15");
    expect(formatModelPrice({ id: "big-pickle", cost: [{ input: 0, output: 0 }] })).toBe("Free");

    render(
      <ModelPickerSheet
        open={true}
        onClose={vi.fn()}
        providers={[{ id: "openrouter", name: "OpenRouter" } as never]}
        models={[
          {
            id: "paid-model",
            modelID: "paid-model",
            providerID: "openrouter",
            name: "Paid Model",
            status: "active",
            enabled: true,
            limit: { context: 128000, output: 8192 },
            cost: [{ input: 3, output: 15 }],
          },
          {
            id: "zero-cost-model",
            modelID: "zero-cost-model",
            providerID: "openrouter",
            name: "Zero Cost Model",
            status: "active",
            enabled: true,
            limit: { context: 128000, output: 8192 },
            cost: [{ input: 0, output: 0 }],
          },
          {
            id: "router/llama:free",
            modelID: "router/llama:free",
            providerID: "openrouter",
            name: "Llama Free",
            status: "active",
            enabled: true,
            limit: { context: 64000, output: 4096 },
          },
        ]}
        activeModelRef=""
        onSelectModel={vi.fn()}
      />,
    );

    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("Zero Cost Model");
    expect(options[0]).toHaveTextContent("Free");
    expect(options[1]).toHaveTextContent("Llama Free");
    expect(options[2]).toHaveTextContent("Paid Model");
    expect(options[2]).toHaveTextContent("$3/$15");

    fireEvent.click(screen.getByRole("button", { name: "Free (2)" }));
    const filtered = screen.getAllByRole("option");
    expect(filtered).toHaveLength(2);
    expect(screen.queryByText("Paid Model")).toBeNull();
  });

  it("renders optional C/C++ toolchain (clang/make) installer card inside DevToolsModal Runtime tab", () => {
    const { container } = render(
      <DevToolsModal open={true} initialTab="runtime" onClose={vi.fn()} onToast={vi.fn()} />,
    );
    expect(screen.getByText(/Optional C\/C\+\+ Toolchain/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install clang / make" })).toBeInTheDocument();
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("handles Phase 1 restarting state in SettingsScreen without native chrome", () => {
    const { container } = render(
      <SettingsScreen
        theme="light"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{
          status: "restarting",
          label: "Restarting",
          detail: "Restarting FREE-CODE engine...",
          port: 4096,
          wakeLockHeld: false,
        }}
        storageStatus={{
          granted: true,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "",
          homeDir: "",
          workspaceDir: "",
          apiLevel: 33,
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={vi.fn()}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        providers={[]}
        models={[]}
        integrations={[]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        savedProviders={[]}
        onSaveProviderKey={vi.fn()}
        onDeleteProviderKey={vi.fn()}
        customProviders={[]}
        onSaveCustomProvider={vi.fn(async () => undefined)}
        onDeleteCustomProvider={vi.fn(async () => undefined)}
        onSetupNaraRouter={vi.fn(async () => undefined)}
        onRefreshData={vi.fn(async () => undefined)}
        logs={["Restart requested; stopping previous engine instance on :4096"]}
      />,
    );
    const btn = screen.getByRole("button", { name: /Restarting engine/i });
    expect(btn).toBeDisabled();
    expect(screen.getByText("Restarting")).toBeInTheDocument();
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("enforces Phase 1 terminal convertEol, TERMINFO, freecode-shell & process-tree restart guards", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(process.cwd(), "..");
    const terminalSrc = fs.readFileSync(path.join(root, "frontend/src/components/TerminalDrawer.tsx"), "utf8");
    expect(terminalSrc).toContain("convertEol: true");

    const bootstrapSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/core/BootstrapManager.kt"),
      "utf8",
    );
    expect(bootstrapSrc).toContain("TERMINFO_DIRS");
    expect(bootstrapSrc).toContain("stty onlcr");
    expect(bootstrapSrc).toContain("-l|--login|-i|--interactive");

    const svcSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt"),
      "utf8",
    );
    expect(svcSrc).toContain("RESTARTING");
    expect(svcSrc).toContain("killProcessTree");
    expect(svcSrc).toContain("waitForPortRelease");
    expect(svcSrc).toContain("emitStopped = false");

    const buildSrc = fs.readFileSync(path.join(root, "opencode-runtime/build-server.mjs"), "utf8");
    expect(buildSrc).toContain("PY_PTY_BRIDGE");
    expect(buildSrc).toContain("TIOCSCTTY");
    expect(buildSrc).toContain("TIOCSWINSZ");
  });

  it("supports Phase 2 RetryStatusBanner with reason, countdown, Stop & Switch model", () => {
    const onStop = vi.fn();
    const onSwitch = vi.fn();
    const { container } = render(
      <RetryStatusBanner
        retry={{
          sessionId: "ses_1",
          attempt: 4,
          at: Date.now() + 8000,
          errorType: "rate_limit",
          errorMessage: "Free usage limit reached (HTTP 429)",
        }}
        onStop={onStop}
        onSwitchModel={onSwitch}
      />,
    );
    expect(screen.getByText(/Retry 3\/10/i)).toBeInTheDocument();
    expect(screen.getByText(/Free usage limit reached/i)).toBeInTheDocument();
    expect(screen.getByText(/Next attempt in/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop retrying" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch model" }));
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("enforces Phase 2 :online guard, real-only variants, MCP auth template & FREE-CODE rebrand", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(process.cwd(), "..");

    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");
    expect(extSrc).toContain("Bearer {env:NARAROUTER_API_KEY}");
    expect(extSrc).not.toContain('NARAROUTER_DEFAULT_MODEL = "auto/bynara"');
    expect(extSrc).toContain("sanitizeBrandCopy");

    const buildSrc = fs.readFileSync(path.join(root, "opencode-runtime/build-server.mjs"), "utf8");
    expect(buildSrc).toContain("running in FREE-CODE");

    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    expect(appSrc).not.toContain("NARAROUTER_EFFORTS");
    expect(appSrc).toContain("onlineExists");

    const svcSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt"),
      "utf8",
    );
    expect(svcSrc).toContain('getMethod("pid")');
    expect(svcSrc).not.toContain("return proc.pid()");
  });

  it("renders Phase 3 LaunchSplash prototype cleanly & respects split bootstrap/splash", () => {
    const { container } = render(
      <LaunchSplash
        serviceStatus={{
          status: "starting",
          label: "Starting",
          detail: "Starting local engine...",
          port: 4096,
          wakeLockHeld: false,
        }}
        connected={false}
      />,
    );
    expect(screen.getByText("FREE CODE")).toBeInTheDocument();
    expect(screen.getByText("Starting local engine...")).toBeInTheDocument();
    expect(container.querySelector(".fc-launch-aura")).toBeTruthy();
    expect(container.querySelectorAll(".fc-launch-loop-line")).toHaveLength(2);
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("enforces Phase 3 screenshot fixes: clipboard clamp, single SessionDrawer logo & ModelPickerSheet FREE-CODE label", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(process.cwd(), "..");

    const drawerSrc = fs.readFileSync(path.join(root, "frontend/src/components/SessionDrawer.tsx"), "utf8");
    expect(drawerSrc).toContain("<BrandMark size={26} showWordmark={false} />");

    const clipSrc = fs.readFileSync(path.join(root, "frontend/src/components/ui/CustomClipboardBar.tsx"), "utf8");
    const clampSrc = fs.readFileSync(path.join(root, "frontend/src/utils/viewportClamp.ts"), "utf8");
    expect(clipSrc).toContain("useLayoutEffect");
    expect(clipSrc).toContain("clampToVisualViewport");
    expect(clampSrc).toContain("vp.left + vp.width - half - margin");

    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    expect(appSrc).toContain("<LaunchSplash");

    render(
      <ModelPickerSheet
        open={true}
        onClose={vi.fn()}
        providers={[{ id: "opencode", name: "OpenCode" }]}
        models={[
          {
            id: "big-pickle",
            modelID: "big-pickle",
            providerID: "opencode",
            name: "Big Pickle",
            status: "active",
            enabled: true,
          },
          {
            id: "glm-5",
            modelID: "glm-5",
            providerID: "nararouter",
            name: "GLM 5",
            status: "active",
            enabled: true,
          },
        ]}
        activeModelRef=""
        onSelectModel={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "FREE-CODE (1)" })).toBeInTheDocument();
  });

  it("renders Phase 4 MermaidBlock header, diagram type badge & Source/Diagram toggle", async () => {
    const { container } = render(
      <MarkdownRenderer text={"```mermaid\nflowchart TD\n  A[Start] --> B[Done]\n```"} />,
    );
    expect(await screen.findByText("Mermaid")).toBeInTheDocument();
    expect(screen.getByText("flowchart")).toBeInTheDocument();
    const srcBtn = screen.getByRole("button", { name: "Show Mermaid source code" });
    const diagBtn = screen.getByRole("button", { name: "Show rendered Mermaid diagram" });
    expect(diagBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(srcBtn);
    expect(srcBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/A\[Start\] --> B\[Done\]/)).toBeInTheDocument();
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("renders Phase 5 GenerativeUIBlock (zero-eval DIL parser, interactive controls & submit callback)", () => {
    const onSubmit = vi.fn();
    const dil = [
      "```freecode-ui",
      '<Card title="Deploy Config">',
      '  <RadioCards name="env" label="Target" options={["Staging","Production"]} value="Staging" />',
      '  <Slider name="replicas" label="Replicas" min={1} max={10} step={1} value={3} />',
      '  <Toggle name="canary" label="Canary rollout" />',
      '  <BarChart title="Latency" data={[{"label":"p50","value":20},{"label":"p99","value":80}]} />',
      '  <Button label="Apply Config" action="Apply deployment" />',
      "</Card>",
      "```",
    ].join("\n");
    const { container } = render(
      <MarkdownRenderer text={dil} onSubmitGenerativeUI={onSubmit} />,
    );
    expect(screen.getByText("Interactive UI")).toBeInTheDocument();
    expect(screen.getByText("Deploy Config")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Production/ }));
    fireEvent.click(screen.getByRole("button", { name: "Apply Config" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toContain("Production");
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("supports Phase 6 MarketplaceView, Security Review modal & zero-buffered SSE proxy guard", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(process.cwd(), "..");

    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");
    expect(extSrc).toContain("res.flushHeaders?.()");
    expect(extSrc).toContain("/api/experimental/marketplace/catalog");

    const mktSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-marketplace.ts"), "utf8");
    expect(mktSrc).toContain("registry.modelcontextprotocol.io/v0/servers");
    expect(mktSrc).toContain("Oct 31, 2026");

    const prevFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/marketplace/catalog")) {
        return new Response(
          JSON.stringify({
            data: {
              items: [
                {
                  id: "mcp-seq",
                  name: "Sequential Thinking",
                  description: "Reasoning MCP server",
                  kind: "mcp",
                  source: "Official MCP Registry",
                  url: "https://github.com/modelcontextprotocol/servers",
                  compatibility: "native",
                  installCommand: "npx -y @modelcontextprotocol/server-sequential-thinking",
                  mcpConfig: { type: "local", command: ["npx", "-y", "@modelcontextprotocol/server-sequential-thinking"] },
                },
              ],
              directories: [
                {
                  id: "dir-smithery",
                  name: "Smithery",
                  kind: "mcp",
                  url: "https://smithery.ai",
                  notes: "Directory only — hosted proxy ended Oct 31, 2026",
                  compatibility: "directory-only",
                },
              ],
              liveRegistryConnected: true,
              totalMcpRegistry: 1200,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            ok: true,
            url: "https://github.com/modelcontextprotocol/servers",
            warning: "Review before installing.",
            envHints: ["DEMO_API_KEY"],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const { container } = render(
        <MarketplaceView
          mcpServers={[
            { name: "nararouter", status: { status: "needs_auth", error: "Unauthorized" } },
          ]}
          onRefreshHub={vi.fn()}
          onToast={vi.fn()}
        />,
      );
      expect(await screen.findByText("Sequential Thinking")).toBeInTheDocument();
      expect(screen.getByText(/Needs attention/i)).toBeInTheDocument();
      expect(screen.getByText("Smithery")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Review & Install/i }));
      expect(await screen.findByText("Security Review Before Install")).toBeInTheDocument();
      expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it("supports Phase 7 Token Efficiency defaults, AGENTS.md editor & backend config guards", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(process.cwd(), "..");

    const svcSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt"),
      "utf8",
    );
    expect(svcSrc).toContain("keep.put(\"tokens\", 8000)");
    expect(svcSrc).toContain("ag.put(\"steps\", 30)");
    expect(svcSrc).toContain("AGENTS.md");

    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");
    expect(extSrc).toContain("/api/experimental/efficiency");

    const { container } = render(
      <SystemInstructionsModal
        open={true}
        onClose={vi.fn()}
        presets={[]}
        activePresetId={null}
        onSelectPreset={vi.fn()}
        onUpsertPreset={vi.fn()}
        onDeletePreset={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Token Budget" }));
    expect(screen.getByText("Auto compaction")).toBeInTheDocument();
    expect(screen.getByText("Background summary")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset to frugal defaults" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "AGENTS.md" }));
    expect(screen.getByLabelText("Global AGENTS.md content")).toBeInTheDocument();
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("supports Phase 8 QueueTray, ComposerMetaBar & backend git/permission-mode endpoints", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(process.cwd(), "..");

    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");
    expect(extSrc).toContain("/api/experimental/permission-mode");
    expect(extSrc).toContain("/api/experimental/git/branches");
    expect(extSrc).toContain("/api/experimental/git/checkout");

    const onPerm = vi.fn();
    const onBranch = vi.fn();
    const { container } = render(
      <div>
        <QueueTray
          shells={[{ id: "s1", cmd: "git status" }]}
          toasts={[{ id: "t1", message: "Saved config", createdAt: Date.now(), durationMs: 4000 }]}
        />
        <ComposerMetaBar
          environmentLabel="Local"
          permissionMode="ask"
          onChangePermissionMode={onPerm}
          gitBranch="main"
          gitBranches={["main", "dev"]}
          gitIsRepo={true}
          gitDirty={false}
          onCheckoutBranch={onBranch}
          onRefreshBranches={vi.fn()}
          running={true}
          activeShellCount={1}
          onClickRadial={vi.fn()}
        />
      </div>,
    );
    expect(screen.getByText("git status")).toBeInTheDocument();
    expect(screen.getByText("Saved config")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change permission mode" }));
    fireEvent.click(screen.getByRole("option", { name: /Full/i }));
    expect(onPerm).toHaveBeenCalledWith("full");

    fireEvent.click(screen.getByRole("button", { name: "Switch git branch" }));
    fireEvent.click(screen.getByRole("option", { name: "dev" }));
    expect(onBranch).toHaveBeenCalledWith("dev", false);
    expect(container.querySelectorAll("select, dialog, datalist")).toHaveLength(0);
  });

  it("closes Phase 6/7/8 gaps: GitHub live index + cursor, skill exec, compaction picker, $skill, dirty-tree modal & shell bridge", async () => {
    const root = path.resolve(process.cwd(), "..");
    const mktSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-marketplace.ts"), "utf8");
    expect(mktSrc).toContain("api.github.com/repos/");
    expect(mktSrc).toContain("nextCursor");
    expect(mktSrc).toContain("githubLiveConnected");

    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");
    expect(extSrc).toContain("buildPermissionRulesForMode");
    expect(extSrc).toContain("/api/experimental/shell/run");
    expect(extSrc).toContain("/api/experimental/shell/kill");
    expect(extSrc).toContain("patchNodeShebangsIfNeeded");

    // QueueTray toast persistence
    const now = Date.now();
    render(
      <QueueTray
        shells={[]}
        toasts={[{ id: "persist-1", message: "Persisted toast", createdAt: now, durationMs: 60_000 }]}
      />,
    );
    expect(localStorage.getItem(STORAGE_TRAY_TOASTS)).toContain("Persisted toast");
    const restored = loadPersistedTrayToasts();
    expect(restored.some((t) => t.id === "persist-1")).toBe(true);

    // $skill trigger in SlashCommandSheet
    const onPickSkill = vi.fn();
    render(
      <SlashCommandSheet
        mode="skill"
        query="rev"
        serverCommands={[]}
        agents={[]}
        skills={[{ name: "code-review", description: "Review diffs", location: "global" } as never]}
        onPickSlash={vi.fn()}
        onPickMention={vi.fn()}
        onPickSkill={onPickSkill}
      />,
    );
    fireEvent.click(screen.getByText("$code-review"));
    expect(onPickSkill).toHaveBeenCalledWith("code-review");

    // Dirty-tree confirmation modal before switching branches
    const onBranch = vi.fn();
    const { container } = render(
      <ComposerMetaBar
        environmentLabel="Local"
        permissionMode="ask"
        onChangePermissionMode={vi.fn()}
        gitBranch="main"
        gitBranches={["main", "feature"]}
        gitIsRepo={true}
        gitDirty={true}
        onCheckoutBranch={onBranch}
        onRefreshBranches={vi.fn()}
        running={false}
        activeShellCount={0}
        onClickRadial={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch git branch" }));
    fireEvent.click(screen.getByRole("option", { name: "feature" }));
    expect(onBranch).not.toHaveBeenCalled();
    expect(screen.getByText("Uncommitted changes detected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch anyway" }));
    expect(onBranch).toHaveBeenCalledWith("feature", false);
    assertZeroNativeStockChrome(container);

    // Phase 7: live-catalog SelectCombobox compaction model picker
    render(
      <SystemInstructionsModal
        open={true}
        onClose={vi.fn()}
        presets={[]}
        activePresetId={null}
        onSelectPreset={vi.fn()}
        onUpsertPreset={vi.fn()}
        onDeletePreset={vi.fn()}
        models={[
          {
            id: "fast-mini",
            providerID: "mock",
            name: "Fast Mini",
            enabled: true,
            limit: { context: 64000, output: 4096 },
            cost: { input: 0, output: 0 },
          } as never,
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Token Budget/i }));
    expect(screen.getByText("Compaction summary model (optional)")).toBeInTheDocument();
    expect(screen.getByText("Session default")).toBeInTheDocument();
  });

  it("fixes v1.0.36: ErrorBoundary, Marketplace safe guards, transparent composer, NaraRouter 401 fallback, InterruptedIOException & Terminal actions menu", async () => {
    const root = path.resolve(process.cwd(), "..");

    // 1. Composer floats above the scroll container with a smooth ChatGPT-style bottom fade & frosted card
    const chatSrc = fs.readFileSync(path.join(root, "frontend/src/components/ChatThread.tsx"), "utf8");
    const metaSrc = fs.readFileSync(path.join(root, "frontend/src/components/composer/ComposerMetaBar.tsx"), "utf8");
    const tokensSrc = fs.readFileSync(path.join(root, "frontend/src/styles/tokens.css"), "utf8");
    expect(chatSrc).toContain("fc-composer-shell bg-transparent absolute inset-x-0 bottom-0 z-20");
    expect(chatSrc).toContain("fc-composer-fade");
    expect(chatSrc).toContain("pointer-events-none");
    expect(chatSrc).toContain("pointer-events-auto");
    expect(chatSrc).toContain("composerShellRef");
    expect(chatSrc).toContain("bg-[var(--fc-bg-surface)]/95 backdrop-blur-md");
    expect(tokensSrc).toContain(".fc-composer-fade");
    expect(tokensSrc).toContain("linear-gradient(");
    expect(tokensSrc).toMatch(/--fc-bg-secondary:\s*#F5F0E8/);
    expect(tokensSrc).toMatch(/--fc-bg-secondary:\s*#2A231E/);
    expect(tokensSrc).toMatch(/--fc-radius-xs:\s*6px/);
    const queueTraySrc = fs.readFileSync(path.join(root, "frontend/src/components/composer/QueueTray.tsx"), "utf8");
    expect(queueTraySrc).toContain('className="relative z-[2]"');
    expect(queueTraySrc).toContain("bg-[var(--fc-bg-secondary)]");
    expect(metaSrc).toContain("bg-[var(--fc-bg-surface)]/95 backdrop-blur-md");
    expect(metaSrc).not.toContain("bg-[#FBF4EC]");
    expect(metaSrc).not.toContain("bg-[#EFF6FF]");

    // 2. Marketplace ErrorBoundary catches runtime crash cleanly with Back/Retry
    const Crasher: React.FC = () => {
      throw new Error("Simulated marketplace crash");
    };
    const spyErr = vi.spyOn(console, "error").mockImplementation(() => {});
    const onBack = vi.fn();
    render(
      <ErrorBoundary fallbackTitle="Marketplace could not render" onBack={onBack}>
        <Crasher />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Marketplace could not render")).toBeInTheDocument();
    expect(screen.getByText("Simulated marketplace crash")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    spyErr.mockRestore();

    // 3. MarketplaceView survives malformed status (no TypeError blank screen)
    const { container } = render(
      <MarketplaceView
        mcpServers={[{ name: "broken", status: undefined as never }]}
        onRefreshHub={vi.fn()}
        onToast={vi.fn()}
      />,
    );
    expect(screen.getByPlaceholderText(/Search live MCP registry/i)).toBeInTheDocument();
    assertZeroNativeStockChrome(container);

    // 4. NaraRouter 401 public catalog fallback + key sanitization + overflow guard
    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");
    expect(extSrc).toContain("sanitizeApiKey");
    expect(extSrc).toContain("Loaded public model list only");
    const drawerSrc = fs.readFileSync(path.join(root, "frontend/src/components/CustomProviderDrawer.tsx"), "utf8");
    expect(drawerSrc).toContain("min-w-0 flex-1 break-words");

    // 5. Kotlin InterruptedIOException catch + MCP Authorization backfill + Bearer strip
    const svcSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt"),
      "utf8",
    );
    expect(svcSrc).toContain("java.io.InterruptedIOException");
    expect(svcSrc).toContain("Bearer {env:NARAROUTER_API_KEY}");
    const vaultSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/security/ApiKeyVault.kt"),
      "utf8",
    );
    expect(vaultSrc).toContain("^Bearer\\\\s+");

    // 6. Terminal touch scrolling CSS + compact clamped Copy/Paste bar + >=40% smaller font (7px <= 7.8px)
    const cssSrc = fs.readFileSync(path.join(root, "frontend/src/styles/tokens.css"), "utf8");
    expect(cssSrc).toContain(".xterm-viewport");
    expect(cssSrc).toContain("--fc-type-terminal: 7px;");
    expect(cssSrc).toContain("-webkit-touch-callout: none;");
    const termSrc = fs.readFileSync(path.join(root, "frontend/src/components/TerminalDrawer.tsx"), "utf8");
    expect(termSrc).toContain("const TERMINAL_FONT_SIZE = 7;");
    expect(termSrc).toContain("setQuickBarAnchor");
    expect(termSrc).toContain("handleEnterSelectMode");
    expect(termSrc).toContain("handleDeleteSelected");
    expect(termSrc).toContain("nativeBridge.writeClipboard");
    expect(termSrc).toContain("nativeBridge.readClipboard");
    expect(termSrc).toContain("TERMINAL_THEMES");
    expect(termSrc).toContain("EXTRA_KEYS_PAGE_2_ROW_1");
    expect(termSrc).toContain("Terminal status strip");
    expect(termSrc).toContain("window.visualViewport");
    expect(termSrc).toContain("data-ime-open");
    expect(termSrc).toContain("registerOscHandler(52");
    expect(svcSrc).toContain("FREECODE_ANDROID_BRIDGE");
    expect(svcSrc).toContain("ACTION_VIEW");
    expect(termSrc).not.toContain('h-[100dvh]');
    // Regression guard: opening Marketplace tab inside WorkspaceHubModal must never throw ReferenceError: onToast is not defined
    const hubSrc = fs.readFileSync(path.join(root, "frontend/src/components/WorkspaceHubModal.tsx"), "utf8");
    expect(hubSrc).toContain("onToast?:");
    expect(hubSrc).toContain("onToast ?? (() => {})");
    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    expect(appSrc).toMatch(/<WorkspaceHubModal[\s\S]{0,600}onToast=\{pushToast\}/);
    const hubView = render(
      <WorkspaceHubModal
        open={true}
        initialTab="marketplace"
        onClose={vi.fn()}
        mcpServers={[]}
        mcpResources={{} as never}
        skills={[]}
        plugins={[]}
        agents={[]}
        activeAgentId=""
        onRefresh={vi.fn()}
        onAddMcp={vi.fn()}
        onToggleMcp={vi.fn()}
        onRemoveMcp={vi.fn()}
        onRunSkill={vi.fn()}
        onCheckPluginUpdates={vi.fn()}
        onUpdatePlugins={vi.fn()}
        onAddPluginPackage={vi.fn()}
        onSelectAgent={vi.fn()}
        onMentionAgent={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(hubView.getAllByPlaceholderText(/Search live MCP registry/i).length).toBeGreaterThanOrEqual(2),
    );
    expect(hubView.queryByText(/onToast is not defined/i)).toBeNull();
    expect(termSrc).not.toMatch(/setTimeout\(\(\) => \{\s*if \(!touchStateRef\.current\.moved\) \{\s*setMoreOpen\(true\);/);
    const clipSrc = fs.readFileSync(path.join(root, "frontend/src/components/ui/CustomClipboardBar.tsx"), "utf8");
    const clampSrc = fs.readFileSync(path.join(root, "frontend/src/utils/viewportClamp.ts"), "utf8");
    expect(clipSrc).toContain("handleDeleteSelected");
    expect(clipSrc).toContain("maxWidth: `${menu.maxWidth}px`");
    expect(clampSrc).toContain("vp.width - margin * 2");
    const bridgeSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt"),
      "utf8",
    );
    expect(bridgeSrc).toContain('"themePreset":"ember-dark"');
    render(<TerminalDrawer open={true} onClose={vi.fn()} onToast={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Terminal actions menu" }));
    expect(screen.getByText("Select text (drag)")).toBeInTheDocument();
    expect(screen.getByText("Select all")).toBeInTheDocument();
    expect(screen.getByText("Delete selected")).toBeInTheDocument();
    expect(screen.getByText("Select URL")).toBeInTheDocument();
    expect(screen.getByText("Share transcript")).toBeInTheDocument();
    expect(screen.getByText("Kill process")).toBeInTheDocument();
    expect(screen.getByText("Keep screen on")).toBeInTheDocument();
  });

  it("exposes live Package Manager Health & Repair UI synced with next6.md fixes", () => {
    const root = path.resolve(process.cwd(), "..");
    const bmSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/core/BootstrapManager.kt"),
      "utf8",
    );
    expect(bmSrc).toContain("ensurePackageManagerReady");
    expect(bmSrc).toContain("patchDpkgBinaries");
    expect(bmSrc).toContain("ensureFreecodePkgTools");
    expect(bmSrc).toContain("unset LD_PRELOAD");

    const bridgeSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt"),
      "utf8",
    );
    expect(bridgeSrc).toContain("getPackageManagerStatus");
    expect(bridgeSrc).toContain("repairPackageManager");

    const { container } = render(
      <SettingsScreen
        theme="light"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{ status: "running", label: "Running", detail: "OK", port: 4096, wakeLockHeld: false }}
        storageStatus={{
          granted: true,
          sdkInt: 33,
          sharedPath: "/storage/emulated/0",
          workspaceDir: "/workspace",
          homeStoragePath: "/home/storage",
          homeDir: "/home",
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={vi.fn()}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        onSyncMetadata={vi.fn()}
        providers={[]}
        integrations={[]}
        savedProviders={[]}
        models={[]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        onSaveProviderKey={vi.fn()}
        onDeleteProviderKey={vi.fn()}
        logs={[]}
        onBackToChat={vi.fn()}
      />,
    );
    expect(screen.getByText("Package Manager (pkg / apt / dpkg)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Repair Package Manager" })).toBeInTheDocument();
    assertZeroNativeStockChrome(container);
  });

  it("wires next7.md Phase 1 freecode-core-mcp, SQLite tables, SSE fan-out & all 6 freecode.* events", () => {
    const root = path.resolve(process.cwd(), "..");
    const coreSrc = fs.readFileSync(
      path.join(root, "opencode-runtime/src/freecode-core-mcp.ts"),
      "utf8",
    );
    expect(coreSrc).toContain("CORE_MCP_PATH");
    expect(coreSrc).toContain("freecode_core_status");
    expect(coreSrc).toContain("handleCoreMcpJsonRpc");

    const extSrc = fs.readFileSync(
      path.join(root, "opencode-runtime/src/freecode-extensions.ts"),
      "utf8",
    );
    expect(extSrc).toContain("emitCustomSseEvent");
    expect(extSrc).toContain("ensureCoreTables");
    expect(extSrc).toContain("freecode_presented_files");
    expect(extSrc).toContain("freecode_prompts");
    expect(extSrc).toContain("freecode_deferred_stats");
    expect(extSrc).toContain("freecode_suggestions");
    expect(extSrc).toContain("activeSseClients");

    const clientSrc = fs.readFileSync(
      path.join(root, "frontend/src/api/opencodeClient.ts"),
      "utf8",
    );
    expect(clientSrc).toContain("getCoreMcpStatus");

    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    for (const ev of [
      "freecode.tool_search.updated",
      "freecode.memory.updated",
      "freecode.files.presented",
      "freecode.prompt.asked",
      "freecode.prompt.resolved",
      "freecode.marketplace.suggested",
    ]) {
      expect(appSrc).toContain(ev);
    }
  });

  it("wires next7.md Phase 2 deferred tool_search MCP controls & ContextUsageModal savings", () => {
    const root = path.resolve(process.cwd(), "..");
    const tsSrc = fs.readFileSync(
      path.join(root, "opencode-runtime/src/freecode-tool-search.ts"),
      "utf8",
    );
    expect(tsSrc).toContain("x_freecode_deferred_mcp");
    expect(tsSrc).toContain("call_deferred_tool");
    expect(tsSrc).toContain("tool_search");

    const { container } = render(
      <WorkspaceHubModal
        open={true}
        initialTab="mcp"
        onClose={vi.fn()}
        mcpServers={[{ name: "notion", status: { status: "connected" } } as never]}
        mcpResources={{ resources: [], templates: [] } as never}
        skills={[]}
        plugins={[]}
        agents={[]}
        activeAgentId=""
        onRefresh={vi.fn()}
        onAddMcp={vi.fn()}
        onToggleMcp={vi.fn()}
        onRemoveMcp={vi.fn()}
        onRunSkill={vi.fn()}
        onCheckPluginUpdates={vi.fn()}
        onUpdatePlugins={vi.fn()}
        onAddPluginPackage={vi.fn()}
        onSelectAgent={vi.fn()}
        onMentionAgent={vi.fn()}
      />,
    );
    expect(screen.getByText("Deferred MCP Servers (tool_search)")).toBeInTheDocument();
    expect(screen.getByText("Defer notion")).toBeInTheDocument();
    assertZeroNativeStockChrome(container);

    const ctxSrc = fs.readFileSync(
      path.join(root, "frontend/src/components/ContextUsageModal.tsx"),
      "utf8",
    );
    expect(ctxSrc).toContain("Deferred MCP Savings");
    expect(ctxSrc).toContain("freecode.tool_search.updated");
  });

  it("wires next7.md Phase 3 cross-session memory_* CRUD tab & traversal guards", () => {
    const root = path.resolve(process.cwd(), "..");
    const memSrc = fs.readFileSync(
      path.join(root, "opencode-runtime/src/freecode-memory.ts"),
      "utf8",
    );
    for (const tool of ["memory_list", "memory_read", "memory_write", "memory_append", "memory_str_replace", "memory_delete"]) {
      expect(memSrc).toContain(tool);
    }
    expect(memSrc).toContain("Path traversal blocked");

    const { container } = render(
      <SystemInstructionsModal
        open={true}
        onClose={vi.fn()}
        presets={[]}
        activePresetId={null}
        onSelectPreset={vi.fn()}
        onUpsertPreset={vi.fn()}
        onDeletePreset={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Memory" }));
    expect(screen.getByText("Cross-Session Memory")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Search memory files...")).toBeInTheDocument();
    assertZeroNativeStockChrome(container);
  });

  it("wires next7.md Phase 4 present_files cards in ChatThread & ArtifactPanel Outputs tab", () => {
    const root = path.resolve(process.cwd(), "..");
    const pfSrc = fs.readFileSync(
      path.join(root, "opencode-runtime/src/freecode-present-files.ts"),
      "utf8",
    );
    expect(pfSrc).toContain("present_files");
    expect(pfSrc).toContain("SECRET_FILENAME_RE");
    expect(pfSrc).toContain("realpathSync");
    expect(pfSrc).toContain("freecode.files.presented");

    const sampleFile = {
      id: "pf_test1",
      sessionID: "ses_1",
      path: "/workspace/report.html",
      name: "report.html",
      title: "Build Report",
      description: "Summary dashboard",
      mime: "text/html; charset=utf-8",
      sizeBytes: 2048,
      createdAt: Date.now(),
    };
    const onPreview = vi.fn();
    const onRemove = vi.fn();

    const chatRender = render(
      <ChatThread
        messages={[]}
        loading={false}
        running={false}
        activeModelLabel="test-model"
        activeAgentId="build"
        agents={[]}
        availableVariants={[]}
        activeVariant={undefined}
        onSelectVariant={vi.fn()}
        onCycleAgent={vi.fn()}
        contextUsed={0}
        contextLimit={128000}
        sessionTokens={{ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0}
        activeSubagents={[]}
        serverCommands={[]}
        skills={[]}
        attachments={[]}
        onRemoveAttachment={vi.fn()}
        onAttachFile={vi.fn()}
        onSend={vi.fn()}
        onRunSlashCommand={vi.fn()}
        onInterrupt={vi.fn()}
        onOpenDiffPanel={vi.fn()}
        onOpenModelPicker={vi.fn()}
        onOpenContextModal={vi.fn()}
        onOpenHub={vi.fn()}
        onOpenSubagent={vi.fn()}
        onOpenCodeAsArtifact={vi.fn()}
        onForkAtMessage={vi.fn()}
        onRevertToMessage={vi.fn()}
        presentedFiles={[sampleFile]}
        onPreviewPresentedFile={onPreview}
        onRemovePresentedFile={onRemove}
        onToast={vi.fn()}
      />,
    );
    expect(screen.getByText("Build Report")).toBeInTheDocument();
    expect(screen.getByText("Presented Outputs (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(onPreview).toHaveBeenCalledWith(sampleFile);
    assertZeroNativeStockChrome(chatRender.container);
    chatRender.unmount();

    const panelRender = render(
      <ArtifactPanel
        open
        initialTab="outputs"
        onClose={vi.fn()}
        diffs={[]}
        files={[]}
        currentBrowseDir=""
        selectedFilePath={null}
        selectedFileContent={null}
        artifacts={[]}
        activeArtifact={null}
        localPreview={null}
        onClearLocalPreview={vi.fn()}
        onBrowseDir={vi.fn()}
        onSearchFiles={vi.fn()}
        onSelectFile={vi.fn()}
        onSelectArtifact={vi.fn()}
        onDeleteArtifact={vi.fn()}
        onRefresh={vi.fn()}
        presentedFiles={[sampleFile]}
        onPreviewPresentedFile={onPreview}
        onRemovePresentedFile={onRemove}
        onToast={vi.fn()}
      />,
    );
    expect(screen.getByText("Outputs (1)")).toBeInTheDocument();
    expect(screen.getByText("Build Report")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove output report.html" }));
    expect(onRemove).toHaveBeenCalledWith(sampleFile);
    assertZeroNativeStockChrome(panelRender.baseElement);
  });

  it("wires next7.md Phase 5 ask_user_input cards (single/multi/Other/Skip/receipt) & SessionDrawer badge", () => {
    const root = path.resolve(process.cwd(), "..");
    const pmSrc = fs.readFileSync(
      path.join(root, "opencode-runtime/src/freecode-prompts.ts"),
      "utf8",
    );
    expect(pmSrc).toContain("ask_user_input");
    expect(pmSrc).toContain("pending_async");
    expect(pmSrc).toContain("freecode.prompt.asked");
    expect(pmSrc).toContain("freecode.prompt.resolved");

    const onAnswer = vi.fn();
    const onDismiss = vi.fn();
    const pendingPrompt = {
      id: "pm_test1",
      sessionID: "ses_1",
      questions: [
        {
          id: "fw",
          prompt: "Which framework?",
          options: [
            { label: "React", value: "react", description: "Vite + TSX" },
            { label: "Vue", value: "vue" },
          ],
          allowOther: true,
        },
        {
          id: "feats",
          prompt: "Include features?",
          options: [
            { label: "Auth", value: "auth" },
            { label: "Charts", value: "charts" },
          ],
          multiSelect: true,
        },
      ],
      answers: {},
      status: "pending" as const,
      createdAt: Date.now(),
      resolvedAt: null,
    };

    const answeredPrompt = {
      ...pendingPrompt,
      id: "pm_done1",
      status: "answered" as const,
      answers: { fw: "react", feats: ["auth", "charts"] },
      resolvedAt: Date.now(),
    };

    const chatRender = render(
      <ChatThread
        messages={[]}
        loading={false}
        running={false}
        activeModelLabel="test-model"
        activeAgentId="build"
        agents={[]}
        availableVariants={[]}
        activeVariant={undefined}
        onSelectVariant={vi.fn()}
        onCycleAgent={vi.fn()}
        contextUsed={0}
        contextLimit={128000}
        sessionTokens={{ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0}
        activeSubagents={[]}
        serverCommands={[]}
        skills={[]}
        attachments={[]}
        onRemoveAttachment={vi.fn()}
        onAttachFile={vi.fn()}
        onSend={vi.fn()}
        onRunSlashCommand={vi.fn()}
        onInterrupt={vi.fn()}
        onOpenDiffPanel={vi.fn()}
        onOpenModelPicker={vi.fn()}
        onOpenContextModal={vi.fn()}
        onOpenHub={vi.fn()}
        onOpenSubagent={vi.fn()}
        onOpenCodeAsArtifact={vi.fn()}
        onForkAtMessage={vi.fn()}
        onRevertToMessage={vi.fn()}
        prompts={[pendingPrompt, answeredPrompt]}
        onAnswerPrompt={onAnswer}
        onDismissPrompt={onDismiss}
      />,
    );
    expect(screen.getByText("Input needed")).toBeInTheDocument();
    expect(screen.getByText("Answered")).toBeInTheDocument();
    const submitBtn = screen.getByRole("button", { name: "Submit" });
    expect(submitBtn).toBeDisabled();

    // Pick single-select + multi-select + Submit
    fireEvent.click(screen.getByRole("radio", { name: /React/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Auth" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Charts" }));
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);
    expect(onAnswer).toHaveBeenCalledWith("pm_test1", {
      fw: "react",
      feats: ["auth", "charts"],
    });

    // Test Other... override on single-select
    fireEvent.change(screen.getByLabelText("Other answer for Which framework?"), {
      target: { value: "SvelteKit" },
    });
    fireEvent.click(submitBtn);
    expect(onAnswer).toHaveBeenLastCalledWith("pm_test1", {
      fw: "SvelteKit",
      feats: ["auth", "charts"],
    });

    // Test Skip button
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDismiss).toHaveBeenCalledWith("pm_test1");
    assertZeroNativeStockChrome(chatRender.container);
    chatRender.unmount();

    // Verify SessionDrawer pending prompt orange dot badge
    const drawerRender = render(
      <SessionDrawer
        openMobile={true}
        onCloseMobile={vi.fn()}
        collapsedDesktop={false}
        onToggleCollapseDesktop={vi.fn()}
        sessions={[
          {
            id: "ses_wait",
            title: "Needs answer",
            time: { created: Date.now(), updated: Date.now() },
          } as never,
        ]}
        activeSessionId={null}
        runningSessions={new Set()}
        pendingPromptSessions={new Set(["ses_wait"])}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onDeleteSession={vi.fn()}
      />,
    );
    expect(screen.getAllByLabelText("Waiting for your input").length).toBeGreaterThanOrEqual(1);
    assertZeroNativeStockChrome(drawerRender.baseElement);
  });

  it("wires next7.md Phase 6 ui_guide viewer & SuggestedInstallCard mandatory Security Review modal", () => {
    const root = path.resolve(process.cwd(), "..");
    const extrasSrc = fs.readFileSync(
      path.join(root, "opencode-runtime/src/freecode-extras.ts"),
      "utf8",
    );
    expect(extrasSrc).toContain("ui_guide");
    expect(extrasSrc).toContain("marketplace_search");
    expect(extrasSrc).toContain("suggest_install");
    expect(extrasSrc).toContain("freecode.marketplace.suggested");

    const bootSrc = fs.readFileSync(
      path.join(root, "app/src/main/java/dev/freecode/app/core/BootstrapManager.kt"),
      "utf8",
    );
    expect(bootSrc).toContain("ui_guide({ topic:");

    // 1. Verify On-Demand UI Guide toggle inside SystemInstructionsModal Token Budget tab
    const sysRender = render(
      <SystemInstructionsModal
        open={true}
        onClose={vi.fn()}
        presets={[]}
        activePresetId={null}
        onSelectPreset={vi.fn()}
        onUpsertPreset={vi.fn()}
        onDeletePreset={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Token Budget" }));
    expect(screen.getByText("On-Demand UI Guide")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View UI Guide" }));
    expect(screen.getByRole("button", { name: "mermaid" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "freecode-ui" })).toBeInTheDocument();
    assertZeroNativeStockChrome(sysRender.baseElement);
    sysRender.unmount();

    // 2. Verify SuggestedInstallCard inside ChatThread opens mandatory Security Review modal
    const onDismissSug = vi.fn();
    const sugItem = {
      id: "sug_ctx7",
      sessionID: "ses_1",
      kind: "mcp" as const,
      name: "Context7 MCP",
      url: "https://github.com/upstash/context7",
      reason: "Live library documentation lookup",
      installCommand: "npx -y @upstash/context7-mcp",
      createdAt: Date.now(),
    };
    const chatRender = render(
      <ChatThread
        messages={[]}
        loading={false}
        running={false}
        activeModelLabel="test-model"
        activeAgentId="build"
        agents={[]}
        availableVariants={[]}
        activeVariant={undefined}
        onSelectVariant={vi.fn()}
        onCycleAgent={vi.fn()}
        contextUsed={0}
        contextLimit={128000}
        sessionTokens={{ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0}
        activeSubagents={[]}
        serverCommands={[]}
        skills={[]}
        attachments={[]}
        onRemoveAttachment={vi.fn()}
        onAttachFile={vi.fn()}
        onSend={vi.fn()}
        onRunSlashCommand={vi.fn()}
        onInterrupt={vi.fn()}
        onOpenDiffPanel={vi.fn()}
        onOpenModelPicker={vi.fn()}
        onOpenContextModal={vi.fn()}
        onOpenHub={vi.fn()}
        onOpenSubagent={vi.fn()}
        onOpenCodeAsArtifact={vi.fn()}
        onForkAtMessage={vi.fn()}
        onRevertToMessage={vi.fn()}
        suggestions={[sugItem]}
        onDismissSuggestion={onDismissSug}
      />,
    );
    expect(screen.getByText("Context7 MCP")).toBeInTheDocument();
    expect(screen.getByText("Review Required")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review & Install" }));
    expect(screen.getByText("Security Review Before Install")).toBeInTheDocument();
    expect(screen.getByText("Install & Trust")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss suggestion Context7 MCP" }));
    expect(onDismissSug).toHaveBeenCalledWith("sug_ctx7");
    assertZeroNativeStockChrome(chatRender.baseElement);
  });

  it("wires next8.md WorkspaceWelcomeScreen prototype, DirectoryBrowserModal & SessionDrawer root switcher", () => {
    const root = path.resolve(process.cwd(), "..");
    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");
    const mcpSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-core-mcp.ts"), "utf8");
    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    expect(extSrc).not.toContain("process.cwd()");
    for (const ev of [
      "freecode.workspace.updated",
      "freecode.workspace.clone.progress",
      "freecode.storage.updated",
    ]) {
      expect(mcpSrc).toContain(ev);
      expect(appSrc).toContain(ev);
    }

    const wsState = {
      version: 1,
      activeRoot: "/storage/emulated/0/Projects/alpha",
      activeName: "alpha",
      firstRunCompleted: true,
      lastSelectedAt: Date.now(),
      workspaces: [
        { id: "w1", name: "alpha", path: "/storage/emulated/0/Projects/alpha", source: "folder" as const, lastOpenedAt: 5, pinned: true, exists: true, writable: true },
        { id: "w2", name: "beta", path: "/storage/emulated/0/Projects/beta", source: "folder" as const, lastOpenedAt: 4, pinned: false, exists: true, writable: true },
        { id: "w3", name: "gamma", path: "/storage/emulated/0/Projects/gamma", source: "clone" as const, lastOpenedAt: 3, pinned: false, exists: true, writable: true },
        { id: "w4", name: "delta", path: "/storage/emulated/0/Projects/delta", source: "folder" as const, lastOpenedAt: 2, pinned: false, exists: true, writable: true },
      ],
    };

    const onRequestStorage = vi.fn();
    const welRender = render(
      <WorkspaceWelcomeScreen
        workspaceState={wsState}
        storageStatus={{
          granted: false,
          readable: false,
          writable: false,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          homeDir: "/home",
          workspaceDir: wsState.activeRoot,
          apiLevel: 34,
        }}
        canDismiss
        onDismissToChat={vi.fn()}
        onWorkspaceActivated={vi.fn()}
        onRequestStorageAccess={onRequestStorage}
        onToast={vi.fn()}
      />,
    );
    expect(screen.getByText("FREE CODE")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Folder" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clone Repository" })).toBeInTheDocument();
    expect(screen.getByText("Workspaces")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.getByText("gamma")).toBeInTheDocument();
    expect(screen.queryByText("delta")).not.toBeInTheDocument();

    // Show More... reveals 4th workspace
    fireEvent.click(screen.getByRole("button", { name: "Show More..." }));
    expect(screen.getByText("delta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show Less" })).toBeInTheDocument();

    // Storage Grant button fires handler
    fireEvent.click(screen.getByRole("button", { name: "Grant" }));
    expect(onRequestStorage).toHaveBeenCalledTimes(1);

    // Open Folder modal has left orange + folder picker button (no webkitdirectory)
    fireEvent.click(screen.getByRole("button", { name: "Open Folder" }));
    expect(screen.getByLabelText("Folder Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Select root folder from File Manager")).toBeInTheDocument();
    expect(welRender.baseElement.querySelectorAll("input[webkitdirectory]")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // Clone Repository modal
    fireEvent.click(screen.getByRole("button", { name: "Clone Repository" }));
    expect(screen.getByLabelText("Repository URL")).toBeInTheDocument();
    expect(screen.getByLabelText("Select destination folder from File Manager")).toBeInTheDocument();
    assertZeroNativeStockChrome(welRender.baseElement);
    welRender.unmount();

    // DirectoryBrowserModal renders custom controls with zero native chrome
    const onSelectDir = vi.fn();
    const browserRender = render(
      <DirectoryBrowserModal
        open
        initialPath="/storage/emulated/0"
        sdCards={["/storage/1234-5678"]}
        onClose={vi.fn()}
        onSelect={onSelectDir}
      />,
    );
    expect(screen.getByText("Browse Directories")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select Folder" }));
    expect(onSelectDir).toHaveBeenCalledWith("/storage/emulated/0", "0");
    assertZeroNativeStockChrome(browserRender.baseElement);
    browserRender.unmount();

    // SessionDrawer active root pill triggers Welcome Screen
    const onOpenWelcome = vi.fn();
    const drawerRender = render(
      <SessionDrawer
        openMobile
        onCloseMobile={vi.fn()}
        collapsedDesktop={false}
        onToggleCollapseDesktop={vi.fn()}
        sessions={[]}
        activeSessionId={null}
        runningSessions={new Set()}
        activeWorkspaceName="alpha"
        activeWorkspacePath={wsState.activeRoot}
        onOpenWelcomeScreen={onOpenWelcome}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onDeleteSession={vi.fn()}
      />,
    );
    fireEvent.click(screen.getAllByLabelText("Switch root workspace directory")[0]);
    expect(onOpenWelcome).toHaveBeenCalledTimes(1);
    assertZeroNativeStockChrome(drawerRender.baseElement);
  });

  it("wires next9.md Zero-Token Memory UI (Proposals, Undo, Backup, Local Review, MCP Sync) with zero native chrome", async () => {
    const mod = await import("../components/MemoryManagerPanel");
    const MemoryManagerPanel = mod.MemoryManagerPanel;

    const listFilesSpy = vi.spyOn(opencodeClient, "listMemoryFiles").mockResolvedValue({
      files: [],
      totalBytes: 0,
      maxTotalBytes: 2 * 1024 * 1024,
      totalEstTokens: 0,
    } as never);
    const dbStatusSpy = vi.spyOn(opencodeClient, "getMemoryDbStatus").mockResolvedValue({
      journalMode: "wal",
      synchronous: 2,
      fts5Ready: true,
      promptCharCap: 2000,
      counts: { sessions: 2, events: 5, pendingProposals: 1, entries: 3 },
    } as never);
    const propSpy = vi.spyOn(opencodeClient, "listMemoryProposals").mockResolvedValue([
      {
        id: 42,
        sessionId: 1,
        target: "memory",
        scope: "device",
        scopeKey: "",
        content: "Fix for `apt update` -> `apt-get update -y`",
        status: "pending",
        createdAt: Date.now(),
      },
    ]);
    const histSpy = vi.spyOn(opencodeClient, "getMemoryHistory").mockResolvedValue({
      ok: true,
      gitAvailable: true,
      commits: [
        { hash: "aaaa1111", shortHash: "aaaa111", message: "memory: v2", timestamp: Date.now() },
        { hash: "bbbb2222", shortHash: "bbbb222", message: "memory: v1", timestamp: Date.now() - 1000 },
      ],
    });
    const bkpSpy = vi.spyOn(opencodeClient, "getMemoryBackupStatus").mockResolvedValue({
      defaultBackupDir: "/storage/emulated/0/Download/FREE-CODE-memory-backup",
      lastBackupAt: null,
      lastBackupPath: null,
      dueForDailyBackup: true,
    });
    const lrSpy = vi.spyOn(opencodeClient, "getLocalReviewSettings").mockResolvedValue({
      enabled: false,
      endpoint: "http://127.0.0.1:11434/api/chat",
      model: "qwen2.5:0.5b",
    });
    const mcpSpy = vi.spyOn(opencodeClient, "getMemoryMcpConfig").mockResolvedValue({
      enabled: false,
      server: "",
      allowedScopes: ["global"],
      isRemote: false,
    });
    const outboxSpy = vi.spyOn(opencodeClient, "listMcpOutbox").mockResolvedValue([]);
    const mcpStatusSpy = vi.spyOn(opencodeClient, "getMemoryMcpStatus").mockResolvedValue({
      status: "connected",
      server: "ref-mem",
      saveTool: "create_entities",
      searchTool: "search_nodes",
      isRemote: false,
    });
    const approveSpy = vi.spyOn(opencodeClient, "approveMemoryProposal").mockResolvedValue({ ok: true, savedEntryId: 9 });

    const rendered = render(<MemoryManagerPanel />);
    await waitFor(() => expect(screen.getAllByText(/1 pending/).length).toBeGreaterThanOrEqual(2));
    expect(screen.getByText(/Fix for/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo last memory change" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Approve proposal 42" }));
    await waitFor(() => expect(approveSpy).toHaveBeenCalledWith(42));

    fireEvent.click(screen.getByRole("button", { name: "Backup" }));
    expect(screen.getByRole("button", { name: "Backup memory now" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Local Review" }));
    expect(screen.getByRole("button", { name: "Run local model review" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /MCP Sync/ }));
    expect(screen.getByLabelText("Memory MCP server name")).toBeInTheDocument();
    expect(screen.getByText(/connected · create_entities/)).toBeInTheDocument();

    assertZeroNativeStockChrome(rendered.baseElement);
    listFilesSpy.mockRestore();
    dbStatusSpy.mockRestore();
    propSpy.mockRestore();
    histSpy.mockRestore();
    bkpSpy.mockRestore();
    lrSpy.mockRestore();
    mcpSpy.mockRestore();
    outboxSpy.mockRestore();
    mcpStatusSpy.mockRestore();
    approveSpy.mockRestore();
  });

  it("uses silent background message sync & SSE keep-alive to prevent chat skeleton flashes during streaming", () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
    const extSrc = fs.readFileSync(path.resolve(process.cwd(), "../opencode-runtime/src/freecode-extensions.ts"), "utf8");

    // Silent background sync must never flash ThreadSkeleton or overwrite active streaming chunks
    expect(appSrc).toContain("options?: { silent?: boolean }");
    expect(appSrc).toContain("if (!silent) {\n        setLoadingMessages(true);");
    expect(appSrc).toContain("lastMessagesSyncRef.current.at < 1500");
    expect(appSrc).toContain("runningSessionsRef.current.has(sessionId)");
    expect(appSrc).toContain("loadSessionMessages(activeSessionRef.current, { silent: true })");
    expect(appSrc).toContain("loadSessionMessages(sid, { silent: true })");

    // SSE proxy must disable idle socket timeouts and destroy upstream stream on client disconnect
    expect(extSrc).toContain("upstream.setTimeout(0)");
    expect(extSrc).toContain("res.setTimeout(0)");
    expect(extSrc).toContain("setKeepAlive?.(true, 15_000)");
    expect(extSrc).toContain("upRes.destroy()");
  });

  it("wires next11.md Shell Runtime Mode switcher in SettingsScreen & live vTerm/Native pill in TerminalDrawer", async () => {
    const getSpy = vi.spyOn(opencodeClient, "getRuntimeMode").mockResolvedValue({
      version: 1,
      mode: "virtual-termux",
      noSeccomp: false,
      prootAvailable: true,
      vtermAvailable: true,
      probeOk: true,
      innerPrefix: "/data/data/com.termux/files/usr",
      activeRoot: "/storage/emulated/0/Download/gbazar-laravel",
      updatedAt: Date.now(),
    });
    const setSpy = vi.spyOn(opencodeClient, "setRuntimeMode").mockResolvedValue({
      version: 1,
      mode: "native-fast",
      noSeccomp: false,
      prootAvailable: true,
      vtermAvailable: true,
      probeOk: true,
      innerPrefix: "/data/data/dev.freecode.app/files/usr",
      activeRoot: "/storage/emulated/0/Download/gbazar-laravel",
      updatedAt: Date.now(),
    });

    const settingsRender = render(
      <SettingsScreen
        theme="light"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{
          status: "idle",
          label: "Ready",
          detail: "Ready on 127.0.0.1:4096",
          port: 4096,
          wakeLockHeld: false,
        }}
        storageStatus={{
          granted: true,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          homeDir: "/home",
          workspaceDir: "/storage/emulated/0/Download/gbazar-laravel",
          apiLevel: 33,
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={vi.fn()}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        providers={[]}
        models={[]}
        integrations={[]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        savedProviders={[]}
        onSaveProviderKey={vi.fn().mockResolvedValue(undefined)}
        onDeleteProviderKey={vi.fn()}
        logs={[]}
        onRefreshData={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Shell Runtime Mode")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("proot ready")).toBeInTheDocument());
    expect(screen.getByText("seccomp on")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Native Fast/ }));
    await waitFor(() => expect(setSpy).toHaveBeenCalledWith({ mode: "native-fast" }));
    assertZeroNativeStockChrome(settingsRender.baseElement);
    settingsRender.unmount();

    const termRender = render(<TerminalDrawer open={true} onClose={vi.fn()} onToast={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("vTerm")).toBeInTheDocument());
    window.dispatchEvent(
      new CustomEvent("freecode.runtime.updated", {
        detail: { mode: "native-fast", probeOk: true },
      }),
    );
    await waitFor(() => expect(screen.getByText("Native")).toBeInTheDocument());
    assertZeroNativeStockChrome(termRender.baseElement);
    termRender.unmount();

    getSpy.mockRestore();
    setSpy.mockRestore();
  });

  it("opens custom selectable popover menus for both Agent (build) and Effort pills in ChatThread", () => {
    const onSelectAgent = vi.fn();
    const onSelectVariant = vi.fn();
    const rendered = render(
      <ChatThread
        messages={[]}
        loading={false}
        running={false}
        activeModelLabel="claude-sonnet"
        activeAgentId="build"
        agents={[
          { id: "build", name: "Build", mode: "primary", description: "Edit & run code" } as never,
          { id: "plan", name: "Plan", mode: "primary", description: "Plan before editing" } as never,
        ]}
        availableVariants={["low", "high", "thinking"]}
        activeVariant="thinking"
        onSelectVariant={onSelectVariant}
        onCycleAgent={vi.fn()}
        onSelectAgent={onSelectAgent}
        contextUsed={0}
        contextLimit={200000}
        sessionTokens={{ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }}
        sessionCost={0}
        activeSubagents={[]}
        serverCommands={[]}
        skills={[]}
        attachments={[]}
        onRemoveAttachment={vi.fn()}
        onAttachFile={vi.fn()}
        onSend={vi.fn()}
        onRunSlashCommand={vi.fn()}
        onInterrupt={vi.fn()}
        onOpenDiffPanel={vi.fn()}
        onOpenModelPicker={vi.fn()}
        onOpenContextModal={vi.fn()}
        onOpenHub={vi.fn()}
        onOpenSubagent={vi.fn()}
        onOpenCodeAsArtifact={vi.fn()}
        onForkAtMessage={vi.fn()}
        onRevertToMessage={vi.fn()}
      />,
    );

    // Effort pill opens menu and selects "low"
    fireEvent.click(screen.getByRole("button", { name: "Select reasoning effort variant" }));
    expect(screen.getByRole("menu", { name: "Select reasoning effort" })).toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: /auto/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "low" }));
    expect(onSelectVariant).toHaveBeenCalledWith("low");

    // Agent pill opens menu and selects "plan"
    fireEvent.click(screen.getByRole("button", { name: "Switch active agent" }));
    expect(screen.getByRole("menu", { name: "Select agent" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /plan/ }));
    expect(onSelectAgent).toHaveBeenCalledWith("plan");

    assertZeroNativeStockChrome(rendered.baseElement);
  });

  it("wires next12.md Screenshot-3 bash Prompt & Clean ls controls, Nerd Font & live SSE sync", async () => {
    const tokensCss = fs.readFileSync(path.resolve(__dirname, "../styles/tokens.css"), "utf8");
    expect(tokensCss).toContain('font-family: "Roboto Mono"');
    expect(tokensCss).toContain('font-family: "FreeCodeNerdMono"');

    const getStyleSpy = vi.spyOn(opencodeClient, "getTerminalStyle").mockResolvedValue({
      version: 1,
      promptStyle: "powerline",
      nerdFontIcons: true,
      cleanLs: true,
      lsColumnOrder: "name-size-date",
      updatedAt: Date.now(),
    });
    const setStyleSpy = vi.spyOn(opencodeClient, "setTerminalStyle").mockImplementation(async (patch) => ({
      version: 1,
      promptStyle: patch.promptStyle ?? "powerline",
      nerdFontIcons: patch.nerdFontIcons ?? true,
      cleanLs: patch.cleanLs ?? true,
      lsColumnOrder: "name-size-date",
      updatedAt: Date.now(),
    }));
    const getRtSpy = vi.spyOn(opencodeClient, "getRuntimeMode").mockResolvedValue({
      version: 1,
      mode: "virtual-termux",
      noSeccomp: false,
      prootAvailable: true,
      vtermAvailable: true,
      probeOk: true,
      innerPrefix: "/data/data/com.termux/files/usr",
      activeRoot: "/storage/emulated/0/Download/gbazar-laravel",
      updatedAt: Date.now(),
    });

    const settingsRender = render(
      <SettingsScreen
        theme="light"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{
          status: "idle",
          label: "Ready",
          detail: "Ready on 127.0.0.1:4096",
          port: 4096,
          wakeLockHeld: false,
        }}
        storageStatus={{
          granted: true,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          homeDir: "/home",
          workspaceDir: "/storage/emulated/0/Download/gbazar-laravel",
          apiLevel: 33,
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={vi.fn()}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        providers={[]}
        models={[]}
        integrations={[]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        savedProviders={[]}
        onSaveProviderKey={vi.fn().mockResolvedValue(undefined)}
        onDeleteProviderKey={vi.fn()}
        logs={[]}
        onRefreshData={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Terminal Prompt & Listing")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Classic" }));
    await waitFor(() => expect(setStyleSpy).toHaveBeenCalledWith({ promptStyle: "classic" }));
    fireEvent.click(screen.getByRole("switch", { name: /Clean ls/i }));
    await waitFor(() => expect(setStyleSpy).toHaveBeenCalledWith({ cleanLs: false }));

    // SSE live sync flips back to Powerline without reload
    window.dispatchEvent(
      new CustomEvent("freecode.terminal.style.updated", {
        detail: { promptStyle: "powerline", nerdFontIcons: true, cleanLs: true },
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Powerline" })).toHaveAttribute("aria-pressed", "true"),
    );
    assertZeroNativeStockChrome(settingsRender.baseElement);
    settingsRender.unmount();

    // TerminalDrawer Settings sheet shows Prompt & Listing controls + live preview
    const termRender = render(<TerminalDrawer open={true} onClose={vi.fn()} onToast={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Open terminal settings" }));
    await waitFor(() => expect(screen.getByText("Prompt & Listing")).toBeInTheDocument());
    expect(screen.getByText(/\.cache\/\s+3\.4 KB\s+Sep 13 22:55/)).toBeInTheDocument();
    assertZeroNativeStockChrome(termRender.baseElement);
    termRender.unmount();

    getStyleSpy.mockRestore();
    setStyleSpy.mockRestore();
    getRtSpy.mockRestore();
  });

  it("wires next13.md MCP exit-127 clean diagnostics & Repair / Repair All in WorkspaceHubModal", async () => {
    const repairSpy = vi.spyOn(opencodeClient, "repairMcpServers").mockResolvedValue({
      ok: true,
      repaired: [
        { name: "filesystem", command: ["node", "/usr/lib/node_modules/@modelcontextprotocol/server-filesystem/dist/index.js", "/storage/emulated/0/Download/gitvault"] },
      ],
      skipped: [],
      failed: [],
    });
    const onRefresh = vi.fn();
    const onToast = vi.fn();

    const fsErr =
      "Connection closed: MCP server process exited with code 127: npm notice run gitvault-cloud@1.0.0 npx npm notice run 'mcp-server-filesystem' . sh: 1: mcp-server-filesystem: not found";
    const stErr =
      "Connection closed: MCP server process exited with code 127: npm notice run gitvault-cloud@1.0.0 npx npm notice run 'mcp-server-sequential-thinking' sh: 1: mcp-server-sequential-thinking: not found";

    const hub = render(
      <WorkspaceHubModal
        open
        initialTab="mcp"
        onClose={vi.fn()}
        mcpServers={[
          { name: "filesystem", status: { status: "failed", error: fsErr } },
          { name: "sequential-thinking", status: { status: "failed", error: stErr } },
        ]}
        mcpResources={{ resources: [], templates: [] }}
        skills={[]}
        plugins={[]}
        agents={[]}
        activeAgentId="build"
        onRefresh={onRefresh}
        onAddMcp={vi.fn().mockResolvedValue(undefined)}
        onToggleMcp={vi.fn().mockResolvedValue(undefined)}
        onRemoveMcp={vi.fn().mockResolvedValue(undefined)}
        onRunSkill={vi.fn().mockResolvedValue(undefined)}
        onCheckPluginUpdates={vi.fn().mockResolvedValue(undefined)}
        onUpdatePlugins={vi.fn().mockResolvedValue(undefined)}
        onAddPluginPackage={vi.fn().mockResolvedValue(undefined)}
        onSelectAgent={vi.fn().mockResolvedValue(undefined)}
        onMentionAgent={vi.fn()}
        onToast={onToast}
      />,
    );

    // Stripped noisy npm notice run text, shows Android /usr/bin/env hint + Repair All + per-server Repair
    expect(screen.queryByText(/gitvault-cloud@1\.0\.0 npx/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/missing \/usr\/bin\/env/i).length).toBe(2);
    expect(screen.getByRole("button", { name: "Repair All" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Repair filesystem" }));
    await waitFor(() => expect(repairSpy).toHaveBeenCalledWith("filesystem"));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Repair All" }));
    await waitFor(() => expect(repairSpy).toHaveBeenCalledWith(undefined));

    assertZeroNativeStockChrome(hub.baseElement);
    hub.unmount();
    repairSpy.mockRestore();
  });

  it("wires next14.md MCP Secrets Vault modal, masked keys, Auth form & needs_auth Authenticate button", async () => {
    const sumSecSpy = vi.spyOn(opencodeClient, "listMcpSecretsSummary").mockResolvedValue({});
    const getSecSpy = vi.spyOn(opencodeClient, "getMcpSecrets").mockResolvedValue({
      server: "github",
      env: [{ key: "GITHUB_TOKEN", masked: "••••••••", configured: true }],
      headers: [],
    });
    const setSecSpy = vi.spyOn(opencodeClient, "setMcpSecrets").mockResolvedValue({
      server: "github",
      env: [{ key: "GITHUB_TOKEN", masked: "••••••••", configured: true }],
      headers: [{ key: "Authorization", masked: "••••••••", configured: true }],
    });
    const delSecSpy = vi.spyOn(opencodeClient, "deleteMcpSecrets").mockResolvedValue(undefined);
    const oauthSpy = vi.spyOn(opencodeClient, "startMcpOAuth").mockResolvedValue({
      ok: true,
      server: "notion",
      url: "https://example.com/oauth",
      status: "pending",
    });
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);

    const hub = render(
      <WorkspaceHubModal
        open
        initialTab="mcp"
        onClose={vi.fn()}
        mcpServers={[
          { name: "github", status: { status: "failed", error: "HTTP 401 Unauthorized" } },
          { name: "notion", status: { status: "needs_auth" } },
        ]}
        mcpResources={{ resources: [], templates: [] }}
        skills={[]}
        plugins={[]}
        agents={[]}
        activeAgentId="build"
        onRefresh={vi.fn()}
        onAddMcp={vi.fn().mockResolvedValue(undefined)}
        onToggleMcp={vi.fn().mockResolvedValue(undefined)}
        onRemoveMcp={vi.fn().mockResolvedValue(undefined)}
        onRunSkill={vi.fn().mockResolvedValue(undefined)}
        onCheckPluginUpdates={vi.fn().mockResolvedValue(undefined)}
        onUpdatePlugins={vi.fn().mockResolvedValue(undefined)}
        onAddPluginPackage={vi.fn().mockResolvedValue(undefined)}
        onSelectAgent={vi.fn().mockResolvedValue(undefined)}
        onMentionAgent={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    // Collapsible Auth / API Key section in Add MCP form
    fireEvent.click(screen.getByRole("button", { name: /Auth \/ API Key \/ Env Vars/i }));
    expect(screen.getByRole("button", { name: /Add Env Var/i })).toBeInTheDocument();

    // 401 hint + needs_auth Authenticate button; Keys only renders when auth error or saved secrets exist
    expect(screen.getByText(/Missing or invalid API key/i)).toBeInTheDocument();
    expect(screen.getByText(/Sign in required/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Keys for notion" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Authenticate notion" }));
    await waitFor(() => expect(oauthSpy).toHaveBeenCalledWith("notion"));
    expect(openSpy).toHaveBeenCalledWith("https://example.com/oauth", "_blank", "noopener,noreferrer");

    // Keys modal opens with masked value, saves Bearer token, deletes env key
    fireEvent.click(screen.getByRole("button", { name: "Keys for github" }));
    await waitFor(() => expect(getSecSpy).toHaveBeenCalledWith("github"));
    expect(screen.getByText("GITHUB_TOKEN")).toBeInTheDocument();
    expect(screen.getByText("••••••••")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Bearer token"), { target: { value: "tok_demo_99" } });
    fireEvent.click(screen.getByRole("button", { name: "Set" }));
    await waitFor(() =>
      expect(setSecSpy).toHaveBeenCalledWith("github", { headers: { Authorization: "Bearer tok_demo_99" } }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove env GITHUB_TOKEN" }));
    await waitFor(() => expect(delSecSpy).toHaveBeenCalledWith("github", { env: ["GITHUB_TOKEN"] }));

    assertZeroNativeStockChrome(hub.baseElement);
    hub.unmount();
    sumSecSpy.mockRestore();
    getSecSpy.mockRestore();
    setSecSpy.mockRestore();
    delSecSpy.mockRestore();
    oauthSpy.mockRestore();
    openSpy.mockRestore();
  });

  it("wires next15.md strict Read Only / Ask / Full permission labels, rollback guard & Google shell icon", () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    const extSrc = fs.readFileSync(path.resolve(__dirname, "../../../opencode-runtime/src/freecode-extensions.ts"), "utf8");
    expect(appSrc).toContain('evType === "freecode.permission.mode.updated"');
    expect(appSrc).toContain("setPermissionMode(prevMode)");
    expect(appSrc).toContain("permissionModeRef.current");
    expect(extSrc).toContain("freecode.permission.mode.updated");
    expect(extSrc).toContain("READ_ONLY_PERMISSION_ACTIONS");
    expect(extSrc).toContain("MUTATING_OR_EXEC_ACTIONS");

    const rendered = render(
      <ComposerMetaBar
        environmentLabel="Local"
        permissionMode="ask"
        onChangePermissionMode={vi.fn()}
        gitBranch="main"
        gitBranches={["main"]}
        gitIsRepo={true}
        gitDirty={false}
        onCheckoutBranch={vi.fn()}
        onRefreshBranches={vi.fn()}
        running={true}
        activeShellCount={0}
        onClickRadial={vi.fn()}
        connectionConnected={true}
        connectionLabel="Connected"
      />,
    );

    // Live connection status pill inside ComposerMetaBar (connected state)
    const connStatus = screen.getByRole("status", { name: "Connection status: Connected" });
    expect(connStatus).toHaveTextContent("Connected");
    expect(connStatus.querySelector("span.rounded-full")).toHaveClass("bg-[var(--fc-accent)]");
    expect(connStatus.querySelector("span.rounded-full")).not.toHaveClass("animate-pulse");

    // Open permission dropdown and verify honest role subtitles
    fireEvent.click(screen.getByRole("button", { name: /Permission mode/i }));
    expect(screen.getByText("Auto-approve all tools")).toBeInTheDocument();
    expect(screen.getByText("Confirm shell, edits & tools")).toBeInTheDocument();
    expect(screen.getByText("Inspect only (blocks edits & shell)")).toBeInTheDocument();
    // Google 4-color animated terminal logo button present with NO clipped outer circle/ring/aura
    const radialBtn = screen.getByRole("button", { name: "View active running tasks" });
    expect(radialBtn).toHaveClass("bg-transparent");
    expect(radialBtn).not.toHaveClass("rounded-full");
    expect(radialBtn).not.toHaveClass("fc-google-shell-btn-busy");
    expect(radialBtn.querySelector(".fc-term-logo")).toBeTruthy();
    expect(radialBtn.querySelector(".fc-term-frame-trace")).toBeTruthy();
    expect(radialBtn.querySelector(".fc-term-chevron")).toBeTruthy();
    expect(radialBtn.querySelector(".fc-term-cursor")).toBeTruthy();
    expect(radialBtn.querySelector(".fc-term-logo-aura")).toBeNull();
    assertZeroNativeStockChrome(rendered.baseElement);

    // Re-render disconnected state (caution pulsing dot + updated label)
    rendered.rerender(
      <ComposerMetaBar
        environmentLabel="Offline"
        permissionMode="ask"
        onChangePermissionMode={vi.fn()}
        gitBranch="main"
        gitBranches={["main"]}
        gitIsRepo={true}
        gitDirty={false}
        onCheckoutBranch={vi.fn()}
        onRefreshBranches={vi.fn()}
        running={false}
        activeShellCount={0}
        onClickRadial={vi.fn()}
        connectionConnected={false}
        connectionLabel="Reconnecting..."
      />,
    );
    const disStatus = screen.getByRole("status", { name: "Connection status: Reconnecting..." });
    expect(disStatus).toHaveTextContent("Reconnecting...");
    expect(disStatus.querySelector("span.rounded-full")).toHaveClass("bg-[var(--fc-caution)]", "animate-pulse");
    rendered.unmount();
  });

  it("omits stale hardcoded permissions in createSession and resets active session on root switch", async () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    expect(appSrc).toContain("activeWorkspaceRootRef");
    expect(appSrc).toContain("applyWorkspaceUpdate");
    expect(appSrc).toContain("localStorage.removeItem(STORAGE_ACTIVE_SESSION)");
    expect(appSrc).toContain("Switched root to");

    const prevWs = opencodeClient.getWorkspaceDir();
    opencodeClient.setWorkspaceDir("/storage/emulated/0/Download/gbazar-laravel");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        data: { id: "ses_new_root", title: "Fresh", time: { created: 1, updated: 1 } },
      }),
      text: async () => "",
    } as unknown as Response);

    try {
      const created = await opencodeClient.createSession({ title: "Fresh" });
      expect(created.id).toBe("ses_new_root");
      const sentInit = fetchMock.mock.calls[0]?.[1];
      const sentBody = JSON.parse(String(sentInit?.body || "{}"));
      expect(sentBody.location).toEqual({ directory: "/storage/emulated/0/Download/gbazar-laravel" });
      expect(sentBody.permissions).toBeUndefined();
    } finally {
      fetchMock.mockRestore();
      opencodeClient.setWorkspaceDir(prevWs);
    }
  });

  it("enforces next16.md --fc-text-inverse tokens, unified toasts, QueueTray retry strip & ComposerActionDock", () => {
    const tokensCss = fs.readFileSync(path.resolve(__dirname, "../styles/tokens.css"), "utf8");
    expect(tokensCss).toContain("--fc-text-inverse: #FFFFFF;");
    expect(tokensCss).toContain("--fc-text-inverse: #171310;");

    // No accent background anywhere paired with --fc-text-inverse
    const srcRoot = path.resolve(__dirname, "..");
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) return ent.name === "test" ? [] : walk(full);
        return /\.(ts|tsx)$/.test(ent.name) ? [full] : [];
      });
    const mismatches = walk(srcRoot).filter((file) =>
      /bg-\[var\(--fc-accent\)\][^\n"]*fc-text-inverse/.test(fs.readFileSync(file, "utf8")),
    );
    expect(mismatches).toEqual([]);

    // Unified toast routing & stuck retryState clear guards in App.tsx
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    expect(appSrc).toContain("composerVisibleRef.current");
    expect(appSrc).toContain('} else if (evType === "session.text.delta") {\n        setRetryState((prev) => (prev ? null : prev));');
    expect(appSrc).toContain('} else if (evType === "session.reasoning.delta") {\n        setRetryState((prev) => (prev ? null : prev));');
    expect(appSrc).toContain('} else if (evType === "session.tool.input.started") {\n        setRetryState((prev) => (prev ? null : prev));');
    expect(appSrc).toContain('} else if (evType === "session.tool.called") {\n        setRetryState((prev) => (prev ? null : prev));');

    // QueueTray compact 1-line retry row (ONLY [Switch], no duplicate Stop icon) + popover + tone toast
    const onSwitch = vi.fn();
    const onDismiss = vi.fn();
    const tray = render(
      <QueueTray
        shells={[]}
        toasts={[
          {
            id: "toast_1",
            message: "Permission mode: ask",
            tone: "success",
            createdAt: Date.now(),
            durationMs: 5000,
          },
        ]}
        onDismissToast={onDismiss}
        retry={{
          sessionId: "ses_1",
          attempt: 2,
          at: Date.now() + 4000,
          errorType: "provider",
          errorMessage: "The service may be temporarily overloaded, please try again later",
        }}
        onSwitchModel={onSwitch}
      />,
    );
    expect(screen.getByText(/Retry 1\/10 · Overloaded/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop retrying" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle retry details" }));
    expect(screen.getByText(/temporarily overloaded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch model" }));
    expect(onSwitch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(onDismiss).toHaveBeenCalledWith("toast_1");
    assertZeroNativeStockChrome(tray.baseElement);
    tray.unmount();

    // ComposerActionDock non-blocking Permission + Note + Expand
    const onReply = vi.fn();
    const onExpand = vi.fn();
    const dockPerm = render(
      <ComposerActionDock
        pendingPermissions={[
          {
            id: "perm_1",
            sessionID: "ses_1",
            action: "shell",
            resources: ["freecode-pkg install php"],
            save: ["shell:freecode-pkg*"],
          },
          {
            id: "perm_2",
            sessionID: "ses_1",
            action: "write",
            resources: ["index.ts"],
          },
        ]}
        onReplyPermission={onReply}
        onExpandPermission={onExpand}
      />,
    );
    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByText("freecode-pkg install php")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Note" }));
    fireEvent.change(screen.getByLabelText("Optional guidance if denying"), {
      target: { value: "Check PHP version first" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(onReply).toHaveBeenCalledWith(
      expect.objectContaining({ id: "perm_1" }),
      "reject",
      "Check PHP version first",
    );
    fireEvent.click(screen.getByRole("button", { name: "Always" }));
    expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: "perm_1" }), "always");
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: "perm_1" }), "once");
    fireEvent.click(screen.getByRole("button", { name: "Expand approval dialog" }));
    expect(onExpand).toHaveBeenCalledTimes(1);
    assertZeroNativeStockChrome(dockPerm.baseElement);
    dockPerm.unmount();

    // ComposerActionDock Form submit & cancel
    const onSubmitForm = vi.fn();
    const onCancelForm = vi.fn();
    const dockForm = render(
      <ComposerActionDock
        pendingForms={[
          {
            id: "form_1",
            sessionID: "ses_1",
            title: "Project setup",
            fields: [
              { key: "framework", type: "string", title: "Framework", default: "laravel" },
            ],
          },
        ]}
        onSubmitForm={onSubmitForm}
        onCancelForm={onCancelForm}
      />,
    );
    expect(screen.getByText("Project setup")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmitForm).toHaveBeenCalledWith(
      expect.objectContaining({ id: "form_1" }),
      { framework: "laravel" },
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancelForm).toHaveBeenCalledTimes(1);
    assertZeroNativeStockChrome(dockForm.baseElement);
    dockForm.unmount();

    // Terminal xterm v6 custom scrollbar hidden & full-width fit skips 14px reservation
    expect(tokensCss).toContain(".xterm .xterm-scrollable-element > .scrollbar");
    expect(tokensCss).toContain("*::-webkit-scrollbar");
    expect(tokensCss).not.toContain("scrollbar-width: thin");
    expect(tokensCss).not.toContain("background: var(--fc-border);\n  border-radius: 9999px;");
    expect(tokensCss).toContain(".xterm .xterm-decoration-overview-ruler");
    // Horizontal chip bars inside `.fc-scroll` keep `pan-x pan-y` on Android WebView
    expect(tokensCss).toContain(".fc-scroll .fc-scroll-x button");
    expect(tokensCss).toContain("touch-action: pan-x pan-y !important;");
    const termSrc = fs.readFileSync(path.resolve(__dirname, "../components/TerminalDrawer.tsx"), "utf8");
    expect(termSrc).toContain("HIDDEN_SCROLLBAR_THEME");
    expect(termSrc).toContain('scrollbarSliderBackground: "transparent"');
    expect(termSrc).toContain("overflow-x-auto fc-scroll-x fc-term-pop");

    // CustomClipboardBar ignores xterm hidden textarea & clamps to visualViewport
    const clipSrc = fs.readFileSync(path.resolve(__dirname, "../components/ui/CustomClipboardBar.tsx"), "utf8");
    expect(clipSrc).toContain("isInsideTerminal");
    expect(clipSrc).toContain("clampToVisualViewport");
    expect(clipSrc).toContain("fc-scroll-x");
    const clipRender = render(
      <div>
        <div className="xterm">
          <textarea className="xterm-helper-textarea" aria-label="xterm mock" />
        </div>
        <CustomClipboardBar />
      </div>,
    );
    const xtermInput = clipRender.getByLabelText("xterm mock");
    xtermInput.focus();
    fireEvent.contextMenu(xtermInput, { clientX: 180, clientY: 300 });
    window.dispatchEvent(new CustomEvent("freecode:selection-menu"));
    expect(screen.queryByRole("toolbar", { name: "FREE-CODE clipboard actions" })).not.toBeInTheDocument();
    clipRender.unmount();

    // LiveThinkingCard expanded reasoning body has bounded inner scroll
    const thinkSrc = fs.readFileSync(path.resolve(__dirname, "../components/LiveThinkingCard.tsx"), "utf8");
    expect(thinkSrc).toContain("max-h-[42dvh] overflow-y-auto fc-scroll");
  });

  it("wires next17.md native Android haptic feedback, intensity gating & live sync", async () => {
    expect(resolveHapticKind("tap", "off")).toBeNull();
    expect(resolveHapticKind("tap", "light")).toBe("tick");
    expect(resolveHapticKind("long_press", "light")).toBe("tick");
    expect(resolveHapticKind("confirm", "medium")).toBe("confirm");
    expect(resolveHapticKind("tick", "strong")).toBe("tap");

    const nativeSpy = vi.spyOn(nativeBridge, "triggerHaptic").mockImplementation(() => {});
    setHapticIntensity("off");
    triggerHaptic("tap");
    expect(nativeSpy).not.toHaveBeenCalled();

    setHapticIntensity("medium");
    triggerHaptic("confirm");
    expect(nativeSpy).toHaveBeenCalledWith("confirm");

    // ComposerActionDock fires confirm on Allow & reject on Deny
    nativeSpy.mockClear();
    const dock = render(
      <ComposerActionDock
        pendingPermissions={[
          { id: "p_h1", sessionID: "s_1", action: "shell", resources: ["ls"] },
        ]}
        onReplyPermission={vi.fn()}
      />,
    );
    expect(nativeSpy).toHaveBeenCalledWith("tap");
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(nativeSpy).toHaveBeenCalledWith("confirm");
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(nativeSpy).toHaveBeenCalledWith("reject");
    dock.unmount();

    // SettingsScreen haptic pills call setHaptics & respond live to SSE
    const getHapSpy = vi.spyOn(opencodeClient, "getHaptics").mockResolvedValue({
      version: 1,
      intensity: "medium",
      updatedAt: Date.now(),
    });
    const setHapSpy = vi.spyOn(opencodeClient, "setHaptics").mockImplementation(async (intensity) => ({
      version: 1,
      intensity,
      updatedAt: Date.now(),
    }));
    const settings = render(
      <SettingsScreen
        theme="light"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{ status: "idle", label: "Ready", detail: "", port: 4096, wakeLockHeld: false }}
        storageStatus={{
          granted: true,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          homeDir: "/home",
          workspaceDir: "/home/workspace",
          apiLevel: 33,
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={vi.fn()}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        providers={[]}
        models={[]}
        integrations={[]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        savedProviders={[]}
        onSaveProviderKey={vi.fn().mockResolvedValue(undefined)}
        onDeleteProviderKey={vi.fn()}
        logs={[]}
        onRefreshData={vi.fn()}
        onToast={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("Haptic feedback")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("radio", { name: "Strong" }));
    await waitFor(() => expect(setHapSpy).toHaveBeenCalledWith("strong"));
    window.dispatchEvent(new CustomEvent("freecode.haptics.updated", { detail: { intensity: "light" } }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Light" })).toHaveAttribute("aria-checked", "true"));
    assertZeroNativeStockChrome(settings.baseElement);
    settings.unmount();

    getHapSpy.mockRestore();
    setHapSpy.mockRestore();
    nativeSpy.mockRestore();
    setHapticIntensity("medium");
  });

  it("prevents startup splash flicker: cold stopped guard, overlay crossfade & matched colors", () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    const mainSrc = fs.readFileSync(
      path.resolve(__dirname, "../../../app/src/main/java/dev/freecode/app/ui/MainActivity.kt"),
      "utf8",
    );
    const htmlSrc = fs.readFileSync(path.resolve(__dirname, "../../index.html"), "utf8");

    expect(appSrc).toContain("serviceEverStartedRef");
    expect(appSrc).toContain("!(serviceEverStartedRef.current && serviceStatus.status === \"stopped\")");
    expect(appSrc).toContain("onDismissed={() => setLaunchSplashDismissed(true)}");
    expect(appSrc).not.toContain("if (showLaunchSplash) {\n    return <LaunchSplash");
    expect(mainSrc).toContain('Color.parseColor("#0B0C0F")');
    expect(htmlSrc).toContain('localStorage.getItem("freecode:theme")');
  });

  it("clears stale PermissionNotFoundError/FormNotFoundError deadlocks and exposes dock dismiss buttons", () => {
    expect(
      isPermissionNotFoundError(new Error('HTTP 404: {"_tag":"PermissionNotFoundError"}')),
    ).toBe(true);
    expect(isPermissionNotFoundError(new Error("HTTP 404: Not Found"))).toBe(true);
    expect(isPermissionNotFoundError(new Error("HTTP 500: Internal"))).toBe(false);
    expect(isFormNotFoundError(new Error('HTTP 404: {"_tag":"FormNotFoundError"}'))).toBe(true);
    expect(isFormNotFoundError(new Error("Network error"))).toBe(false);

    const onDismissPerm = vi.fn();
    const permDock = render(
      <ComposerActionDock
        pendingPermissions={[
          { id: "p_stale", sessionID: "s_1", action: "edit", resources: ["test-access.txt"] },
        ]}
        onReplyPermission={vi.fn()}
        onDismissPermission={onDismissPerm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss approval card" }));
    expect(onDismissPerm).toHaveBeenCalledTimes(1);
    permDock.unmount();

    const onDismissForm = vi.fn();
    const formDock = render(
      <ComposerActionDock
        pendingForms={[
          {
            id: "f_stale",
            sessionID: "s_1",
            title: "Stale Form",
            fields: [{ key: "name", label: "Name", type: "text" }],
          },
        ]}
        onSubmitForm={vi.fn()}
        onCancelForm={vi.fn()}
        onDismissForm={onDismissForm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss input form" }));
    expect(onDismissForm).toHaveBeenCalledTimes(1);
    formDock.unmount();

    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    expect(appSrc).toContain("if (isPermissionNotFoundError(err))");
    expect(appSrc).toContain("if (isFormNotFoundError(err))");
    expect(appSrc).toContain("if (perms !== null)");
    expect(appSrc).toContain("onDismissPermission={handleDismissPermission}");
    expect(appSrc).toContain("onDismissForm={handleDismissForm}");
  });

  it("renders AppUpdateModal states and Settings App Updates section with zero stock chrome", () => {
    const baseState = {
      status: "available" as const,
      currentVersion: "1.0.51",
      latestVersion: "1.0.52-beta.1",
      releaseName: "v1.0.52 Beta 1",
      releaseUrl: "https://github.com/dzshowrav/FREE-CODE/releases/tag/v1.0.52-beta.1",
      publishedAt: "2026-12-28T14:00:00Z",
      changelog: "## What's Changed\n\n* In-app self-updater",
      isPreRelease: true,
      assetName: "app-release.apk",
      assetSize: 130_000_000,
      assetSha256: "a".repeat(64),
      downloadUrl: "https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.52-beta.1/app-release.apk",
      downloadedBytes: 0,
      speedBytesPerSec: 0,
      etaSeconds: -1,
      lastCheckedAt: Date.now(),
      autoCheck: true,
      skippedVersion: "",
      cachedApkVersion: "",
      cachedApkSize: 0,
      canInstallUnknownApps: true,
      error: null,
      errorCode: null,
    };

    const onDownload = vi.fn();
    const onCancel = vi.fn();
    const onInstall = vi.fn();
    const onGrant = vi.fn();
    const onSkip = vi.fn();

    const avail = render(
      <AppUpdateModal
        open
        state={baseState}
        onClose={vi.fn()}
        onCheckNow={vi.fn()}
        onDownload={onDownload}
        onCancelDownload={onCancel}
        onInstall={onInstall}
        onOpenInstallPermission={onGrant}
        onSkipVersion={onSkip}
      />,
    );
    expect(screen.getByText("Pre-release")).toBeTruthy();
    expect(screen.getByText(/SHA-256 verified/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download & Update" }));
    expect(onDownload).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Skip v1.0.52-beta.1" }));
    expect(onSkip).toHaveBeenCalledWith("1.0.52-beta.1");
    assertZeroNativeStockChrome(avail.baseElement);
    avail.unmount();

    const dl = render(
      <AppUpdateModal
        open
        state={{
          ...baseState,
          status: "downloading",
          downloadedBytes: 65_000_000,
          speedBytesPerSec: 5_000_000,
          etaSeconds: 13,
        }}
        onClose={vi.fn()}
        onCheckNow={vi.fn()}
        onDownload={onDownload}
        onCancelDownload={onCancel}
        onInstall={onInstall}
        onOpenInstallPermission={onGrant}
        onSkipVersion={onSkip}
      />,
    );
    expect(screen.getByText(/50%/)).toBeTruthy();
    expect(screen.getByText(/13s left/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    dl.unmount();

    const perm = render(
      <AppUpdateModal
        open
        state={{ ...baseState, status: "permission_needed" }}
        onClose={vi.fn()}
        onCheckNow={vi.fn()}
        onDownload={onDownload}
        onCancelDownload={onCancel}
        onInstall={onInstall}
        onOpenInstallPermission={onGrant}
        onSkipVersion={onSkip}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Grant Permission" }));
    expect(onGrant).toHaveBeenCalledTimes(1);
    perm.unmount();

    const ready = render(
      <AppUpdateModal
        open
        state={{ ...baseState, status: "ready_to_install", cachedApkVersion: "1.0.52-beta.1", cachedApkSize: 130_000_000 }}
        onClose={vi.fn()}
        onCheckNow={vi.fn()}
        onDownload={onDownload}
        onCancelDownload={onCancel}
        onInstall={onInstall}
        onOpenInstallPermission={onGrant}
        onSkipVersion={onSkip}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Install v1.0.52-beta.1" }));
    expect(onInstall).toHaveBeenCalledTimes(1);
    ready.unmount();

    const onOpenModal = vi.fn();
    const settings = render(
      <SettingsScreen
        theme="dark"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{ status: "idle", label: "Ready", detail: "", port: 4096, wakeLockHeld: false }}
        storageStatus={{
          granted: true,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          workspaceDir: "~/workspace",
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={vi.fn()}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        providers={[]}
        models={[]}
        integrations={[]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        savedProviders={[]}
        onSaveProviderKey={async () => {}}
        onDeleteProviderKey={vi.fn()}
        logs={[]}
        onRefreshData={vi.fn()}
        appUpdateState={baseState}
        onOpenUpdateModal={onOpenModal}
      />,
    );
    expect(screen.getByText("App Updates")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Update to v1.0.52-beta.1" }));
    expect(onOpenModal).toHaveBeenCalledTimes(1);
    assertZeroNativeStockChrome(settings.baseElement);
    settings.unmount();
  });

  it("renders 4-source live MCP Marketplace filters, badges, source status strip, force refresh & registry pagination", async () => {
    const catSpy = vi.spyOn(opencodeClient, "getMarketplaceCatalog").mockResolvedValue({
      items: [
        {
          id: "reg-cloud-db",
          name: "Cloud DB MCP",
          description: "Hosted SSE database MCP connector",
          kind: "mcp",
          source: "Official MCP Registry",
          sources: ["Official Registry", "GitHub", "awesome-mcp-servers"],
          url: "https://github.com/acme/cloud-db-mcp",
          compatibility: "native",
          verified: true,
          transport: "remote",
          runtime: "sse",
          androidReady: true,
          category: "Databases",
          stars: 1420,
          requiresAuth: true,
          envHints: ["DB_API_KEY"],
          mcpConfig: { type: "remote", url: "https://db.example.com/mcp", enabled: true },
        },
        {
          id: "npm-local-fs",
          name: "@acme/local-mcp",
          description: "Offline Node MCP server",
          kind: "mcp",
          source: "npm",
          sources: ["npm"],
          url: "https://github.com/acme/local-mcp",
          compatibility: "native",
          transport: "local",
          runtime: "node",
          runtimes: ["node", "docker"],
          supportsDocker: true,
          androidReady: true,
          installCommand: "npx -y @acme/local-mcp",
          mcpConfig: { type: "local", command: ["npx", "-y", "@acme/local-mcp"], enabled: true },
        },
        {
          id: "gh-pure-mcp",
          name: "pure-github-mcp",
          description: "Pure GitHub MCP without pre-built config",
          kind: "mcp",
          source: "acme/pure-github-mcp",
          sources: ["GitHub", "awesome-mcp-servers"],
          url: "https://github.com/acme/pure-github-mcp",
          compatibility: "native",
          transport: "local",
          runtime: "node",
          androidReady: true,
        },
        {
          id: "aw-docker-mcp",
          name: "Docker Only MCP",
          description: "Containerized MCP server",
          kind: "mcp",
          source: "awesome-mcp-servers",
          sources: ["awesome-mcp-servers"],
          url: "https://github.com/acme/docker-mcp",
          compatibility: "reusable-only",
          transport: "docker",
          runtime: "docker",
          androidReady: false,
        },
      ],
      directories: [],
      liveRegistryConnected: true,
      githubLiveConnected: true,
      awesomeLiveConnected: true,
      npmLiveConnected: true,
      totalMcpRegistry: 1200,
      totalItems: 3,
      sourceCounts: { registry: 100, github: 45, awesome: 5051, npm: 35, seed: 4 },
      nextRegistryCursor: "reg-page-2",
    });

    const view = render(
      <MarketplaceView mcpServers={[]} onRefreshHub={vi.fn()} onToast={vi.fn()} />,
    );

    await waitFor(() => expect(screen.getByText("Cloud DB MCP")).toBeInTheDocument());
    // 4-source live status strip
    expect(screen.getByText("Registry")).toBeInTheDocument();
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    expect(screen.getByText("4x Awesome")).toBeInTheDocument();
    expect(screen.getAllByText("npm").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("5.1k")).toBeInTheDocument();

    // Rich card badges: Remote · SSE, Local · node, dual Docker badge, Official, Key, stars, category, merged sources
    expect(screen.getByText("Remote · SSE")).toBeInTheDocument();
    expect(screen.getAllByText("Local · node").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Docker").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Key")).toBeInTheDocument();
    expect(screen.getByText("1.4k")).toBeInTheDocument();
    expect(screen.getByText("Databases")).toBeInTheDocument();
    expect(screen.getByText("Official Registry · GitHub · awesome-mcp-servers")).toBeInTheDocument();

    // Pure GitHub MCP repo exposes Review & Install and auto-loads README config
    const inspectSpy = vi.spyOn(opencodeClient, "inspectMarketplaceItem").mockResolvedValue({
      ok: true,
      url: "https://github.com/acme/pure-github-mcp",
      warning: "Review before installing.",
      envHints: ["PURE_API_KEY"],
      readmePreview: "# Pure MCP",
      suggestedInstallCommand: "npx -y @acme/pure-mcp",
      suggestedMcpConfig: { type: "local", command: ["npx", "-y", "@acme/pure-mcp"], enabled: true },
      suggestedTransport: "local",
      suggestedRuntime: "node",
      suggestedConfigSource: "readme-json",
    });
    const reviewBtns = screen.getAllByRole("button", { name: "Review & Install" });
    expect(reviewBtns.length).toBe(3);
    fireEvent.click(reviewBtns[2]);
    await waitFor(() =>
      expect(screen.getByText("Detected from README JSON")).toBeInTheDocument(),
    );
    expect(screen.getByDisplayValue("npx -y @acme/pure-mcp")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    inspectSpy.mockRestore();

    // Filter chip sends filter param to backend
    fireEvent.click(screen.getByRole("button", { name: "Remote" }));
    await waitFor(() =>
      expect(catSpy).toHaveBeenCalledWith(expect.objectContaining({ filter: "remote" })),
    );

    // Refresh button forces fresh live fetch
    fireEvent.click(screen.getByRole("button", { name: "Refresh MCP Library" }));
    await waitFor(() =>
      expect(catSpy).toHaveBeenCalledWith(expect.objectContaining({ refresh: true })),
    );

    // Load more advances Official Registry cursor when local offset is exhausted
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() =>
      expect(catSpy).toHaveBeenCalledWith(expect.objectContaining({ registryCursor: "reg-page-2" })),
    );

    assertZeroNativeStockChrome(view.baseElement);
    view.unmount();
    catSpy.mockRestore();
  });

  it("applies additive active glow animations only while working on LiveThinkingCard, ToolCallCard & Composer", () => {
    // 1. LiveThinkingCard: full ambient + ring + wash + shimmer when running, calm when idle
    const thinkActive = render(
      <LiveThinkingCard
        running={true}
        modelLabel="mock/coder"
        activeStepLabel="Analyzing files..."
      />,
    );
    expect(thinkActive.container.querySelector(".fc-work-ambient.is-working")).toBeTruthy();
    expect(thinkActive.container.querySelector(".fc-work-ring.is-working")).toBeTruthy();
    expect(thinkActive.container.querySelector(".fc-work-wash.is-working")).toBeTruthy();
    expect(thinkActive.container.querySelector(".fc-work-shimmer")).toBeTruthy();
    thinkActive.unmount();

    const thinkIdle = render(
      <LiveThinkingCard
        running={false}
        modelLabel="mock/coder"
        activeStepLabel=""
        completedDurationSec={3}
      />,
    );
    expect(thinkIdle.container.querySelector(".fc-work-ambient")).toBeNull();
    expect(thinkIdle.container.querySelector(".fc-work-ring")).toBeNull();
    expect(thinkIdle.container.querySelector(".fc-work-wash")).toBeNull();
    expect(thinkIdle.container.querySelector(".fc-work-shimmer")).toBeNull();
    thinkIdle.unmount();

    // 2. ToolCallCard: lightweight ring + shimmer only (no heavy outer ambient halo) when running
    const toolActive = render(
      <ToolCallCard
        tool={{
          type: "tool",
          id: "t-run-1",
          name: "shell",
          state: { status: "running", input: { command: "npm test" } },
        }}
      />,
    );
    expect(toolActive.container.querySelector(".fc-work-ring.is-working")).toBeTruthy();
    expect(toolActive.container.querySelector(".fc-work-shimmer")).toBeTruthy();
    expect(toolActive.container.querySelector(".fc-work-ambient")).toBeNull();
    toolActive.unmount();

    const toolDone = render(
      <ToolCallCard
        tool={{
          type: "tool",
          id: "t-done-1",
          name: "shell",
          state: { status: "completed", input: { command: "npm test" } },
        }}
      />,
    );
    expect(toolDone.container.querySelector(".fc-work-ring")).toBeNull();
    expect(toolDone.container.querySelector(".fc-work-shimmer")).toBeNull();
    toolDone.unmount();

    // 3. Composer card source guard + reduced-motion CSS guard
    const root = path.resolve(__dirname, "../../..");
    const chatSrc = fs.readFileSync(path.join(root, "frontend/src/components/ChatThread.tsx"), "utf8");
    const tokensSrc = fs.readFileSync(path.join(root, "frontend/src/styles/tokens.css"), "utf8");
    expect(chatSrc).toContain('running && <span className="fc-work-ambient is-working"');
    expect(chatSrc).toContain('running && <span className="fc-work-ring is-working fc-work-ring-reverse"');
    expect(chatSrc).not.toContain("fc-work-wash");
    expect(tokensSrc).toContain("prefers-reduced-motion: reduce");
    expect(tokensSrc).toContain(".fc-work-ring::before");
    expect(tokensSrc).toContain(".fc-work-ring::after");
    expect(tokensSrc).toContain(".fc-work-ring-reverse.is-working::before");
    expect(tokensSrc).toContain("animation-direction: reverse;");
    expect(tokensSrc).toContain("animation: fcWorkSpin 4.2s linear infinite;");
    expect(tokensSrc).not.toContain("mask-composite: exclude");
    expect(tokensSrc).not.toContain("fcWorkRingCycle");
  });

  it("enforces zero undefined --fc-* CSS variables and full light/dark theme parity", () => {
    const srcDir = path.resolve(__dirname, "..");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "test" || entry.name === "node_modules") continue;
          out.push(...walk(full));
        } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
          out.push(full);
        }
      }
      return out;
    };

    const defs = new Set<string>();
    const uses = new Map<string, Set<string>>();
    for (const file of walk(srcDir)) {
      const content = fs.readFileSync(file, "utf8");
      const rel = path.relative(srcDir, file).replaceAll("\\", "/");
      for (const m of content.matchAll(/(--fc-[a-z0-9-]+)\s*:/gi)) defs.add(m[1]);
      for (const m of content.matchAll(/\[\s*["'](--fc-[a-z0-9-]+)["'](?:\s+as\s+string)?\s*\]\s*:/gi)) {
        defs.add(m[1]);
      }
      for (const m of content.matchAll(/setProperty\(\s*["'](--fc-[a-z0-9-]+)["']/gi)) {
        defs.add(m[1]);
      }
      // Only flag var(--fc-...) usages without an inline fallback value
      for (const m of content.matchAll(/var\(\s*(--fc-[a-z0-9-]+)\s*\)/gi)) {
        const bucket = uses.get(m[1]) ?? new Set<string>();
        bucket.add(rel);
        uses.set(m[1], bucket);
      }
    }

    const missing = Array.from(uses.entries())
      .filter(([token]) => !defs.has(token))
      .map(([token, files]) => ({ token, files: Array.from(files).sort() }));
    expect(missing).toEqual([]);

    const tokensCss = fs.readFileSync(path.join(srcDir, "styles/tokens.css"), "utf8");
    const lightBlocks = Array.from(
      tokensCss.matchAll(/(?::root,\s*)?\[data-theme="light"\]\s*\{([^}]*)\}/g),
    )
      .map((m) => m[1])
      .join("\n");
    const darkBlocks = Array.from(tokensCss.matchAll(/\[data-theme="dark"\]\s*\{([^}]*)\}/g))
      .map((m) => m[1])
      .join("\n");
    const grabThemeVars = (block: string) =>
      new Set(
        Array.from(block.matchAll(/(--fc-(?:bg|border|text|work)-[a-z0-9-]+)\s*:/g)).map(
          (m) => m[1],
        ),
      );
    const lightVars = grabThemeVars(lightBlocks);
    const darkVars = grabThemeVars(darkBlocks);
    expect(Array.from(lightVars).filter((k) => !darkVars.has(k))).toEqual([]);
    expect(Array.from(darkVars).filter((k) => !lightVars.has(k))).toEqual([]);
    expect(lightVars.size).toBeGreaterThanOrEqual(25);
  });

  it("shows Installed · Active / Attention badges and quick actions directly on matching Discover MCP cards", async () => {
    const catSpy = vi.spyOn(opencodeClient, "getMarketplaceCatalog").mockResolvedValue({
      items: [
        {
          id: "npm-local-mcp",
          name: "@acme/local-mcp",
          description: "Already installed connected MCP",
          kind: "mcp",
          source: "npm",
          sources: ["npm"],
          url: "https://github.com/acme/local-mcp",
          compatibility: "native",
          transport: "local",
          runtime: "node",
          androidReady: true,
          packageName: "@acme/local-mcp",
          installCommand: "npx -y @acme/local-mcp",
          mcpConfig: { type: "local", command: ["npx", "-y", "@acme/local-mcp"], enabled: true },
        },
        {
          id: "reg-auth-mcp",
          name: "io.acme/auth-mcp",
          description: "Needs OAuth sign-in",
          kind: "mcp",
          source: "Official MCP Registry",
          sources: ["Official Registry"],
          url: "https://github.com/acme/auth-mcp",
          compatibility: "native",
          transport: "remote",
          runtime: "http",
          androidReady: true,
          mcpConfig: { type: "remote", url: "https://auth.example.com/mcp", enabled: true },
        },
      ],
      directories: [],
      liveRegistryConnected: true,
      githubLiveConnected: true,
      awesomeLiveConnected: false,
      npmLiveConnected: true,
      totalItems: 2,
      sourceCounts: { registry: 1, github: 0, awesome: 0, npm: 1, seed: 0 },
    });
    const disconnectSpy = vi.spyOn(opencodeClient, "disconnectMcpServer").mockResolvedValue(undefined);
    const uninstallSpy = vi.spyOn(opencodeClient, "uninstallMarketplaceItem").mockResolvedValue({ ok: true, removed: "local-mcp" });
    const onRefreshHub = vi.fn();

    const view = render(
      <MarketplaceView
        mcpServers={[
          { name: "local-mcp", status: "connected" },
          { name: "auth-mcp", status: "needs_auth" },
        ]}
        onRefreshHub={onRefreshHub}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Installed · Active")).toBeInTheDocument());
    expect(screen.getByText("Installed · Attention")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review & Install" })).toBeNull();

    // Disconnect quick toggle
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(disconnectSpy).toHaveBeenCalledWith("local-mcp"));
    await waitFor(() => expect(onRefreshHub).toHaveBeenCalled());

    // Remove quick action on matched Discover card
    const removeBtns = screen.getAllByRole("button", { name: "Remove" });
    expect(removeBtns.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(removeBtns[removeBtns.length - 1]);
    await waitFor(() => expect(uninstallSpy).toHaveBeenCalled());

    view.unmount();
    catSpy.mockRestore();
    disconnectSpy.mockRestore();
    uninstallSpy.mockRestore();
  });

  it("tracks per-session turn start timestamps for accurate completion haptics and patches models.dev timeout", () => {
    const root = path.resolve(__dirname, "../../..");
    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    expect(appSrc).toContain("sessionStartTimesRef = useRef<Map<string, number>>(new Map())");
    expect(appSrc).toContain("sessionStartTimesRef.current.set(sid, now)");
    expect(appSrc).toContain("sessionStartTimesRef.current.delete(sid)");
    expect(appSrc).toContain('evType === "session.execution.succeeded" && turnElapsedMs > 5000');

    const buildSrc = fs.readFileSync(path.join(root, "opencode-runtime/build-server.mjs"), "utf8");
    expect(buildSrc).toContain('Effect.timeout("3 seconds")');
    expect(buildSrc).toContain("models.dev refresh skipped (using bundled snapshot)");
  });

  it("renders dedicated SkillsLibraryView with Installed + 4-source Discover + Security Review modal + AI tools (next22.md Phase 3)", async () => {
    const root = path.resolve(__dirname, "../../..");
    const extrasSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extras.ts"), "utf8");
    expect(extrasSrc).toContain('name: "skills_search"');
    expect(extrasSrc).toContain('name: "skills_inspect"');
    expect(extrasSrc).toContain('name: "skills_suggest_install"');

    const catSpy = vi.spyOn(opencodeClient, "getSkillsCatalog").mockResolvedValue({
      items: [
        {
          id: "skill-official-react",
          name: "react-best-practices",
          description: "React & Next.js optimization rules",
          source: "vercel-labs/agent-skills",
          sources: ["Official", "awesome-skills"],
          url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices",
          repoSlug: "vercel-labs/agent-skills",
          skillPath: "skills/react-best-practices",
          format: "single",
          category: "Web & React",
          verified: true,
          androidReady: true,
        },
        {
          id: "skill-official-installed",
          name: "deploy-laravel",
          description: "Laravel cache & deploy checks",
          source: "acme/laravel-skills",
          sources: ["Official"],
          url: "https://github.com/acme/laravel-skills",
          repoSlug: "acme/laravel-skills",
          format: "single",
          verified: true,
          androidReady: true,
        },
      ],
      directories: [
        {
          id: "dir-skills-anthropic",
          name: "anthropics/skills",
          url: "https://github.com/anthropics/skills",
          notes: "Official SKILL.md collection",
          official: true,
        },
      ],
      officialLive: true,
      githubLive: true,
      awesomeLive: true,
      npmLive: true,
      installedSlugs: ["deploy-laravel"],
      totalItems: 2,
      sourceCounts: { official: 1, github: 0, awesome: 1, npm: 0, seed: 0 },
    });

    const inspectSpy = vi.spyOn(opencodeClient, "inspectSkillItem").mockResolvedValue({
      url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices",
      repoSlug: "vercel-labs/agent-skills",
      skillPath: "skills/react-best-practices",
      branch: "main",
      format: "single",
      fileType: "SKILL.md",
      frontmatter: {
        name: "react-best-practices",
        description: "Fast React patterns",
        license: "MIT",
        allowedTools: ["Read", "Edit"],
        bodyPreview: "# React Best Practices",
        requiredBins: ["node"],
        envHints: [],
      },
      summary: "Fast React patterns",
      preview: "---\nname: react-best-practices\n---\n# React Best Practices",
      envHints: [],
      requiredBins: ["node"],
      installMode: "direct",
      rawDownloadUrl: "https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/react-best-practices/SKILL.md",
      warning: "Review before installing.",
    });

    const installSpy = vi.spyOn(opencodeClient, "installSkillItem").mockResolvedValue({
      ok: true,
      mode: "direct",
      id: "react-best-practices",
      path: "/home/.config/opencode/skills/react-best-practices/SKILL.md",
      note: "Downloaded SKILL.md directly.",
    });

    const view = render(
      <SkillsLibraryView
        skills={[
          {
            id: "sk-1",
            name: "deploy-laravel",
            description: "Laravel deploy checks",
            path: "/home/.config/opencode/skills/deploy-laravel/SKILL.md",
            content: "# Deploy Laravel",
          },
        ]}
        onRunSkill={vi.fn()}
        onCloseHub={vi.fn()}
        onRefreshHub={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("react-best-practices")).toBeInTheDocument());
    expect(screen.getByText("awesome-skills")).toBeInTheDocument();
    expect(screen.getByText("Installed Skills (1)")).toBeInTheDocument();
    expect(screen.getByText("anthropics/skills")).toBeInTheDocument();

    // Opens mandatory Security Review modal with SKILL.md frontmatter
    fireEvent.click(screen.getByRole("button", { name: "Review & Install" }));
    await waitFor(() => expect(inspectSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Direct Download (Fast)")).toBeInTheDocument());
    expect(screen.getByText("MIT")).toBeInTheDocument();
    expect(screen.getByText("node")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Install SKILL.md" }));
    await waitFor(() => expect(installSpy).toHaveBeenCalled());

    view.unmount();
    catSpy.mockRestore();
    inspectSpy.mockRestore();
    installSpy.mockRestore();
  });

  it("renders dedicated PluginsLibraryView with native vs reusable-only guard, restart banner & AI tools (next22.md Phase 5)", async () => {
    const root = path.resolve(__dirname, "../../..");
    const extrasSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extras.ts"), "utf8");
    expect(extrasSrc).toContain('name: "plugins_search"');
    expect(extrasSrc).toContain('name: "plugins_inspect"');
    expect(extrasSrc).toContain('name: "plugins_suggest_install"');

    const catSpy = vi.spyOn(opencodeClient, "getPluginsCatalog").mockResolvedValue({
      items: [
        {
          id: "plugin-opencode-mem",
          name: "Opencode Mem",
          description: "Persistent memory plugin for OpenCode",
          source: "awesome-opencode",
          sources: ["awesome-opencode", "GitHub", "npm"],
          url: "https://github.com/acme/opencode-mem",
          packageName: "opencode-mem",
          version: "3.3.0",
          installSpec: "opencode-mem",
          compatibility: "native",
          stars: 1989,
        },
        {
          id: "plugin-reusable-claude",
          name: "Claude Plugins (Official)",
          description: "Inspect and reuse skills/MCPs",
          source: "anthropics/claude-plugins-official",
          sources: ["Reusable Indexes"],
          url: "https://github.com/anthropics/claude-plugins-official",
          compatibility: "reusable-only",
          compatNote: "Claude plugin wrappers do not load directly in OpenCode.",
        },
      ],
      directories: [
        {
          id: "dir-plugins-awesome",
          name: "awesome-opencode",
          url: "https://github.com/awesome-opencode/awesome-opencode",
          notes: "Community native plugin index",
          compatibility: "native",
        },
      ],
      awesomeLive: true,
      githubLive: true,
      npmLive: true,
      reusableLive: true,
      installedSpecs: [],
      totalItems: 2,
      sourceCounts: { awesome: 1, github: 0, npm: 1, reusable: 1 },
    });

    const inspectSpy = vi.spyOn(opencodeClient, "inspectPluginItem").mockResolvedValue({
      url: "https://github.com/acme/opencode-mem",
      packageName: "opencode-mem",
      version: "3.3.0",
      compatibility: "native",
      packageJson: {
        name: "opencode-mem",
        version: "3.3.0",
        description: "Persistent memory",
        license: "MIT",
        peerDependencies: { "@opencode-ai/plugin": "^1.0.0" },
      },
      readmePreview: "# Opencode Mem",
      envHints: ["MEM_API_KEY"],
      installSpec: "opencode-mem",
      warning: "Review before installing.",
    });

    const installSpy = vi.spyOn(opencodeClient, "installPluginItem").mockResolvedValue({
      ok: true,
      package: "opencode-mem",
      alreadyInstalled: false,
      restartRequired: true,
    });

    const view = render(
      <PluginsLibraryView
        plugins={[]}
        onCheckPluginUpdates={vi.fn()}
        onUpdatePlugins={vi.fn()}
        onAddPluginPackage={vi.fn()}
        onRefreshHub={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Opencode Mem")).toBeInTheDocument());
    expect(screen.getByText("Claude Plugins (Official)")).toBeInTheDocument();
    expect(screen.getAllByText("awesome-opencode").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: "Inspect" })).toBeInTheDocument();

    // Open Security Review Modal for native plugin
    fireEvent.click(screen.getByRole("button", { name: "Review & Install" }));
    await waitFor(() => expect(inspectSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Native OpenCode Plugin")).toBeInTheDocument());
    expect(screen.getByText("MIT")).toBeInTheDocument();
    expect(screen.getByText("MEM_API_KEY")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Install Plugin" }));
    await waitFor(() => expect(installSpy).toHaveBeenCalledWith({ installSpec: "opencode-mem" }));
    await waitFor(() => expect(screen.getByText("Restart engine to apply plugin changes.")).toBeInTheDocument());

    view.unmount();
    catSpy.mockRestore();
    inspectSpy.mockRestore();
    installSpy.mockRestore();
  });

  it("keeps MarketplaceView strictly MCP-only and smart-routes SuggestedInstallCard across all 3 libraries (next22.md Phase 6)", async () => {
    const catSpy = vi.spyOn(opencodeClient, "getMarketplaceCatalog").mockResolvedValue({
      items: [
        {
          id: "mcp-pg",
          name: "Postgres MCP",
          description: "PostgreSQL connector",
          kind: "mcp",
          source: "Official MCP Registry",
          url: "https://github.com/acme/postgres-mcp",
          compatibility: "native",
          transport: "local",
          runtime: "node",
          androidReady: true,
          mcpConfig: { type: "local", command: ["npx", "-y", "@acme/pg-mcp"], enabled: true },
        },
        {
          id: "skill-should-not-leak",
          name: "Leaked Skill",
          description: "Should be filtered out of MCP Library",
          kind: "skill",
          source: "awesome",
          url: "https://github.com/acme/leaked-skill",
          compatibility: "native",
        },
      ],
      directories: [
        { id: "d-mcp", name: "Official MCP Registry", kind: "mcp", url: "https://registry.modelcontextprotocol.io", notes: "API", compatibility: "native" },
        { id: "d-sk", name: "Leaked Skill Dir", kind: "skill", url: "https://skills.sh", notes: "Skill", compatibility: "native" },
      ],
      liveRegistryConnected: true,
      githubLiveConnected: true,
      awesomeLiveConnected: true,
      npmLiveConnected: true,
      totalItems: 2,
      sourceCounts: { registry: 1, github: 0, awesome: 0, npm: 0, seed: 0 },
    });

    const mcpView = render(
      <MarketplaceView mcpServers={[]} onRefreshHub={vi.fn()} onToast={vi.fn()} />,
    );
    await waitFor(() => expect(screen.getByText("Postgres MCP")).toBeInTheDocument());
    expect(screen.queryByText("Leaked Skill")).toBeNull();
    expect(screen.queryByText("Leaked Skill Dir")).toBeNull();
    expect(screen.queryByRole("button", { name: "Connectors (MCP)" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Skills" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Plugins" })).toBeNull();
    expect(screen.getByText("MCP Directories (1)")).toBeInTheDocument();
    mcpView.unmount();
    catSpy.mockRestore();

    // WorkspaceHubModal labels the 6th tab "Library" (unified 5-ecosystem hub)
    const hubView = render(
      <WorkspaceHubModal
        open={true}
        initialTab="mcp"
        onClose={vi.fn()}
        mcpServers={[]}
        mcpResources={{ resources: [], templates: [] } as never}
        skills={[]}
        plugins={[]}
        agents={[]}
        activeAgentId=""
        onRefresh={vi.fn()}
        onAddMcp={vi.fn()}
        onToggleMcp={vi.fn()}
        onRemoveMcp={vi.fn()}
        onRunSkill={vi.fn()}
        onCheckPluginUpdates={vi.fn()}
        onUpdatePlugins={vi.fn()}
        onAddPluginPackage={vi.fn()}
        onSelectAgent={vi.fn()}
        onMentionAgent={vi.fn()}
      />,
    );
    expect(screen.getByText("Library")).toBeInTheDocument();
    expect(screen.queryByText("MCP Library")).toBeNull();
    hubView.unmount();

    // SuggestedInstallCard smart-routes skill -> inspectSkillItem and plugin reusable-only hides install button
    const skillInspectSpy = vi.spyOn(opencodeClient, "inspectSkillItem").mockResolvedValue({
      url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-perf",
      format: "single",
      fileType: "SKILL.md",
      summary: "Fast React",
      preview: "# React Perf",
      envHints: [],
      requiredBins: ["node"],
      installMode: "direct",
      warning: "Review SKILL.md",
    });
    const skillCard = render(
      <SuggestedInstallCard
        suggestion={{
          id: "sug-sk-1",
          sessionID: "ses-1",
          kind: "skill",
          name: "react-perf",
          url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-perf",
          reason: "Helps optimize React",
          createdAt: Date.now(),
        }}
        onDismiss={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Review & Install/i }));
    await waitFor(() => expect(skillInspectSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Direct Download (SKILL.md)")).toBeInTheDocument());
    expect(screen.getByText("node")).toBeInTheDocument();
    skillCard.unmount();
    skillInspectSpy.mockRestore();

    const pluginInspectSpy = vi.spyOn(opencodeClient, "inspectPluginItem").mockResolvedValue({
      url: "https://github.com/anthropics/claude-plugins-official",
      compatibility: "reusable-only",
      readmePreview: "# Claude Plugins",
      envHints: [],
      warning: "Reusable only",
    });
    const pluginCard = render(
      <SuggestedInstallCard
        suggestion={{
          id: "sug-pl-1",
          sessionID: "ses-1",
          kind: "plugin",
          name: "claude-plugins-official",
          url: "https://github.com/anthropics/claude-plugins-official",
          reason: "Check reusable skills",
          createdAt: Date.now(),
        }}
        onDismiss={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Review & Install/i }));
    await waitFor(() => expect(pluginInspectSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Reusable Only (Wrapper Incompatible)")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Install & Trust" })).toBeNull();
    pluginCard.unmount();
    pluginInspectSpy.mockRestore();

    // SuggestedInstallCard smart-routes agent & tool (next23.md Phase 8)
    const agentInspectSpy = vi.spyOn(opencodeClient, "inspectAgentItem").mockResolvedValue({
      url: "https://github.com/dzshowrav/FREE-CODE",
      fileType: "preset",
      toolsHint: ["read"],
      estTokens: 155,
      preview: "# Security Reviewer",
      warning: "Review agent instructions",
    });
    const agentCard = render(
      <SuggestedInstallCard
        suggestion={{
          id: "sug-ag-1",
          sessionID: "ses-1",
          kind: "agent",
          name: "Security Reviewer",
          url: "https://github.com/dzshowrav/FREE-CODE",
          reason: "Audit PRs safely",
          createdAt: Date.now(),
        }}
        onDismiss={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Review & Install/i }));
    await waitFor(() => expect(agentInspectSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/Direct \.md Install/)).toBeInTheDocument());
    agentCard.unmount();
    agentInspectSpy.mockRestore();

    const toolCard = render(
      <SuggestedInstallCard
        suggestion={{
          id: "sug-tl-1",
          sessionID: "ses-1",
          kind: "tool",
          name: "ripgrep",
          url: "https://github.com/BurntSushi/ripgrep",
          installCommand: "ripgrep",
          reason: "Fast search",
          createdAt: Date.now(),
        }}
        onDismiss={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Review & Install/i }));
    await waitFor(() => expect(screen.getByText(/Allowlisted Termux pkg: ripgrep/)).toBeInTheDocument());
    toolCard.unmount();
  });

  it("renders unified LibraryHubView with 5 separate sub-libraries and isolates installed-only vs discover-only (next23.md Phase 1)", async () => {
    const skillsCatSpy = vi.spyOn(opencodeClient, "getSkillsCatalog").mockResolvedValue({
      items: [
        {
          id: "sk-discover-1",
          name: "tdd-workflow",
          description: "Test driven workflow",
          source: "Official",
          sources: ["Official"],
          url: "https://github.com/obra/superpowers",
          repoSlug: "obra/superpowers",
          format: "pack",
          androidReady: true,
        },
      ],
      directories: [],
      installedSlugs: [],
      sourceCounts: { official: 1, github: 0, awesome: 0, npm: 0, seed: 0 },
      officialLive: true,
      githubLive: false,
      awesomeLive: false,
      npmLive: false,
      totalItems: 1,
    });
    const pluginsCatSpy = vi.spyOn(opencodeClient, "getPluginsCatalog").mockResolvedValue({
      items: [
        {
          id: "pl-discover-1",
          name: "opencode-auth-helper",
          description: "Auth plugin",
          source: "awesome-opencode",
          sources: ["awesome-opencode"],
          url: "https://github.com/acme/opencode-auth-helper",
          packageName: "opencode-auth-helper",
          compatibility: "native",
        },
      ],
      directories: [],
      installedSpecs: [],
      sourceCounts: { awesome: 1, github: 0, npm: 0, reusable: 0 },
      awesomeLive: true,
      githubLive: false,
      npmLive: false,
      reusableLive: true,
      totalItems: 1,
    });
    const mcpCatSpy = vi.spyOn(opencodeClient, "getMarketplaceCatalog").mockResolvedValue({
      items: [],
      directories: [],
      liveRegistryConnected: true,
      githubLiveConnected: false,
      awesomeLiveConnected: false,
      npmLiveConnected: false,
      totalItems: 0,
      sourceCounts: { registry: 0, github: 0, awesome: 0, npm: 0, seed: 0 },
    });

    // 1. installed-only Skills & Plugins must NOT fetch discover catalogs or show Discover UI
    const onBrowseSkills = vi.fn();
    const skInstalled = render(
      <SkillsLibraryView
        mode="installed-only"
        skills={[]}
        onRunSkill={vi.fn()}
        onCloseHub={vi.fn()}
        onRefreshHub={vi.fn()}
        onBrowseLibrary={onBrowseSkills}
        onToast={vi.fn()}
      />,
    );
    expect(screen.getByText(/Installed Skills \(0\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Discover Skills/)).toBeNull();
    expect(skillsCatSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Browse Skills Library/i }));
    expect(onBrowseSkills).toHaveBeenCalledTimes(1);
    skInstalled.unmount();

    const onBrowsePlugins = vi.fn();
    const plInstalled = render(
      <PluginsLibraryView
        mode="installed-only"
        plugins={[]}
        onCheckPluginUpdates={vi.fn()}
        onUpdatePlugins={vi.fn()}
        onAddPluginPackage={vi.fn()}
        onRefreshHub={vi.fn()}
        onBrowseLibrary={onBrowsePlugins}
        onToast={vi.fn()}
      />,
    );
    expect(screen.getByText(/Installed Plugins \(0\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Discover Plugins/)).toBeNull();
    expect(pluginsCatSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Browse Plugins Library/i }));
    expect(onBrowsePlugins).toHaveBeenCalledTimes(1);
    plInstalled.unmount();

    const indexStatusSpy = vi.spyOn(opencodeClient, "getLibraryIndexStatus").mockResolvedValue({
      ecosystems: {
        mcp: { ecosystem: "mcp", count: 4200, lastFullSyncAt: Date.now() - 120_000, lastIncrementalSyncAt: Date.now() - 120_000, lastSyncAt: Date.now() - 120_000, syncing: false, sourceCounts: {} },
        skills: { ecosystem: "skills", count: 900, lastFullSyncAt: Date.now() - 120_000, lastIncrementalSyncAt: Date.now() - 120_000, lastSyncAt: Date.now() - 120_000, syncing: false, sourceCounts: {} },
        plugins: { ecosystem: "plugins", count: 120, lastFullSyncAt: Date.now() - 120_000, lastIncrementalSyncAt: Date.now() - 120_000, lastSyncAt: Date.now() - 120_000, syncing: false, sourceCounts: {} },
        agents: { ecosystem: "agents", count: 0, lastFullSyncAt: 0, lastIncrementalSyncAt: 0, lastSyncAt: 0, syncing: false, sourceCounts: {} },
        tools: { ecosystem: "tools", count: 0, lastFullSyncAt: 0, lastIncrementalSyncAt: 0, lastSyncAt: 0, syncing: false, sourceCounts: {} },
      },
      totalCount: 5220,
      anySyncing: false,
      lastSyncAt: Date.now() - 120_000,
    });
    const indexSyncSpy = vi.spyOn(opencodeClient, "triggerLibrarySync").mockResolvedValue({
      ecosystems: {
        mcp: { ecosystem: "mcp", count: 4250, lastFullSyncAt: Date.now(), lastIncrementalSyncAt: Date.now(), lastSyncAt: Date.now(), syncing: false, sourceCounts: {} },
        skills: { ecosystem: "skills", count: 900, lastFullSyncAt: Date.now(), lastIncrementalSyncAt: Date.now(), lastSyncAt: Date.now(), syncing: false, sourceCounts: {} },
        plugins: { ecosystem: "plugins", count: 120, lastFullSyncAt: Date.now(), lastIncrementalSyncAt: Date.now(), lastSyncAt: Date.now(), syncing: false, sourceCounts: {} },
        agents: { ecosystem: "agents", count: 0, lastFullSyncAt: 0, lastIncrementalSyncAt: 0, lastSyncAt: 0, syncing: false, sourceCounts: {} },
        tools: { ecosystem: "tools", count: 0, lastFullSyncAt: 0, lastIncrementalSyncAt: 0, lastSyncAt: 0, syncing: false, sourceCounts: {} },
      },
      totalCount: 5270,
      anySyncing: false,
      lastSyncAt: Date.now(),
    });

    // 2. LibraryHubView exposes all 5 separate ecosystem tabs and loads discover-only panels
    const onInstallByAi = vi.fn();
    const libView = render(
      <LibraryHubView
        mcpServers={[]}
        skills={[
          {
            id: "installed-sk-1",
            name: "my-local-skill",
            description: "Local skill",
            path: "/tmp/my-local-skill/SKILL.md",
          },
        ]}
        plugins={[
          {
            id: "my-local-plugin",
            source: { type: "package", target: "my-local-plugin" },
            state: { status: "active" },
          },
        ]}
        onRunSkill={vi.fn()}
        onCheckPluginUpdates={vi.fn()}
        onUpdatePlugins={vi.fn()}
        onAddPluginPackage={vi.fn()}
        onCloseHub={vi.fn()}
        onRefreshHub={vi.fn()}
        onInstallByAi={onInstallByAi}
        onToast={vi.fn()}
      />,
    );
    const tablist = screen.getByRole("tablist", { name: "Library ecosystems" });
    expect(tablist).toBeInTheDocument();
    for (const label of ["MCP", "Skills", "Plugins", "Agents", "Tools"]) {
      expect(screen.getByRole("tab", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Sync library index" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Index: 5,220 items/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Sync library index" }));
    await waitFor(() => expect(indexSyncSpy).toHaveBeenCalledWith("all"));
    await waitFor(() => expect(screen.getByText(/Index: 5,270 items/)).toBeInTheDocument());

    // Live SSE update refreshes Index Status Strip without manual reload
    window.dispatchEvent(
      new CustomEvent("freecode:library-index-updated", {
        detail: {
          status: {
            ecosystems: {
              mcp: { ecosystem: "mcp", count: 4300, lastSyncAt: Date.now(), syncing: false },
              skills: { ecosystem: "skills", count: 900, lastSyncAt: Date.now(), syncing: false },
              plugins: { ecosystem: "plugins", count: 120, lastSyncAt: Date.now(), syncing: false },
              agents: { ecosystem: "agents", count: 0, lastSyncAt: 0, syncing: false },
              tools: { ecosystem: "tools", count: 0, lastSyncAt: 0, syncing: false },
            },
            totalCount: 5320,
            anySyncing: false,
            lastSyncAt: Date.now(),
          },
        },
      }),
    );
    await waitFor(() => expect(screen.getByText(/Index: 5,320 items/)).toBeInTheDocument());

    // Switch to Skills inside Library -> discover-only (no duplicate Installed Skills section)
    fireEvent.click(screen.getByRole("tab", { name: /^Skills/ }));
    await waitFor(() => expect(screen.getByText("tdd-workflow")).toBeInTheDocument());
    expect(screen.queryByText(/Installed Skills/)).toBeNull();
    expect(screen.queryByText("my-local-skill")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "INSTALL BY AI" }));
    expect(onInstallByAi).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "skill", name: "tdd-workflow", repoSlug: "obra/superpowers" }),
    );

    // Switch to Plugins inside Library -> discover-only (no duplicate Installed Plugins section)
    fireEvent.click(screen.getByRole("tab", { name: /^Plugins/ }));
    await waitFor(() =>
      expect(screen.getAllByText("opencode-auth-helper").length).toBeGreaterThanOrEqual(1),
    );
    expect(screen.queryByText(/Installed Plugins/)).toBeNull();
    expect(screen.queryByText("my-local-plugin")).toBeNull();

    // Switch to Agents -> lazy AgentsLibraryView (next23.md Phase 5)
    const agentsCatSpy = vi.spyOn(opencodeClient, "getAgentsCatalog").mockResolvedValue({
      items: [
        {
          id: "agent-preset-security-reviewer",
          name: "Security Reviewer",
          description: "Audits auth, SSRF, injection & traversal.",
          source: "FREE-CODE Official",
          sources: ["Official"],
          url: "https://github.com/dzshowrav/FREE-CODE",
          repoSlug: "dzshowrav/FREE-CODE",
          format: "subagent",
          category: "Security",
          verified: true,
          estTokens: 155,
        },
      ],
      directories: [],
      awesomeLive: true,
      githubLive: true,
      officialLive: true,
      installedSlugs: [],
      totalItems: 1,
      sourceCounts: { official: 1, awesome: 0, github: 0 },
    });
    fireEvent.click(screen.getByRole("tab", { name: /^Agents/ }));
    await waitFor(() => expect(screen.getByTestId("agents-library-view")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("Security Reviewer")).toBeInTheDocument());
    agentsCatSpy.mockRestore();

    // Switch to Tools -> lazy ToolsLibraryView (next23.md Phase 6)
    const toolsCatSpy = vi.spyOn(opencodeClient, "getToolsLibraryCatalog").mockResolvedValue({
      items: [
        {
          id: "tool-cli-ripgrep",
          name: "ripgrep",
          description: "Ultra-fast recursive regex code search tool.",
          kind: "cli",
          source: "Termux Allowlist",
          sources: ["Termux"],
          url: "https://github.com/BurntSushi/ripgrep",
          binary: "rg",
          pkgName: "ripgrep",
          replaces: "grep",
          category: "Search",
          installed: false,
          installable: true,
        },
      ],
      awesomeLive: true,
      totalItems: 1,
      sourceCounts: { cli: 1, builtin: 0, deferred: 0, installed: 0 },
    });
    fireEvent.click(screen.getByRole("tab", { name: /^Tools/ }));
    await waitFor(() => expect(screen.getByTestId("tools-library-view")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("ripgrep")).toBeInTheDocument());
    expect(screen.getByText("grep → rg")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "INSTALL BY AI" }));
    expect(onInstallByAi).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "tool", name: "ripgrep", binary: "rg" }),
    );
    toolsCatSpy.mockRestore();

    // Shared buildInstallByAiPrompt helper covers all 5 ecosystems consistently
    for (const kind of ["mcp", "skill", "plugin", "agent", "tool"] as const) {
      const prompt = buildInstallByAiPrompt({
        kind,
        id: `id-${kind}`,
        name: `Sample ${kind}`,
        url: `https://github.com/acme/${kind}`,
        envHints: ["API_KEY"],
      });
      expect(prompt).toContain(`Sample ${kind}`);
      expect(prompt).toContain("never hardcode secrets");
    }

    libView.unmount();
    skillsCatSpy.mockRestore();
    pluginsCatSpy.mockRestore();
    mcpCatSpy.mockRestore();
    indexStatusSpy.mockRestore();
    indexSyncSpy.mockRestore();
  });

  it("consumes single-use prefillDraft exactly once so tab switches / remounts never re-populate it", () => {
    const root = path.resolve(process.cwd(), "..");
    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    expect(appSrc).toContain("onPrefillConsumed={handlePrefillConsumed}");
    expect(appSrc).toContain("setPrefillDraft((prev) => (prev && prev.nonce === nonce ? null : prev))");
    expect(appSrc).toContain("setPrefillDraft(null);");

    const onPrefillConsumed = vi.fn();
    const baseProps = {
      messages: [],
      loading: false,
      running: false,
      activeModelLabel: "mock/model",
      activeModelIsFree: true,
      activeAgentId: "build",
      agents: [],
      availableVariants: [],
      activeVariant: "",
      onSelectVariant: vi.fn(),
      webSearchEnabled: false,
      onToggleWebSearch: vi.fn(),
      onCycleAgent: vi.fn(),
      onSelectAgent: vi.fn(),
      contextUsed: 0,
      contextLimit: 200000,
      sessionTokens: 0,
      sessionCost: 0,
      activeSubagents: [],
      serverCommands: [],
      skills: [],
      attachments: [],
      onRemoveAttachment: vi.fn(),
      onAttachFile: vi.fn(),
      onSend: vi.fn(),
      onRunSlashCommand: vi.fn(),
      onInterrupt: vi.fn(),
      onOpenDiffPanel: vi.fn(),
      onOpenModelPicker: vi.fn(),
      onOpenContextModal: vi.fn(),
      onOpenHub: vi.fn(),
      onOpenSubagent: vi.fn(),
      onOpenCodeAsArtifact: vi.fn(),
      onForkMessage: vi.fn(),
      onUndoMessage: vi.fn(),
      onEditMessage: vi.fn(),
      onDeleteMessage: vi.fn(),
      onPrefillConsumed,
    };

    const first = render(
      <ChatThread
        {...baseProps}
        prefillDraft={{ nonce: 42, text: "Install and verify demo MCP" }}
      />,
    );
    expect(screen.getByLabelText("Message prompt")).toHaveValue("Install and verify demo MCP");
    expect(onPrefillConsumed).toHaveBeenCalledTimes(1);
    expect(onPrefillConsumed).toHaveBeenCalledWith(42);
    first.unmount();

    // Simulate switching away (e.g. Settings) and back to Chat after App cleared prefillDraft -> null
    const second = render(<ChatThread {...baseProps} prefillDraft={null} />);
    expect(screen.getByLabelText("Message prompt")).toHaveValue("");
    expect(onPrefillConsumed).toHaveBeenCalledTimes(1);
    second.unmount();
  });

  it("keeps all 5 library ecosystems live-synced with zero manual reload or restart", () => {
    const root = path.resolve(process.cwd(), "..");
    const appSrc = fs.readFileSync(path.join(root, "frontend/src/App.tsx"), "utf8");
    const marketSrc = fs.readFileSync(path.join(root, "frontend/src/components/MarketplaceView.tsx"), "utf8");
    const clientSrc = fs.readFileSync(path.join(root, "frontend/src/api/opencodeClient.ts"), "utf8");
    const extSrc = fs.readFileSync(path.join(root, "opencode-runtime/src/freecode-extensions.ts"), "utf8");

    // 1. Backend AI tools trigger upstream reload + uninstall/plugin routes emit live SSE
    expect(extSrc).toContain("activeGatewayOpts = opts");
    expect(extSrc).toContain("if (activeGatewayOpts) await triggerUpstreamReload(activeGatewayOpts)");
    expect(extSrc).toContain('emitCustomSseEvent("freecode.mcp.updated", { action: "removed", name: key })');
    expect(extSrc).toContain("timeout: 5_000");

    // 2. Client disables WebView GET caching so live refreshes never serve stale lists
    expect(clientSrc).toContain('cache: "no-store"');

    // 3. App.tsx refreshes capabilities on freecode.mcp.updated + native OpenCode global events
    expect(appSrc).toContain('window.dispatchEvent(new CustomEvent("freecode:mcp-updated", { detail: ev.data }))');
    for (const ev of ["mcp.status.changed", "mcp.resources.changed", "skill.updated", "plugin.updated", "agent.updated", "config.updated"]) {
      expect(appSrc).toContain(`evType === "${ev}"`);
    }
    expect(appSrc.indexOf('evType === "skill.updated"')).toBeLessThan(appSrc.indexOf("if (sid !== activeSessionRef.current) return;"));

    // 4. MarketplaceView refreshes dynamically on freecode:mcp-updated
    expect(marketSrc).toContain('window.addEventListener("freecode:mcp-updated", handler)');
  });

  it("clamps CustomClipboardBar by exact left pixel without translateX(-50%) override from fc-animate-enter", () => {
    const clipSrc = fs.readFileSync(
      path.resolve(__dirname, "../components/ui/CustomClipboardBar.tsx"),
      "utf8",
    );
    expect(clipSrc).not.toContain('transform: "translateX(-50%)"');
    expect(clipSrc).toContain("centeredX: false");

    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 360 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 700 });
    try {
      const view = render(
        <div>
          <CustomClipboardBar />
          <textarea aria-label="Edge input" defaultValue="hello" />
        </div>,
      );
      const ta = view.getByLabelText("Edge input");
      fireEvent.contextMenu(ta, { clientX: 340, clientY: 420 });
      const bar = view.getByRole("toolbar", { name: "FREE-CODE clipboard actions" });
      expect(bar.style.transform).toBe("");
      const leftPx = parseFloat(bar.style.left);
      expect(leftPx).toBeGreaterThanOrEqual(8);
      // With 360px viewport and 280px initial width estimate, left must clamp to <= 72px
      expect(leftPx).toBeLessThanOrEqual(72);
      expect(parseFloat(bar.style.maxWidth)).toBe(344);
      view.unmount();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origWidth });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origHeight });
    }
  });

  it("shows Settings button on mobile top-right header right after System instructions", () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    const instructionsIdx = appSrc.indexOf('aria-label="System instructions"');
    const settingsIdx = appSrc.indexOf('aria-label="Settings"', instructionsIdx);
    expect(instructionsIdx).toBeGreaterThan(-1);
    expect(settingsIdx).toBeGreaterThan(instructionsIdx);
    const settingsSnippet = appSrc.slice(settingsIdx, settingsIdx + 420);
    expect(settingsSnippet).toContain("inline-flex relative fc-tap-target");
    expect(settingsSnippet).not.toContain("hidden md:inline-flex");
  });

  it("wires next21.md Phase 2 edition-aware updater & in-app Switch Edition selector", () => {
    const updaterKt = fs.readFileSync(
      path.resolve(__dirname, "../../../app/src/main/java/dev/freecode/app/core/AppUpdateManager.kt"),
      "utf8",
    );
    const bridgeKt = fs.readFileSync(
      path.resolve(__dirname, "../../../app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt"),
      "utf8",
    );
    expect(updaterKt).toContain("fun expectedAssetName(edition: String, tag: String): String");
    expect(updaterKt).toContain("fun switchEdition(targetEditionRaw: String): Boolean");
    expect(updaterKt).toContain("fun getEditionInfoJson(): JSONObject");
    expect(bridgeKt).toContain("fun getEditionInfo(): String");
    expect(bridgeKt).toContain("fun switchAppEdition(targetEdition: String): Boolean");

    const switchSpy = vi.spyOn(nativeBridge, "switchAppEdition").mockReturnValue(true);
    const openModal = vi.fn();
    const view = render(
      <SettingsScreen
        theme="dark"
        onChangeTheme={vi.fn()}
        motionPref="system"
        onChangeMotionPref={vi.fn()}
        serviceStatus={{ status: "idle", label: "Ready", detail: "", port: 4096, wakeLockHeld: false }}
        storageStatus={{
          granted: true,
          sharedPath: "/storage/emulated/0",
          homeStoragePath: "~/storage",
          workspaceDir: "~/workspace",
        }}
        syncing={false}
        onRestartServer={vi.fn()}
        onRebootstrap={vi.fn()}
        onRequestStorageAccess={vi.fn()}
        onToggleWakeLock={vi.fn()}
        providers={[]}
        models={[]}
        integrations={[]}
        activeModelRef=""
        onSelectModel={vi.fn()}
        savedProviders={[]}
        onSaveProviderKey={async () => {}}
        onDeleteProviderKey={vi.fn()}
        logs={[]}
        onRefreshData={vi.fn()}
        onToast={vi.fn()}
        onOpenUpdateModal={openModal}
        appUpdateState={{
          status: "up_to_date",
          currentVersion: "1.0.65",
          currentEdition: "lite",
          latestVersion: "1.0.65",
          releaseName: "v1.0.65",
          releaseUrl: "https://github.com/dzshowrav/FREE-CODE/releases/tag/v1.0.65",
          publishedAt: "",
          changelog: "",
          isPreRelease: false,
          assetName: "FREE-CODE-LITE-v1.0.65.apk",
          assetSize: 95_000_000,
          assetSha256: "",
          downloadUrl: "",
          downloadedBytes: 0,
          speedBytesPerSec: 0,
          etaSeconds: -1,
          lastCheckedAt: 0,
          autoCheck: true,
          skippedVersion: "",
          cachedApkVersion: "",
          cachedApkSize: 0,
          canInstallUnknownApps: true,
          error: null,
          errorCode: null,
          availableEditions: [
            {
              edition: "lite",
              label: "Lite",
              summary: "Core AI IDE",
              available: true,
              assetName: "FREE-CODE-LITE-v1.0.65.apk",
              assetSize: 95_000_000,
              assetSha256: "",
              downloadUrl: "https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.65/FREE-CODE-LITE-v1.0.65.apk",
              releaseUrl: "",
            },
            {
              edition: "hybrid",
              label: "Hybrid",
              summary: "Core + Apache/PHP/Adminer",
              available: true,
              assetName: "FREE-CODE-HYBRID-v1.0.65.apk",
              assetSize: 128_000_000,
              assetSha256: "",
              downloadUrl: "https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.65/FREE-CODE-HYBRID-v1.0.65.apk",
              releaseUrl: "",
            },
            {
              edition: "full",
              label: "Full",
              summary: "Offline LAMP + MariaDB",
              available: true,
              assetName: "FREE-CODE-v1.0.65.apk",
              assetSize: 170_000_000,
              assetSha256: "",
              downloadUrl: "https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.65/FREE-CODE-v1.0.65.apk",
              releaseUrl: "",
            },
          ],
        }}
      />,
    );
    expect(view.getByLabelText("Current app edition")).toHaveTextContent("Lite");
    expect(view.getByText("Switch Edition")).toBeInTheDocument();
    expect(view.getByText(/Your chats, workspaces, API keys & installed packages stay intact/i)).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: /Hybrid/i }));
    expect(switchSpy).toHaveBeenCalledWith("hybrid");
    expect(openModal).toHaveBeenCalledTimes(1);
    switchSpy.mockRestore();
    view.unmount();

    const modalView = render(
      <AppUpdateModal
        open={true}
        state={{
          status: "downloading",
          currentVersion: "1.0.65",
          currentEdition: "lite",
          targetEdition: "hybrid",
          latestVersion: "1.0.65",
          releaseName: "v1.0.65",
          releaseUrl: "",
          publishedAt: "",
          changelog: "",
          isPreRelease: false,
          assetName: "FREE-CODE-HYBRID-v1.0.65.apk",
          assetSize: 128_000_000,
          assetSha256: "",
          downloadUrl: "",
          downloadedBytes: 32_000_000,
          speedBytesPerSec: 1_000_000,
          etaSeconds: 96,
          lastCheckedAt: 0,
          autoCheck: true,
          skippedVersion: "",
          cachedApkVersion: "",
          cachedApkSize: 0,
          canInstallUnknownApps: true,
          error: null,
          errorCode: null,
        }}
        onClose={vi.fn()}
        onCheckNow={vi.fn()}
        onDownload={vi.fn()}
        onCancelDownload={vi.fn()}
        onInstall={vi.fn()}
        onOpenInstallPermission={vi.fn()}
        onSkipVersion={vi.fn()}
      />,
    );
    expect(modalView.getByText(/Downloading Hybrid edition/i)).toBeInTheDocument();
    modalView.unmount();
  });

  it("renders lazy DevServerPanel with live dots, mode toggle, LAN warning, hosts, DBs, logs & SSE sync (next21.md Phase 7)", async () => {
    const statusPayload = {
      config: {
        version: 1 as const,
        mode: "lamp" as const,
        bindMode: "lan" as const,
        phpProfile: "laravel-dev" as const,
        defaultPort: 8080,
        defaultSslPort: 8443,
        defaultRoot: "/data/data/dev.freecode.app/files/home/workspace/htdocs",
        sslAutoRenew: true,
        mariadbRootPasswordSet: false,
        hasBlowfishSecret: true,
        hosts: [
          { name: "default", port: 8080, sslPort: 8443, root: "/workspace/htdocs", ssl: false, framework: "auto" as const },
        ],
        updatedAt: Date.now(),
      },
      prefix: "/data/data/dev.freecode.app/files/usr",
      bindHost: "0.0.0.0",
      services: {
        apache: { id: "apache" as const, installed: true, running: true, pid: 101, port: 8080, sslPort: 8443, version: "2.4.63" },
        "php-fpm": { id: "php-fpm" as const, installed: true, running: true, pid: 102, port: null, sslPort: null, version: "8.4.4" },
        mariadb: { id: "mariadb" as const, installed: true, running: false, pid: null, port: null, sslPort: null, version: "11.4.4" },
        lite: { id: "lite" as const, installed: true, running: false, pid: null, port: 8080, sslPort: null, version: "8.4.4" },
      },
      composerVersion: "2.8.5",
      ssl: { exists: false, expiresSoon: true, certPath: "", keyPath: "" },
      dbUi: {
        adminerInstalled: true,
        phpmyadminInstalled: false,
        adminerUrl: "http://localhost:8080/adminer/",
        phpmyadminUrl: "http://localhost:8080/phpmyadmin/",
      },
      pack: { edition: "hybrid", bundled: ["apache2", "php-fpm"], dbUi: ["adminer"], missingPackages: ["mariadb"] },
      effectiveHosts: [
        {
          name: "default",
          port: 8080,
          sslPort: 8443,
          root: "/workspace/htdocs",
          ssl: false,
          framework: "auto" as const,
          resolvedFramework: "laravel" as const,
          docRoot: "/workspace/htdocs/public",
          url: "http://localhost:8080/",
          sslUrl: "https://localhost:8443/",
        },
      ],
    };

    const statusSpy = vi.spyOn(opencodeClient, "getDevServerStatus").mockResolvedValue(statusPayload);
    const logsSpy = vi.spyOn(opencodeClient, "getDevServerLogs").mockResolvedValue({
      path: "error.log",
      lines: ["[warn] sample apache warning"],
      exists: true,
    });
    const sendToAi = vi.fn();
    const onRunning = vi.fn();

    const view = render(
      <DevServerPanel
        open={true}
        onClose={vi.fn()}
        onOpenSwitchEdition={vi.fn()}
        onSendDebugToAi={sendToAi}
        onStatusSummaryChange={onRunning}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => expect(statusSpy).toHaveBeenCalledTimes(1));
    expect(view.getAllByText("Apache").length).toBeGreaterThanOrEqual(2);
    expect(view.getAllByText("PHP-FPM").length).toBeGreaterThanOrEqual(2);
    expect(view.getAllByText("MariaDB").length).toBeGreaterThanOrEqual(2);
    expect(view.getByText("LAN Share")).toBeInTheDocument();
    expect(view.getByText("Laravel")).toBeInTheDocument();
    expect(view.getByText("Open Adminer")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Install Stack \(1\)/i })).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Clear/i })).toBeInTheDocument();
    expect(view.getByRole("radio", { name: "Host" })).toBeInTheDocument();
    expect(onRunning).toHaveBeenCalledWith(true);
    await waitFor(() => expect(view.getByText(/sample apache warning/)).toBeInTheDocument());

    // Live Running URL strip with Open & Copy
    expect(view.getAllByText(/Running/i).length).toBeGreaterThanOrEqual(2);
    expect(view.getByRole("button", { name: /^Open$/i })).toBeInTheDocument();
    expect(view.getAllByRole("button", { name: /^Copy$/i }).length).toBeGreaterThanOrEqual(2);

    // Persistent red error card renders when start fails (never toast-only)
    const ctrlSpy = vi.spyOn(opencodeClient, "controlDevServerService").mockResolvedValueOnce({
      ok: false,
      message: "Port 8080 is already in use",
      errorDetail: "Port 8080 is already in use by another process.\nAddress already in use",
      status: { ...statusPayload, lastActionError: "Port 8080 is already in use by another process." },
    });
    fireEvent.click(view.getByRole("button", { name: /^Start$/i }));
    await waitFor(() => expect(view.getByText(/Server failed to start/i)).toBeInTheDocument());
    expect(view.getByRole("button", { name: /Ask AI to Fix/i })).toBeInTheDocument();
    ctrlSpy.mockRestore();

    // Live SSE event triggers immediate zero-reload refresh
    window.dispatchEvent(new CustomEvent("freecode:devserver-updated", { detail: { action: "start" } }));
    await waitFor(() => expect(statusSpy).toHaveBeenCalledTimes(2));

    // Live streaming install.progress event updates progress box without spamming /status
    window.dispatchEvent(
      new CustomEvent("freecode:devserver-updated", {
        detail: {
          action: "install.progress",
          lastInstall: {
            running: true,
            percent: 45,
            step: "Installing mariadb",
            total: 1,
            lines: ["Unpacking mariadb (2:13.1.2-2) ..."],
            error: null,
            ok: null,
            updatedAt: Date.now(),
          },
        },
      }),
    );
    await waitFor(() => expect(view.getByText(/Unpacking mariadb/i)).toBeInTheDocument());
    expect(view.getByRole("button", { name: /Installing\.\.\. 45%/i })).toBeInTheDocument();
    expect(statusSpy).toHaveBeenCalledTimes(2);

    fireEvent.click(view.getByRole("button", { name: /Send to AI to Debug/i }));
    expect(sendToAi).toHaveBeenCalledTimes(1);
    assertZeroNativeStockChrome(view.baseElement);

    view.unmount();
    statusSpy.mockRestore();
    logsSpy.mockRestore();

    // Cold-boot lazy guard in App.tsx
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");
    expect(appSrc).toContain('import("./components/devserver/DevServerPanel")');
    expect(appSrc).toContain('evType === "freecode.devserver.updated"');
    expect(appSrc).toContain('window.dispatchEvent(new CustomEvent("freecode:devserver-updated"');
  });

  it("renders GitHub-style inline DevServerSidebarPanel with 4 tabs, 4 web servers, 5x PHP, 8 DBs & Expand Full View (next24.md Phase 8)", async () => {
    const { DevServerSidebarPanel } = await import("../components/devserver/DevServerSidebarPanel");
    const statusSpy = vi.spyOn(opencodeClient, "getDevServerStatus").mockResolvedValue({
      config: {
        version: 1,
        mode: "lamp",
        bindMode: "localhost",
        phpProfile: "laravel-dev",
        defaultPort: 8080,
        defaultSslPort: 8443,
        defaultRoot: "/workspace/htdocs",
        sslAutoRenew: true,
        mariadbRootPasswordSet: false,
        hasBlowfishSecret: true,
        hosts: [],
        updatedAt: Date.now(),
      },
      prefix: "/usr",
      bindHost: "127.0.0.1",
      services: {
        apache: { id: "apache", installed: true, running: true, ready: true, pid: 101, port: 8080, sslPort: 8443, version: "2.4.72" },
        "php-fpm": { id: "php-fpm", installed: true, running: true, ready: true, pid: 102, port: null, sslPort: null, version: "8.5.14" },
        mariadb: { id: "mariadb", installed: true, running: true, ready: true, pid: 103, port: null, sslPort: null, version: "13.1.2" },
        lite: { id: "lite", installed: true, running: false, ready: false, pid: null, port: 8080, sslPort: null, version: "8.5.14" },
      },
      composerVersion: "2.11.4",
      ssl: { exists: false, expiresSoon: true, certPath: "", keyPath: "" },
      dbUi: { adminerInstalled: true, phpmyadminInstalled: true, adminerUrl: "", phpmyadminUrl: "" },
      pack: { edition: "full", bundled: [], dbUi: [], missingPackages: [] },
      effectiveHosts: [],
    });
    const v2Spy = vi.spyOn(opencodeClient, "getStackV2Overview").mockResolvedValue({
      data: {
        config: {
          version: 2,
          activeWebServer: "nginx",
          bindMode: "localhost",
          defaultPhpVersion: "8.2",
          phpProfile: "laravel-dev",
          defaultPort: 8080,
          defaultSslPort: 8443,
          sites: [
            { name: "shop", kind: "php", port: 8080, sslPort: 8443, ssl: false, root: "/w/shop", framework: "laravel", phpVersion: "8.2", upstreamUrl: "", command: "" },
            { name: "api", kind: "proxy", port: 8081, sslPort: 8444, ssl: false, root: "/w/api", framework: "fastapi", phpVersion: "8.5", upstreamUrl: "http://127.0.0.1:8000", command: "" },
          ],
        },
        phpVersions: ["8.5", "8.4", "8.3", "8.2", "8.1"].map((m) => ({
          minor: m,
          installed: m === "8.5" || m === "8.2",
          native: m === "8.5",
          fullVersion: `${m}.0`,
          running: false,
          pid: null,
          isDefault: m === "8.2",
        })),
        databases: ["mariadb", "postgresql", "sqlite", "redis", "valkey", "memcached", "mongodb", "surreal"].map((id) => ({
          id,
          label: id,
          repo: "termux-main",
          installed: id !== "mongodb" && id !== "surreal",
          running: id === "mariadb",
          port: id === "redis" ? 6379 : null,
          version: "1.0",
          webUiIds: [],
          lastError: null,
        })),
        dbUis: [
          { id: "phpmyadmin", label: "phpMyAdmin", engines: ["mariadb"], mode: "static-php", installed: true, running: true, url: "http://127.0.0.1:8080/db/phpmyadmin/" },
          { id: "pgweb", label: "pgweb", engines: ["postgresql"], mode: "daemon", installed: true, running: false, url: "http://127.0.0.1:8080/db/pgweb/" },
        ],
        playwright: { state: "stopped", probe: { chromiumInstalled: false, playwrightInstalled: true, ready: false }, openTabs: 0, maxTabs: 3, lastError: null },
        siteProcesses: [],
      },
    });
    const onExpand = vi.fn();
    const view = render(<DevServerSidebarPanel onExpandFull={onExpand} onAskAi={vi.fn()} onToast={vi.fn()} />);

    await waitFor(() => expect(view.getByText("Nginx")).toBeInTheDocument());
    expect(view.getByText("Apache")).toBeInTheDocument();
    expect(view.getByText("Lighttpd")).toBeInTheDocument();
    expect(view.getByText("Caddy")).toBeInTheDocument();
    expect(view.getByText("8.2")).toBeInTheDocument();
    expect(view.getByText("8.1")).toBeInTheDocument();
    // Playwright MCP belongs inside Library -> MCP, NOT Dev Server sidebar
    expect(view.queryByText(/Playwright MCP/i)).not.toBeInTheDocument();
    expect(view.getByRole("button", { name: /Expand full Dev Server view/i })).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: /Expand full Dev Server view/i }));
    expect(onExpand).toHaveBeenCalledTimes(1);

    // Sites tab
    fireEvent.click(view.getByRole("tab", { name: /Sites \(2\)/i }));
    await waitFor(() => expect(view.getByText("proxy -> http://127.0.0.1:8000")).toBeInTheDocument());

    // DB tab (DB list row + Quick Explorer chip)
    fireEvent.click(view.getByRole("tab", { name: /^DB$/i }));
    await waitFor(() => expect(view.getAllByText("postgresql").length).toBeGreaterThanOrEqual(2));
    expect(view.getAllByText("surreal").length).toBeGreaterThanOrEqual(2);
    expect(view.getByRole("button", { name: /pgweb/i })).toBeInTheDocument();
    expect(view.getByLabelText("DB Explorer query")).toBeInTheDocument();

    assertZeroNativeStockChrome(view.baseElement);
    view.unmount();
    statusSpy.mockRestore();
    v2Spy.mockRestore();

    // Confirm SessionDrawer keeps DevServerSidebarPanel lazy
    const drawerSrc = fs.readFileSync(path.resolve(__dirname, "../components/SessionDrawer.tsx"), "utf8");
    expect(drawerSrc).toContain('import("./devserver/DevServerSidebarPanel")');
    expect(drawerSrc).toContain('activeView === "devserver"');
  });
});
