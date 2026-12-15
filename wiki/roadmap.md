# Product scope and acceptance plan

The goal is to let a person pick up work from any coding agent, refine it and share a reviewed version from their own server. Acceptance requires an observable end-to-end result. Format names alone do not imply feature parity.

## First release gates

1. Install on a new host. Storage persists after restart, owner sessions expire and a missing credential fails closed.
2. Create a multi-file artifact with an agent. A different agent discovers it using summary metadata, reads a bounded section and edits one file. A simultaneous owner save must survive a stale agent write.
3. Create and edit examples for HTML, documents, slides, dashboards, design, design systems, whiteboards, mind maps, spreadsheets and structured data. Validate mobile layouts, malformed input, persistence and read-only rendering.
4. Ask an agent about a revision. Read the thread and reply without copying chat history. Restore an earlier revision as a new head.
5. Release a selected revision, mutate the working draft, and confirm the link remains pinned. Test password checks, expiry, explicit updates, revocation and private metadata exclusion.
6. Export original files. Restore the database to a separate host. Verify the intended owner and agent can find the same work.

## Expansion gates

| Area | User-visible outcome and verification |
| --- | --- |
| Collaboration | Invite an editor or commenter, remove them, and verify every endpoint after access is removed. Two editors converge across reconnects without losing local changes. |
| Agent wake-up | Durable per-agent delivery with a cursor, cancellation and bounded retries. A comment cannot authorize external effects. |
| Documents | Select and suggest edits by block, resolve mentions, import and export DOCX and PDF. Test layout and data fidelity. |
| Slides | Direct manipulation, speaker notes, transitions and editable PPTX round trips. Confirm audience output hides private notes. |
| Dashboard | Audited data refresh, freshness and provenance. Isolate outbound requests and keep credentials outside published files. |
| Canvas | Layers, component variants, token installation and explicit updates. Interchange with vector and board formats must preserve geometry. |
| Sheets | XLSX round trips, cross-sheet references, pivots, charts and protected cells. Test formula safety and unsupported functions. |
| Application runtime | Per-viewer and shared state, opt-in connector capabilities and storage quotas. Require a separate isolation review before any privileged bridge. |
| Delivery | Scoped roles, custom domains, analytics with retention limits, static publication and offline portability. Add provider adapters only behind the same release contract. |

Prioritize data integrity and isolation before widening privileges. Review licenses and attribution before distributing third-party assets, code or fonts.
