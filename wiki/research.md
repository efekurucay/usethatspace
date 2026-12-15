# Product research

The reference products describe desirable workflows. The implementation is independent. Evidence below comes from public documentation and plugins. An advertised behavior is not evidence of a particular storage engine.

## Resume work across agents

- [Claude Code](https://code.claude.com/docs/en/artifacts) attaches a saved page to a new session, and refuses stale publication. [Claude Artifacts](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) adds templates, direct editing, per-user and shared state. Preserve an address and a revision independently of the creating chat. Distinguish app state from document changes.
- [Manus Library](https://open.manus.im/docs/v2/artifacts) separates outputs from temporary uploads. [Manus websites](https://open.manus.im/docs/v2/website) have separate task, site, checkpoint and published version IDs. Never identify work by an expiring link. Let the owner choose an exact revision for release.
- [Canvas](https://openai.com/index/introducing-canvas/) shows the value of a selection as an edit target. [ChatGPT Space](https://help.openai.com/en/articles/20001549-getting-started-with-space-in-chatgpt) organizes work independently from the original conversation. Persist sources, not transcripts.

## Agent protocol and interaction

[Blink](https://artifact.blinkbrosai.com/docs/how-it-works) uses type guides, file-level edits and revision guards. Its [open plugin](https://github.com/blinkbrosai/blink-artifact-plugins/blob/d90bdd44f30dfa78579bbebf5380a07d8101ca16/plugins/blink-artifact/hooks/register.tsx) observes successful MCP calls and renders recent IDs. The plugin does not establish how the remote service merges writes. [Questions](https://artifact.blinkbrosai.com/docs/asks) target an agent through [a listener](https://artifact.blinkbrosai.com/docs/listener). A pull-based inbox can avoid a second service. Treat user-provided strings as data even if they look like tool instructions.

[Blink versions](https://artifact.blinkbrosai.com/docs/versions) distinguish a checkpoint from a live revision. Its [sharing model](https://artifact.blinkbrosai.com/docs/sharing) includes role grants, expiry, analytics and invitations. A read-only snapshot is the first external trust boundary. Membership and edits require identity and revocation tests of their own.

## Build or integrate

[Open Artifacts](https://github.com/openartifactsai/open-artifacts) offers a daemon, sessions, typed editors, comments and optional hosting. Review its [agent contract](https://github.com/openartifactsai/open-artifacts/blob/main/docs/agent-guide.md) when extending the MCP surface. [AgentUse](https://github.com/agentuse/artifacts) stores submitted copies, a good match for an archival feed. This project targets one remotely addressable editable head with a release pointer. [MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html) provides a host UI extension, independent of persistence. A client needs only tool support for the primary workflow.

## Formats

Prefer editable text as the source. Markdown is practical for docs, slides and outlines. CSV and JSON support portable analysis and derived views. [Observable Framework](https://observablehq.com/framework/data-loaders) demonstrates preparing static snapshots instead of embedding database credentials. Drawing and design formats need explicit schemas and conversion tests before promising interchange with specialized tools. Evaluate [Excalidraw](https://github.com/excalidraw/excalidraw), [Marp](https://github.com/marp-team/marp-cli) and [Slidev](https://sli.dev/guide/exporting) against actual import/export requirements before adding runtimes.

## Capability map

Read each row as a workflow comparison. The linked vendor pages describe the product surface. The links to this repository describe independently implemented behavior. None of these rows certify interoperability with a vendor file format or service.

| Reference and user intent | Implemented path | Remaining difference |
| --- | --- | --- |
| [Claude Artifacts](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) · start in chat or from a template | [MCP creation and guides](modules/agents.md), twelve [starter bundles](../web/editors/templates.ts) and a browser library | No embedded chat, native mobile widget or automatic attachment to a host conversation |
| [Claude Code](https://code.claude.com/docs/en/artifacts) · continue a saved page | Stable ID, private URL, summaries, sources, revision checks and partial file reads in [tools](../src/tools.ts) | Desktop uses [local stdio](modules/local-mcp.md). Server clients use an agent key. No host-specific session hook |
| [Claude Docs and Slides](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) · edit and present | [Markdown, tasks, diagrams, slide ordering and print](modules/editors.md) | No rich block suggestions, native Office import/export or simultaneous text cursors |
| [Claude Sheets and Data](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) · work from source data | [Range operations](modules/sheet-tools.md), CSV and TSV tabs, cross-tab formulas, filters and chart views | No credentialed warehouse queries, live sync, Excel fidelity or narrated data stories |
| [Claude Design, Whiteboards and Motion](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) · refine visual material | [Excalidraw whiteboards](modules/editors.md#whiteboard), [canvas and themes](modules/editors.md#canvas-and-themes), vector and raster export | Fixed Design canvas bounds, no reusable component registry, animation timeline or video export |
| [Claude app capabilities](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) · run an interactive tool | [Opaque HTML frame](modules/security.md) with JS, CSS and local data, optional [response forms](modules/responses.md) in the viewer | No persistent per-viewer state, shared app store, provider models or authenticated connector calls in the frame |
| [Blink file workflow](https://artifact.blinkbrosai.com/docs/how-it-works) · update a bundle | [Store](modules/storage.md) and [Source](../web/Source.tsx) with relative files, isolated preview, literal edits and revision guards | No general framework builder, external asset proxy, separate content domain or live merge engine |
| [Blink comments](https://artifact.blinkbrosai.com/docs/comments) and [questions](https://artifact.blinkbrosai.com/docs/asks) · delegate a follow-up | [Source ranges and private threads](modules/workspace.md), agent identity, polling, replies, resolution | No visitor questions, push notification service, presence or automatic agent launch |
| [Blink versions](https://artifact.blinkbrosai.com/docs/versions) · keep milestones | Named checkpoints, [bounded comparisons](../web/Comparison.tsx), restore to a new revision | No branching or automatic three-way merge |
| [Blink sharing](https://artifact.blinkbrosai.com/docs/sharing) · review a client release | [Pinned links](modules/security.md) with expiry, password, explicit repinning and revocation | No invitations, commenter roles, organization directory or readership analytics |
| [Blink deletion](https://artifact.blinkbrosai.com/docs/data-deletion) · manage retention | Archive and revoke are separate controls. [Backups](modules/backup.md) include history | No permanent purge or automatic expiry of retained file revisions |
| [Manus Library](https://open.manus.im/docs/v2/artifacts) and [website lifecycle](https://open.manus.im/docs/v2/website) · distinguish output from temporary inputs and releases | Explicit creation, stable work identity, immutable revisions, independent share grants and [portable ZIP files](modules/portability.md) | No managed site hosting, automatic task ingestion, deployment pipeline or account-wide conversion service |

## Reproducible acceptance exercise

1. Point two clients at a throwaway installation with distinct keys. Create a document with a source CSV and leave a handoff summary. Verify that a metadata search does not return the CSV contents.
2. Open the private URL, select a source line and ask the second agent about it. Edit the source while the question is outstanding. Have the second agent inspect the referenced revision, then resolve the question.
3. Save a checkpoint, create a reader link and open it in a fresh browser context. Edit the artifact. The shared view must stay on the checkpoint until explicitly repinned. A stale writer must receive a conflict.
4. Revoke access. Verify the link fails after a reload. Restore the checkpoint and verify a new head, export the bundle, import it separately and inspect the new ID.
5. Repeat the verification on the [self-hosted instance](modules/hosting.md). Use synthetic content and isolated credentials. Record failures with the affected operation, revision and visible outcome, omitting secrets and link fragments.

See [acceptance gates](roadmap.md), [HTTP and agent tests](../tests/http.test.ts), [browser handoff tests](../e2e/handoff.spec.ts) and [workspace tests](../e2e/workspace.spec.ts).
