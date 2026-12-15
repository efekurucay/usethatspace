# ADR-004 Responses on reviewed links

Status: Accepted

## Context

A meeting organizer wants visitors to supply availability and revise it later. The organizer may run an offline desktop and publish one reviewed revision. A link must not grant write access to the bundle or the owner's private app data.

## Decision and alternatives

Use a declarative poll or schedule, rendered by the trusted [workspace](../../web/Responses.tsx). An HTML or React app can include the same form in a separate file. Giving the app a general storage bridge would let untrusted code submit data without a deliberate vote. Putting responses into the artifact would mix participant data into revisions and exports. Keeping them in a separate, versioned round per share and revision isolates audiences and preserves the reviewed content.

The hosted owner explicitly enables collection. A browser holds a random edit key. The database stores its scoped digest. Neither a display name nor an account is required. This identifies a browser, so it cannot enforce one vote per person. A reader gets their own answer and only the [aggregate results](../modules/responses.md) the owner enables.

## Consequences

SQLite and D1 enforce access and expected versions at the write. A repin closes a round. Revocation deletes all of a link's rounds. Backups must protect responses along with private artifacts. The device never receives other visitors' individual ballots through the publishing bridge. Use separate account-based access controls for consequential elections or sensitive scheduling.
