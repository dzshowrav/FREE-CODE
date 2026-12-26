import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PermissionDialog } from "../components/PermissionDialog";
import { ToolCallCard } from "../components/ToolCallCard";
import { SelectCombobox } from "../components/ui/SelectCombobox";
import { CustomSwitch } from "../components/ui/CustomSwitch";
import { ConfirmActionModal } from "../components/ui/ConfirmActionModal";
import { SessionDrawer } from "../components/SessionDrawer";
import { SettingsScreen } from "../components/SettingsScreen";
import { ModelPickerSheet } from "../components/ModelPickerSheet";
import { AttachmentSheet } from "../components/AttachmentSheet";
import { FormPromptDialog } from "../components/FormPromptDialog";
import { MarkdownRenderer } from "../components/MarkdownRenderer";
import { WorkspaceHubModal } from "../components/WorkspaceHubModal";
import { CustomClipboardBar } from "../components/ui/CustomClipboardBar";
import { RetryStatusBanner } from "../components/RetryStatusBanner";
import { LaunchSplash } from "../components/LaunchSplash";
import { MarketplaceView } from "../components/MarketplaceView";
import { QueueTray, loadPersistedTrayToasts, STORAGE_TRAY_TOASTS } from "../components/composer/QueueTray";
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
import { formatModelPrice, isFreeModel } from "../utils/modelPricing";
import { opencodeClient } from "../api/opencodeClient";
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
    fireEvent.click(screen.getByRole("button", { name: "Re-run Bootstrap" }));
    expect(onRebootstrap).toHaveBeenCalledTimes(1);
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
    expect(screen.getByText("42.1k/128.0k")).toBeInTheDocument();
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

    const appText = fs.readFileSync(appPath, "utf8");
    const appEventMatches = [...appText.matchAll(/evType\s*===\s*"([^"]+)"|ev\.type\s*===\s*"([^"]+)"/g)].map(
      (m) => m[1] || m[2],
    );
    const staleInApp = appEventMatches.filter((e) => !backendEvents.has(e));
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
    expect(screen.getByText("42 tok/s")).toBeInTheDocument();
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

  it("supports Phase 3 shop-shutter sidebar toggle & ToolCallCard sticky-track scrolling", () => {
    const onOpenSettings = vi.fn();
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
          onSelectSession={vi.fn()}
          onNewSession={vi.fn()}
          onDeleteSession={vi.fn()}
          onOpenSettings={onOpenSettings}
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
    const trigger = screen.getByRole("button", { name: /FREE-CODE Workspace/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelector(".fc-card-track")).not.toBeNull();
    expect(container.querySelector(".fc-card-view")).not.toBeNull();
    expect(container.querySelector(".fc-card-body")).not.toBeNull();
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
    expect(screen.getByText(/Retrying request · Attempt 4/i)).toBeInTheDocument();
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
    expect(clipSrc).toContain("useLayoutEffect");
    expect(clipSrc).toContain("window.innerWidth - half - 8");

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

  it("renders Phase 4 MermaidBlock header, diagram type badge & Source/Diagram toggle", () => {
    const { container } = render(
      <MarkdownRenderer text={"```mermaid\nflowchart TD\n  A[Start] --> B[Done]\n```"} />,
    );
    expect(screen.getByText("Mermaid")).toBeInTheDocument();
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

    // 1. Composer outer strip is transparent
    const chatSrc = fs.readFileSync(path.join(root, "frontend/src/components/ChatThread.tsx"), "utf8");
    expect(chatSrc).toContain("fc-composer-shell bg-transparent");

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
    expect(hubView.getAllByPlaceholderText(/Search live MCP registry/i).length).toBeGreaterThanOrEqual(2);
    expect(hubView.queryByText(/onToast is not defined/i)).toBeNull();
    expect(termSrc).not.toMatch(/setTimeout\(\(\) => \{\s*if \(!touchStateRef\.current\.moved\) \{\s*setMoreOpen\(true\);/);
    const clipSrc = fs.readFileSync(path.join(root, "frontend/src/components/ui/CustomClipboardBar.tsx"), "utf8");
    expect(clipSrc).toContain("handleDeleteSelected");
    expect(clipSrc).toContain("calc(100vw - 16px)");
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
});
