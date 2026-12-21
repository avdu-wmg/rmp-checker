export type FailureCode = "AUTH_REQUIRED" | "LAYOUT_CHANGED" | "NETWORK" | "UNKNOWN";

export interface FailureInfo {
  code: FailureCode;
  message: string;
}

/** Base class for errors that end a task with a failure report. */
export class RegistryError extends Error {
  readonly code: FailureCode;

  constructor(code: FailureCode, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Registry session expired or the request landed on the login page. */
export class AuthRequiredError extends RegistryError {
  constructor(message = "Сесія реєстру завершена. Авторизуйтеся на сайті повторно.") {
    super("AUTH_REQUIRED", message);
  }
}

/** Expected markup was not found: the registry probably changed its pages. */
export class LayoutChangedError extends RegistryError {
  constructor(message: string) {
    super("LAYOUT_CHANGED", message);
  }
}

export class NetworkError extends RegistryError {
  constructor(message = "Помилка мережі під час запиту до реєстру.") {
    super("NETWORK", message);
  }
}

/**
 * The bound registry tab is closed, navigated away or not responding.
 * Reported to the server as NETWORK so the row is retried later.
 */
export class TabUnavailableError extends RegistryError {
  constructor(message: string) {
    super("NETWORK", message);
  }
}

/** A path outside REGISTRY_ALLOWED_PREFIXES was requested. Always a bug. */
export class ForbiddenPathError extends RegistryError {
  constructor(path: string) {
    super("UNKNOWN", `Заборонений шлях запиту: ${path}`);
  }
}

/**
 * Non-2xx response from the registry. Not fatal: the step is reported with
 * status "http_error" and the pipeline continues (same as legacy behaviour).
 */
export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

export function toFailureInfo(error: unknown): FailureInfo {
  if (error instanceof RegistryError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof HttpStatusError) {
    return { code: "NETWORK", message: error.message };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { code: "UNKNOWN", message: message || "Невідома помилка." };
}
