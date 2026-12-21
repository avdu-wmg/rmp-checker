import type { FailureInfo } from "../registry/errors";
import type { TaskFacts } from "../registry/types";
import type { ClaimedTask, HeartbeatResponse, PairRequest, PairResponse } from "./types";

const REQUEST_TIMEOUT_MS = 20_000;

export class ServerError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string, message?: string) {
    super(message ?? `Сервер відповів HTTP ${status}`);
    this.name = new.target.name;
    this.status = status;
    this.body = body;
  }
}

/** 426: the server requires a newer agent version. */
export class UpgradeRequiredError extends ServerError {
  constructor(body: string) {
    super(426, body, "Версія розширення застаріла. Оновіть агент.");
  }
}

/** 401: token revoked or unknown; the agent has to be paired again. */
export class UnauthorizedError extends ServerError {
  constructor(body: string) {
    super(401, body, "Сервер не прийняв токен агента. Під'єднайте агент повторно.");
  }
}

/** 404/409/410 on task endpoints: the lease expired and the task went to someone else. */
export class LeaseLostError extends ServerError {
  constructor(status: number, body: string) {
    super(status, body, "Завдання більше не закріплене за цим агентом.");
  }
}

/** Server unreachable (DNS, offline, timeout, CORS). */
export class ServerUnreachableError extends Error {
  constructor(cause: unknown) {
    super(`Сервер недоступний: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "ServerUnreachableError";
  }
}

export interface ServerClientOptions {
  baseUrl: string;
  agentVersion: string;
  token?: string | null;
  fetchImpl?: typeof fetch;
}

export function normalizeBaseUrl(value: string): string {
  const url = new URL(value.trim());
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Адреса сервера має починатися з https:// або http://");
  }
  return url.origin + url.pathname.replace(/\/+$/u, "");
}

export class ServerClient {
  private readonly baseUrl: string;
  private readonly agentVersion: string;
  private readonly token: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ServerClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.agentVersion = options.agentVersion;
    this.token = options.token ?? null;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  withToken(token: string): ServerClient {
    return new ServerClient({
      baseUrl: this.baseUrl,
      agentVersion: this.agentVersion,
      token,
      fetchImpl: this.fetchImpl,
    });
  }

  async pair(code: string, deviceName: string): Promise<PairResponse> {
    const body: PairRequest = { code: code.trim(), deviceName: deviceName.trim() };
    const response = await this.request("/api/agent/pair", body, { auth: false });
    return (await response.json()) as PairResponse;
  }

  /** Returns null when there is nothing to do (204). */
  async claim(): Promise<ClaimedTask | null> {
    const response = await this.request("/api/agent/claim");
    if (response.status === 204) return null;
    return (await response.json()) as ClaimedTask;
  }

  async heartbeat(taskId: string): Promise<HeartbeatResponse> {
    const response = await this.request(
      `/api/agent/tasks/${encodeURIComponent(taskId)}/heartbeat`,
      undefined,
      {
        taskScoped: true,
      },
    );
    return (await response.json()) as HeartbeatResponse;
  }

  async submitResult(taskId: string, facts: TaskFacts): Promise<void> {
    await this.request(
      `/api/agent/tasks/${encodeURIComponent(taskId)}/result`,
      { facts },
      { taskScoped: true },
    );
  }

  async submitFailure(taskId: string, failure: FailureInfo): Promise<void> {
    await this.request(`/api/agent/tasks/${encodeURIComponent(taskId)}/failure`, failure, {
      taskScoped: true,
    });
  }

  /**
   * Revokes this agent's own token on the server. 401 means it is already
   * revoked or unknown, which is the desired end state.
   */
  async revoke(): Promise<void> {
    try {
      await this.request("/api/agent/revoke");
    } catch (error) {
      if (error instanceof UnauthorizedError) return;
      throw error;
    }
  }

  private async request(
    path: string,
    body?: unknown,
    options: { auth?: boolean; taskScoped?: boolean } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Agent-Version": this.agentVersion,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (options.auth !== false) {
      if (!this.token) throw new UnauthorizedError("");
      headers.Authorization = `Bearer ${this.token}`;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: "POST",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new ServerUnreachableError(error);
    }

    if (response.ok) return response;

    const text = await response.text().catch(() => "");
    if (response.status === 426) throw new UpgradeRequiredError(text);
    if (response.status === 401) throw new UnauthorizedError(text);
    if (options.taskScoped && [404, 409, 410].includes(response.status)) {
      throw new LeaseLostError(response.status, text);
    }
    throw new ServerError(response.status, text);
  }
}
