// Agent HTTP contract with the server. Keep in sync with the server-side agent API.

import type { FailureInfo } from "../registry/errors";
import type { PersonName, TaskFacts } from "../registry/types";

export interface PairRequest {
  code: string;
  deviceName: string;
}

export interface PairResponse {
  token: string;
  agentId: string;
}

export interface MissingPersonInput extends PersonName {
  /** Already normalized by the server to DD.MM.YYYY. */
  birthday: string;
}

export interface TaskInput {
  kp: string;
  missing: MissingPersonInput | null;
  owner: PersonName | null;
}

export interface ClaimedTask {
  taskId: string;
  /** ISO-8601 timestamp; the task is re-queued if no heartbeat arrives before it. */
  leaseUntil: string;
  /** Pause requested by the server after this task, before the next claim. */
  delayMs: number;
  input: TaskInput;
}

export interface HeartbeatResponse {
  leaseUntil: string;
}

export interface ResultRequest {
  facts: TaskFacts;
}

export type FailureRequest = FailureInfo;
