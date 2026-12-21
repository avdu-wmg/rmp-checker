import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AgentLoop,
  IDLE_MAX_MS,
  IDLE_MIN_MS,
  type AgentServer,
  type LogLevel,
  type StopReason,
} from "../src/agent/loop";
import type { StepRunner } from "../src/agent/pipeline";
import { AuthRequiredError, LayoutChangedError, TabUnavailableError } from "../src/registry/errors";
import type { DndekcFacts, EvgFacts, MissingRegisterFacts } from "../src/registry/types";
import {
  LeaseLostError,
  ServerUnreachableError,
  UnauthorizedError,
  UpgradeRequiredError,
} from "../src/server/client";
import type { ClaimedTask } from "../src/server/types";

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

const EVG_NOT_FOUND: EvgFacts = { status: "ok", exactMatchFound: false };
const MISSING_OK: MissingRegisterFacts = {
  status: "ok",
  recordFound: true,
  ambiguous: false,
  candidateCount: 1,
  fallbackUsed: false,
  questionnaireFound: true,
  relativesChecked: false,
  relativesCount: 0,
};
const DNDEKC_OK: DndekcFacts = { status: "ok", candidates: [] };

let taskSeq = 0;

function makeTask(patch: Partial<ClaimedTask> = {}): ClaimedTask {
  taskSeq += 1;
  return {
    taskId: `task-${taskSeq}`,
    leaseUntil: new Date(Date.now() + 120_000).toISOString(),
    delayMs: 0,
    input: {
      kp: "12023000000000001",
      missing: {
        lastName: "ТЕСТОВА",
        firstName: "МАРІЯ",
        middleName: "ІВАНІВНА",
        birthday: "01.02.1980",
      },
      owner: { lastName: "ТЕСТОВИЙ", firstName: "ІВАН", middleName: "ПЕТРОВИЧ" },
    },
    ...patch,
  };
}

/** Server whose claim() hands out the queued tasks, then answers 204. */
function fakeServer(queue: Array<ClaimedTask | Error> = []) {
  const server = {
    claim: vi.fn(async () => {
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next ?? null;
    }),
    heartbeat: vi.fn(async (_taskId: string) => ({
      leaseUntil: new Date(Date.now() + 120_000).toISOString(),
    })),
    submitResult: vi.fn(async () => {}),
    submitFailure: vi.fn(async () => {}),
  } satisfies AgentServer;
  return server;
}

function fakeRunner(patch: Partial<StepRunner> = {}) {
  return {
    evg: vi.fn(async () => EVG_NOT_FOUND),
    missingRegister: vi.fn(async () => MISSING_OK),
    dndekc: vi.fn(async () => DNDEKC_OK),
    ...patch,
  } satisfies StepRunner;
}

function startLoop(server: AgentServer, runner: StepRunner) {
  const logs: Array<[LogLevel, string]> = [];
  const stopped: Array<[StopReason, string]> = [];
  const loop = new AgentLoop({
    client: server,
    runner,
    events: {
      onLog: (level, message) => logs.push([level, message]),
      onStopped: (reason, message) => stopped.push([reason, message]),
    },
  });
  const done = loop.start();
  return { loop, done, logs, stopped };
}

