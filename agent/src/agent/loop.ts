// Claim -> run -> submit loop.
//
// The loop runs in the side panel page, not in the service worker: an MV3
// service worker is shut down after ~30 s of inactivity and cannot hold a
// long-running loop or timers reliably. Consequently the agent works only
// while the side panel is open; the service worker merely shows a badge when
// the panel stopped ticking (see background/service-worker.ts).

import { TabUnavailableError, toFailureInfo, type FailureInfo } from "../registry/errors";
import type { TaskFacts } from "../registry/types";
import {
  LeaseLostError,
  ServerClient,
  ServerError,
  ServerUnreachableError,
  UnauthorizedError,
  UpgradeRequiredError,
} from "../server/client";
import type { ClaimedTask } from "../server/types";
import { TaskAbortedError, runPipeline, type StepRunner } from "./pipeline";

export type StopReason =
  | "user"
  | "auth_required"
  | "layout_changed"
  | "tab_unavailable"
  | "upgrade_required"
  | "unauthorized";

export type AgentPhase = "stopped" | "claiming" | "idle" | "working" | "submitting" | "backoff";

export interface CurrentTaskInfo {
  taskId: string;
  label: string;
  step: string;
  startedAt: number;
}

export interface LoopCounters {
  done: number;
  failed: number;
  emptyClaims: number;
}

export interface LoopState {
  phase: AgentPhase;
  stopRequested: boolean;
  currentTask: CurrentTaskInfo | null;
  counters: LoopCounters;
}

export type LogLevel = "info" | "success" | "warn" | "error";

export interface LoopEvents {
  onState?(state: LoopState): void;
  onLog?(level: LogLevel, message: string): void;
  onStopped?(reason: StopReason, message: string): void;
}

/** Server calls the loop needs; ServerClient implements it, tests fake it. */
export type AgentServer = Pick<
  ServerClient,
  "claim" | "heartbeat" | "submitResult" | "submitFailure"
>;

export interface AgentLoopDeps {
  client: AgentServer;
  runner: StepRunner;
  events?: LoopEvents;
  /** Overridable for tests. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

// docs/agent-api.md: on 204 poll again in 5-15 s (with jitter).
export const IDLE_MIN_MS = 5_000;
export const IDLE_MAX_MS = 15_000;
const ERROR_MIN_MS = 2_000;
const ERROR_MAX_MS = 60_000;
const HEARTBEAT_MIN_MS = 5_000;
const HEARTBEAT_MAX_MS = 60_000;
const SUBMIT_ATTEMPTS = 5;

class Backoff {
  private current: number;

  constructor(
    private readonly min: number,
    private readonly max: number,
  ) {
    this.current = min;
  }

  next(): number {
    const value = this.current;
    this.current = Math.min(this.max, this.current * 2);
    // +-20% jitter so several agents don't hit the server in lockstep
    return Math.round(value * (0.8 + Math.random() * 0.4));
  }

  reset(): void {
    this.current = this.min;
  }
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || ms <= 0) return resolve();
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}

function describeTask(task: ClaimedTask): string {
  const person = task.input.missing ?? task.input.owner;
  const name = person ? `${person.lastName} ${person.firstName} ${person.middleName}`.trim() : "";
  return name || `КП ${task.input.kp || "—"}`;
}

const STEP_LABELS: Record<string, string> = {
  evg: "ЄВГ",
  missingRegister: "Реєстр зниклих",
  dndekc: "ДНДЕКЦ",
};

/** Error that ends the loop; carries the reason shown to the user. */
class LoopStop extends Error {
  constructor(
    readonly reason: StopReason,
    message: string,
  ) {
    super(message);
  }
}

export class AgentLoop {
  private readonly client: AgentServer;
  private readonly runner: StepRunner;
  private readonly events: LoopEvents;
  private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;

  private state: LoopState = {
    phase: "stopped",
    stopRequested: false,
    currentTask: null,
    counters: { done: 0, failed: 0, emptyClaims: 0 },
  };
  private wake = new AbortController();
  private idleBackoff = new Backoff(IDLE_MIN_MS, IDLE_MAX_MS);
  private errorBackoff = new Backoff(ERROR_MIN_MS, ERROR_MAX_MS);

  constructor(deps: AgentLoopDeps) {
    this.client = deps.client;
    this.runner = deps.runner;
    this.events = deps.events ?? {};
    this.sleep = deps.sleep ?? defaultSleep;
  }

