// Per-task pipeline, same order as legacy:
//   1. EVG, if the missing person is present;
//   2. missing persons register, only if EVG found no exact match;
//   3. dndekc, if the owner is present.
// The agent only reports raw facts; the server derives the Excel columns.

import { skippedDndekc } from "../registry/dndekc";
import { skippedEvg } from "../registry/evg";
import { skippedMissingRegister } from "../registry/missingRegister";
import type {
  DndekcFacts,
  EvgFacts,
  MissingPerson,
  MissingRegisterFacts,
  Owner,
  TaskFacts,
} from "../registry/types";
import type { TaskInput } from "../server/types";

export interface StepRunner {
  evg(person: MissingPerson): Promise<EvgFacts>;
  missingRegister(person: MissingPerson): Promise<MissingRegisterFacts>;
  dndekc(owner: Owner): Promise<DndekcFacts>;
}

export type StepProgress = (step: "evg" | "missingRegister" | "dndekc") => void;

/** Thrown between steps when the task was cancelled (stop, lost lease). */
export class TaskAbortedError extends Error {
  constructor(reason = "Завдання скасовано.") {
    super(reason);
    this.name = "TaskAbortedError";
  }
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new TaskAbortedError();
  }
}

export async function runPipeline(
  input: TaskInput,
  runner: StepRunner,
  options: { signal?: AbortSignal; onStep?: StepProgress } = {},
): Promise<TaskFacts> {
  const { signal, onStep } = options;

  let evg = skippedEvg();
  let missingRegister = skippedMissingRegister();
  let dndekc = skippedDndekc();

  if (input.missing) {
    checkAborted(signal);
    onStep?.("evg");
    evg = await runner.evg(input.missing);

    if (!evg.exactMatchFound) {
      checkAborted(signal);
      onStep?.("missingRegister");
      missingRegister = await runner.missingRegister(input.missing);
    }
  }

  if (input.owner) {
    checkAborted(signal);
    onStep?.("dndekc");
    dndekc = await runner.dndekc({ ...input.owner, kp: input.kp });
  }

  return { evg, missingRegister, dndekc };
}