/** Lets pending promise callbacks run without moving the clock. */
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  // No jitter: Backoff multiplies by 0.8 + random * 0.4.
  vi.spyOn(Math, "random").mockReturnValue(0.5);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe("AgentLoop", () => {
  it("backs off on 204 within the documented 5-15 s window", async () => {
    const server = fakeServer();
    const { loop, done } = startLoop(server, fakeRunner());

    await flush();
    expect(server.claim).toHaveBeenCalledTimes(1);

    const expectedWaits = [IDLE_MIN_MS, 2 * IDLE_MIN_MS, IDLE_MAX_MS, IDLE_MAX_MS];
    for (const [index, wait] of expectedWaits.entries()) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(server.claim).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(server.claim).toHaveBeenCalledTimes(index + 2);
    }
    expect(loop.snapshot().counters.emptyClaims).toBe(5);

    loop.stop();
    await expect(done).resolves.toBe("user");
    expect(loop.running).toBe(false);
  });

  it("resets the idle backoff after a task", async () => {
    const server = fakeServer();
    const { loop, done } = startLoop(server, fakeRunner());
    await flush();
    await vi.advanceTimersByTimeAsync(IDLE_MIN_MS + 2 * IDLE_MIN_MS); // two empty claims
    expect(server.claim).toHaveBeenCalledTimes(3);

    server.claim.mockResolvedValueOnce(makeTask());
    await vi.advanceTimersByTimeAsync(IDLE_MAX_MS); // third wait, then the task
    expect(server.submitResult).toHaveBeenCalledTimes(1);
    const callsAfterTask = server.claim.mock.calls.length;

    await vi.advanceTimersByTimeAsync(IDLE_MIN_MS);
    expect(server.claim.mock.calls.length).toBe(callsAfterTask + 1);

    loop.stop();
    await done;
  });

  it("runs the pipeline and submits the facts of a claimed row", async () => {
    const task = makeTask();
    const server = fakeServer([task]);
    const runner = fakeRunner();
    const { loop, done } = startLoop(server, runner);

    await flush();
    expect(runner.evg).toHaveBeenCalledWith(task.input.missing);
    expect(runner.missingRegister).toHaveBeenCalledWith(task.input.missing);
    expect(runner.dndekc).toHaveBeenCalledWith({ ...task.input.owner, kp: task.input.kp });
    expect(server.submitResult).toHaveBeenCalledWith(task.taskId, {
      evg: EVG_NOT_FOUND,
      missingRegister: MISSING_OK,
      dndekc: DNDEKC_OK,
    });
    expect(server.submitFailure).not.toHaveBeenCalled();
    expect(loop.snapshot().counters).toMatchObject({ done: 1, failed: 0 });
    expect(server.claim).toHaveBeenCalledTimes(2); // next claim right away (delayMs = 0)

    loop.stop();
    await expect(done).resolves.toBe("user");
  });

  it("sends heartbeats while a long row runs", async () => {
    const task = makeTask({ leaseUntil: new Date(Date.now() + 20_000).toISOString() });
    const server = fakeServer([task]);
    server.heartbeat.mockImplementation(async () => ({
      leaseUntil: new Date(Date.now() + 20_000).toISOString(),
    }));
    // EVG takes 35 s; the heartbeat fires every half of the remaining lease (10 s).
    const runner = fakeRunner({
      evg: vi.fn(() => new Promise<EvgFacts>((r) => setTimeout(() => r(EVG_NOT_FOUND), 35_000))),
    });
    const { loop, done } = startLoop(server, runner);

    await flush();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(server.heartbeat).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(server.heartbeat).toHaveBeenCalledWith(task.taskId);

    await vi.advanceTimersByTimeAsync(25_000);
    expect(server.heartbeat).toHaveBeenCalledTimes(3);
    expect(server.submitResult).toHaveBeenCalledTimes(1);

    // No more heartbeats once the row is done.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.heartbeat).toHaveBeenCalledTimes(3);

    loop.stop();
    await done;
  });

  it("drops the row without submitting when the heartbeat reports 409", async () => {
    const task = makeTask({ leaseUntil: new Date(Date.now() + 20_000).toISOString() });
    const server = fakeServer([task]);
    server.heartbeat.mockRejectedValue(new LeaseLostError(409, '{"error":"lease_lost"}'));
    const runner = fakeRunner({
      evg: vi.fn(() => new Promise<EvgFacts>((r) => setTimeout(() => r(EVG_NOT_FOUND), 15_000))),
    });
    const { loop, done, logs } = startLoop(server, runner);

    await flush();
    await vi.advanceTimersByTimeAsync(15_000);

    expect(server.heartbeat).toHaveBeenCalledTimes(1);
    expect(runner.missingRegister).not.toHaveBeenCalled();
    expect(runner.dndekc).not.toHaveBeenCalled();
    expect(server.submitResult).not.toHaveBeenCalled();
    expect(server.submitFailure).not.toHaveBeenCalled();
    expect(logs.some(([level, m]) => level === "warn" && m.includes("відкликано"))).toBe(true);
    // The loop keeps going.
    expect(server.claim).toHaveBeenCalledTimes(2);
    expect(loop.running).toBe(true);

    loop.stop();
    await expect(done).resolves.toBe("user");
  });

  it("keeps running when the result is rejected with 409", async () => {
    const server = fakeServer([makeTask()]);
    server.submitResult.mockRejectedValueOnce(new LeaseLostError(409, ""));
    const { loop, done } = startLoop(server, fakeRunner());

    await flush();
    expect(server.submitResult).toHaveBeenCalledTimes(1);
    expect(loop.snapshot().counters.done).toBe(0);
    expect(loop.running).toBe(true);

    loop.stop();
    await done;
  });

  it("reports AUTH_REQUIRED and stops", async () => {
    const task = makeTask();
    const server = fakeServer([task, makeTask()]);
    const runner = fakeRunner({ evg: vi.fn(async () => Promise.reject(new AuthRequiredError())) });
    const { loop, done, stopped } = startLoop(server, runner);

    await expect(done).resolves.toBe("auth_required");
    expect(server.submitFailure).toHaveBeenCalledWith(task.taskId, {
      code: "AUTH_REQUIRED",
      message: expect.any(String),
    });
    expect(server.submitResult).not.toHaveBeenCalled();
    expect(server.claim).toHaveBeenCalledTimes(1);
    expect(stopped).toEqual([["auth_required", expect.stringContaining("rmp.mvs.gov.ua")]]);
    expect(loop.snapshot().counters.failed).toBe(1);
  });

  it("reports LAYOUT_CHANGED and stops", async () => {
    const server = fakeServer([makeTask()]);
    const runner = fakeRunner({
      dndekc: vi.fn(async () => Promise.reject(new LayoutChangedError("Не знайдено таблицю"))),
    });
    const { done } = startLoop(server, runner);

    await expect(done).resolves.toBe("layout_changed");
    expect(server.submitFailure).toHaveBeenCalledWith(expect.any(String), {
      code: "LAYOUT_CHANGED",
      message: "Не знайдено таблицю",
    });
  });

  it("reports a lost registry tab as NETWORK and stops", async () => {
    const server = fakeServer([makeTask()]);
    const runner = fakeRunner({
      evg: vi.fn(async () => Promise.reject(new TabUnavailableError("Вкладку закрито."))),
    });
    const { done } = startLoop(server, runner);

    await expect(done).resolves.toBe("tab_unavailable");
    expect(server.submitFailure).toHaveBeenCalledWith(expect.any(String), {
      code: "NETWORK",
      message: "Вкладку закрито.",
    });
  });

  it("stops on 426 from claim", async () => {
    const server = fakeServer([new UpgradeRequiredError("")]);
    const { done, stopped } = startLoop(server, fakeRunner());

    await expect(done).resolves.toBe("upgrade_required");
    expect(server.claim).toHaveBeenCalledTimes(1);
    expect(stopped[0]?.[0]).toBe("upgrade_required");
  });

  it("stops on 426 while submitting a result", async () => {
    const server = fakeServer([makeTask()]);
    server.submitResult.mockRejectedValueOnce(new UpgradeRequiredError(""));
    const { done } = startLoop(server, fakeRunner());

    await expect(done).resolves.toBe("upgrade_required");
    expect(server.claim).toHaveBeenCalledTimes(1);
  });

  it("stops on 401 (token revoked)", async () => {
    const server = fakeServer([new UnauthorizedError("")]);
    const { done } = startLoop(server, fakeRunner());
    await expect(done).resolves.toBe("unauthorized");
  });

  it("backs off exponentially while the server is unreachable", async () => {
    const down = () => new ServerUnreachableError(new TypeError("Failed to fetch"));
    const server = fakeServer([down(), down(), down()]);
    const { loop, done } = startLoop(server, fakeRunner());

    await flush();
    expect(server.claim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(server.claim).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(server.claim).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.claim).toHaveBeenCalledTimes(3);

    loop.stop();
    await done;
  });

  it("waits delayMs after a row before claiming the next one", async () => {
    const server = fakeServer([makeTask({ delayMs: 1_500 }), makeTask({ delayMs: 1_500 })]);
    const { loop, done } = startLoop(server, fakeRunner());

    await flush();
    expect(server.submitResult).toHaveBeenCalledTimes(1);
    expect(server.claim).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_499);
    expect(server.claim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.claim).toHaveBeenCalledTimes(2);
    expect(server.submitResult).toHaveBeenCalledTimes(2);

    loop.stop();
    await done;
  });

  it("finishes and submits the current row when stopped mid-task", async () => {
    const server = fakeServer([makeTask({ delayMs: 60_000 })]);
    const runner = fakeRunner({
      evg: vi.fn(() => new Promise<EvgFacts>((r) => setTimeout(() => r(EVG_NOT_FOUND), 1_000))),
    });
    const { loop, done } = startLoop(server, runner);

    await flush();
    loop.stop();
    expect(loop.snapshot().stopRequested).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(done).resolves.toBe("user");
    expect(server.submitResult).toHaveBeenCalledTimes(1);
    expect(server.claim).toHaveBeenCalledTimes(1);
  });

  it("refuses to start twice", async () => {
    const { loop, done } = startLoop(fakeServer(), fakeRunner());
    await expect(loop.start()).rejects.toThrow();
    loop.stop();
    await done;
  });
});
