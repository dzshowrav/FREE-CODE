import type {
  FileDiffInfo,
  FsEntry,
  IntegrationInfo,
  ModelInfo,
  OpencodeEvent,
  PendingFormInfo,
  PermissionReplyDecision,
  PermissionRequest,
  ProviderInfo,
  ServerInfoResponse,
  SessionInfo,
  SessionMessage,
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
    const qs = new URLSearchParams({ limit: "50", archived: "false" });
    if (search && search.trim()) qs.set("search", search.trim());
    const res = await this.request<{ data: SessionInfo[] }>(`/api/session?${qs.toString()}`);
    return res.data ?? [];
  }

  async createSession(input?: {
    title?: string;
    model?: { id: string; providerID: string };
  }): Promise<SessionInfo> {
    // Include safety permission rules on creation so destructive shell patterns always trigger
    // our custom PermissionDialog even when the default Build agent allows general tools.
    const payload = {
      title: input?.title,
      model: input?.model,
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

  async switchSessionModel(sessionId: string, model: { id: string; providerID: string }): Promise<void> {
    await this.request<void>(`/api/session/${encodeURIComponent(sessionId)}/model`, {
      method: "POST",
      body: JSON.stringify({ model }),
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
  ): Promise<void> {
    await this.request(`/api/session/${encodeURIComponent(sessionId)}/prompt`, {
      method: "POST",
      body: JSON.stringify({
        text,
        ...(files && files.length > 0 ? { files } : {}),
      }),
    });
  }

  async interruptSession(sessionId: string): Promise<void> {
    await this.request(`/api/session/${encodeURIComponent(sessionId)}/interrupt`, {
      method: "POST",
    });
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
    await this.request<void>(`/api/integration/${encodeURIComponent(integrationId)}/connect/key`, {
      method: "POST",
      body: JSON.stringify({ key, label }),
    }, true);
  }

  async listFiles(dirPath?: string): Promise<FsEntry[]> {
    const qs = dirPath ? `?path=${encodeURIComponent(dirPath)}` : "";
    const res = await this.request<{ data: FsEntry[] }>(`/api/fs/list${qs}`, {}, true);
    return res.data ?? [];
  }

  async readFileText(relativePath: string): Promise<string> {
    const clean = relativePath.replace(/^\/+/, "");
    return this.request<string>(`/api/fs/read/${clean}`, {}, true);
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