  get running(): boolean {
    return this.state.phase !== "stopped";
  }

  snapshot(): LoopState {
    return structuredClone(this.state);
  }

  /** Graceful stop: interrupts waits, lets the current task finish and submit. */
  stop(): void {
    if (!this.running) return;
    this.update({ stopRequested: true });
    this.wake.abort();
  }

  /** Runs until stopped. Resolves with the reason the loop ended. */
  async start(): Promise<StopReason> {
    if (this.running) throw new Error("Агент вже запущено.");

    this.wake = new AbortController();
    this.idleBackoff.reset();
    this.errorBackoff.reset();
    this.update({ phase: "claiming", stopRequested: false, currentTask: null });
    this.log("info", "Агент запущено.");

    let reason: StopReason = "user";
    let message = "Агент зупинено.";

    try {
      while (!this.state.stopRequested) {
        await this.iteration();
      }
    } catch (error) {
      if (error instanceof LoopStop) {
        reason = error.reason;
        message = error.message;
      } else {
        // Should not happen; treat as a stop so the UI does not hang in "running".
        message = `Агент зупинено через помилку: ${error instanceof Error ? error.message : String(error)}`;
        console.error("[rmp-agent] loop crashed", error);
      }
    }

    this.update({ phase: "stopped", stopRequested: false, currentTask: null });
    this.log(reason === "user" ? "info" : "error", message);
    this.events.onStopped?.(reason, message);
    return reason;
  }

  // -------------------------------------------------------------------------

  private async iteration(): Promise<void> {
    this.update({ phase: "claiming" });

    let task: ClaimedTask | null;
    try {
      task = await this.client.claim();
    } catch (error) {
      this.rethrowFatalServerError(error);
      const delay = this.errorBackoff.next();
      this.log("warn", `${errorMessage(error)} Повтор через ${Math.round(delay / 1000)} с.`);
      this.update({ phase: "backoff" });
      await this.sleep(delay, this.wake.signal);
      return;
    }
    this.errorBackoff.reset();

    if (!task) {
      this.state.counters.emptyClaims += 1;
      this.update({ phase: "idle" });
      await this.sleep(this.idleBackoff.next(), this.wake.signal);
      return;
    }
    this.idleBackoff.reset();

    await this.runTask(task);
    if (!this.state.stopRequested && task.delayMs > 0) {
      await this.sleep(task.delayMs, this.wake.signal);
    }
  }

  private async runTask(task: ClaimedTask): Promise<void> {
    const label = describeTask(task);
    this.update({
      phase: "working",
      currentTask: { taskId: task.taskId, label, step: "", startedAt: Date.now() },
    });

    const lease = new AbortController();
    const stopHeartbeat = this.startHeartbeat(task, lease);

    let facts: TaskFacts | null = null;
    let failure: FailureInfo | null = null;
    let pipelineError: unknown = null;

    try {
      facts = await runPipeline(task.input, this.runner, {
        signal: lease.signal,
        onStep: (step) => {
          const current = this.state.currentTask;
          if (current)
            this.update({ currentTask: { ...current, step: STEP_LABELS[step] ?? step } });
        },
      });
    } catch (error) {
      pipelineError = error;
      failure = toFailureInfo(error);
    } finally {
      stopHeartbeat();
    }

    if (lease.signal.aborted || pipelineError instanceof TaskAbortedError) {
      // Lease lost: the server already handed the task to someone else.
      this.log("warn", `${label}: завдання відкликано сервером, результат не надіслано.`);
      this.update({ currentTask: null });
      return;
    }

    this.update({ phase: "submitting" });
    try {
      if (facts) {
        const submitted = facts;
        await this.submitWithRetry(() => this.client.submitResult(task.taskId, submitted));
        this.state.counters.done += 1;
        this.log("success", `${label}: ${summarizeFacts(facts)}`);
      } else if (failure) {
        const reported = failure;
        await this.submitWithRetry(() => this.client.submitFailure(task.taskId, reported));
        this.state.counters.failed += 1;
        this.log("error", `${label}: ${reported.message}`);
      }
    } catch (error) {
      if (error instanceof LeaseLostError) {
        this.log("warn", `${label}: сервер не прийняв результат (завдання відкликано).`);
      } else {
        this.rethrowFatalServerError(error);
        this.log("error", `${label}: не вдалося надіслати результат. ${errorMessage(error)}`);
      }
    } finally {
      this.update({ currentTask: null });
    }

    // Errors that would fail every next task as well: stop and let the user fix it.
    if (pipelineError instanceof TabUnavailableError) {
      throw new LoopStop(
        "tab_unavailable",
        `${pipelineError.message} Прив'яжіть вкладку реєстру і запустіть агент.`,
      );
    }
    if (failure?.code === "AUTH_REQUIRED") {
      throw new LoopStop(
        "auth_required",
        "Сесія реєстру завершена. Увійдіть на rmp.mvs.gov.ua і запустіть агент знову.",
      );
    }
    if (failure?.code === "LAYOUT_CHANGED") {
      throw new LoopStop(
        "layout_changed",
        `${failure.message} Агент зупинено, зверніться до адміністратора.`,
      );
    }
  }

