// Content script for https://rmp.mvs.gov.ua/*.
//
// Runs single pipeline steps on request from the side panel. All registry
// requests are same-origin fetches with the user's session cookies; pages are
// parsed with DOMParser and never rendered.

import { searchDndekc } from "../registry/dndekc";
import { toFailureInfo } from "../registry/errors";
import { searchEvg } from "../registry/evg";
import { createRegistryFetcher } from "../registry/http";
import { searchMissingRegister } from "../registry/missingRegister";
import {
  MSG_PING,
  isAgentMessage,
  type PingResponse,
  type StepRequest,
  type StepResponse,
} from "../shared/messages";

declare global {
  /** Set by the instance that registered the message listener. */
  var __RMP_AGENT_CONTENT__: { alive(): boolean } | undefined;
}

async function runStep(request: StepRequest): Promise<StepResponse> {
  // Use the actual page origin so the script also works on a staging host
  // if one is ever added to the manifest matches.
  const fetchDocument = createRegistryFetcher({ origin: location.origin });

  try {
    switch (request.step) {
      case "evg":
        return { ok: true, result: await searchEvg(request.person, fetchDocument) };
      case "missingRegister":
        return {
          ok: true,
          result: await searchMissingRegister(request.person, fetchDocument, {
            origin: location.origin,
          }),
        };
      case "dndekc":
        return { ok: true, result: await searchDndekc(request.owner, fetchDocument) };
    }
  } catch (error) {
    console.error("[rmp-agent]", error);
    return { ok: false, error: toFailureInfo(error) };
  }
}

// The script may be injected twice (manifest + executeScript), so register
// the listener only once. An instance left over from a previous extension
// load loses chrome.runtime.id; then this one takes over.
if (!globalThis.__RMP_AGENT_CONTENT__?.alive()) {
  const runtime = chrome.runtime;
  globalThis.__RMP_AGENT_CONTENT__ = { alive: () => Boolean(runtime?.id) };

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isAgentMessage(message)) return false;

    if (message.type === MSG_PING) {
      const response: PingResponse = { ok: true, version: chrome.runtime.getManifest().version };
      sendResponse(response);
      return false;
    }

    void runStep(message).then(sendResponse);
    return true; // keep the channel open for the async response
  });
}
