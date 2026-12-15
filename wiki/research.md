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
