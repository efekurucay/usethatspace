# Responses

## Contract

Create **Poll** or **Availability** in **New artifact**. Edit the form, test it in the preview, then save. Preview choices stay in the tab. On a server, choose **Share → Create link**. On the desktop, choose **Publish**, check a signed-in server, review the snapshot and confirm. The server stores the answers. A local desktop library alone does not expose a guest endpoint.

Copy the link while it is visible. Under **Responses**, review the question, choose whether participants can see totals, and select **Start collecting**. A link starts with collection off. Use **Refresh** for the latest totals, **Save visibility** to change disclosure, and **Close responses** to stop new answers and edits. Closing saves the current visibility choice. Reopen the round to continue. **Revoke** permanently deletes all of that link's rounds from the active database.

### Form files

The [format contract](../../src/responses.ts) accepts a UTF-8 JSON entry for a native artifact. Agent authors can call `artifact_guide` with kind `poll` or `availability`. A web app can include a separate root file named `responses.json`. The shared viewer offers **Respond** outside the HTML sandbox. Switching back to **View app** preserves selections. The iframe has no participant credential, totals or submission API.

```json
{"type":"poll","question":"Choose a day","options":["Tuesday","Thursday"],"multiple":false}
```

Use a question of 1–240 characters and 2–20 distinct options of up to 120 characters. Multiple-choice percentages count respondents, so they may add up to more than 100%.

```json
{"type":"availability","question":"When can we meet?","dates":["2027-03-01","2027-03-02"],"timeZone":"Europe/Istanbul","start":"09:00","end":"12:00","duration":45}
```

Supply 1–14 distinct sorted dates starting in 1970, one organizer time zone, and a daily window aligned to 15 minutes. End is exclusive. Duration is 15–240 minutes in 15-minute steps. Avoid windows crossing a clock change. Viewers can choose their display zone. Mark every available block or explicitly indicate that none work. The heatmap counts each block. The recommended start counts people with a continuous run covering the entire meeting within the same organizer day. Ties favor the earliest start.

## Invariants and failures

- [Owner controls](../../web/Responses.tsx) send a session-authenticated POST to `/api/artifacts/{id}/responses/{shareId}` with `rev` and `expectedTag`. Include `settings` with `expected`, `open` and `showResults` to update a round. The [desktop bridge](../../src/desktop.ts) uses `/api/publications/{key}/responses` with the reviewed share ID. Reports expose aggregates and the form. No raw responses enter MCP, ZIP, revisions or private app state.
- [Reader routes](../../src/response-routes.ts) require the link token and a server proof bound to the verified grant returned from `/api/view`. The trusted viewer creates a random 256-bit key per link and revision in local storage. If that storage is disabled, it lasts only for the page. Use the same browser to edit. Clearing storage loses edit access and permits a fresh vote. Link access can be forwarded. Aggregate results can reveal individual answers in small groups.
- POST `/api/responses` loads the visitor's answer and any visible totals. PUT adds `vote` with the last observed participant version and sorted, unique, zero-based choice indices. A first write expects zero. The server accepts at most 500 respondents per round and throttles submissions to 12 per participant and 600 per link per minute. Refresh after a conflict or an ambiguous network failure. Avoid replaying writes blindly.
- [Storage guards](../../src/response-store.ts) check the grant, expiration, open round and participant version during the write. Access changes invalidate the proof. Changing the linked revision closes the earlier round and hides its results from readers. The owner can inspect up to 50 configured revision numbers in the history selector. Returning to a revision requires explicit reopening. Expiration blocks readers while preserving the records. Revoking one link leaves other links independent.

## Verification

[Form math](../../tests/responses.test.ts), [SQLite guards](../../tests/response-store.test.ts), [HTTP](../../tests/http.test.ts), [D1](../../cloudflare/test.mjs), [two-browser flows](../../e2e/responses.spec.ts) and [packaged desktop](../../desktop/smoke.mjs) cover the main paths. See [ADR-004](../decisions/ADR-004-responses.md) for the trust boundary.
