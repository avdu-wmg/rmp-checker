# ADR 0001: Execute registry requests in a browser agent

* Status: accepted
* Date: 2026-12-21

## Context

rmp.mvs.gov.ua has no public API. Access requires a personal login and every
request is attributed to the logged-in official. The legacy tool was a Chrome
extension that used the operator's session directly.

## Decision

The server orchestrates work but never contacts the registry. A thin Chrome
extension paired to the operator's account claims rows and executes the
lookups inside the operator's authenticated tab, returning only facts.

## Consequences

* No registry credentials or sessions are stored on the server.
* Jobs progress only while the owner's browser is open with the agent running.
* Business rules move to the server and can change without reinstalling the
  extension; HTML parsing stays in the extension and is versioned via
  `AGENT_MIN_VERSION`.
