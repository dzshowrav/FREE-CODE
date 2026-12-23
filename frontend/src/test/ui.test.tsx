import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PermissionDialog } from "../components/PermissionDialog";
import { ToolCallCard } from "../components/ToolCallCard";
import { SelectCombobox } from "../components/ui/SelectCombobox";
import { CustomSwitch } from "../components/ui/CustomSwitch";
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
});
