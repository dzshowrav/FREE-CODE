import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PermissionDialog } from "../components/PermissionDialog";
import { ToolCallCard } from "../components/ToolCallCard";
import { SelectCombobox } from "../components/ui/SelectCombobox";
import { CustomSwitch } from "../components/ui/CustomSwitch";
import { SettingsScreen } from "../components/SettingsScreen";
import { ModelPickerSheet } from "../components/ModelPickerSheet";
import { AttachmentSheet } from "../components/AttachmentSheet";
import { FormPromptDialog } from "../components/FormPromptDialog";
import { App } from "../App";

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
    fireEvent.click(screen.getByRole("button", { name: /OpenCode \(1\)/ }));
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
});
