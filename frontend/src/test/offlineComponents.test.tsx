import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OfflineComponentsSection } from "../components/devserver/OfflineComponentsSection";
import { opencodeClient } from "../api/opencodeClient";
import type { OfflineComponentsSnapshot } from "../bridge/nativeBridge";

describe("OfflineComponentsSection (next25.md Phase 4)", () => {
  it("renders Disk pill, Extract · X MB, Recommended LAMP shortcut, Download fallback, and safe Remove modal", async () => {
    const snap: OfflineComponentsSnapshot = {
      ok: true,
      edition: "full",
      schemaVersion: 3,
      format: "tar.zst",
      totalInstalledBytes: 4 * 1024 * 1024,
      components: [
        {
          id: "shared-libs",
          label: "Shared Runtime Libraries",
          category: "core",
          archive: "components/shared-libs.tar.zst",
          compressedBytes: 1024 * 1024,
          uncompressedBytes: 3 * 1024 * 1024,
          dependsOn: [],
          requiredBinaries: [],
          hidden: true,
          installed: true,
          managed: true,
          bundledInApk: true,
          installedFiles: 12,
          installedBytes: 3 * 1024 * 1024,
          installedAt: 1,
          blockedBy: ["nginx"],
        },
        {
          id: "nginx",
          label: "Nginx",
          category: "webserver",
          archive: "components/nginx.tar.zst",
          compressedBytes: 512 * 1024,
          uncompressedBytes: 1024 * 1024,
          dependsOn: ["shared-libs"],
          requiredBinaries: ["bin/nginx"],
          hidden: false,
          installed: true,
          managed: true,
          bundledInApk: true,
          installedFiles: 8,
          installedBytes: 1024 * 1024,
          installedAt: 1,
          blockedBy: [],
        },
        {
          id: "php-core",
          label: "PHP 8.5 + FPM + Composer",
          category: "php",
          archive: "components/php-core.tar.zst",
          compressedBytes: 6 * 1024 * 1024,
          uncompressedBytes: 18 * 1024 * 1024,
          dependsOn: ["shared-libs"],
          requiredBinaries: ["bin/php", "bin/php-fpm"],
          hidden: false,
          installed: false,
          managed: false,
          bundledInApk: true,
          installedFiles: 0,
          installedBytes: 0,
          installedAt: 0,
          blockedBy: [],
        },
        {
          id: "mariadb",
          label: "MariaDB",
          category: "database",
          archive: "",
          compressedBytes: 0,
          uncompressedBytes: 0,
          dependsOn: [],
          requiredBinaries: ["bin/mariadbd"],
          hidden: false,
          installed: false,
          managed: false,
          bundledInApk: false,
          installedFiles: 0,
          installedBytes: 0,
          installedAt: 0,
          blockedBy: [],
        },
      ],
    };

    const extractSpy = vi
      .spyOn(opencodeClient, "extractOfflineComponent")
      .mockResolvedValue({ ok: true, id: "php-core", extracted: ["php-core"], extractedBytes: 18 * 1024 * 1024 });
    const removeSpy = vi
      .spyOn(opencodeClient, "removeOfflineComponent")
      .mockResolvedValue({ ok: true, id: "nginx", removed: true, freedBytes: 1024 * 1024 });
    const onRefresh = vi.fn();
    const onDownload = vi.fn();
    const onToast = vi.fn();

    render(
      <OfflineComponentsSection
        snapshot={snap}
        onRefresh={onRefresh}
        onDownloadFallback={onDownload}
        onToast={onToast}
      />,
    );

    // Hidden shared-libs must not appear in visible list
    expect(screen.queryByText("Shared Runtime Libraries")).toBeNull();
    // Disk usage pill reflects totalInstalledBytes
    expect(screen.getByText("Disk: 4.0 MB")).toBeTruthy();
    // Recommended LAMP button appears for bundled non-installed php-core
    expect(screen.getByText("Extract Recommended (PHP + MariaDB)")).toBeTruthy();
    // Bundled non-installed row shows Extract · 18 MB
    fireEvent.click(screen.getByText(/Extract · 18 MB/));
    await waitFor(() => expect(extractSpy).toHaveBeenCalledWith("php-core"));
    expect(onRefresh).toHaveBeenCalled();

    // Non-bundled Lite row shows Download
    fireEvent.click(screen.getByText("Download"));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith("mariadb"));
    await waitFor(() => expect(screen.getByText("Remove").hasAttribute("disabled")).toBe(false));

    // Installed row shows Remove -> opens ConfirmActionModal protecting DB data & projects
    fireEvent.click(screen.getByText("Remove"));
    expect(await screen.findByText("Remove Nginx?")).toBeTruthy();
    expect(screen.getByText(/DB data & projects stay safe/i)).toBeTruthy();
    fireEvent.click(screen.getByText("Remove Component"));
    await waitFor(() => expect(removeSpy).toHaveBeenCalledWith("nginx"));
    expect(onToast).toHaveBeenCalled();

    extractSpy.mockRestore();
    removeSpy.mockRestore();
  });
});
