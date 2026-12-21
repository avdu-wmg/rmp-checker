// Messages between the side panel and the content script in the registry tab.

import type { FailureInfo } from "../registry/errors";
import type {
  DndekcFacts,
  EvgFacts,
  MissingPerson,
  MissingRegisterFacts,
  Owner,
} from "../registry/types";

export const MSG_PING = "RMP_AGENT_PING";
export const MSG_STEP = "RMP_AGENT_STEP";

export interface PingRequest {
  type: typeof MSG_PING;
}

export interface PingResponse {
  ok: true;
  version: string;
}

export type StepRequest =
  | { type: typeof MSG_STEP; step: "evg"; person: MissingPerson }
  | { type: typeof MSG_STEP; step: "missingRegister"; person: MissingPerson }
  | { type: typeof MSG_STEP; step: "dndekc"; owner: Owner };

export type StepName = StepRequest["step"];

export interface StepResultMap {
  evg: EvgFacts;
  missingRegister: MissingRegisterFacts;
  dndekc: DndekcFacts;
}

export type StepResponse<S extends StepName = StepName> =
  | { ok: true; result: StepResultMap[S] }
  | { ok: false; error: FailureInfo };

export type AgentMessage = PingRequest | StepRequest;

export function isAgentMessage(value: unknown): value is AgentMessage {
  const type = (value as { type?: unknown } | null)?.type;
  return type === MSG_PING || type === MSG_STEP;
}
