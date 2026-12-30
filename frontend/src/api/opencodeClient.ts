import type {
  AgentInfo,
  ArtifactContent,
  ArtifactInfo,
  CommandInfo,
  ContextUsageInfo,
  CustomProviderConfig,
  CustomProviderProtocol,
  DirectoryBrowseResult,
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
  StorageStatusInfo,
  UsageLimitsInfo,
  WorkspaceState,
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

  setWorkspaceDir(dir: string) {
    this.workspaceDir = dir.trim();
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
      cache: "no-store",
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

  async deleteSessionMessage(sessionId: string, messageId: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/message/${encodeURIComponent(messageId)}`,
      { method: "DELETE" },
    );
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
        .map((t): { name: string; description?: string; parameters?: unknown } | null => {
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
      {},
      true,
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
      true,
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

  async createAgent(input: {
    id: string;
    name?: string;
    description?: string;
    mode?: "primary" | "subagent" | "all";
    model?: string;
    prompt?: string;
  }): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      "/api/experimental/agent",
      { method: "POST", body: JSON.stringify(input) },
      true,
    );
    return res.data;
  }

  async updateAgent(
    agentId: string,
    patch: {
      name?: string;
      description?: string;
      mode?: "primary" | "subagent" | "all";
      model?: string;
      prompt?: string;
    },
  ): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/agent/${encodeURIComponent(agentId)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
      true,
    );
    return res.data;
  }

  async deleteAgent(agentId: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/agent/${encodeURIComponent(agentId)}`,
      { method: "DELETE" },
      true,
    );
  }

  async listExperimentalTools(): Promise<Array<{ name: string; description?: string }>> {
    try {
      const res = await this.request<{ data: Array<{ name: string; description?: string }> }>(
        "/api/experimental/tools",
        {},
        true,
      );
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  // Custom Provider Gateways & NaraRouter
  async listCustomProviders(): Promise<CustomProviderConfig[]> {
    try {
      const res = await this.request<{ data: CustomProviderConfig[] }>(
        "/api/experimental/provider/custom",
        {},
        true,
      );
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async saveCustomProvider(input: {
    id: string;
    name?: string;
    protocol: CustomProviderProtocol;
    baseURL: string;
    headers?: Record<string, string>;
    modelIds?: string[];
  }): Promise<CustomProviderConfig> {
    const res = await this.request<{ data: CustomProviderConfig }>(
      "/api/experimental/provider/custom",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      true,
    );
    return res.data;
  }

  async updateCustomProvider(
    id: string,
    input: {
      name?: string;
      protocol?: CustomProviderProtocol;
      baseURL?: string;
      headers?: Record<string, string>;
      modelIds?: string[];
    },
  ): Promise<CustomProviderConfig> {
    const res = await this.request<{ data: CustomProviderConfig }>(
      `/api/experimental/provider/custom/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
      true,
    );
    return res.data;
  }

  async deleteCustomProvider(id: string): Promise<void> {
    await this.request(
      `/api/experimental/provider/custom/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      true,
    );
  }

  async discoverCustomProviderModels(input: {
    id?: string;
    baseURL: string;
    protocol: CustomProviderProtocol;
    apiKey?: string;
    headers?: Record<string, string>;
  }): Promise<{
    ok: boolean;
    status: number;
    url: string;
    latencyMs: number;
    models: Array<{ id: string; name?: string }>;
    error?: string;
  }> {
    return this.request(
      "/api/experimental/provider/custom/discover",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      true,
    );
  }

  async testCustomProvider(input: {
    id?: string;
    baseURL?: string;
    protocol?: CustomProviderProtocol;
    apiKey?: string;
  }): Promise<{
    ok: boolean;
    status: number;
    latencyMs: number;
    modelCount: number;
    url?: string;
    error?: string;
  }> {
    return this.request(
      "/api/experimental/provider/custom/test",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      true,
    );
  }

  async setupNaraRouter(options?: { enableMcp?: boolean }): Promise<{
    data: CustomProviderConfig;
    mcpEnabled: boolean;
  }> {
    return this.request(
      "/api/experimental/nararouter/setup",
      {
        method: "POST",
        body: JSON.stringify(options ?? {}),
      },
      true,
    );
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

  async addMcpServer(
    server: string,
    config: McpServerConfigInput,
    secrets?: { env?: Record<string, string>; headers?: Record<string, string> },
  ): Promise<void> {
    await this.request<void>(
      `/api/experimental/mcp/${encodeURIComponent(server)}`,
      {
        method: "PUT",
        body: JSON.stringify(secrets ? { config, secrets } : { config }),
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

  // next13.md Phase 4: Repair npx / exit-127 MCP servers to direct node launch
  async repairMcpServers(name?: string): Promise<{
    ok: boolean;
    repaired: Array<{ name: string; command: unknown; resolvedFrom?: string }>;
    skipped: string[];
    failed: Array<{ name: string; error: string }>;
  }> {
    return this.request(
      "/api/experimental/mcp/repair",
      {
        method: "POST",
        body: JSON.stringify(name ? { name } : {}),
      },
      true,
    );
  }

  // next14.md Phase 3: Private 0600 MCP secrets vault & OAuth bridge
  async listMcpSecretsSummary(): Promise<Record<string, { envCount: number; headerCount: number; total: number }>> {
    try {
      const res = await this.request<{
        data: { servers: Record<string, { envCount: number; headerCount: number; total: number }> };
      }>("/api/experimental/mcp/secrets", {}, true);
      return res.data?.servers ?? {};
    } catch {
      return {};
    }
  }

  async getMcpSecrets(server: string): Promise<{
    server: string;
    env: Array<{ key: string; masked: string; configured: boolean }>;
    headers: Array<{ key: string; masked: string; configured: boolean }>;
  }> {
    const res = await this.request<{
      data: {
        server: string;
        env: Array<{ key: string; masked: string; configured: boolean }>;
        headers: Array<{ key: string; masked: string; configured: boolean }>;
      };
    }>(`/api/experimental/mcp/${encodeURIComponent(server)}/secrets`, {}, true);
    return res.data ?? { server, env: [], headers: [] };
  }

  async setMcpSecrets(
    server: string,
    patch: {
      env?: Record<string, string | null>;
      headers?: Record<string, string | null>;
    },
  ): Promise<{
    server: string;
    env: Array<{ key: string; masked: string; configured: boolean }>;
    headers: Array<{ key: string; masked: string; configured: boolean }>;
  }> {
    const res = await this.request<{
      data: {
        server: string;
        env: Array<{ key: string; masked: string; configured: boolean }>;
        headers: Array<{ key: string; masked: string; configured: boolean }>;
      };
    }>(
      `/api/experimental/mcp/${encodeURIComponent(server)}/secrets`,
      { method: "PUT", body: JSON.stringify(patch) },
      true,
    );
    return res.data ?? { server, env: [], headers: [] };
  }

  async deleteMcpSecrets(
    server: string,
    keys?: { env?: string[]; headers?: string[] },
  ): Promise<void> {
    await this.request(
      `/api/experimental/mcp/${encodeURIComponent(server)}/secrets`,
      { method: "DELETE", body: JSON.stringify(keys ?? {}) },
      true,
    );
  }

  async startMcpOAuth(server: string): Promise<{
    ok: boolean;
    server: string;
    url?: string;
    attemptId?: string;
    status: string;
  }> {
    return this.request(
      `/api/experimental/mcp/${encodeURIComponent(server)}/auth/start`,
      { method: "POST", body: JSON.stringify({}) },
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
    const bytes = new TextEncoder().encode(content);
    await this.request<void>(
      `/api/experimental/fs/write?${qs.toString()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: bytes,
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

  async createSavedPermission(input: {
    action: string;
    resource: string;
    projectID?: string;
  }): Promise<{ id: string; action: string; resource: string; projectID?: string }> {
    const res = await this.request<{
      data: { id: string; action: string; resource: string; projectID?: string };
    }>("/api/permission/saved", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.data;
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

  // ===== PHASE 3: VCS / Git =====
  async initVcs(provider = "git"): Promise<void> {
    await this.request<void>(`/api/vcs/init?provider=${encodeURIComponent(provider)}`, { method: "POST" }, true);
  }

  async getVcsInfo(): Promise<Record<string, unknown> | null> {
    try {
      const res = await this.request<{ data: Record<string, unknown> }>("/api/vcs", {}, true);
      return res.data ?? null;
    } catch {
      return null;
    }
  }

  async getVcsBase(): Promise<Record<string, unknown> | null> {
    try {
      const res = await this.request<{ data: Record<string, unknown> | null }>("/api/vcs/base", {}, true);
      return res.data ?? null;
    } catch {
      return null;
    }
  }

  async getVcsStatus(): Promise<Array<Record<string, unknown>>> {
    try {
      const res = await this.request<{ data: Array<Record<string, unknown>> }>("/api/vcs/status", {}, true);
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async listVcsBranches(): Promise<Record<string, unknown> | null> {
    try {
      const res = await this.request<{ data: Record<string, unknown> }>("/api/vcs/branch", {}, true);
      return res.data ?? null;
    } catch {
      return null;
    }
  }

  async getVcsDiff(mode: "working" | "branch" | "committed" = "working"): Promise<FileDiffInfo[]> {
    try {
      const res = await this.request<{ data: FileDiffInfo[] }>(`/api/vcs/diff?mode=${mode}`, {}, true);
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  // ===== PHASE 3: Worktrees, Projects & References =====
  async listWorktrees(projectId: string): Promise<Array<Record<string, unknown>>> {
    const res = await this.request<{ data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      `/api/worktree?projectID=${encodeURIComponent(projectId)}`,
    );
    return Array.isArray(res) ? res : res.data ?? [];
  }

  async createWorktree(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request("/api/worktree", { method: "POST", body: JSON.stringify(payload) });
  }

  async removeWorktree(payload: Record<string, unknown>): Promise<void> {
    await this.request<void>("/api/worktree", { method: "DELETE", body: JSON.stringify(payload) });
  }

  async refreshWorktrees(projectId: string): Promise<void> {
    await this.request<void>("/api/worktree/refresh", {
      method: "POST",
      body: JSON.stringify({ projectID: projectId }),
    });
  }

  async listProjects(): Promise<Array<Record<string, unknown>>> {
    try {
      const res = await this.request<{ data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>("/api/project");
      return Array.isArray(res) ? res : res.data ?? [];
    } catch {
      return [];
    }
  }

  async updateProject(projectId: string, patch: Record<string, unknown>): Promise<void> {
    await this.request(`/api/project/${encodeURIComponent(projectId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  async listReferences(): Promise<Array<Record<string, unknown>>> {
    try {
      const res = await this.request<{ data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>("/api/reference", {}, true);
      return Array.isArray(res) ? res : res.data ?? [];
    } catch {
      return [];
    }
  }

  // ===== PHASE 3: Config, Shells, Flags, Location & Diagnostics =====
  async listConfigShells(): Promise<Array<{ id?: string; path?: string; name?: string }>> {
    try {
      const res = await this.request<{ data: Array<{ id?: string; path?: string; name?: string }> }>("/api/config/shell", {}, true);
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async getFeatureFlags(): Promise<Record<string, unknown>> {
    try {
      const res = await this.request<{ data?: Record<string, unknown> } | Record<string, unknown>>("/api/experimental/flag");
      return (res && typeof res === "object" && "data" in res && res.data ? res.data : res) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  async getLocationInfo(): Promise<Record<string, unknown> | null> {
    try {
      return await this.request<Record<string, unknown>>("/api/location", {}, true);
    } catch {
      return null;
    }
  }

  async reloadLocations(): Promise<void> {
    await this.request<void>("/api/location/reload", { method: "POST" });
  }

  async createScratchLocation(): Promise<Record<string, unknown>> {
    return this.request("/api/experimental/location/scratch", { method: "POST" });
  }

  async getDebugLocations(): Promise<unknown> {
    return this.request("/api/debug/location");
  }

  async evictDebugLocation(): Promise<void> {
    await this.request<void>("/api/debug/location", { method: "DELETE" }, true);
  }

  async triggerHeapDump(): Promise<unknown> {
    return this.request("/api/debug/heap-dump", { method: "POST" });
  }

  async getMigrationStatus(): Promise<unknown> {
    return this.request("/api/experimental/migration/v1");
  }

  // ===== PHASE 3: Automations =====
  async listAutomations(): Promise<Array<Record<string, unknown>>> {
    try {
      const res = await this.request<{ data: Array<Record<string, unknown>> }>("/api/experimental/automation");
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async createAutomation(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>("/api/experimental/automation", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async getAutomation(id: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(`/api/experimental/automation/${encodeURIComponent(id)}`);
    return res.data;
  }

  async updateAutomation(id: string, patch: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(`/api/experimental/automation/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return res.data;
  }

  async pauseAutomation(id: string): Promise<void> {
    await this.request(`/api/experimental/automation/${encodeURIComponent(id)}/pause`, { method: "POST" });
  }

  async resumeAutomation(id: string): Promise<void> {
    await this.request(`/api/experimental/automation/${encodeURIComponent(id)}/resume`, { method: "POST" });
  }

  async runAutomation(id: string): Promise<void> {
    await this.request(`/api/experimental/automation/${encodeURIComponent(id)}/run`, { method: "POST" });
  }

  async deleteAutomation(id: string): Promise<void> {
    await this.request<void>(`/api/experimental/automation/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  // ===== PHASE 3: Integrations (OAuth/Command/WellKnown), Models, Providers, Agents =====
  async getIntegration(integrationId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(`/api/integration/${encodeURIComponent(integrationId)}`);
    return res.data;
  }

  async addWellKnownIntegration(payload: Record<string, unknown>): Promise<void> {
    await this.request("/api/experimental/integration/wellknown", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async connectIntegrationExternal(integrationId: string, payload?: Record<string, unknown>): Promise<unknown> {
    return this.request(`/api/integration/${encodeURIComponent(integrationId)}/connect/external`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    });
  }

  async startIntegrationOAuth(integrationId: string, payload?: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request(`/api/integration/${encodeURIComponent(integrationId)}/connect/oauth`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    });
  }

  async getIntegrationOAuthStatus(integrationId: string, attemptId: string): Promise<Record<string, unknown>> {
    return this.request(
      `/api/integration/${encodeURIComponent(integrationId)}/connect/oauth/${encodeURIComponent(attemptId)}`,
    );
  }

  async cancelIntegrationOAuth(integrationId: string, attemptId: string): Promise<void> {
    await this.request<void>(
      `/api/integration/${encodeURIComponent(integrationId)}/connect/oauth/${encodeURIComponent(attemptId)}`,
      { method: "DELETE" },
    );
  }

  async startIntegrationCommand(integrationId: string, payload?: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request(`/api/integration/${encodeURIComponent(integrationId)}/connect/command`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    });
  }

  async getIntegrationCommandStatus(integrationId: string, attemptId: string): Promise<Record<string, unknown>> {
    return this.request(
      `/api/integration/${encodeURIComponent(integrationId)}/connect/command/${encodeURIComponent(attemptId)}`,
    );
  }

  async cancelIntegrationCommand(integrationId: string, attemptId: string): Promise<void> {
    await this.request<void>(
      `/api/integration/${encodeURIComponent(integrationId)}/connect/command/${encodeURIComponent(attemptId)}`,
      { method: "DELETE" },
    );
  }

  async getDefaultModel(): Promise<Record<string, unknown> | null> {
    try {
      const res = await this.request<{ data: Record<string, unknown> | null }>("/api/model/default", {}, true);
      return res.data ?? null;
    } catch {
      return null;
    }
  }

  async getProvider(providerId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(`/api/provider/${encodeURIComponent(providerId)}`, {}, true);
    return res.data;
  }

  async getAgent(agentId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(`/api/agent/${encodeURIComponent(agentId)}`, {}, true);
    return res.data;
  }

  // ===== PHASE 3: WebSearch, Plugin GUI & MCP Apps =====
  async listWebSearchProviders(): Promise<Array<{ id: string; name?: string }>> {
    try {
      const res = await this.request<{ data: Array<{ id: string; name?: string }> }>("/api/websearch/provider", {}, true);
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async runWebSearch(query: string, provider?: string): Promise<unknown> {
    return this.request(
      "/api/websearch",
      {
        method: "POST",
        body: JSON.stringify({ query, ...(provider ? { provider } : {}) }),
      },
      true,
    );
  }

  async listPluginGui(): Promise<Array<Record<string, unknown>>> {
    try {
      const res = await this.request<{ data: Array<Record<string, unknown>> }>("/api/plugin/gui", {}, true);
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async readMcpAppResource(server: string, sessionId: string, uri: string): Promise<unknown> {
    return this.request(
      `/api/experimental/mcp/${encodeURIComponent(server)}/app/resource`,
      { method: "POST", body: JSON.stringify({ sessionID: sessionId, uri }) },
      true,
    );
  }

  async callMcpAppTool(
    server: string,
    sessionId: string,
    name: string,
    args?: Record<string, unknown>,
  ): Promise<unknown> {
    return this.request(
      `/api/experimental/mcp/${encodeURIComponent(server)}/app/call`,
      { method: "POST", body: JSON.stringify({ sessionID: sessionId, name, arguments: args ?? {} }) },
      true,
    );
  }

  // ===== PHASE 4: Remaining Core Leftovers (Forms, Permissions, OAuth complete, Client MCP) =====
  async listAllPendingForms(): Promise<PendingFormInfo[]> {
    try {
      const res = await this.request<{ data: PendingFormInfo[] }>("/api/form", {}, true);
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async createSessionForm(sessionId: string, payload: Record<string, unknown>): Promise<PendingFormInfo> {
    const res = await this.request<{ data: PendingFormInfo }>(
      `/api/session/${encodeURIComponent(sessionId)}/form`,
      { method: "POST", body: JSON.stringify(payload) },
    );
    return res.data;
  }

  async getSessionForm(sessionId: string, formId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/session/${encodeURIComponent(sessionId)}/form/${encodeURIComponent(formId)}`,
    );
    return res.data;
  }

  async createSessionPermission(
    sessionId: string,
    payload: {
      id?: string;
      action: string;
      resources: string[];
      save?: string[];
      metadata?: Record<string, unknown>;
      source?: Record<string, unknown>;
      agent?: string;
    },
  ): Promise<{ id: string; effect: string }> {
    const res = await this.request<{ data: { id: string; effect: string } }>(
      `/api/session/${encodeURIComponent(sessionId)}/permission`,
      { method: "POST", body: JSON.stringify(payload) },
    );
    return res.data;
  }

  async getSessionPermission(sessionId: string, requestId: string): Promise<PermissionRequest> {
    const res = await this.request<{ data: PermissionRequest }>(
      `/api/session/${encodeURIComponent(sessionId)}/permission/${encodeURIComponent(requestId)}`,
    );
    return res.data;
  }

  async completeIntegrationOAuth(integrationId: string, attemptId: string, code?: string): Promise<void> {
    await this.request<void>(
      `/api/integration/${encodeURIComponent(integrationId)}/connect/oauth/${encodeURIComponent(attemptId)}/complete`,
      { method: "POST", body: JSON.stringify(code ? { code } : {}) },
      true,
    );
  }

  async createMcpClientToken(name: string): Promise<{ data?: Record<string, unknown> }> {
    return this.request(`/api/experimental/client-mcp/token?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "x-opencode-pty-token": "1" },
    }, true);
  }

  getMcpClientWebSocketUrl(name: string, ticket?: string): string {
    const wsBase = this.baseUrl.replace(/^http/, "ws");
    const qs = new URLSearchParams({ name });
    if (ticket) qs.set("ticket", ticket);
    if (this.workspaceDir) qs.set("directory", this.workspaceDir);
    return `${wsBase}/api/experimental/client-mcp?${qs.toString()}`;
  }

  // ===== PHASE 4: Blobs & Media =====
  async listBlobs(options?: {
    sessionID?: string;
    mime?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{
    data: Array<Record<string, unknown>>;
    cursor?: { previous?: string; next?: string };
  }> {
    const qs = new URLSearchParams();
    if (options?.sessionID) qs.set("sessionID", options.sessionID);
    if (options?.mime) qs.set("mime", options.mime);
    if (options?.limit) qs.set("limit", String(options.limit));
    if (options?.cursor) qs.set("cursor", options.cursor);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    try {
      return await this.request(`/api/experimental/blob${suffix}`);
    } catch {
      return { data: [] };
    }
  }

  async createBlob(
    body: Blob | Uint8Array | ArrayBuffer,
    options?: { name?: string; sessionID?: string; contentType?: string },
  ): Promise<Record<string, unknown>> {
    const qs = new URLSearchParams();
    if (options?.name) qs.set("name", options.name);
    if (options?.sessionID) qs.set("sessionID", options.sessionID);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const headers: Record<string, string> = {};
    if (options?.contentType) {
      headers["Content-Type"] =
        options.contentType.toLowerCase().startsWith("text/plain")
          ? "application/octet-stream"
          : options.contentType;
    } else if (body instanceof Blob && body.type && !body.type.toLowerCase().startsWith("text/plain")) {
      headers["Content-Type"] = body.type;
    } else {
      headers["Content-Type"] = "application/octet-stream";
    }
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/blob${suffix}`,
      {
        method: "POST",
        headers,
        body: body as BodyInit,
      },
    );
    return res.data;
  }

  async getBlob(blobId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/blob/${encodeURIComponent(blobId)}`,
    );
    return res.data;
  }

  getBlobContentUrl(blobId: string): string {
    return `${this.baseUrl}/api/experimental/blob/${encodeURIComponent(blobId)}/content`;
  }

  async fetchBlobContent(blobId: string): Promise<Blob> {
    const headers = new Headers();
    if (this.authHeader) headers.set("Authorization", this.authHeader);
    const res = await fetch(this.getBlobContentUrl(blobId), { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return await res.blob();
  }

  async updateBlob(
    blobId: string,
    patch: { name?: string; metadata?: Record<string, unknown> },
  ): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/blob/${encodeURIComponent(blobId)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    );
    return res.data;
  }

  async deleteBlob(blobId: string): Promise<void> {
    await this.request<void>(`/api/experimental/blob/${encodeURIComponent(blobId)}`, {
      method: "DELETE",
    });
  }

  getMediaUrl(hash: string): string {
    return `${this.baseUrl}/api/experimental/media/${encodeURIComponent(hash)}`;
  }

  async fetchMedia(hash: string): Promise<Blob> {
    const headers = new Headers();
    if (this.authHeader) headers.set("Authorization", this.authHeader);
    const res = await fetch(this.getMediaUrl(hash), { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return await res.blob();
  }

  // ===== PHASE 4: Direct Generate Studio =====
  async generateText(
    prompt: string,
    model?: { id: string; providerID: string; variant?: string },
  ): Promise<{ text: string }> {
    const res = await this.request<{ data: { text: string } }>("/api/experimental/generate/text", {
      method: "POST",
      body: JSON.stringify({ prompt, ...(model ? { model } : {}) }),
    });
    return res.data;
  }

  async generateTextLegacy(
    prompt: string,
    model?: { id: string; providerID: string; variant?: string },
  ): Promise<{ text: string }> {
    const res = await this.request<{ data: { text: string } }>("/api/experimental/generate", {
      method: "POST",
      body: JSON.stringify({ prompt, ...(model ? { model } : {}) }),
    });
    return res.data;
  }

  async generateImage(payload: {
    model: { id: string; providerID: string; variant?: string };
    prompt: string;
    n?: number;
    aspect?: string;
    resolution?: string;
    images?: Array<{ data: string; mime: string; name?: string }>;
  }): Promise<{
    images: Array<{ type: "image"; data: string; mime: string; name?: string }>;
    cost?: number;
    tokens?: { input?: number; output?: number };
    warnings?: string[];
  }> {
    const res = await this.request<{
      data: {
        images: Array<{ type: "image"; data: string; mime: string; name?: string }>;
        cost?: number;
        tokens?: { input?: number; output?: number };
        warnings?: string[];
      };
    }>("/api/experimental/generate/image", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async generateSpeech(payload: {
    model: { id: string; providerID: string; variant?: string };
    text: string;
    voice?: string;
    format?: string;
    speed?: number;
    language?: string;
    instructions?: string;
  }): Promise<Blob> {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (this.authHeader) headers.set("Authorization", this.authHeader);
    const res = await fetch(`${this.baseUrl}/api/experimental/generate/speech`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
    }
    return await res.blob();
  }

  async generateTranscription(payload: {
    model: { id: string; providerID: string; variant?: string };
    audio: { data: string; mime: string; name?: string };
    language?: string;
    prompt?: string;
    timestamps?: "segment" | "word";
  }): Promise<{
    text: string;
    language?: string;
    duration?: number;
    segments?: Array<{ text: string; startSeconds: number; endSeconds: number }>;
    words?: Array<{ text: string; startSeconds: number; endSeconds: number }>;
    cost?: number;
  }> {
    const res = await this.request<{
      data: {
        text: string;
        language?: string;
        duration?: number;
        segments?: Array<{ text: string; startSeconds: number; endSeconds: number }>;
        words?: Array<{ text: string; startSeconds: number; endSeconds: number }>;
        cost?: number;
      };
    }>("/api/experimental/generate/transcription", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async createVideoGeneration(payload: {
    model: { id: string; providerID: string; variant?: string };
    prompt: string;
    duration?: number;
    aspect?: string;
    resolution?: string;
    sound?: boolean;
  }): Promise<{ id: string; status: "running" }> {
    const res = await this.request<{ data: { id: string; status: "running" } }>(
      "/api/experimental/generate/video",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
    return res.data;
  }

  async getVideoGeneration(id: string): Promise<{
    id: string;
    status: "running" | "completed" | "error";
    blobs?: Array<Record<string, unknown>>;
    error?: string;
    reason?: string;
  }> {
    const res = await this.request<{
      data: {
        id: string;
        status: "running" | "completed" | "error";
        blobs?: Array<Record<string, unknown>>;
        error?: string;
        reason?: string;
      };
    }>(`/api/experimental/generate/video/${encodeURIComponent(id)}`);
    return res.data;
  }

  async generateDecisions(payload: {
    model: { id: string; providerID: string; variant?: string };
    input: Array<Record<string, unknown>>;
    questions: Array<Record<string, unknown>>;
  }): Promise<{
    answers: Array<Record<string, unknown>>;
    cost?: number;
    tokens?: { input?: number; output?: number };
  }> {
    const res = await this.request<{
      data: {
        answers: Array<Record<string, unknown>>;
        cost?: number;
        tokens?: { input?: number; output?: number };
      };
    }>("/api/experimental/generate/decisions", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  // ===== PHASE 4: Voice Sessions =====
  async listVoiceModels(): Promise<{
    models: Array<{
      model: string;
      name: string;
      engine: string;
      provider: string;
      transports: Array<"webrtc" | "websocket">;
      available: boolean;
    }>;
    default?: string;
  }> {
    try {
      const res = await this.request<{
        data: {
          models: Array<{
            model: string;
            name: string;
            engine: string;
            provider: string;
            transports: Array<"webrtc" | "websocket">;
            available: boolean;
          }>;
          default?: string;
        };
      }>("/api/experimental/voice/models");
      return res.data ?? { models: [] };
    } catch {
      return { models: [] };
    }
  }

  async createVoiceSession(payload: {
    model: string;
    session?: Record<string, unknown>;
    transport: { type: "websocket" } | { type: "webrtc"; sdp: string; dcid?: number };
  }): Promise<{ transport: Record<string, unknown> }> {
    const res = await this.request<{ data: { transport: Record<string, unknown> } }>(
      "/api/experimental/voice/session",
      { method: "POST", body: JSON.stringify(payload) },
    );
    return res.data;
  }

  // ===== PHASE 4: Push Notification Subscriptions =====
  async getPushSettings(): Promise<{
    settings: { paused: boolean; until?: number };
    devices: Array<Record<string, unknown>>;
    sessions: Record<string, { level: "all" | "attention" | "none"; until?: number }>;
  }> {
    try {
      const res = await this.request<{
        data: {
          settings: { paused: boolean; until?: number };
          devices: Array<Record<string, unknown>>;
          sessions: Record<string, { level: "all" | "attention" | "none"; until?: number }>;
        };
      }>("/api/experimental/push");
      return res.data;
    } catch {
      return { settings: { paused: false }, devices: [], sessions: {} };
    }
  }

  async registerPushDevice(
    deviceId: string,
    payload: {
      callbackURL: string;
      expiresAt: number;
      publicKey: string;
      platform: "android" | "ios";
      name: string;
      settings?: { default: "all" | "attention" | "none" };
    },
  ): Promise<{ publicKey: string }> {
    const res = await this.request<{ data: { publicKey: string } }>(
      `/api/experimental/push/device/${encodeURIComponent(deviceId)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    );
    return res.data;
  }

  async removePushDevice(deviceId: string): Promise<void> {
    await this.request<void>(`/api/experimental/push/device/${encodeURIComponent(deviceId)}`, {
      method: "DELETE",
    });
  }

  async updatePushDevice(
    deviceId: string,
    patch: { paused?: boolean; settings?: { default: "all" | "attention" | "none" } },
  ): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/push/device/${encodeURIComponent(deviceId)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    );
    return res.data;
  }

  async setPushDeviceSessionBell(
    deviceId: string,
    sessionId: string,
    bell: { level: "all" | "attention" | "none"; until?: number },
  ): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/push/device/${encodeURIComponent(deviceId)}/session/${encodeURIComponent(sessionId)}`,
      { method: "PUT", body: JSON.stringify(bell) },
    );
    return res.data;
  }

  async removePushDeviceSessionBell(deviceId: string, sessionId: string): Promise<void> {
    await this.request<void>(
      `/api/experimental/push/device/${encodeURIComponent(deviceId)}/session/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
    );
  }

  async setPushSessionBell(
    sessionId: string,
    bell: { level: "all" | "attention" | "none"; until?: number },
  ): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/push/session/${encodeURIComponent(sessionId)}`,
      { method: "PUT", body: JSON.stringify(bell) },
    );
    return res.data;
  }

  async removePushSessionBell(sessionId: string): Promise<void> {
    await this.request<void>(`/api/experimental/push/session/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    });
  }

  async setPushGlobalSettings(settings: {
    paused: boolean;
    until?: number;
  }): Promise<{ paused: boolean; until?: number }> {
    const res = await this.request<{ data: { paused: boolean; until?: number } }>(
      "/api/experimental/push/settings",
      { method: "PUT", body: JSON.stringify(settings) },
    );
    return res.data;
  }

  // ===== PHASE 4: Remote Machines, Pairing, Browser Tunnel, RPC & Space Sync =====
  getMachineLinkWebSocketUrl(): string {
    return `${this.baseUrl.replace(/^http/, "ws")}/api/experimental/machine/link`;
  }

  async listMachines(): Promise<Array<{ id: string; status: Record<string, unknown> }>> {
    try {
      const res = await this.request<{ data: Array<{ id: string; status: Record<string, unknown> }> }>(
        "/api/experimental/machine",
      );
      return res.data ?? [];
    } catch {
      return [];
    }
  }

  async addMachine(payload: {
    name: string;
    reach: Array<{ type: "url"; url: string }>;
    replace?: boolean;
  }): Promise<{ name: string; join: string; expires: number; reach: Array<Record<string, unknown>> }> {
    const res = await this.request<{
      data: { name: string; join: string; expires: number; reach: Array<Record<string, unknown>> };
    }>("/api/experimental/machine", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async removeMachine(name: string): Promise<void> {
    await this.request<void>(`/api/experimental/machine/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
  }

  async updateMachineWorker(
    name: string,
    payload: { version?: string; mode?: "drain" | "force" },
  ): Promise<Record<string, unknown>> {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/machine/${encodeURIComponent(name)}/update`,
      { method: "POST", body: JSON.stringify(payload) },
    );
    return res.data;
  }

  async createMachineFileTicket(path: string): Promise<{ url: string; expires?: number }> {
    const res = await this.request<{ data: { url: string; expires?: number } }>(
      `/api/experimental/machine/file/ticket?path=${encodeURIComponent(path)}`,
      { method: "POST" },
    );
    return res.data;
  }

  getMachineFileReadUrl(path: string, ticket?: string): string {
    const qs = new URLSearchParams({ path });
    if (ticket) qs.set("ticket", ticket);
    return `${this.baseUrl}/api/experimental/machine/file/read?${qs.toString()}`;
  }

  async listMachineDirectory(path: string): Promise<Array<{ path: string; type: "file" | "directory" }>> {
    const res = await this.request<{ data: Array<{ path: string; type: "file" | "directory" }> }>(
      `/api/experimental/machine/file/list?path=${encodeURIComponent(path)}`,
    );
    return res.data ?? [];
  }

  async createPairingCode(): Promise<{ code: string; expires_in: number }> {
    return this.request("/api/pair", { method: "POST" });
  }

  async redeemPairingCode(code: string): Promise<{ token: string }> {
    return this.request(`/auth/connect/${encodeURIComponent(code)}`);
  }

  getBrowserTunnelWebSocketUrl(): string {
    return `${this.baseUrl.replace(/^http/, "ws")}/api/experimental/browser/tunnel`;
  }

  async callPluginRpc(
    rpcId: string,
    method: string,
    input?: unknown,
  ): Promise<{ output?: unknown }> {
    return this.request(
      `/api/rpc/${encodeURIComponent(rpcId)}/${encodeURIComponent(method)}`,
      { method: "POST", body: JSON.stringify(input !== undefined ? { input } : {}) },
      true,
    );
  }

  async writeSpace(
    changes: Array<{ space: string; key: string; value: string | null }>,
  ): Promise<{ spaces: Array<{ space: string; revision: number; cursor: string }> }> {
    return this.request("/api/experimental/space/write", {
      method: "POST",
      body: JSON.stringify({ changes }),
    });
  }

  async syncSpaces(
    spaces: Array<{ space: string; cursor?: string }>,
  ): Promise<{ pages: Array<Record<string, unknown>> }> {
    return this.request("/api/experimental/space/sync", {
      method: "POST",
      body: JSON.stringify({ spaces }),
    });
  }

  async subscribeSpaces(
    stream: string,
    spaces: Array<{ space: string; cursor: string }>,
  ): Promise<void> {
    await this.request<void>("/api/experimental/space/subscribe", {
      method: "POST",
      body: JSON.stringify({ stream, spaces }),
    });
  }

  async unsubscribeSpaces(stream: string, spaces: string[]): Promise<void> {
    await this.request<void>("/api/experimental/space/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ stream, spaces }),
    });
  }

  async resetSpaces(): Promise<void> {
    await this.request<void>("/api/experimental/space/reset", { method: "POST" });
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

  // Marketplace aggregator (Phase 6 + 4-source live MCP search)
  async getMarketplaceCatalog(
    params: {
      kind?: string;
      q?: string;
      limit?: number;
      cursor?: string;
      filter?: string;
      registryCursor?: string;
      githubPage?: number;
      refresh?: boolean;
    } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.kind) qs.set("kind", params.kind);
    if (params.q) qs.set("q", params.q);
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.filter && params.filter !== "all") qs.set("filter", params.filter);
    if (params.registryCursor) qs.set("registryCursor", params.registryCursor);
    if (params.githubPage && params.githubPage > 1) qs.set("githubPage", String(params.githubPage));
    if (params.refresh) qs.set("refresh", "1");
    const res = await this.request<{
      data: {
        items: Array<{
          id: string;
          name: string;
          description: string;
          kind: "mcp" | "skill" | "plugin";
          source: string;
          url: string;
          compatibility: "native" | "reusable-only" | "directory-only";
          compatNote?: string;
          installCommand?: string;
          mcpConfig?: Record<string, unknown>;
          verified?: boolean;
          envHints?: string[];
          transport?: "remote" | "local" | "docker" | "unknown";
          runtime?: "http" | "sse" | "node" | "python" | "docker" | "go" | "rust" | "binary" | "unknown";
          runtimes?: Array<"http" | "sse" | "node" | "python" | "docker" | "go" | "rust" | "binary" | "unknown">;
          supportsDocker?: boolean;
          androidReady?: boolean;
          category?: string;
          stars?: number;
          language?: string;
          updatedAt?: string;
          packageName?: string;
          sources?: string[];
          requiresAuth?: boolean;
        }>;
        directories: Array<{
          id: string;
          name: string;
          kind: "mcp" | "skill" | "plugin";
          url: string;
          notes: string;
          compatibility: "native" | "reusable-only" | "directory-only";
        }>;
        liveRegistryConnected: boolean;
        githubLiveConnected?: boolean;
        awesomeLiveConnected?: boolean;
        npmLiveConnected?: boolean;
        awesomeFeedCount?: number;
        totalMcpRegistry?: number;
        totalItems?: number;
        sourceCounts?: { registry: number; github: number; awesome: number; npm: number; seed: number };
        nextCursor?: string;
        nextRegistryCursor?: string;
        nextGithubPage?: number;
      };
    }>(`/api/experimental/marketplace/catalog?${qs.toString()}`, {}, true);
    return res.data;
  }

  async inspectMarketplaceItem(url: string) {
    const res = await this.request<{
      data: {
        ok: boolean;
        url: string;
        warning: string;
        envHints: string[];
        readmePreview?: string;
        suggestedInstallCommand?: string;
        suggestedMcpConfig?: Record<string, unknown>;
        suggestedTransport?: "remote" | "local" | "docker" | "unknown";
        suggestedRuntime?: "http" | "sse" | "node" | "python" | "docker" | "go" | "rust" | "binary" | "unknown";
        suggestedConfigSource?: "readme-json" | "readme-cli" | "package-json";
      };
    }>(
      "/api/experimental/marketplace/inspect",
      { method: "POST", body: JSON.stringify({ url }) },
      true,
    );
    return res.data;
  }

  async installMarketplaceItem(payload: {
    id: string;
    kind: "mcp" | "skill" | "plugin";
    url?: string;
    installCommand?: string;
    mcpConfig?: Record<string, unknown>;
    secrets?: { env?: Record<string, string>; headers?: Record<string, string> };
  }) {
    return this.request<{
      ok: boolean;
      kind: string;
      id: string;
      installCommand?: string;
      note?: string;
    }>(
      "/api/experimental/marketplace/install",
      { method: "POST", body: JSON.stringify(payload) },
      true,
    );
  }

  async uninstallMarketplaceItem(id: string) {
    return this.request<{ ok: boolean; removed: string }>(
      "/api/experimental/marketplace/uninstall",
      { method: "POST", body: JSON.stringify({ id }) },
      true,
    );
  }

  // Dedicated Skills Library (next22.md Phase 3 — separate from MCP & Plugins)
  async getSkillsCatalog(
    params: {
      q?: string;
      filter?: "all" | "official" | "single" | "pack" | "workflow" | "installed";
      limit?: number;
      cursor?: string;
      refresh?: boolean;
    } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.filter && params.filter !== "all") qs.set("filter", params.filter);
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.refresh) qs.set("refresh", "1");
    const res = await this.request<{
      data: {
        items: Array<{
          id: string;
          name: string;
          description: string;
          source: string;
          sources: string[];
          url: string;
          repoSlug: string;
          skillPath?: string;
          format: "single" | "pack";
          category?: string;
          stars?: number;
          verified?: boolean;
          androidReady: boolean;
          requiredBins?: string[];
          envHints?: string[];
          updatedAt?: string;
          installCommand?: string;
        }>;
        directories: Array<{
          id: string;
          name: string;
          url: string;
          notes: string;
          official?: boolean;
        }>;
        officialLive: boolean;
        githubLive: boolean;
        awesomeLive: boolean;
        npmLive: boolean;
        installedSlugs: string[];
        totalItems: number;
        sourceCounts: {
          official: number;
          github: number;
          awesome: number;
          npm: number;
          seed: number;
        };
        nextCursor?: string;
      };
    }>(`/api/experimental/skills-library/catalog?${qs.toString()}`, {}, true);
    return res.data;
  }

  async inspectSkillItem(url: string, skillPath?: string) {
    const res = await this.request<{
      data: {
        url: string;
        repoSlug?: string;
        skillPath?: string;
        branch?: string;
        format: "single" | "pack";
        fileType: "SKILL.md" | "README.md" | "none";
        frontmatter?: {
          name?: string;
          description?: string;
          license?: string;
          triggers?: string[];
          allowedTools?: string[];
          bodyPreview: string;
          requiredBins: string[];
          envHints: string[];
          rawFrontmatter?: string;
        };
        summary: string;
        preview: string;
        envHints: string[];
        requiredBins: string[];
        installMode: "direct" | "pack";
        installCommand?: string;
        rawDownloadUrl?: string;
        warning: string;
      };
    }>(
      "/api/experimental/skills-library/inspect",
      { method: "POST", body: JSON.stringify({ url, ...(skillPath ? { skillPath } : {}) }) },
      true,
    );
    return res.data;
  }

  async installSkillItem(payload: {
    id?: string;
    name?: string;
    url?: string;
    repoSlug?: string;
    skillPath?: string;
    branch?: string;
    format?: "single" | "pack";
  }) {
    return this.request<{
      ok: boolean;
      mode: "direct" | "pack";
      id?: string;
      path?: string;
      installCommand?: string;
      note?: string;
      error?: string;
    }>(
      "/api/experimental/skills-library/install",
      { method: "POST", body: JSON.stringify(payload) },
      true,
    );
  }

  async uninstallSkillItem(id: string) {
    return this.request<{ ok: boolean; removed?: string; path?: string; error?: string }>(
      "/api/experimental/skills-library/uninstall",
      { method: "POST", body: JSON.stringify({ id }) },
      true,
    );
  }

  // Dedicated Plugins Library (next22.md Phase 5 — separate from MCP & Skills)
  async getPluginsCatalog(
    params: {
      q?: string;
      filter?: "all" | "native" | "official" | "reusable" | "installed";
      limit?: number;
      cursor?: string;
      refresh?: boolean;
    } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.filter && params.filter !== "all") qs.set("filter", params.filter);
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.refresh) qs.set("refresh", "1");
    const res = await this.request<{
      data: {
        items: Array<{
          id: string;
          name: string;
          description: string;
          source: string;
          sources: string[];
          url: string;
          packageName?: string;
          version?: string;
          compatibility: "native" | "reusable-only";
          compatNote?: string;
          category?: string;
          stars?: number;
          verified?: boolean;
          envHints?: string[];
          updatedAt?: string;
          installSpec?: string;
        }>;
        directories: Array<{
          id: string;
          name: string;
          url: string;
          notes: string;
          compatibility: "native" | "reusable-only";
          official?: boolean;
        }>;
        awesomeLive: boolean;
        githubLive: boolean;
        npmLive: boolean;
        reusableLive: boolean;
        installedSpecs: string[];
        totalItems: number;
        sourceCounts: {
          awesome: number;
          github: number;
          npm: number;
          reusable: number;
        };
        nextCursor?: string;
      };
    }>(`/api/experimental/plugins-library/catalog?${qs.toString()}`, {}, true);
    return res.data;
  }

  async getLibraryIndexStatus() {
    const res = await this.request<{
      data: {
        ecosystems: Record<
          "mcp" | "skills" | "plugins" | "agents" | "tools",
          {
            ecosystem: "mcp" | "skills" | "plugins" | "agents" | "tools";
            count: number;
            lastFullSyncAt: number;
            lastIncrementalSyncAt: number;
            lastSyncAt: number;
            lastPushedCursor?: string;
            syncing: boolean;
            sourceCounts: Record<string, number>;
            lastError?: string;
          }
        >;
        totalCount: number;
        anySyncing: boolean;
        lastSyncAt: number;
      };
    }>("/api/experimental/library/index-status", {}, true);
    return res.data;
  }

  async triggerLibrarySync(ecosystem: "all" | "mcp" | "skills" | "plugins" | "agents" | "tools" = "all") {
    const res = await this.request<{
      ok: boolean;
      data: {
        ecosystems: Record<
          "mcp" | "skills" | "plugins" | "agents" | "tools",
          {
            ecosystem: "mcp" | "skills" | "plugins" | "agents" | "tools";
            count: number;
            lastFullSyncAt: number;
            lastIncrementalSyncAt: number;
            lastSyncAt: number;
            lastPushedCursor?: string;
            syncing: boolean;
            sourceCounts: Record<string, number>;
            lastError?: string;
          }
        >;
        totalCount: number;
        anySyncing: boolean;
        lastSyncAt: number;
      };
    }>(
      "/api/experimental/library/sync",
      { method: "POST", body: JSON.stringify({ ecosystem, force: true }) },
      true,
    );
    return res.data;
  }

  async getAgentsCatalog(
    params: { q?: string; filter?: string; limit?: number; cursor?: string; refresh?: boolean } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.filter && params.filter !== "all") qs.set("filter", params.filter);
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.refresh) qs.set("refresh", "1");
    const res = await this.request<{
      data: {
        items: Array<{
          id: string;
          name: string;
          description: string;
          source: string;
          sources: string[];
          url: string;
          repoSlug: string;
          filePath?: string;
          format: "agents-md" | "subagent" | "persona";
          category?: string;
          stars?: number;
          verified?: boolean;
          estTokens?: number;
          modelHint?: string;
          toolsHint?: string[];
          updatedAt?: string;
        }>;
        directories: Array<{ id: string; name: string; url: string; notes: string; official?: boolean }>;
        awesomeLive: boolean;
        githubLive: boolean;
        officialLive: boolean;
        installedSlugs: string[];
        totalItems: number;
        sourceCounts: { official: number; awesome: number; github: number };
        nextCursor?: string;
      };
    }>(`/api/experimental/agents-library/catalog?${qs.toString()}`, {}, true);
    return res.data;
  }

  async inspectAgentItem(url: string, filePath?: string) {
    const res = await this.request<{
      data: {
        url: string;
        repoSlug?: string;
        filePath?: string;
        branch?: string;
        fileType: "AGENTS.md" | "agent.md" | "README.md" | "preset" | "none";
        role?: string;
        modelHint?: string;
        toolsHint: string[];
        estTokens: number;
        preview: string;
        warning: string;
      };
    }>(
      "/api/experimental/agents-library/inspect",
      { method: "POST", body: JSON.stringify({ url, ...(filePath ? { filePath } : {}) }) },
      true,
    );
    return res.data;
  }

  async installAgentItem(payload: {
    id?: string;
    name?: string;
    url?: string;
    repoSlug?: string;
    filePath?: string;
    branch?: string;
  }) {
    return this.request<{
      ok: boolean;
      id?: string;
      path?: string;
      estTokens?: number;
      error?: string;
    }>(
      "/api/experimental/agents-library/install",
      { method: "POST", body: JSON.stringify(payload) },
      true,
    );
  }

  async uninstallAgentItem(id: string) {
    return this.request<{ ok: boolean; removed?: string; error?: string }>(
      "/api/experimental/agents-library/uninstall",
      { method: "POST", body: JSON.stringify({ id }) },
      true,
    );
  }

  async getToolsLibraryCatalog(
    params: { q?: string; filter?: string; refresh?: boolean } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.filter && params.filter !== "all") qs.set("filter", params.filter);
    if (params.refresh) qs.set("refresh", "1");
    const res = await this.request<{
      data: {
        items: Array<{
          id: string;
          name: string;
          description: string;
          kind: "cli" | "builtin" | "deferred";
          source: string;
          sources: string[];
          url?: string;
          binary?: string;
          pkgName?: string;
          replaces?: string;
          category?: string;
          installed: boolean;
          installable: boolean;
          estTokens?: number;
        }>;
        awesomeLive: boolean;
        totalItems: number;
        sourceCounts: { cli: number; builtin: number; deferred: number; installed: number };
      };
    }>(`/api/experimental/tools-library/catalog?${qs.toString()}`, {}, true);
    return res.data;
  }

  async installAllowlistedTool(pkg: string) {
    return this.request<{
      ok: boolean;
      pkg?: string;
      binary?: string;
      installed?: boolean;
      output?: string;
      error?: string;
    }>(
      "/api/experimental/tools-library/install",
      { method: "POST", body: JSON.stringify({ pkg }) },
      true,
    );
  }

  async inspectPluginItem(url: string, packageName?: string) {
    const res = await this.request<{
      data: {
        url: string;
        packageName?: string;
        version?: string;
        compatibility: "native" | "reusable-only";
        compatNote?: string;
        packageJson?: {
          name?: string;
          version?: string;
          description?: string;
          main?: string;
          exports?: unknown;
          peerDependencies?: Record<string, string>;
          dependencies?: Record<string, string>;
          keywords?: string[];
          license?: string;
        };
        readmePreview: string;
        envHints: string[];
        installSpec?: string;
        warning: string;
      };
    }>(
      "/api/experimental/plugins-library/inspect",
      { method: "POST", body: JSON.stringify({ url, ...(packageName ? { packageName } : {}) }) },
      true,
    );
    return res.data;
  }

  async installPluginItem(payload: { packageName?: string; installSpec?: string; package?: string }) {
    return this.request<{
      ok: boolean;
      package?: string;
      alreadyInstalled?: boolean;
      restartRequired?: boolean;
      error?: string;
    }>(
      "/api/experimental/plugins-library/install",
      { method: "POST", body: JSON.stringify(payload) },
      true,
    );
  }

  async uninstallPluginItem(pkg: string) {
    return this.request<{
      ok: boolean;
      removed?: string;
      restartRequired?: boolean;
      error?: string;
    }>(
      "/api/experimental/plugins-library/uninstall",
      { method: "POST", body: JSON.stringify({ package: pkg }) },
      true,
    );
  }

  async updatePluginItems(targets: string[]) {
    return this.request<{
      ok: boolean;
      updated?: string[];
      restartRequired?: boolean;
      error?: string;
    }>(
      "/api/experimental/plugins-library/update",
      { method: "POST", body: JSON.stringify({ targets }) },
      true,
    );
  }

  // Token-efficiency defaults & lean global AGENTS.md (Phase 7)
  async getEfficiencyConfig() {
    const res = await this.request<{
      data: {
        auto: boolean;
        background: boolean;
        keepTokens: number;
        buffer: string;
        maxSteps: number;
        compactionModel: string;
        agentsMd: string;
        agentsMdLines: number;
        agentsMdPath: string;
      };
    }>("/api/experimental/efficiency", {}, true);
    return res.data;
  }

  async saveEfficiencyConfig(payload: {
    auto?: boolean;
    background?: boolean;
    keepTokens?: number;
    buffer?: string;
    maxSteps?: number;
    compactionModel?: string;
    agentsMd?: string;
  }) {
    const res = await this.request<{
      data: {
        auto: boolean;
        background: boolean;
        keepTokens: number;
        buffer: string;
        maxSteps: number;
        compactionModel: string;
        agentsMd: string;
        agentsMdLines: number;
        agentsMdPath: string;
      };
    }>(
      "/api/experimental/efficiency",
      { method: "PUT", body: JSON.stringify(payload) },
      true,
    );
    return res.data;
  }

  // Phase 8: Permission mode & Git branch switcher
  async getPermissionMode(): Promise<"full" | "ask" | "readonly"> {
    const res = await this.request<{ data: { mode: "full" | "ask" | "readonly" } }>(
      "/api/experimental/permission-mode",
      {},
      true,
    );
    return res.data.mode;
  }

  async setPermissionMode(
    mode: "full" | "ask" | "readonly",
    options?: { clearSavedAllows?: boolean },
  ): Promise<"full" | "ask" | "readonly"> {
    const res = await this.request<{ data: { mode: "full" | "ask" | "readonly" } }>(
      "/api/experimental/permission-mode",
      {
        method: "PUT",
        body: JSON.stringify(
          options?.clearSavedAllows ? { mode, clearSavedAllows: true } : { mode },
        ),
      },
      true,
    );
    return res.data.mode;
  }

  async getGitBranches(): Promise<{
    isRepo: boolean;
    current: string;
    branches: string[];
    dirty: boolean;
  }> {
    const res = await this.request<{
      data: { isRepo: boolean; current: string; branches: string[]; dirty: boolean };
    }>("/api/experimental/git/branches", {}, true);
    return res.data;
  }

  async checkoutGitBranch(branch: string, create = false): Promise<{ ok: boolean; current: string }> {
    const res = await this.request<{ data: { ok: boolean; current: string } }>(
      "/api/experimental/git/checkout",
      { method: "POST", body: JSON.stringify({ branch, create }) },
      true,
    );
    return res.data;
  }

  async runShellJob(
    command: string,
    id?: string,
  ): Promise<{ id: string; command: string; exitCode: number; stdout: string; stderr: string; killed: boolean }> {
    const res = await this.request<{
      data: { id: string; command: string; exitCode: number; stdout: string; stderr: string; killed: boolean };
    }>(
      "/api/experimental/shell/run",
      { method: "POST", body: JSON.stringify({ command, id }) },
      true,
    );
    return res.data;
  }

  async killShellJob(id?: string): Promise<{ ok: boolean; killed: number }> {
    const res = await this.request<{ data: { ok: boolean; killed: number } }>(
      "/api/experimental/shell/kill",
      { method: "POST", body: JSON.stringify(id ? { id } : {}) },
      true,
    );
    return res.data;
  }

  // next7.md Phase 1: Built-in freecode-core MCP server diagnostics
  async getCoreMcpStatus(): Promise<{
    server: string;
    protocolVersion: string;
    path: string;
    tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
    sseClients: number;
  }> {
    const res = await this.request<{
      data: {
        server: string;
        protocolVersion: string;
        path: string;
        tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
        sseClients: number;
      };
    }>("/api/experimental/core/status", {}, true);
    return res.data;
  }

  // next7.md Phase 2: Deferred MCP tool_search & token savings
  async getToolSearchStatus(): Promise<{
    deferredServers: Array<{
      name: string;
      type: "remote" | "local";
      toolCount: number;
      estTotalTokens: number;
      updatedAt: number;
    }>;
    eagerServers: string[];
    indexedToolCount: number;
    loadedTools: Array<{ server: string; tool: string; summary: string; estTokens: number }>;
    savedTokensEst: number;
  }> {
    const res = await this.request<{
      data: {
        deferredServers: Array<{
          name: string;
          type: "remote" | "local";
          toolCount: number;
          estTotalTokens: number;
          updatedAt: number;
        }>;
        eagerServers: string[];
        indexedToolCount: number;
        loadedTools: Array<{ server: string; tool: string; summary: string; estTokens: number }>;
        savedTokensEst: number;
      };
    }>("/api/experimental/tool-search/status", {}, true);
    return res.data;
  }

  async setMcpServerDeferred(name: string, deferred: boolean) {
    const res = await this.request<{ data: Record<string, unknown> }>(
      "/api/experimental/tool-search/defer",
      { method: "POST", body: JSON.stringify({ name, deferred }) },
      true,
    );
    return res.data;
  }

  async refreshDeferredToolIndex(name?: string) {
    const res = await this.request<{ data: Record<string, unknown> }>(
      "/api/experimental/tool-search/refresh",
      { method: "POST", body: JSON.stringify(name ? { name } : {}) },
      true,
    );
    return res.data;
  }

  async queryDeferredTools(query: string, server?: string, limit = 12): Promise<
    Array<{
      server: string;
      tool: string;
      summary: string;
      inputSchema: Record<string, unknown>;
      estTokens: number;
      score: number;
    }>
  > {
    const res = await this.request<{
      data: {
        matches: Array<{
          server: string;
          tool: string;
          summary: string;
          inputSchema: Record<string, unknown>;
          estTokens: number;
          score: number;
        }>;
      };
    }>("/api/experimental/tool-search/query", {
      method: "POST",
      body: JSON.stringify({ query, server, limit }),
    }, true);
    return res.data.matches ?? [];
  }

  async unloadDeferredTools() {
    const res = await this.request<{ data: Record<string, unknown> }>(
      "/api/experimental/tool-search/loaded",
      { method: "DELETE" },
      true,
    );
    return res.data;
  }

  // next7.md Phase 3: Cross-session memory_* CRUD
  async listMemoryFiles(): Promise<{
    rootDir: string;
    files: Array<{ name: string; title: string; sizeBytes: number; estTokens: number; updatedAt: number }>;
    totalBytes: number;
    maxTotalBytes: number;
    totalEstTokens: number;
  }> {
    const res = await this.request<{
      data: {
        rootDir: string;
        files: Array<{ name: string; title: string; sizeBytes: number; estTokens: number; updatedAt: number }>;
        totalBytes: number;
        maxTotalBytes: number;
        totalEstTokens: number;
      };
    }>("/api/experimental/memory", {}, true);
    return res.data;
  }

  async readMemoryFile(name: string): Promise<{
    name: string;
    content: string;
    sizeBytes: number;
    estTokens: number;
    updatedAt: number;
  }> {
    const res = await this.request<{
      data: { name: string; content: string; sizeBytes: number; estTokens: number; updatedAt: number };
    }>(`/api/experimental/memory/${encodeURIComponent(name)}`, {}, true);
    return res.data;
  }

  async writeMemoryFile(name: string, content: string): Promise<{ name: string; sizeBytes: number; totalBytes: number; updatedAt: number }> {
    const res = await this.request<{ data: { name: string; sizeBytes: number; totalBytes: number; updatedAt: number } }>(
      `/api/experimental/memory/${encodeURIComponent(name)}`,
      { method: "PUT", body: JSON.stringify({ content }) },
      true,
    );
    return res.data;
  }

  async appendMemoryFile(name: string, content: string): Promise<{ name: string; sizeBytes: number; totalBytes: number; updatedAt: number }> {
    const res = await this.request<{ data: { name: string; sizeBytes: number; totalBytes: number; updatedAt: number } }>(
      `/api/experimental/memory/${encodeURIComponent(name)}/append`,
      { method: "POST", body: JSON.stringify({ content }) },
      true,
    );
    return res.data;
  }

  async patchMemoryFile(name: string, old_str: string, new_str: string, replace_all = false) {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/memory/${encodeURIComponent(name)}`,
      { method: "PATCH", body: JSON.stringify({ old_str, new_str, replace_all }) },
      true,
    );
    return res.data;
  }

  async deleteMemoryFile(name: string) {
    const res = await this.request<{ data: { name: string; deleted: boolean; totalBytes: number } }>(
      `/api/experimental/memory/${encodeURIComponent(name)}`,
      { method: "DELETE" },
      true,
    );
    return res.data;
  }

  // next7.md Phase 4: present_files output cards + safe download
  async listPresentedFiles(sessionId: string): Promise<
    Array<{
      id: string;
      sessionID: string;
      path: string;
      name: string;
      title: string;
      description?: string;
      mime: string;
      sizeBytes: number;
      createdAt: number;
    }>
  > {
    const res = await this.request<{
      data: Array<{
        id: string;
        sessionID: string;
        path: string;
        name: string;
        title: string;
        description?: string;
        mime: string;
        sizeBytes: number;
        createdAt: number;
      }>;
    }>(`/api/experimental/session/${encodeURIComponent(sessionId)}/presented-files`, {}, true);
    return res.data ?? [];
  }

  async deletePresentedFile(sessionId: string, fileId: string) {
    const res = await this.request<{ data: { deleted: boolean; sessionID: string; id: string } }>(
      `/api/experimental/session/${encodeURIComponent(sessionId)}/presented-files/${encodeURIComponent(fileId)}`,
      { method: "DELETE" },
      true,
    );
    return res.data;
  }

  getDownloadFileUrl(filePath: string): string {
    return `${this.baseUrl}/api/experimental/file/download?path=${encodeURIComponent(filePath)}`;
  }

  async fetchPresentedFileText(filePath: string): Promise<string> {
    const headers = new Headers();
    if (this.authHeader) headers.set("Authorization", this.authHeader);
    const res = await fetch(this.getDownloadFileUrl(filePath), { headers });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
    }
    return await res.text();
  }

  async downloadPresentedFile(filePath: string, fileName: string): Promise<boolean> {
    const headers = new Headers();
    if (this.authHeader) headers.set("Authorization", this.authHeader);
    const res = await fetch(this.getDownloadFileUrl(filePath), { headers });
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  // next7.md Phase 5: ask_user_input interactive choice cards
  async listSessionPrompts(sessionId: string): Promise<
    Array<{
      id: string;
      sessionID: string;
      questions: Array<{
        id: string;
        prompt: string;
        options: Array<{ label: string; value: string; description?: string }>;
        multiSelect?: boolean;
        allowOther?: boolean;
      }>;
      answers: Record<string, string | string[]>;
      status: "pending" | "answered" | "dismissed" | "pending_async";
      createdAt: number;
      resolvedAt: number | null;
    }>
  > {
    const res = await this.request<{
      data: Array<{
        id: string;
        sessionID: string;
        questions: Array<{
          id: string;
          prompt: string;
          options: Array<{ label: string; value: string; description?: string }>;
          multiSelect?: boolean;
          allowOther?: boolean;
        }>;
        answers: Record<string, string | string[]>;
        status: "pending" | "answered" | "dismissed" | "pending_async";
        createdAt: number;
        resolvedAt: number | null;
      }>;
    }>(`/api/experimental/session/${encodeURIComponent(sessionId)}/prompts`, {}, true);
    return res.data ?? [];
  }

  async answerPrompt(promptId: string, answers: Record<string, string | string[]>) {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/prompt/${encodeURIComponent(promptId)}/answer`,
      { method: "POST", body: JSON.stringify({ answers }) },
      true,
    );
    return res.data;
  }

  async dismissPrompt(promptId: string) {
    const res = await this.request<{ data: Record<string, unknown> }>(
      `/api/experimental/prompt/${encodeURIComponent(promptId)}/dismiss`,
      { method: "POST", body: JSON.stringify({}) },
      true,
    );
    return res.data;
  }

  // next7.md Phase 6: On-demand ui_guide & AI marketplace suggestions
  async getUiGuide(topic: "mermaid" | "freecode-ui" | "all" = "all"): Promise<{
    topic: "mermaid" | "freecode-ui" | "all";
    markdown: string;
    estTokens: number;
  }> {
    const res = await this.request<{
      data: { topic: "mermaid" | "freecode-ui" | "all"; markdown: string; estTokens: number };
    }>(`/api/experimental/ui-guide?topic=${encodeURIComponent(topic)}`, {}, true);
    return res.data;
  }

  async listSessionSuggestions(sessionId: string): Promise<
    Array<{
      id: string;
      sessionID: string;
      kind: "mcp" | "skill" | "plugin";
      name: string;
      url: string;
      reason: string;
      installCommand?: string;
      mcpConfig?: Record<string, unknown>;
      createdAt: number;
    }>
  > {
    const res = await this.request<{
      data: Array<{
        id: string;
        sessionID: string;
        kind: "mcp" | "skill" | "plugin";
        name: string;
        url: string;
        reason: string;
        installCommand?: string;
        mcpConfig?: Record<string, unknown>;
        createdAt: number;
      }>;
    }>(`/api/experimental/session/${encodeURIComponent(sessionId)}/suggestions`, {}, true);
    return res.data ?? [];
  }

  async deleteSuggestion(id: string) {
    const res = await this.request<{ data: { deleted: boolean; id: string } }>(
      `/api/experimental/suggestions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      true,
    );
    return res.data;
  }

  // next8.md Phase 3: Root Workspace Registry, Directory Browser, Git Clone & Storage Sync
  async getWorkspaceState(): Promise<WorkspaceState> {
    const res = await this.request<{ data: WorkspaceState }>("/api/experimental/workspace", {}, true);
    return res.data;
  }

  async openWorkspace(input: { name?: string; path: string; createIfMissing?: boolean }): Promise<WorkspaceState> {
    const res = await this.request<{ data: WorkspaceState }>(
      "/api/experimental/workspace/open",
      { method: "POST", body: JSON.stringify(input) },
      true,
    );
    if (res.data?.activeRoot) this.setWorkspaceDir(res.data.activeRoot);
    return res.data;
  }

  async selectWorkspace(input: { id?: string; path?: string }): Promise<WorkspaceState> {
    const res = await this.request<{ data: WorkspaceState }>(
      "/api/experimental/workspace/select",
      { method: "POST", body: JSON.stringify(input) },
      true,
    );
    if (res.data?.activeRoot) this.setWorkspaceDir(res.data.activeRoot);
    return res.data;
  }

  async updateWorkspace(id: string, patch: { name?: string; pinned?: boolean }): Promise<WorkspaceState> {
    const res = await this.request<{ data: WorkspaceState }>(
      `/api/experimental/workspace/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
      true,
    );
    return res.data;
  }

  async deleteWorkspace(id: string): Promise<WorkspaceState> {
    const res = await this.request<{ data: WorkspaceState }>(
      `/api/experimental/workspace/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      true,
    );
    if (res.data?.activeRoot) this.setWorkspaceDir(res.data.activeRoot);
    return res.data;
  }

  async browseWorkspaceDirs(dirPath?: string): Promise<DirectoryBrowseResult> {
    const res = await this.request<{ data: DirectoryBrowseResult }>(
      "/api/experimental/workspace/browse",
      { method: "POST", body: JSON.stringify(dirPath ? { path: dirPath } : {}) },
      true,
    );
    return res.data;
  }

  async cloneRepository(input: { url: string; destDir: string; folderName?: string }): Promise<{
    ok: boolean;
    jobId?: string;
    repoName?: string;
    targetDir?: string;
    state?: WorkspaceState;
    error?: string;
    installHint?: string;
  }> {
    try {
      const res = await this.request<{
        data?: { ok: boolean; jobId?: string; repoName?: string; targetDir?: string; state?: WorkspaceState };
        ok?: boolean;
        error?: string;
        installHint?: string;
      }>(
        "/api/experimental/workspace/clone",
        { method: "POST", body: JSON.stringify(input) },
        true,
      );
      const out: {
        ok: boolean;
        jobId?: string;
        repoName?: string;
        targetDir?: string;
        state?: WorkspaceState;
        error?: string;
        installHint?: string;
      } = res.data ?? { ok: Boolean(res.ok), error: res.error, installHint: res.installHint };
      if (out.state?.activeRoot) this.setWorkspaceDir(out.state.activeRoot);
      return out;
    } catch (err) {
      const msg = (err as Error).message || "Clone failed";
      const jsonStart = msg.indexOf("{");
      if (jsonStart !== -1) {
        try {
          const parsed = JSON.parse(msg.slice(jsonStart)) as { error?: string; installHint?: string };
          return { ok: false, error: parsed.error || msg, installHint: parsed.installHint };
        } catch {
          // Fall through to raw message
        }
      }
      return { ok: false, error: msg };
    }
  }

  async markWelcomeCompleted(firstRunCompleted = true): Promise<WorkspaceState> {
    const res = await this.request<{ data: WorkspaceState }>(
      "/api/experimental/workspace/welcome-dismiss",
      { method: "POST", body: JSON.stringify({ firstRunCompleted }) },
      true,
    );
    return res.data;
  }

  async getStorageReportApi(): Promise<StorageStatusInfo> {
    const res = await this.request<{ data: StorageStatusInfo }>("/api/experimental/storage/status", {}, true);
    return res.data;
  }

  async syncStorageReportApi(report: StorageStatusInfo): Promise<StorageStatusInfo> {
    const res = await this.request<{ data: StorageStatusInfo }>(
      "/api/experimental/storage/status",
      { method: "POST", body: JSON.stringify(report) },
      true,
    );
    return res.data;
  }

  // next9.md Step 1: Zero-Token Memory DB status & settings
  async getMemoryDbStatus(): Promise<{
    rootDir: string;
    dbPath: string;
    journalMode: string;
    synchronous: number;
    fts5Ready: boolean;
    promptCharCap: number;
    bengaliFlagEnabled: boolean;
    mcpSyncEnabled: boolean;
    counts: {
      sessions: number;
      events: number;
      proposals: number;
      pendingProposals: number;
      entries: number;
      links: number;
      mcpOutbox: number;
    };
    scopes: string[];
  }> {
    const res = await this.request<{
      data: {
        rootDir: string;
        dbPath: string;
        journalMode: string;
        synchronous: number;
        fts5Ready: boolean;
        promptCharCap: number;
        bengaliFlagEnabled: boolean;
        mcpSyncEnabled: boolean;
        counts: {
          sessions: number;
          events: number;
          proposals: number;
          pendingProposals: number;
          entries: number;
          links: number;
          mcpOutbox: number;
        };
        scopes: string[];
      };
    }>("/api/experimental/memory/db/status", {}, true);
    return res.data;
  }

  async updateMemoryDbSettings(patch: {
    promptCharCap?: number;
    bengaliFlagEnabled?: boolean;
    mcpSyncEnabled?: boolean;
  }) {
    const res = await this.request<{ data: Record<string, unknown> }>(
      "/api/experimental/memory/db/settings",
      { method: "PUT", body: JSON.stringify(patch) },
      true,
    );
    return res.data;
  }

  // next9.md Step 2: Raw verbatim session event logging (no secret removal)
  async logMemoryEvent(input: {
    sessionID?: string;
    projectPath?: string;
    kind: "user" | "assistant" | "command" | "output" | "error";
    content: string;
    exitCode?: number | null;
  }): Promise<{ id: number; sessionId: number }> {
    const res = await this.request<{ data: { id: number; sessionId: number } }>(
      "/api/experimental/memory/events",
      { method: "POST", body: JSON.stringify(input) },
      true,
    );
    return res.data;
  }

  async listMemoryEvents(opts?: { sessionID?: string; kind?: string; limit?: number }): Promise<
    Array<{
      id: number;
      sessionId: number;
      sessionExternalId?: string;
      kind: "user" | "assistant" | "command" | "output" | "error";
      content: string;
      exitCode: number | null;
      createdAt: number;
    }>
  > {
    const qs = new URLSearchParams();
    if (opts?.sessionID) qs.set("sessionID", opts.sessionID);
    if (opts?.kind) qs.set("kind", opts.kind);
    if (opts?.limit) qs.set("limit", String(opts.limit));
    const q = qs.toString();
    const res = await this.request<{
      data: Array<{
        id: number;
        sessionId: number;
        sessionExternalId?: string;
        kind: "user" | "assistant" | "command" | "output" | "error";
        content: string;
        exitCode: number | null;
        createdAt: number;
      }>;
    }>(`/api/experimental/memory/events${q ? `?${q}` : ""}`, {}, true);
    return res.data ?? [];
  }

  // next9.md Step 3: /remember, scoped memory entries, hard rules & file cap -> proposals
  async rememberMemory(input: {
    command?: string;
    text?: string;
    scope?: string;
    scopeKey?: string;
    hard?: boolean;
    pinned?: boolean;
    aliases?: string;
    tags?: string;
  }) {
    return await this.request<{
      ok: boolean;
      queuedAsProposal?: boolean;
      proposalId?: number;
      overflow?: boolean;
      error?: string;
      entry?: { id: number; scope: string; scopeKey: string; content: string };
    }>("/api/experimental/memory/remember", { method: "POST", body: JSON.stringify(input) }, true);
  }

  async listMemoryEntries(opts?: { scope?: string; scopeKey?: string; limit?: number }) {
    const qs = new URLSearchParams();
    if (opts?.scope) qs.set("scope", opts.scope);
    if (opts?.scopeKey) qs.set("scopeKey", opts.scopeKey);
    if (opts?.limit) qs.set("limit", String(opts.limit));
    const q = qs.toString();
    const res = await this.request<{
      data: Array<{
        id: number;
        scope: string;
        scopeKey: string;
        title: string;
        aliases: string;
        tags: string;
        content: string;
        pinned: boolean;
        createdAt: number;
      }>;
    }>(`/api/experimental/memory/entries${q ? `?${q}` : ""}`, {}, true);
    return res.data ?? [];
  }

  async moveMemoryEntry(id: number, scope: string, scopeKey = "") {
    const res = await this.request<{ data: { ok: boolean; scope: string; scopeKey: string } }>(
      `/api/experimental/memory/entries/${id}/move`,
      { method: "POST", body: JSON.stringify({ scope, scopeKey }) },
      true,
    );
    return res.data;
  }

  async listHardRules(): Promise<string[]> {
    const res = await this.request<{ data: { rules: string[] } }>(
      "/api/experimental/memory/hard-rules",
      {},
      true,
    );
    return res.data?.rules ?? [];
  }

  // next9.md Step 4: Offline FTS5 /search across memory & raw history
  async searchMemoryAndHistory(opts: { q: string; scope?: string; scopeKey?: string; limit?: number }) {
    const qs = new URLSearchParams({ q: opts.q });
    if (opts.scope) qs.set("scope", opts.scope);
    if (opts.scopeKey) qs.set("scopeKey", opts.scopeKey);
    if (opts.limit) qs.set("limit", String(opts.limit));
    const res = await this.request<{
      data: {
        query: string;
        memoryHits: Array<{ id: number; scope: string; scopeKey: string; title: string; content: string; rank: number }>;
        eventHits: Array<{ id: number; kind: string; content: string; exitCode: number | null; rank: number }>;
      };
    }>(`/api/experimental/memory/search?${qs.toString()}`, {}, true);
    return res.data;
  }

  // next9.md Step 5: Prompt loader, partial retrieval links & Bengali-script reply check
  async getMemoryPromptContext(input: {
    query: string;
    activeScopes?: Array<{ scope: string; scopeKey?: string }>;
    projectPath?: string;
  }) {
    const res = await this.request<{
      data: {
        text: string;
        charCount: number;
        capChars: number;
        hardRulesCount: number;
        loadedEntryIds: number[];
        expandedLinkIds: number[];
      };
    }>("/api/experimental/memory/prompt-context", { method: "POST", body: JSON.stringify(input) }, true);
    return res.data;
  }

  async linkMemoryEntries(fromId: number, toId: number, kind: "requires" | "related" = "requires") {
    const res = await this.request<{ data: { ok: boolean } }>(
      "/api/experimental/memory/links",
      { method: "POST", body: JSON.stringify({ fromId, toId, kind }) },
      true,
    );
    return res.data;
  }

  // next9.md Step 6: Manual /skill save <name> from session commands
  async saveSkillFromSession(input: { name: string; sessionID?: string; description?: string; scope?: string; scopeKey?: string }) {
    const res = await this.request<{
      data: { ok: boolean; name?: string; path?: string; commandCount?: number; error?: string };
    }>("/api/experimental/memory/skills/save", { method: "POST", body: JSON.stringify(input) }, true);
    return res.data;
  }

  // next9.md Step 7: Memory proposals queue & approval actions
  async listMemoryProposals(status: "pending" | "approved" | "rejected" | "all" = "all", limit = 50) {
    const qs = new URLSearchParams({ status, limit: String(limit) });
    const res = await this.request<{
      data: Array<{
        id: number;
        sessionId: number | null;
        target: "memory" | "user" | "skill";
        scope: string;
        scopeKey: string;
        content: string;
        status: "pending" | "approved" | "rejected";
        createdAt: number;
      }>;
    }>(`/api/experimental/memory/proposals?${qs.toString()}`, {}, true);
    return res.data ?? [];
  }

  async approveMemoryProposal(id: number) {
    const res = await this.request<{
      data: { ok: boolean; savedEntryId?: number; savedSkillPath?: string; error?: string };
    }>(`/api/experimental/memory/proposals/${encodeURIComponent(String(id))}/approve`, { method: "POST" }, true);
    return res.data;
  }

  async rejectMemoryProposal(id: number) {
    const res = await this.request<{
      data: { ok: boolean; error?: string };
    }>(`/api/experimental/memory/proposals/${encodeURIComponent(String(id))}/reject`, { method: "POST" }, true);
    return res.data;
  }

  // next9.md Step 8: Git history & /memory undo
  async getMemoryHistory(limit = 20) {
    const res = await this.request<{
      data: {
        ok: boolean;
        gitAvailable: boolean;
        commits: Array<{ hash: string; shortHash: string; message: string; timestamp: number }>;
        error?: string;
      };
    }>(`/api/experimental/memory/history?limit=${encodeURIComponent(String(limit))}`, {}, true);
    return res.data;
  }

  async undoMemoryChange() {
    const res = await this.request<{
      data: {
        ok: boolean;
        gitAvailable: boolean;
        revertedHash?: string;
        revertedMessage?: string;
        currentHash?: string;
        error?: string;
      };
    }>("/api/experimental/memory/undo", { method: "POST" }, true);
    return res.data;
  }

  // next9.md Step 10: Durability & backup/restore
  async getMemoryBackupStatus() {
    const res = await this.request<{
      data: {
        defaultBackupDir: string;
        lastBackupAt: number | null;
        lastBackupPath: string | null;
        dueForDailyBackup: boolean;
      };
    }>("/api/experimental/memory/backup/status", {}, true);
    return res.data;
  }

  async exportMemoryBackup(destDir?: string) {
    const res = await this.request<{
      data: {
        ok: boolean;
        backupDir?: string;
        manifestPath?: string;
        fileCount?: number;
        dbSha256?: string;
        createdAt?: number;
        error?: string;
      };
    }>("/api/experimental/memory/backup", { method: "POST", body: JSON.stringify({ destDir }) }, true);
    return res.data;
  }

  async restoreMemoryBackup(backupPath?: string) {
    const res = await this.request<{
      data: {
        ok: boolean;
        backupDir?: string;
        restoredFiles?: number;
        integrityCheck?: string;
        counts?: { sessions: number; events: number; proposals: number; entries: number };
        error?: string;
      };
    }>("/api/experimental/memory/restore", { method: "POST", body: JSON.stringify({ backupPath }) }, true);
    return res.data;
  }

  // next9.md Step 11 (optional): Local loopback-only model review
  async getLocalReviewSettings() {
    const res = await this.request<{
      data: { enabled: boolean; endpoint: string; model: string };
    }>("/api/experimental/memory/local-review/settings", {}, true);
    return res.data;
  }

  async updateLocalReviewSettings(patch: { enabled?: boolean; endpoint?: string; model?: string }) {
    const res = await this.request<{
      data: { enabled: boolean; endpoint: string; model: string };
    }>("/api/experimental/memory/local-review/settings", { method: "PUT", body: JSON.stringify(patch) }, true);
    return res.data;
  }

  async runLocalSessionReview(input?: { sessionID?: string; endpoint?: string; model?: string }) {
    const res = await this.request<{
      data: {
        ok: boolean;
        offlineServerUnavailable?: boolean;
        createdProposals: Array<{ id: number; target: string; scope: string; content: string }>;
        error?: string;
      };
    }>("/api/experimental/memory/local-review/run", { method: "POST", body: JSON.stringify(input || {}) }, true);
    return res.data;
  }

  // next9.md Optional Memory MCP (`mcp_outbox`)
  async getMemoryMcpConfig() {
    const res = await this.request<{
      data: { enabled: boolean; server: string; allowedScopes: string[]; isRemote: boolean };
    }>("/api/experimental/memory/mcp/config", {}, true);
    return res.data;
  }

  async updateMemoryMcpConfig(patch: {
    enabled?: boolean;
    server?: string;
    allowedScopes?: string[];
    isRemote?: boolean;
  }) {
    const res = await this.request<{
      data: { enabled: boolean; server: string; allowedScopes: string[]; isRemote: boolean };
    }>("/api/experimental/memory/mcp/config", { method: "PUT", body: JSON.stringify(patch) }, true);
    return res.data;
  }

  async listMcpOutbox() {
    const res = await this.request<{
      data: Array<{ id: number; entryId: number; server: string; attempts: number; createdAt: number }>;
    }>("/api/experimental/memory/mcp/outbox", {}, true);
    return res.data ?? [];
  }

  async getMemoryMcpStatus(server?: string) {
    const qs = server ? `?server=${encodeURIComponent(server)}` : "";
    const res = await this.request<{
      data: {
        status: "connected" | "missing" | "offline" | "unsupported";
        server: string;
        source?: "mcp" | "x_freecode_deferred_mcp";
        saveTool: string | null;
        searchTool: string | null;
        isRemote: boolean;
        error?: string;
      };
    }>(`/api/experimental/memory/mcp/status${qs}`, {}, true);
    return res.data;
  }

  async flushMcpOutbox(server?: string) {
    const res = await this.request<{
      data: {
        ok: boolean;
        sent: number;
        failed: number;
        deadLetter: number;
        remaining: number;
        serverStatus: "connected" | "missing" | "offline" | "unsupported";
      };
    }>("/api/experimental/memory/mcp/flush", { method: "POST", body: JSON.stringify({ server }) }, true);
    return res.data;
  }

  // next11.md Phase 4: Standalone proot Virtual-Termux runtime mode
  async getRuntimeMode() {
    const res = await this.request<{
      data: {
        version: number;
        mode: "virtual-termux" | "native-fast";
        noSeccomp: boolean;
        prootAvailable: boolean;
        vtermAvailable: boolean;
        probeOk: boolean;
        innerPrefix: string;
        activeRoot: string;
        updatedAt: number;
        error?: string;
      };
    }>("/api/experimental/runtime/mode", {}, true);
    return res.data;
  }

  async setRuntimeMode(patch: { mode: "virtual-termux" | "native-fast"; noSeccomp?: boolean }) {
    const res = await this.request<{
      data: {
        version: number;
        mode: "virtual-termux" | "native-fast";
        noSeccomp: boolean;
        prootAvailable: boolean;
        vtermAvailable: boolean;
        probeOk: boolean;
        innerPrefix: string;
        activeRoot: string;
        updatedAt: number;
        error?: string;
      };
    }>("/api/experimental/runtime/mode", { method: "PUT", body: JSON.stringify(patch) }, true);
    return res.data;
  }

  // next12.md Phase 4: Shared Screenshot-3 bash prompt & clean ls style sync
  async getTerminalStyle() {
    const res = await this.request<{
      data: {
        version: number;
        promptStyle: "powerline" | "classic";
        nerdFontIcons: boolean;
        cleanLs: boolean;
        lsColumnOrder: "name-size-date";
        updatedAt: number;
      };
    }>("/api/experimental/terminal/style", {}, true);
    return res.data;
  }

  async setTerminalStyle(patch: {
    promptStyle?: "powerline" | "classic";
    nerdFontIcons?: boolean;
    cleanLs?: boolean;
  }) {
    const res = await this.request<{
      data: {
        version: number;
        promptStyle: "powerline" | "classic";
        nerdFontIcons: boolean;
        cleanLs: boolean;
        lsColumnOrder: "name-size-date";
        updatedAt: number;
      };
    }>("/api/experimental/terminal/style", { method: "PUT", body: JSON.stringify(patch) }, true);
    return res.data;
  }

  async getHaptics(): Promise<{
    version: number;
    intensity: "off" | "light" | "medium" | "strong";
    updatedAt: number;
  }> {
    const res = await this.request<{
      data: {
        version: number;
        intensity: "off" | "light" | "medium" | "strong";
        updatedAt: number;
      };
    }>("/api/experimental/haptics", {}, true);
    return res.data;
  }

  async setHaptics(intensity: "off" | "light" | "medium" | "strong"): Promise<{
    version: number;
    intensity: "off" | "light" | "medium" | "strong";
    updatedAt: number;
  }> {
    const res = await this.request<{
      data: {
        version: number;
        intensity: "off" | "light" | "medium" | "strong";
        updatedAt: number;
      };
    }>("/api/experimental/haptics", { method: "PUT", body: JSON.stringify({ intensity }) }, true);
    return res.data;
  }

  // next19.md Phase 2: Unified GitHub Auth Vault
  async getGithubAuthStatus(): Promise<import("../types/opencode").GithubAuthStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GithubAuthStatusSnapshot;
    }>("/api/experimental/github/auth/status", {}, true);
    return res.data;
  }

  async setGithubOauthClientId(
    clientId: string,
  ): Promise<import("../types/opencode").GithubAuthStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GithubAuthStatusSnapshot;
    }>("/api/experimental/github/auth/client-id", {
      method: "PUT",
      body: JSON.stringify({ clientId }),
    });
    return res.data;
  }

  async startGithubDeviceFlow(
    clientId?: string,
  ): Promise<import("../types/opencode").GithubDeviceFlowStartResult> {
    const res = await this.request<{
      data: import("../types/opencode").GithubDeviceFlowStartResult;
    }>("/api/experimental/github/auth/device/start", {
      method: "POST",
      body: JSON.stringify(clientId ? { clientId } : {}),
    });
    return res.data;
  }

  async pollGithubDeviceFlow(
    flowId: string,
  ): Promise<import("../types/opencode").GithubDeviceFlowPollResult> {
    const res = await this.request<{
      data: import("../types/opencode").GithubDeviceFlowPollResult;
    }>(`/api/experimental/github/auth/device/status?flowId=${encodeURIComponent(flowId)}`);
    return res.data;
  }

  async cancelGithubDeviceFlow(flowId: string): Promise<void> {
    await this.request("/api/experimental/github/auth/device/cancel", {
      method: "POST",
      body: JSON.stringify({ flowId }),
    });
  }

  async loginGithubWithPat(
    token: string,
  ): Promise<import("../types/opencode").GithubAuthStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GithubAuthStatusSnapshot;
    }>("/api/experimental/github/auth/pat", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    return res.data;
  }

  async importGithubFromGhCli(): Promise<import("../types/opencode").GithubAuthStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GithubAuthStatusSnapshot;
    }>("/api/experimental/github/auth/import-gh", { method: "POST" });
    return res.data;
  }

  async switchGithubAccount(
    accountId: string,
  ): Promise<import("../types/opencode").GithubAuthStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GithubAuthStatusSnapshot;
    }>("/api/experimental/github/auth/switch", {
      method: "POST",
      body: JSON.stringify({ accountId }),
    });
    return res.data;
  }

  async logoutGithub(
    clearGhCli = false,
  ): Promise<import("../types/opencode").GithubAuthStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GithubAuthStatusSnapshot;
    }>("/api/experimental/github/auth/logout", {
      method: "POST",
      body: JSON.stringify({ clearGhCli }),
    });
    return res.data;
  }

  // next19.md Phase 3: Safe Local Git API
  async getGitStatus(): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/status", {}, true);
    return res.data;
  }

  async getGitDiff(
    filePath: string,
    staged: boolean,
  ): Promise<import("../types/opencode").GitDiffResult> {
    const q = new URLSearchParams({ path: filePath, staged: staged ? "1" : "0" });
    const res = await this.request<{
      data: import("../types/opencode").GitDiffResult;
    }>(`/api/experimental/git/diff?${q.toString()}`);
    return res.data;
  }

  async stageGitPaths(
    paths: string[] | "all",
  ): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/stage", {
      method: "POST",
      body: JSON.stringify(paths === "all" ? { all: true } : { paths }),
    });
    return res.data;
  }

  async unstageGitPaths(
    paths: string[] | "all",
  ): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/unstage", {
      method: "POST",
      body: JSON.stringify(paths === "all" ? { all: true } : { paths }),
    });
    return res.data;
  }

  async discardGitPaths(
    paths: string[],
  ): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/discard", {
      method: "POST",
      body: JSON.stringify({ paths }),
    });
    return res.data;
  }

  async commitGitChanges(
    message: string,
  ): Promise<{ hash: string; status: import("../types/opencode").GitStatusSnapshot }> {
    const res = await this.request<{
      data: { hash: string; status: import("../types/opencode").GitStatusSnapshot };
    }>("/api/experimental/git/commit", {
      method: "POST",
      body: JSON.stringify({ message }),
    });
    return res.data;
  }

  async generateGitCommitMessage(): Promise<{ message: string; source: string }> {
    const res = await this.request<{ data: { message: string; source: string } }>(
      "/api/experimental/git/commit-message",
      { method: "POST" },
    );
    return res.data;
  }

  async pullGit(): Promise<{ output: string; status: import("../types/opencode").GitStatusSnapshot }> {
    const res = await this.request<{
      data: { output: string; status: import("../types/opencode").GitStatusSnapshot };
    }>("/api/experimental/git/pull", { method: "POST" });
    return res.data;
  }

  async pushGit(
    force = false,
    confirmForce = false,
  ): Promise<{ output: string; status: import("../types/opencode").GitStatusSnapshot }> {
    const res = await this.request<{
      data: { output: string; status: import("../types/opencode").GitStatusSnapshot };
    }>("/api/experimental/git/push", {
      method: "POST",
      body: JSON.stringify({ force, confirmForce }),
    });
    return res.data;
  }

  async getGitLog(limit = 40): Promise<import("../types/opencode").GitCommitEntry[]> {
    const res = await this.request<{
      data: import("../types/opencode").GitCommitEntry[];
    }>(`/api/experimental/git/log?limit=${Math.max(1, Math.min(200, limit))}`);
    return res.data;
  }

  async createGitBranch(
    name: string,
    checkout = true,
  ): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/branch/create", {
      method: "POST",
      body: JSON.stringify({ name, checkout }),
    });
    return res.data;
  }

  async deleteGitBranch(
    name: string,
    force = false,
  ): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/branch/delete", {
      method: "POST",
      body: JSON.stringify({ name, force }),
    });
    return res.data;
  }

  async mergeGitBranch(
    name: string,
  ): Promise<{ output: string; status: import("../types/opencode").GitStatusSnapshot }> {
    const res = await this.request<{
      data: { output: string; status: import("../types/opencode").GitStatusSnapshot };
    }>("/api/experimental/git/branch/merge", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    return res.data;
  }

  async listGitStashes(): Promise<import("../types/opencode").GitStashEntry[]> {
    const res = await this.request<{
      data: import("../types/opencode").GitStashEntry[];
    }>("/api/experimental/git/stash");
    return res.data;
  }

  async saveGitStash(
    message = "",
    includeUntracked = true,
  ): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/stash/save", {
      method: "POST",
      body: JSON.stringify({ message, includeUntracked }),
    });
    return res.data;
  }

  async popGitStash(index = 0): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/stash/pop", {
      method: "POST",
      body: JSON.stringify({ index }),
    });
    return res.data;
  }

  async dropGitStash(index = 0): Promise<import("../types/opencode").GitStashEntry[]> {
    const res = await this.request<{
      data: import("../types/opencode").GitStashEntry[];
    }>("/api/experimental/git/stash/drop", {
      method: "POST",
      body: JSON.stringify({ index }),
    });
    return res.data;
  }

  async initGitRepo(): Promise<import("../types/opencode").GitStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").GitStatusSnapshot;
    }>("/api/experimental/git/init", { method: "POST" });
    return res.data;
  }

  // next19.md Phase 4: Remote GitHub REST API
  async listGithubRepos(query = ""): Promise<import("../types/opencode").GithubRepoItem[]> {
    const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
    const res = await this.request<{
      data: import("../types/opencode").GithubRepoItem[];
    }>(`/api/experimental/github/repos${qs}`, {}, true);
    return res.data;
  }

  async createGithubRepo(input: {
    name: string;
    description?: string;
    private?: boolean;
    autoInit?: boolean;
  }): Promise<import("../types/opencode").GithubRepoItem> {
    const res = await this.request<{
      data: import("../types/opencode").GithubRepoItem;
    }>("/api/experimental/github/repos", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.data;
  }

  async cloneGithubRepo(input: {
    url: string;
    destDir?: string;
    folderName?: string;
  }): Promise<{ ok: boolean; jobId?: string; repoName?: string; targetDir?: string }> {
    const res = await this.request<{
      data: { ok: boolean; jobId?: string; repoName?: string; targetDir?: string };
    }>("/api/experimental/github/repos/clone", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.data;
  }

  async listGithubPrs(
    state: "open" | "closed" | "all" = "open",
    repo?: string,
  ): Promise<import("../types/opencode").GithubPrItem[]> {
    const q = new URLSearchParams({ state });
    if (repo) q.set("repo", repo);
    const res = await this.request<{
      data: import("../types/opencode").GithubPrItem[];
    }>(`/api/experimental/github/prs?${q.toString()}`);
    return res.data;
  }

  async getGithubPrFiles(
    prNumber: number,
    repo?: string,
  ): Promise<import("../types/opencode").GithubPrFileItem[]> {
    const qs = repo ? `?repo=${encodeURIComponent(repo)}` : "";
    const res = await this.request<{
      data: import("../types/opencode").GithubPrFileItem[];
    }>(`/api/experimental/github/prs/${prNumber}/files${qs}`);
    return res.data;
  }

  async createGithubPr(input: {
    title: string;
    body?: string;
    head: string;
    base: string;
    draft?: boolean;
    repo?: string;
  }): Promise<import("../types/opencode").GithubPrItem> {
    const res = await this.request<{
      data: import("../types/opencode").GithubPrItem;
    }>("/api/experimental/github/prs", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.data;
  }

  async commentGithubPr(prNumber: number, body: string, repo?: string): Promise<void> {
    await this.request(`/api/experimental/github/prs/${prNumber}/comment`, {
      method: "POST",
      body: JSON.stringify({ body, repo }),
    });
  }

  async mergeGithubPr(
    prNumber: number,
    method: "merge" | "squash" | "rebase" = "squash",
    repo?: string,
  ): Promise<{ merged: boolean; message: string; sha: string }> {
    const res = await this.request<{
      data: { merged: boolean; message: string; sha: string };
    }>(`/api/experimental/github/prs/${prNumber}/merge`, {
      method: "POST",
      body: JSON.stringify({ method, repo }),
    });
    return res.data;
  }

  async closeGithubPr(prNumber: number, repo?: string): Promise<void> {
    await this.request(`/api/experimental/github/prs/${prNumber}/close`, {
      method: "POST",
      body: JSON.stringify({ repo }),
    });
  }

  async listGithubIssues(
    state: "open" | "closed" | "all" = "open",
    repo?: string,
  ): Promise<import("../types/opencode").GithubIssueItem[]> {
    const q = new URLSearchParams({ state });
    if (repo) q.set("repo", repo);
    const res = await this.request<{
      data: import("../types/opencode").GithubIssueItem[];
    }>(`/api/experimental/github/issues?${q.toString()}`);
    return res.data;
  }

  async createGithubIssue(input: {
    title: string;
    body?: string;
    labels?: string[];
    repo?: string;
  }): Promise<import("../types/opencode").GithubIssueItem> {
    const res = await this.request<{
      data: import("../types/opencode").GithubIssueItem;
    }>("/api/experimental/github/issues", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.data;
  }

  async commentGithubIssue(issueNumber: number, body: string, repo?: string): Promise<void> {
    await this.request(`/api/experimental/github/issues/${issueNumber}/comment`, {
      method: "POST",
      body: JSON.stringify({ body, repo }),
    });
  }

  async updateGithubIssue(
    issueNumber: number,
    patch: { state?: "open" | "closed"; labels?: string[]; title?: string; repo?: string },
  ): Promise<import("../types/opencode").GithubIssueItem> {
    const res = await this.request<{
      data: import("../types/opencode").GithubIssueItem;
    }>(`/api/experimental/github/issues/${issueNumber}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return res.data;
  }

  async listGithubCiRuns(
    repo?: string,
    perPage = 20,
  ): Promise<import("../types/opencode").GithubCiRunItem[]> {
    const q = new URLSearchParams({ perPage: String(perPage) });
    if (repo) q.set("repo", repo);
    const res = await this.request<{
      data: import("../types/opencode").GithubCiRunItem[];
    }>(`/api/experimental/github/ci/runs?${q.toString()}`);
    return res.data;
  }

  async listGithubCiJobs(
    runId: number,
    repo?: string,
  ): Promise<import("../types/opencode").GithubCiJobItem[]> {
    const qs = repo ? `?repo=${encodeURIComponent(repo)}` : "";
    const res = await this.request<{
      data: import("../types/opencode").GithubCiJobItem[];
    }>(`/api/experimental/github/ci/runs/${runId}/jobs${qs}`);
    return res.data;
  }

  async getGithubCiJobLogs(
    jobId: number,
    repo?: string,
  ): Promise<{ jobId: number; log: string }> {
    const qs = repo ? `?repo=${encodeURIComponent(repo)}` : "";
    const res = await this.request<{
      data: { jobId: number; log: string };
    }>(`/api/experimental/github/ci/jobs/${jobId}/logs${qs}`);
    return res.data;
  }

  async rerunGithubCiRun(runId: number, repo?: string): Promise<void> {
    await this.request(`/api/experimental/github/ci/runs/${runId}/rerun`, {
      method: "POST",
      body: JSON.stringify({ repo }),
    });
  }

  async cancelGithubCiRun(runId: number, repo?: string): Promise<void> {
    await this.request(`/api/experimental/github/ci/runs/${runId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ repo }),
    });
  }

  async listGithubReleases(repo?: string): Promise<import("../types/opencode").GithubReleaseItem[]> {
    const qs = repo ? `?repo=${encodeURIComponent(repo)}` : "";
    const res = await this.request<{
      data: import("../types/opencode").GithubReleaseItem[];
    }>(`/api/experimental/github/releases${qs}`);
    return res.data;
  }

  async createGithubRelease(input: {
    tagName: string;
    name?: string;
    body?: string;
    draft?: boolean;
    prerelease?: boolean;
    prevTag?: string;
    repo?: string;
  }): Promise<import("../types/opencode").GithubReleaseItem> {
    const res = await this.request<{
      data: import("../types/opencode").GithubReleaseItem;
    }>("/api/experimental/github/releases", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.data;
  }

  // ===== Integrated Dev Server (next21.md Phase 7) =====
  async getDevServerStatus(): Promise<import("../types/opencode").DevServerStatusSnapshot> {
    const res = await this.request<{
      data: import("../types/opencode").DevServerStatusSnapshot;
    }>("/api/experimental/devserver/status");
    return res.data;
  }

  async installDevServerStack(packages: string[]): Promise<{
    ok: boolean;
    installed: string[];
    output: string;
    error?: string;
    status: import("../types/opencode").DevServerStatusSnapshot;
  }> {
    return this.request("/api/experimental/devserver/install", {
      method: "POST",
      body: JSON.stringify({ packages }),
    });
  }

  async controlDevServerService(
    action: import("../types/opencode").DevServerServiceAction,
    target: import("../types/opencode").DevServerServiceTarget = "all",
  ): Promise<{
    ok: boolean;
    message: string;
    errorDetail?: string;
    status: import("../types/opencode").DevServerStatusSnapshot;
  }> {
    return this.request("/api/experimental/devserver/service", {
      method: "POST",
      body: JSON.stringify({ action, target }),
    });
  }

  async createDevServerHost(input: {
    name: string;
    port: number;
    sslPort?: number;
    root: string;
    ssl?: boolean;
    framework?: import("../types/opencode").DevServerFramework;
  }): Promise<{ ok: boolean; status: import("../types/opencode").DevServerStatusSnapshot }> {
    return this.request("/api/experimental/devserver/hosts", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async updateDevServerHost(
    name: string,
    patch: Partial<{
      port: number;
      sslPort: number;
      root: string;
      ssl: boolean;
      framework: import("../types/opencode").DevServerFramework;
    }>,
  ): Promise<{ ok: boolean; status: import("../types/opencode").DevServerStatusSnapshot }> {
    return this.request(`/api/experimental/devserver/hosts/${encodeURIComponent(name)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  async deleteDevServerHost(
    name: string,
  ): Promise<{ ok: boolean; status: import("../types/opencode").DevServerStatusSnapshot }> {
    return this.request(`/api/experimental/devserver/hosts/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
  }

  async updateDevServerSettings(
    patch: Partial<{
      mode: import("../types/opencode").DevServerMode;
      bindMode: import("../types/opencode").DevServerBindMode;
      phpProfile: import("../types/opencode").DevServerPhpProfile;
      defaultRoot: string;
      sslAutoRenew: boolean;
      rotateBlowfishSecret: boolean;
      renewSsl: boolean;
    }>,
  ): Promise<{ ok: boolean; data: import("../types/opencode").DevServerStatusSnapshot }> {
    return this.request("/api/experimental/devserver/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  }

  async getDevServerLogs(
    service: import("../types/opencode").DevServerLogService,
    host?: string,
    lines = 120,
  ): Promise<{ path: string; lines: string[]; exists: boolean }> {
    const qs = new URLSearchParams({ service, lines: String(lines) });
    if (host) qs.set("host", host);
    const res = await this.request<{ data: { path: string; lines: string[]; exists: boolean } }>(
      `/api/experimental/devserver/logs?${qs.toString()}`,
    );
    return res.data;
  }

  async clearDevServerLogs(
    service: import("../types/opencode").DevServerLogService,
    host?: string,
  ): Promise<{ ok: boolean; path: string }> {
    const qs = new URLSearchParams({ service });
    if (host) qs.set("host", host);
    return this.request(`/api/experimental/devserver/logs?${qs.toString()}`, {
      method: "DELETE",
    });
  }

  async listDevServerDatabases(): Promise<{ ok: boolean; databases: string[]; error?: string }> {
    return this.request("/api/experimental/devserver/db");
  }

  async createDevServerDatabase(name: string): Promise<{ ok: boolean; name: string; error?: string }> {
    return this.request("/api/experimental/devserver/db", {
      method: "POST",
      body: JSON.stringify({ action: "create", name }),
    });
  }

  async runDevServerSql(
    sql: string,
    database?: string,
  ): Promise<{ ok: boolean; output: string; error?: string }> {
    return this.request("/api/experimental/devserver/db", {
      method: "POST",
      body: JSON.stringify({ action: "query", sql, database }),
    });
  }

  async setMariaDbRootPassword(password: string): Promise<{ ok: boolean; error?: string }> {
    return this.request("/api/experimental/devserver/db", {
      method: "POST",
      body: JSON.stringify({ action: "set-password", password }),
    });
  }

  async dropDevServerDatabase(name: string, confirm: boolean): Promise<{ ok: boolean; name: string; error?: string }> {
    return this.request("/api/experimental/devserver/db", {
      method: "DELETE",
      body: JSON.stringify({ name, confirm }),
    });
  }

  // ===== Universal Stack v2, Multi-PHP, Multi-DB, DB UI & Playwright MCP (next24.md Phase 7) =====
  async getStackV2Overview(): Promise<{
    data: {
      config: {
        version: 2;
        activeWebServer: "apache2" | "nginx" | "lighttpd" | "caddy";
        bindMode: "localhost" | "lan";
        defaultPhpVersion: string;
        phpProfile: "laravel-dev" | "hardened";
        defaultPort: number;
        defaultSslPort: number;
        sites: Array<{
          name: string;
          kind: "php" | "proxy" | "static";
          port: number;
          sslPort: number;
          ssl: boolean;
          root: string;
          framework: string;
          phpVersion: string;
          upstreamUrl: string;
          command: string;
        }>;
      };
      phpVersions: Array<{
        minor: string;
        installed: boolean;
        native: boolean;
        fullVersion: string;
        running: boolean;
        pid: number | null;
        isDefault: boolean;
      }>;
      databases: Array<{
        id: string;
        label: string;
        repo: string;
        installed: boolean;
        running: boolean;
        pid: number | null;
        port: number | null;
        version: string;
        webUiIds: string[];
        lastError: string | null;
      }>;
      dbUis: Array<{
        id: string;
        label: string;
        engines: string[];
        mode: "static-php" | "daemon";
        installed: boolean;
        running: boolean;
        url: string;
      }>;
      playwright: {
        state: string;
        probe: {
          chromiumInstalled: boolean;
          playwrightInstalled: boolean;
          ready: boolean;
        };
        openTabs: number;
        maxTabs: number;
        lastError: string | null;
      };
      siteProcesses: Array<{ name: string; pid: number | null }>;
    };
  }> {
    return this.request("/api/experimental/devserver/v2/overview");
  }

  async switchWebServerEngine(
    engine: "apache2" | "nginx" | "lighttpd" | "caddy",
    action: "switch" | "start" | "stop" | "restart" | "reload" = "switch",
  ): Promise<{
    ok: boolean;
    engine?: string;
    output?: string;
    error?: string;
  }> {
    return this.request("/api/experimental/devserver/webserver", {
      method: "POST",
      body: JSON.stringify({ engine, action }),
    });
  }

  async detectStackProject(dir: string): Promise<{
    data: {
      kind: "php" | "proxy" | "static";
      framework: string;
      suggestedPhpVersion?: string;
      suggestedUpstreamUrl?: string;
      suggestedCommand?: string;
      suggestedDatabases: string[];
    };
  }> {
    return this.request("/api/experimental/devserver/sites/detect", {
      method: "POST",
      body: JSON.stringify({ dir }),
    });
  }

  async controlSiteProcess(
    siteName: string,
    action: "start" | "stop" | "restart",
  ): Promise<{ ok: boolean; pid?: number; error?: string }> {
    return this.request(`/api/experimental/devserver/sites/${encodeURIComponent(siteName)}/process`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  }

  async setDefaultPhpVersion(version: string): Promise<{ ok: boolean; minor: string; shimPath: string }> {
    return this.request("/api/experimental/devserver/php/default", {
      method: "POST",
      body: JSON.stringify({ version }),
    });
  }

  async installPhpVersion(version: string): Promise<{ ok: boolean; minor: string; fullVersion: string; error?: string }> {
    return this.request("/api/experimental/devserver/php/install", {
      method: "POST",
      body: JSON.stringify({ version }),
    });
  }

  async controlDatabaseEngine(
    engine: string,
    action: "start" | "stop" | "restart" | "backup" | "install",
    opts?: { dbName?: string; sqlitePath?: string },
  ): Promise<{ ok: boolean; error?: string; backupPath?: string }> {
    return this.request(`/api/experimental/devserver/databases/${encodeURIComponent(engine)}/control`, {
      method: "POST",
      body: JSON.stringify({ action, ...(opts || {}) }),
    });
  }

  async queryDatabaseExplorer(
    engine: string,
    payload: { query?: string; args?: string[]; filePath?: string; allowedRoot?: string; confirm?: boolean },
  ): Promise<{ ok: boolean; reply?: string; output?: string; error?: string }> {
    return this.request(`/api/experimental/devserver/databases/${encodeURIComponent(engine)}/query`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async controlDbUi(id: string, action: "open" | "stop"): Promise<{ ok: boolean; url?: string; error?: string }> {
    return this.request(`/api/experimental/devserver/dbui/${encodeURIComponent(id)}/control`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  }

  async installPlaywrightChromium(): Promise<{ ok: boolean; error?: string; output?: string }> {
    return this.request("/api/experimental/devserver/playwright/install", { method: "POST" });
  }

  async closePlaywrightBrowser(): Promise<{ ok: boolean }> {
    return this.request("/api/experimental/devserver/playwright/close", { method: "POST" });
  }

  async getOfflineComponents(): Promise<{
    ok: boolean;
    edition: string;
    schemaVersion: number;
    format: string;
    totalInstalledBytes: number;
    components: Array<{
      id: string;
      label: string;
      category: string;
      archive: string;
      compressedBytes: number;
      uncompressedBytes: number;
      dependsOn: string[];
      requiredBinaries: string[];
      hidden: boolean;
      installed: boolean;
      managed: boolean;
      bundledInApk: boolean;
      installedFiles: number;
      installedBytes: number;
      installedAt: number;
      blockedBy: string[];
    }>;
    error?: string;
  }> {
    return this.request("/api/experimental/devserver/components");
  }

  async extractOfflineComponent(id: string): Promise<{
    ok: boolean;
    id: string;
    alreadyInstalled?: boolean;
    extracted?: string[];
    extractedBytes?: number;
    totalInstalledBytes?: number;
    error?: string;
  }> {
    return this.request("/api/experimental/devserver/components/extract", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
  }

  async removeOfflineComponent(id: string): Promise<{
    ok: boolean;
    id: string;
    removed?: boolean;
    removedFiles?: number;
    freedBytes?: number;
    skippedProtected?: number;
    blockedBy?: string[];
    totalInstalledBytes?: number;
    error?: string;
  }> {
    return this.request("/api/experimental/devserver/components/remove", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
  }
}

export function isPermissionNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /PermissionNotFoundError|SessionNotFoundError|\bHTTP 404\b/i.test(msg);
}

export function isFormNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /FormNotFoundError|SessionNotFoundError|\bHTTP 404\b/i.test(msg);
}

export const opencodeClient = new OpencodeApiClient();
