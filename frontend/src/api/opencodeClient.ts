import type {
  AgentInfo,
  ArtifactContent,
  ArtifactInfo,
  CommandInfo,
  ContextUsageInfo,
  FileDiffInfo,
  FsEntry,
  IntegrationInfo,
  McpResourceCatalog,
  McpServerConfigInput,
  McpServerInfo,
  ModelInfo,
  OpencodeEvent,
  PendingFormInfo,
  PermissionReplyDecision,
  PermissionRequest,
  PluginInfo,
  ProviderInfo,
  ServerInfoResponse,
  SessionInfo,
  SessionMessage,
  SkillInfo,
  UsageLimitsInfo,
} from "../types/opencode";

export class OpencodeApiClient {
  private baseUrl = "http://127.0.0.1:4096";
  private authHeader = "";
  private workspaceDir = "";

  configure(baseUrl: string, authHeader: string, workspaceDir: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.authHeader = authHeader;
    this.workspaceDir = workspaceDir;
  }

  getWorkspaceDir(): string {
    return this.workspaceDir;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getAuthHeader(): string {
    return this.authHeader;
  }

  private async request<T>(path: string, init: RequestInit = {}, includeLocation = false): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.authHeader) {
      headers.set("Authorization", this.authHeader);
    }
    headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (includeLocation && this.workspaceDir) {
      headers.set("x-opencode-directory", encodeURIComponent(this.workspaceDir));
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
    }
    if (res.status === 204) return undefined as T;
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      return (await res.json()) as T;
    }
    return (await res.text()) as unknown as T;
  }

  async getInfo(): Promise<ServerInfoResponse> {
    return this.request<ServerInfoResponse>("/api/info");
  }

  async listSessions(search?: string): Promise<SessionInfo[]> {
    const qs = new URLSearchParams({ limit: "80", archived: "false" });
    if (search && search.trim()) qs.set("search", search.trim());
    const res = await this.request<{ data: SessionInfo[] }>(`/api/session?${qs.toString()}`);
    return res.data ?? [];
  }

  async getSession(sessionId: string): Promise<SessionInfo> {
    const res = await this.request<{ data: SessionInfo }>(`/api/session/${encodeURIComponent(sessionId)}`);
    return res.data;
  }

  async createSession(input?: {
    title?: string;
    model?: { id: string; providerID: string; variant?: string };
    agent?: string;
  }): Promise<SessionInfo> {
    const payload = {
      title: input?.title,
      model: input?.model,
      agent: input?.agent,
      location: this.workspaceDir ? { directory: this.workspaceDir } : undefined,
      permissions: [
        { action: "shell", resource: "rm *", effect: "ask" },
        { action: "shell", resource: "*rm *", effect: "ask" },
        { action: "shell", resource: "dd *", effect: "ask" },
        { action: "shell", resource: "mkfs*", effect: "ask" },
        { action: "shell", resource: "chmod -R*", effect: "ask" },
      ],
    };
    const res = await this.request<{ data: SessionInfo }>("/api/session", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async updateSession(sessionId: string, patch: { title?: string; archived?: boolean }): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    });
  }

  async forkSession(sessionId: string, beforeMessageId?: string): Promise<SessionInfo> {
    const res = await this.request<{ data: SessionInfo }>(
      `/api/session/${encodeURIComponent(sessionId)}/fork`,
      {
        method: "POST",
        body: JSON.stringify(beforeMessageId ? { before: beforeMessageId } : {}),
      },
    );
    return res.data;
  }

  async switchSessionModel(
    sessionId: string,
    model: { id: string; providerID: string; variant?: string },
  ): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/model`, {
      method: "POST",
      body: JSON.stringify({ model }),
    });
  }

  async switchSessionAgent(sessionId: string, agent: string): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/agent`, {
      method: "POST",
      body: JSON.stringify({ agent }),
    });
  }

  async listMessages(sessionId: string): Promise<SessionMessage[]> {
    const res = await this.request<{ data: SessionMessage[] }>(
      `/api/session/${encodeURIComponent(sessionId)}/message?order=asc&limit=200`,
    );
    return res.data ?? [];
  }

  async sendPrompt(
    sessionId: string,
    text: string,
    files?: Array<{
      uri: string;
      name?: string;
      description?: string;
      source?: { type: "uri"; uri: string } | { type: "inline" };
    }>,
    options?: {
      agents?: Array<{ name: string; mention?: { start: number; end: number; text: string } }>;
      skills?: Array<{ id: string; mention?: { start: number; end: number; text: string } }>;
    },
  ): Promise<void> {
    await this.request(`/api/session/${encodeURIComponent(sessionId)}/prompt`, {
      method: "POST",
      body: JSON.stringify({
        text,
        ...(files && files.length > 0 ? { files } : {}),
        ...(options?.agents && options.agents.length > 0 ? { agents: options.agents } : {}),
        ...(options?.skills && options.skills.length > 0 ? { skills: options.skills } : {}),
      }),
    });
  }

  async runSessionCommand(
    sessionId: string,
    name: string,
    text = "",
    files?: Array<{
      uri: string;
      name?: string;
      description?: string;
      source?: { type: "uri"; uri: string } | { type: "inline" };
    }>,
  ): Promise<void> {
    await this.request<void>(
      `/api/session/${encodeURIComponent(sessionId)}/command`,
      {
        method: "POST",
        body: JSON.stringify({
          name,
          text,
          ...(files && files.length > 0 ? { files } : {}),
        }),
      },
      true,
    );
  }

  async activateSessionSkill(sessionId: string, skillId: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/skill`,
      {
        method: "POST",
        body: JSON.stringify({ id: skillId, resume: true }),
      },
      true,
    );
  }

  async runSessionShell(sessionId: string, command: string): Promise<void> {
    await this.request<void>(
      `/api/session/${encodeURIComponent(sessionId)}/shell`,
      {
        method: "POST",
        body: JSON.stringify({ command }),
      },
      true,
    );
  }

  async compactSession(sessionId: string): Promise<void> {
    await this.request(
      `/api/session/${encodeURIComponent(sessionId)}/compact`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
      true,
    );
  }

  async stageSessionRevert(sessionId: string, messageId: string, files = true): Promise<void> {
    await this.request(
      `/api/session/${encodeURIComponent(sessionId)}/revert/stage`,
      {
        method: "POST",
        body: JSON.stringify({ messageID: messageId, files }),
      },
      true,
    );
  }

  async clearSessionRevert(sessionId: string): Promise<void> {
    await this.request(
      `/api/session/${encodeURIComponent(sessionId)}/revert`,
      { method: "DELETE" },
      true,
    );
  }

  async commitSessionRevert(sessionId: string): Promise<void> {
    await this.request(`/api/session/${encodeURIComponent(sessionId)}/revert/commit`, {
      method: "POST",
    });
  }

  async exportSession(sessionId: string): Promise<unknown> {
    return this.request(`/api/experimental/session/${encodeURIComponent(sessionId)}/export`);
  }

  async interruptSession(sessionId: string): Promise<void> {
    await this.request(`/api/session/${encodeURIComponent(sessionId)}/interrupt`, {
      method: "POST",
    });
  }

  async getSessionContextUsage(sessionId: string): Promise<ContextUsageInfo | null> {
    try {
      const res = await this.request<{ data: ContextUsageInfo }>(
        `/api/experimental/session/${encodeURIComponent(sessionId)}/context/usage?topItems=12`,
        {},
        true,
      );
      return res.data ?? null;
    } catch {
      return null;
    }
  }

  async getSessionContextTools(
    sessionId: string,
  ): Promise<Array<{ name: string; description?: string; parameters?: unknown }>> {
    try {
      const res = await this.request<{
        data?: {
          parts?: Array<{ slot?: string; text?: string }>;
        };
      }>(
        `/api/experimental/session/${encodeURIComponent(sessionId)}/context/raw?includePrompt=true`,
        {},
        true,
      );
      const toolsPart = res.data?.parts?.find((p) => p.slot === "tools" && typeof p.text === "string");
      if (!toolsPart?.text) return [];
      const parsed = JSON.parse(toolsPart.text) as Array<Record<string, unknown>>;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((t) => {
          const fn = typeof t.function === "object" && t.function !== null ? (t.function as Record<string, unknown>) : t;
          const name = typeof fn.name === "string" ? fn.name : typeof t.name === "string" ? t.name : "";
          const description =
            typeof fn.description === "string"
              ? fn.description
              : typeof t.description === "string"
                ? t.description
                : undefined;
          const parameters = fn.parameters ?? fn.input_schema ?? fn.inputSchema ?? t.parameters;
          return name ? { name, description, parameters } : null;
        })
        .filter((x): x is { name: string; description?: string; parameters?: unknown } => x !== null);
    } catch {
      return [];
    }
  }

  async getUsageLimits(): Promise<UsageLimitsInfo | null> {
    try {
      const res = await this.request<{ data: UsageLimitsInfo | null }>(
        "/api/experimental/usage/limits",
        {},
        true,
      );
      return res.data ?? null;
    } catch {
      return null;
    }
  }

  async listSessionDiffs(sessionId: string): Promise<FileDiffInfo[]> {
    const res = await this.request<{ data: FileDiffInfo[] }>(
      `/api/session/${encodeURIComponent(sessionId)}/diff`,
    );
    return res.data ?? [];
  }

  async listPendingPermissions(sessionId: string): Promise<PermissionRequest[]> {
    const res = await this.request<{ data: PermissionRequest[] }>(
      `/api/session/${encodeURIComponent(sessionId)}/permission`,
    );
    return res.data ?? [];
  }

  async replyPermission(
    sessionId: string,
    requestId: string,
    decision: PermissionReplyDecision,
    message?: string,
  ): Promise<void> {
    await this.request<void>(
      `/api/session/${encodeURIComponent(sessionId)}/permission/${encodeURIComponent(requestId)}/reply`,
      {
        method: "POST",
        body: JSON.stringify({ decision, ...(message ? { message } : {}) }),
      },
    );
  }

  async listPendingForms(sessionId: string): Promise<PendingFormInfo[]> {
    const res = await this.request<{ data: PendingFormInfo[] }>(
      `/api/session/${encodeURIComponent(sessionId)}/form`,
      {},
      true,
    );
    return res.data ?? [];
  }

  async replyForm(
    sessionId: string,
    formId: string,
    answer: Record<string, unknown>,
  ): Promise<void> {
    await this.request<void>(
      `/api/session/${encodeURIComponent(sessionId)}/form/${encodeURIComponent(formId)}/reply`,
      {
        method: "POST",
        body: JSON.stringify({ answer }),
      },
      true,
    );
  }

  async cancelForm(sessionId: string, formId: string, message?: string): Promise<void> {
    const qs = message ? `?message=${encodeURIComponent(message)}` : "";
    await this.request<void>(
      `/api/session/${encodeURIComponent(sessionId)}/form/${encodeURIComponent(formId)}${qs}`,
      { method: "DELETE" },
      true,
    );
  }

  async listProviders(): Promise<ProviderInfo[]> {
    const res = await this.request<{ data: ProviderInfo[] }>("/api/provider", {}, true);
    return res.data ?? [];
  }

  async listModels(): Promise<ModelInfo[]> {
    const res = await this.request<{ data: ModelInfo[] }>("/api/model", {}, true);
    return res.data ?? [];
  }

  async listIntegrations(): Promise<IntegrationInfo[]> {
    const res = await this.request<{ data: IntegrationInfo[] }>("/api/integration", {}, true);
    return res.data ?? [];
  }

  async connectIntegrationKey(integrationId: string, key: string, label = "FREE-CODE"): Promise<void> {
    await this.request<void>(
      `/api/integration/${encodeURIComponent(integrationId)}/connect/key`,
      {
        method: "POST",
        body: JSON.stringify({ key, label }),
      },
      true,
    );
  }

  // Agents
  async listAgents(): Promise<AgentInfo[]> {
    const res = await this.request<{ data: AgentInfo[] }>("/api/agent", {}, true);
    return res.data ?? [];
  }

  // Commands
  async listCommands(): Promise<CommandInfo[]> {
    const res = await this.request<{ data: CommandInfo[] }>("/api/command", {}, true);
    return res.data ?? [];
  }

  // Skills
  async listSkills(): Promise<SkillInfo[]> {
    const res = await this.request<{ data: SkillInfo[] }>("/api/skill", {}, true);
    return res.data ?? [];
  }

  async readSkillFile(skillId: string, relativePath: string): Promise<string> {
    const clean = relativePath.replace(/^\/+/, "");
    return this.request<string>(
      `/api/experimental/skill/${encodeURIComponent(skillId)}/file/${clean}`,
      {},
      true,
    );
  }

  // MCP
  async listMcpServers(): Promise<McpServerInfo[]> {
    const res = await this.request<{ data: McpServerInfo[] }>("/api/mcp", {}, true);
    return res.data ?? [];
  }

  async addMcpServer(server: string, config: McpServerConfigInput): Promise<void> {
    await this.request<void>(
      `/api/experimental/mcp/${encodeURIComponent(server)}`,
      {
        method: "PUT",
        body: JSON.stringify({ config }),
      },
      true,
    );
  }

  async removeMcpServer(server: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/mcp/${encodeURIComponent(server)}`,
      { method: "DELETE" },
      true,
    );
  }

  async connectMcpServer(server: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/mcp/${encodeURIComponent(server)}/connect`,
      { method: "POST" },
      true,
    );
  }

  async disconnectMcpServer(server: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/mcp/${encodeURIComponent(server)}/disconnect`,
      { method: "POST" },
      true,
    );
  }

  async listMcpResources(): Promise<McpResourceCatalog> {
    const res = await this.request<{ data: McpResourceCatalog }>("/api/mcp/resource", {}, true);
    return res.data ?? { resources: [], templates: [] };
  }

  // Plugins
  async listPlugins(): Promise<PluginInfo[]> {
    const res = await this.request<{ data: PluginInfo[] }>("/api/plugin", {}, true);
    return res.data ?? [];
  }

  async checkPluginUpdates(target?: string): Promise<PluginInfo[]> {
    const res = await this.request<{ data: PluginInfo[] }>(
      "/api/plugin/check",
      {
        method: "POST",
        body: JSON.stringify(target ? { target } : {}),
      },
      true,
    );
    return res.data ?? [];
  }

  async updatePlugins(targets: string[]): Promise<void> {
    await this.request<void>(
      "/api/plugin/update",
      {
        method: "POST",
        body: JSON.stringify({ targets }),
      },
      true,
    );
  }

  async getConfig(): Promise<Array<{ type: string; path?: string; info: Record<string, unknown> }>> {
    return this.request("/api/config", {}, true);
  }

  async patchConfig(patch: Record<string, unknown>): Promise<void> {
    await this.request<void>(
      "/api/experimental/config",
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
      true,
    );
  }

  // Artifacts
  async listArtifacts(sessionId?: string): Promise<ArtifactInfo[]> {
    const qs = sessionId ? `?sessionID=${encodeURIComponent(sessionId)}` : "";
    const res = await this.request<{ data: ArtifactInfo[] }>(
      `/api/experimental/artifacts${qs}`,
      {},
      true,
    );
    return res.data ?? [];
  }

  async createArtifact(input: {
    title: string;
    files: Record<string, string>;
    entry?: string;
    sessionID?: string;
  }): Promise<ArtifactInfo> {
    const res = await this.request<{ data: ArtifactInfo }>(
      "/api/experimental/artifacts",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      true,
    );
    return res.data;
  }

  async getArtifact(artifactId: string): Promise<ArtifactContent> {
    const res = await this.request<{ data: ArtifactContent }>(
      `/api/experimental/artifacts/${encodeURIComponent(artifactId)}`,
      {},
      true,
    );
    return res.data;
  }

  async deleteArtifact(artifactId: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/artifacts/${encodeURIComponent(artifactId)}`,
      { method: "DELETE" },
      true,
    );
  }

  async listFiles(dirPath?: string): Promise<FsEntry[]> {
    const qs = dirPath ? `?path=${encodeURIComponent(dirPath)}` : "";
    const res = await this.request<{ data: FsEntry[] }>(`/api/fs/list${qs}`, {}, true);
    return res.data ?? [];
  }

  async findFiles(query: string, limit = 60): Promise<FsEntry[]> {
    const qs = new URLSearchParams({ query, limit: String(limit) });
    const res = await this.request<{ data: FsEntry[] }>(`/api/fs/find?${qs.toString()}`, {}, true);
    return res.data ?? [];
  }

  async readFileText(relativePath: string): Promise<string> {
    const clean = relativePath.replace(/^\/+/, "");
    return this.request<string>(`/api/fs/read/${clean}`, {}, true);
  }

  async writeFileText(filePath: string, content: string): Promise<void> {
    const qs = new URLSearchParams({ path: filePath });
    await this.request<void>(
      `/api/experimental/fs/write?${qs.toString()}`,
      {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=utf-8" },
        body: content,
      },
      true,
    );
  }

  async watchFile(relativePath: string): Promise<void> {
    await this.request<void>(
      "/api/experimental/fs/watch",
      {
        method: "POST",
        body: JSON.stringify({ path: relativePath }),
      },
      true,
    );
  }

  async unwatchFile(relativePath: string): Promise<void> {
    await this.request<void>(
      "/api/experimental/fs/watch",
      {
        method: "DELETE",
        body: JSON.stringify({ path: relativePath }),
      },
      true,
    );
  }

  // ===== PHASE 2: Session Queue / Inbox, Lifecycle, Assets, Instructions =====
  async listSessionInbox(sessionId: string): Promise<Array<Record<string, unknown>>> {
    const res = await this.request<{ data: Array<Record<string, unknown>> }>(
      `/api/session/${encodeURIComponent(sessionId)}/inbox`,
    );
    return res.data ?? [];
  }

  async updateSessionInbox(sessionId: string, inboxId: string, delivery: "steer" | "queue"): Promise<void> {
    await this.request<void>(
      `/api/session/${encodeURIComponent(sessionId)}/inbox/${encodeURIComponent(inboxId)}`,
      { method: "PATCH", body: JSON.stringify({ delivery }) },
    );
  }

  async cancelSessionInbox(sessionId: string, inboxId: string): Promise<void> {
    await this.request<void>(
      `/api/session/${encodeURIComponent(sessionId)}/inbox/${encodeURIComponent(inboxId)}`,
      { method: "DELETE" },
    );
  }

  async getSessionStats(): Promise<Record<string, unknown> | null> {
    try {
      const res = await this.request<{ data: Record<string, unknown> }>("/api/experimental/session/stats");
      return res.data ?? null;
    } catch {
      return null;
    }
  }

  async getActiveSessions(): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>("/api/session/active");
    return res.data ?? {};
  }

  async importSession(payload: unknown): Promise<SessionInfo> {
    const res = await this.request<{ data: SessionInfo }>("/api/experimental/session/import", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async moveSession(sessionId: string, directory: string): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/move`, {
      method: "POST",
      body: JSON.stringify({ directory }),
    });
  }

  async archiveSession(sessionId: string, archived: boolean): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}`, {
      method: "PATCH",
      body: JSON.stringify({ archived }),
    });
  }

  async markSessionViewed(sessionId: string): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/view`, {
      method: "POST",
    });
  }

  async getSessionLog(sessionId: string): Promise<unknown> {
    return this.request(`/api/experimental/session/${encodeURIComponent(sessionId)}/log`);
  }

  async waitForSession(sessionId: string): Promise<void> {
    await this.request<void>(`/api/experimental/session/${encodeURIComponent(sessionId)}/wait`, {
      method: "POST",
    });
  }

  async backgroundSessionTools(sessionId: string): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/background`, {
      method: "POST",
    });
  }

  async sendSyntheticMessage(sessionId: string, text: string, resume = true): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/synthetic`, {
      method: "POST",
      body: JSON.stringify({ text, resume }),
    });
  }

  async setSessionEnvironment(sessionId: string, env: Record<string, string>): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/environment`, {
      method: "PUT",
      body: JSON.stringify({ env }),
    });
  }

  async getSessionMessage(sessionId: string, messageId: string): Promise<SessionMessage> {
    const res = await this.request<{ data: SessionMessage }>(
      `/api/session/${encodeURIComponent(sessionId)}/message/${encodeURIComponent(messageId)}`,
    );
    return res.data;
  }

  async getSessionContext(sessionId: string): Promise<unknown> {
    return this.request(`/api/session/${encodeURIComponent(sessionId)}/context`);
  }

  async generateInSession(sessionId: string, prompt: string): Promise<unknown> {
    return this.request(`/api/session/${encodeURIComponent(sessionId)}/generate`, {
      method: "POST",
      body: JSON.stringify({ prompt }),
    });
  }

  async listSessionAssets(sessionId: string): Promise<Array<Record<string, unknown>>> {
    try {
      const res = await this.request<{ data: Array<Record<string, unknown>> }>(
        `/api/experimental/session/${encodeURIComponent(sessionId)}/asset?counts=true&limit=100`,
      );
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async listSessionInstructionEntries(sessionId: string): Promise<Array<{ key: string; value: unknown }>> {
    const res = await this.request<{ data: Array<{ key: string; value: unknown }> }>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/instructions/entries`,
    );
    return res.data ?? [];
  }

  async putSessionInstructionEntry(sessionId: string, key: string, value: unknown): Promise<void> {
    await this.request<void>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/instructions/entries/${encodeURIComponent(key)}`,
      { method: "PUT", body: JSON.stringify({ value }) },
    );
  }

  async deleteSessionInstructionEntry(sessionId: string, key: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/instructions/entries/${encodeURIComponent(key)}`,
      { method: "DELETE" },
    );
  }

  // ===== PHASE 2: Permissions (Global + Saved Rules CRUD) =====
  async listGlobalPendingPermissions(): Promise<PermissionRequest[]> {
    const res = await this.request<{ data: PermissionRequest[] }>("/api/permission/request", {}, true);
    return res.data ?? [];
  }

  async listSavedPermissions(): Promise<Array<{ id: string; action: string; resource: string; projectID?: string }>> {
    const res = await this.request<{
      data: Array<{ id: string; action: string; resource: string; projectID?: string }>;
    }>("/api/permission/saved", {}, true);
    return res.data ?? [];
  }

  async updateSavedPermission(id: string, patch: { action?: string; resource?: string }): Promise<void> {
    await this.request(`/api/permission/saved/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  async deleteSavedPermission(id: string): Promise<void> {
    await this.request<void>(`/api/permission/saved/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  // ===== PHASE 2: Credentials CRUD & Account Switcher =====
  async listCredentials(): Promise<Array<{ id: string; integrationID: string; label?: string; type?: string; active?: boolean }>> {
    const res = await this.request<{
      data: Array<{ id: string; integrationID: string; label?: string; type?: string; active?: boolean }>;
    }>("/api/credential");
    return res.data ?? [];
  }

  async createCredential(input: {
    integrationID: string;
    label?: string;
    secret: Record<string, unknown>;
    activate?: boolean;
  }): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>("/api/credential", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.data;
  }

  async updateCredential(credentialId: string, label: string): Promise<void> {
    await this.request<void>(`/api/credential/${encodeURIComponent(credentialId)}`, {
      method: "PATCH",
      body: JSON.stringify({ label }),
    });
  }

  async activateCredential(credentialId: string): Promise<void> {
    await this.request<void>(`/api/credential/${encodeURIComponent(credentialId)}/activate`, {
      method: "POST",
    });
  }

  async deleteCredential(credentialId: string): Promise<void> {
    await this.request<void>(`/api/credential/${encodeURIComponent(credentialId)}`, {
      method: "DELETE",
    });
  }

  // ===== PHASE 2: Background Shells =====
  async listShells(): Promise<Array<{ id: string; status: string; command: string; cwd: string; exit?: number; pid?: number }>> {
    const res = await this.request<{
      data: Array<{ id: string; status: string; command: string; cwd: string; exit?: number; pid?: number }>;
    }>("/api/shell", {}, true);
    return res.data ?? [];
  }

  async createShell(command: string, cwd?: string): Promise<{ id: string; status: string; command: string; cwd: string }> {
    const res = await this.request<{
      data: { id: string; status: string; command: string; cwd: string };
    }>(
      "/api/shell",
      {
        method: "POST",
        body: JSON.stringify({ command, ...(cwd ? { cwd } : {}) }),
      },
      true,
    );
    return res.data;
  }

  async getShell(id: string): Promise<{ id: string; status: string; command: string; cwd: string; exit?: number }> {
    const res = await this.request<{
      data: { id: string; status: string; command: string; cwd: string; exit?: number };
    }>(`/api/shell/${encodeURIComponent(id)}`, {}, true);
    return res.data;
  }

  async readShellOutput(id: string, cursor = 0, limit = 32768): Promise<{ text: string; next?: number; eof?: boolean }> {
    const qs = new URLSearchParams({ cursor: String(cursor), limit: String(limit) });
    const res = await this.request<{
      data: { text?: string; chunk?: string; next?: number; eof?: boolean };
    }>(`/api/shell/${encodeURIComponent(id)}/output?${qs.toString()}`, {}, true);
    return {
      text: res.data?.text ?? res.data?.chunk ?? "",
      next: res.data?.next,
      eof: res.data?.eof,
    };
  }

  async removeShell(id: string): Promise<void> {
    await this.request<void>(`/api/shell/${encodeURIComponent(id)}`, { method: "DELETE" }, true);
  }

  // ===== PHASE 2: Interactive PTY & Persistent Terminals =====
  async listPtys(): Promise<Array<{ id: string; title: string; command: string; status: string; pid: number; exitCode?: number }>> {
    const res = await this.request<{
      data: Array<{ id: string; title: string; command: string; status: string; pid: number; exitCode?: number }>;
    }>("/api/pty", {}, true);
    return res.data ?? [];
  }

  async createPty(input?: { command?: string; args?: string[]; cwd?: string; title?: string }): Promise<{
    id: string;
    title: string;
    command: string;
    status: string;
    pid: number;
  }> {
    const res = await this.request<{
      data: { id: string; title: string; command: string; status: string; pid: number };
    }>(
      "/api/pty",
      { method: "POST", body: JSON.stringify(input ?? {}) },
      true,
    );
    return res.data;
  }

  async getPty(ptyId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/pty/${encodeURIComponent(ptyId)}`,
      {},
      true,
    );
    return res.data;
  }

  async updatePty(ptyId: string, patch: { title?: string; size?: { rows: number; cols: number } }): Promise<void> {
    await this.request(
      `/api/pty/${encodeURIComponent(ptyId)}`,
      { method: "PUT", body: JSON.stringify(patch) },
      true,
    );
  }

  async removePty(ptyId: string): Promise<void> {
    await this.request<void>(`/api/pty/${encodeURIComponent(ptyId)}`, { method: "DELETE" }, true);
  }

  async createPtyConnectToken(ptyId: string): Promise<string> {
    const res = await this.request<{ data: { ticket?: string; token?: string } }>(
      `/api/pty/${encodeURIComponent(ptyId)}/connect-token`,
      {
        method: "POST",
        headers: { "x-opencode-ticket": "1" },
      },
      true,
    );
    return res.data?.ticket ?? res.data?.token ?? "";
  }

  getPtyWebSocketUrl(ptyId: string, ticket: string): string {
    const wsBase = this.baseUrl.replace(/^http/i, "ws");
    const qs = new URLSearchParams({ ticket });
    if (this.workspaceDir) qs.set("directory", this.workspaceDir);
    return `${wsBase}/api/pty/${encodeURIComponent(ptyId)}/connect?${qs.toString()}`;
  }

  async listSessionTerminals(sessionId: string): Promise<Array<Record<string, unknown>>> {
    try {
      const res = await this.request<{ data: Array<Record<string, unknown>> }>(
        `/api/experimental/session/${encodeURIComponent(sessionId)}/terminal`,
      );
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async createSessionTerminal(sessionId: string, input?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/terminal`,
      { method: "POST", body: JSON.stringify(input ?? {}) },
    );
    return res.data;
  }

  async readSessionTerminal(sessionId: string, lines = 200): Promise<Record<string, unknown> | null> {
    const res = await this.request<{ data: Record<string, unknown> | null }>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/terminal/read?lines=${lines}`,
    );
    return res.data ?? null;
  }

  async getPersistentPty(ptyId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/persistent-pty/${encodeURIComponent(ptyId)}`,
    );
    return res.data;
  }

  async updatePersistentPty(ptyId: string, patch: Record<string, unknown>): Promise<void> {
    await this.request(`/api/experimental/persistent-pty/${encodeURIComponent(ptyId)}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  }

  async getPersistentPtySnapshot(ptyId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/persistent-pty/${encodeURIComponent(ptyId)}/snapshot`,
    );
    return res.data;
  }

  async removePersistentPty(ptyId: string): Promise<void> {
    await this.request<void>(`/api/experimental/persistent-pty/${encodeURIComponent(ptyId)}`, {
      method: "DELETE",
    });
  }

  async createPersistentPtyConnectToken(ptyId: string): Promise<string> {
    const res = await this.request<{ data: { ticket?: string; token?: string } }>(
      `/api/experimental/persistent-pty/${encodeURIComponent(ptyId)}/connect-token`,
      { method: "POST", headers: { "x-opencode-ticket": "1" } },
    );
    return res.data?.ticket ?? res.data?.token ?? "";
  }

  async shutdownPersistentPtys(): Promise<void> {
    await this.request<void>("/api/experimental/persistent-pty/shutdown", { method: "POST" });
  }

  async handoffPersistentPtys(): Promise<unknown> {
    return this.request("/api/experimental/persistent-pty/handoff", { method: "POST" });
  }

  // ===== PHASE 2: Background Jobs =====
  async listJobs(sessionId?: string): Promise<Array<{ id: string; kind?: string; title?: string; status: string; command?: string; sessionID?: string }>> {
    const qs = sessionId ? `?sessionID=${encodeURIComponent(sessionId)}` : "";
    const res = await this.request<{
      data: Array<{ id: string; kind?: string; title?: string; status: string; command?: string; sessionID?: string }>;
    }>(`/api/experimental/job${qs}`);
    return res.data ?? [];
  }

  async cancelJob(id: string, quiet = false): Promise<void> {
    const qs = quiet ? "?quiet=true" : "";
    await this.request<void>(`/api/experimental/job/${encodeURIComponent(id)}/cancel${qs}`, {
      method: "POST",
    });
  }

  // ===== PHASE 2: Artifacts Extra =====
  async listArtifactProviders(): Promise<Array<{ id: string; name?: string }>> {
    const res = await this.request<{ data: Array<{ id: string; name?: string }> }>(
      "/api/experimental/artifacts/providers",
      {},
      true,
    );
    return res.data ?? [];
  }

  async updateArtifact(
    artifactId: string,
    patch: { title?: string; entry?: string; files: Record<string, string> },
  ): Promise<ArtifactInfo> {
    const res = await this.request<{ data: ArtifactInfo }>(
      `/api/experimental/artifacts/${encodeURIComponent(artifactId)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
      true,
    );
    return res.data;
  }

  getArtifactViewUrl(artifactId: string, entryPath = "index.html"): string {
    const clean = entryPath.replace(/^\/+/, "");
    return `${this.baseUrl}/api/experimental/artifacts/${encodeURIComponent(artifactId)}/view/${clean}`;
  }

  subscribeEvents(
    onEvent: (event: OpencodeEvent) => void,
    onStatusChange: (connected: boolean) => void,
  ): () => void {
    const controller = new AbortController();
    let stopped = false;

    const connect = async () => {
      while (!stopped) {
        try {
          const headers = new Headers();
          if (this.authHeader) headers.set("Authorization", this.authHeader);
          headers.set("Accept", "text/event-stream");

          const resp = await fetch(`${this.baseUrl}/api/event`, {
            headers,
            signal: controller.signal,
          });
          if (!resp.ok || !resp.body) {
            throw new Error(`SSE HTTP ${resp.status}`);
          }
          onStatusChange(true);

          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (!stopped) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.startsWith("data:")) continue;
              const raw = line.slice(5).trim();
              if (!raw) continue;
              try {
                const parsed = JSON.parse(raw) as OpencodeEvent;
                onEvent(parsed);
              } catch {
                // Ignore malformed SSE heartbeats
              }
            }
          }
        } catch {
          if (stopped) break;
          onStatusChange(false);
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    };

    void connect();
    return () => {
      stopped = true;
      controller.abort();
    };
  }
}

export const opencodeClient = new OpencodeApiClient();
