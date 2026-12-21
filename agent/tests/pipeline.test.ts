import { describe, expect, it, vi } from "vitest";
import { TaskAbortedError, runPipeline, type StepRunner } from "../src/agent/pipeline";
import type { TaskInput } from "../src/server/types";

function fakeRunner(exactMatchFound: boolean): StepRunner {
  return {
    evg: vi.fn(async () => ({ status: "ok" as const, exactMatchFound })),
    missingRegister: vi.fn(async () => ({
      status: "ok" as const,
      recordFound: true,
      ambiguous: false,
      candidateCount: 1,
      fallbackUsed: false,
      questionnaireFound: true,
      relativesChecked: false,
      relativesCount: 0,
    })),
    dndekc: vi.fn(async () => ({ status: "ok" as const, candidates: [] })),
  };
}

const input: TaskInput = {
  kp: "12023000000000001",
  missing: {
    lastName: "ТЕСТОВИЙ",
    firstName: "ІВАН",
    middleName: "ПЕТРОВИЧ",
    birthday: "01.02.1990",
  },
  owner: { lastName: "ТЕСТОВА", firstName: "МАРІЯ", middleName: "ІВАНІВНА" },
};

describe("runPipeline", () => {
  it("skips the missing register when EVG has an exact match", async () => {
    const runner = fakeRunner(true);
    const facts = await runPipeline(input, runner);
    expect(runner.missingRegister).not.toHaveBeenCalled();
    expect(facts.missingRegister.status).toBe("skipped");
    expect(runner.dndekc).toHaveBeenCalledWith({ ...input.owner, kp: input.kp });
  });

  it("checks the missing register when EVG found nothing", async () => {
    const runner = fakeRunner(false);
    const facts = await runPipeline(input, runner);
    expect(runner.missingRegister).toHaveBeenCalledOnce();
    expect(facts.missingRegister.questionnaireFound).toBe(true);
  });

  it("skips steps whose input is absent", async () => {
    const runner = fakeRunner(false);
    const facts = await runPipeline({ kp: "", missing: null, owner: null }, runner);
    expect(facts.evg.status).toBe("skipped");
    expect(facts.missingRegister.status).toBe("skipped");
    expect(facts.dndekc.status).toBe("skipped");
    expect(runner.evg).not.toHaveBeenCalled();
  });

  it("stops between steps once aborted", async () => {
    const runner = fakeRunner(false);
    const controller = new AbortController();
    controller.abort(new TaskAbortedError());
    await expect(runPipeline(input, runner, { signal: controller.signal })).rejects.toBeInstanceOf(
      TaskAbortedError,
    );
    expect(runner.evg).not.toHaveBeenCalled();
  });
});