  /**
   * Extends the lease while the task runs. Interval is half of the remaining
   * lease, clamped to [5 s, 60 s]. On LeaseLostError the task is aborted.
   */
  private startHeartbeat(task: ClaimedTask, lease: AbortController): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const schedule = (leaseUntil: string) => {
      if (stopped) return;
      const remaining = Date.parse(leaseUntil) - Date.now();
      const interval = Number.isFinite(remaining)
        ? Math.min(HEARTBEAT_MAX_MS, Math.max(HEARTBEAT_MIN_MS, remaining / 2))
        : HEARTBEAT_MIN_MS;
      timer = setTimeout(beat, interval);
    };

    const beat = async () => {
      try {
        const response = await this.client.heartbeat(task.taskId);
        schedule(response.leaseUntil);
      } catch (error) {
        if (error instanceof LeaseLostError) {
          lease.abort(new TaskAbortedError("Сервер відкликав завдання."));
          return;
        }
        // Transient: try again soon, the lease usually has some slack.
        this.log("warn", `Heartbeat: ${errorMessage(error)}`);
        if (!stopped) timer = setTimeout(beat, HEARTBEAT_MIN_MS);
      }
    };

    schedule(task.leaseUntil);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }

  private async submitWithRetry(send: () => Promise<void>): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= SUBMIT_ATTEMPTS; attempt += 1) {
      try {
        await send();
        return;
      } catch (error) {
        lastError = error;
        const retryable =
          error instanceof ServerUnreachableError ||
          (error instanceof ServerError && error.status >= 500);
        if (!retryable || attempt === SUBMIT_ATTEMPTS) break;
        // Do not use the wake signal here: a stop request must not drop a result.
        await defaultSleep(1000 * 2 ** (attempt - 1), new AbortController().signal);
      }
    }
    throw lastError;
  }

  private rethrowFatalServerError(error: unknown): void {
    if (error instanceof UpgradeRequiredError)
      throw new LoopStop("upgrade_required", error.message);
    if (error instanceof UnauthorizedError) throw new LoopStop("unauthorized", error.message);
  }

  private update(patch: Partial<LoopState>): void {
    this.state = { ...this.state, ...patch };
    this.events.onState?.(this.snapshot());
  }

  private log(level: LogLevel, message: string): void {
    this.events.onLog?.(level, message);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Short human-readable summary for the side panel log. */
export function summarizeFacts(facts: TaskFacts): string {
  const parts: string[] = [];
  const yesNo = (value: boolean) => (value ? "Так" : "Ні");

  if (facts.evg.status === "http_error") parts.push(`ЄВГ: HTTP ${facts.evg.httpStatus ?? "?"}`);
  else if (facts.evg.status === "ok") parts.push(`ЄВГ: ${yesNo(facts.evg.exactMatchFound)}`);

  const mr = facts.missingRegister;
  if (mr.status === "http_error") parts.push(`РЗ: HTTP ${mr.httpStatus ?? "?"}`);
  else if (mr.status === "ok") {
    if (!mr.recordFound)
      parts.push(
        mr.ambiguous ? `РЗ: неоднозначно (${mr.candidateCount})` : "РЗ: картку не знайдено",
      );
    else if (mr.questionnaireFound) parts.push("РЗ: анкета");
    else parts.push(`РЗ: родичів ${mr.relativesCount}`);
  }

  const dnd = facts.dndekc;
  if (dnd.status === "http_error") parts.push(`ДНДЕКЦ: HTTP ${dnd.httpStatus ?? "?"}`);
  else if (dnd.status === "ok") parts.push(`ДНДЕКЦ: карток ${dnd.candidates.length}`);

  return parts.join(" · ") || "немає даних для перевірки";
}
