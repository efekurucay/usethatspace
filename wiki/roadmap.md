# Product roadmap

The goal is to let a person pick up work from any coding agent, refine it and share a reviewed version from their own server. Acceptance requires an observable end-to-end result. Format names alone do not imply feature parity.

Use the [capability map](research.md) and [module contracts](README.md#module-contracts) to check what ships. The priorities and milestone labels below are proposals. They carry no release dates.

## Weekly priorities

At the start of each working week, pick the first unchecked outcome that addresses a real use case. The order is flexible. A data loss, disclosure or recovery issue takes priority. A larger item can span several weeks.

At review, demonstrate the outcome with synthetic data, exercise its failure case and link the relevant test in the owning module. Check off a completed outcome with a link to that module. Split unfinished work into a smaller verifiable step. Keep implementation details in the module and future scope here.

- [ ] **1. Recognize work at a glance.** Show a document thumbnail from the saved revision in the library. Two documents with the same title should be distinguishable. Editing one should update only its preview. Unsupported content keeps its format icon. Start with [Library](../web/Library.tsx) and [Artwork](../web/artwork.tsx).
- [ ] **2. Manage published links.** List published revisions, destinations, expiry and the last checked state. Try copying a link again after restarting the desktop app. Use protected device storage only with consent. Keep the server's digest-only contract and provide an explicit replacement flow for unavailable links. Verify revocation and distinguish a private draft from its published revision. See [publication](modules/publication.md).
- [ ] **3. Copy privately between libraries.** Send a selected local revision to a server and bring a server revision back to the device. Preview the files and destination before transfer. Verify a distinct private copy, no new reader link and no overwrite on retry. Start with [portable bundles](modules/portability.md).
- [ ] **4. Recover from a backup.** Automate a local backup and restore it to an isolated workspace. Verify files, history, search and access. Rehearse [Cloudflare recovery](modules/cloudflare.md#persistence-and-recovery) with D1 and every referenced R2 object. Review restored grants before allowing traffic. See [SQLite backup](modules/backup.md).
- [ ] **5. Recover an unsaved draft.** Reopen a document after a forced quit. Offer the draft in its original workspace. If an agent saved meanwhile, show both versions and preserve the agent's edit. Test with [workspace flows](../e2e/workspace.spec.ts).
- [ ] **6. Find and organize work.** Find a phrase that appears only in a file body, narrow results to one space and open the matching section. Check isolation across workspaces, index updates and bounded results. Keep [MCP discovery](modules/agents.md) metadata-first.
- [ ] **7. Ask an agent about a selection.** Select a rendered paragraph or region, attach the revision and open a question in the intended agent's inbox. Verify the reference survives a subsequent edit and that the question alone triggers no action. Extend [handoff tests](../e2e/handoff.spec.ts).
- [ ] **8. Resume related work across agents.** Link a report, dashboard and slide deck. Change the source, flag affected outputs and let a second client propose a targeted update using the handoff. Verify the correct destination, preserved human edits and unchanged public links. Measure [context quality](architecture/context-quality.md).
- [ ] **9. Make desktop upgrades trustworthy.** Start with a signed and notarized Mac build. Exercise a verified update, a rejected package and an interrupted upgrade. Check that the library, saved servers and local MCP connection survive. See [desktop packaging](modules/desktop.md).
- [ ] **10. Collect richer responses.** Start with a multi-question form and an owner export of aggregate results. Test closed rounds, revocation and access from a second browser. Treat general shared app storage as a separate design decision with isolation tests before it ships. See [responses](modules/responses.md) and [private app data](modules/app-data.md).

## Feature backlog

### v0.2 · Daily use

- **Library.** Extend thumbnails across supported formats, add a Space-key preview, a command palette for opening, searching and copying, and a theme that follows the system. Keep thumbnails safe to generate offline without running arbitrary artifact code.
- **Publishing and transfer.** Build on priorities 2 and 3. Show what will be copied, what the reader can access and what remains private. Keep **Copy privately**, **Publish** and **Update link** distinct. Publishing always requires the owner's explicit confirmation.
- **Recovery.** Add draft autosave, trash, undo and explicit permanent deletion. Define the effect on revisions, assets, links, responses and backups. Keep archive and revoke separate.
- **Organization.** Add nested spaces or folders, tags, collections, pins, custom metadata and saved searches. Test navigation with a client project containing a report, proposal, presentation and prototype.

### v0.3 · Agent workflows

- **Ask and send.** Send a selection or the whole work reference to a chosen client. Reuse the existing [inbox and thread tools](../src/tools.ts). Offer a copyable handoff when direct delivery is unavailable.
- **Review.** Show who changed which files, when and why. Preview agent changes live, flag conflicts and let the owner accept or reject proposed edits. Notify the owner on completion without requiring an always-on agent.
- **Context.** Package purpose, decisions, source references, completed work, remaining tasks and the relevant revision. Retrieve bounded sections and diffs on demand. Compare wrong-target selections, unnecessary reads, lost citations and manual steps across clients.
- **Relationships.** Support artifact mentions, backlinks, a relationship graph and source freshness indicators. Suggest related or duplicate work. Refresh dependent artifacts only on request.

### v0.4 · Sharing and interactive apps

- **Distribution.** Explore readable URLs, custom domains per artifact, QR codes, embeds and standalone HTML export. Make the difference between a revocable hosted link and a downloaded copy clear. Keep access credentials out of readable slugs.
- **Feedback.** Add scoped guest comments, optional view and interaction counts with retention controls, custom forms and CSV export. Explain how closing a round, updating a revision and revoking a link affect results.
- **App storage.** Evaluate separate per-visitor and shared stores with identity, quotas, write conflicts and deletion rules. Test a meeting planner, event registration, booking calendar, shared task list, feedback form, proposal approval, small CRM and interactive lesson as templates before adding formats.

### v0.5 · Editors and interchange

| Format | Candidate improvements |
| --- | --- |
| Documents | Block editing, inline comments, suggested changes and DOCX/PDF import and export |
| Slides | Direct layout controls, PPTX import and export, presenter notes and transitions |
| Dashboard | Multiple sources, richer charts, controlled refresh and visible data provenance |
| Spreadsheet | XLSX interchange, pivots, charts, protected cells and formula references across renamed tabs |
| Whiteboard | Excalidraw libraries and precise agent edits that preserve unrelated elements |
| Design | Responsive layouts, nested layers and reusable components |
| Design system | Brand kits, shared design tokens, variants and explicit updates across artifacts |
| Web app | Richer React authoring and permissioned API integrations beyond [approved reads](modules/api-access.md) |
| Data | Bounded queries, filtering and navigation for large datasets |
| Poll | Ranked choices and multi-question polls |
| Availability | Calendar integration and meeting creation with explicit owner confirmation |
| Mind map | Drag and drop, automatic layout and preservation of the editable outline |

Evaluate new formats against a reusable web app or document template first. Candidates include annotated PDF readers, notebooks, relational tables, Kanban boards, timelines, maps, motion and video, audio with transcripts, and galleries or mood boards. Require a concrete editing or portability need before creating a dedicated editor.

### Reliability and distribution

Work on these alongside the weekly priorities. Address recovery and permissions before expanding access.

| Priority | Work |
| --- | --- |
| Critical | Scheduled backups, restore UI, isolated recovery drills, security review, artifact-scoped agent access, signed releases, Mac notarization and verified automatic updates |
| High | Storage usage and cleanup, revision retention, large files and shared assets, installers for macOS, Windows and Linux, mobile usability and an installable web app |
| Explore | Localization and opt-in device sync with explicit conflict handling. Keep independent offline libraries as the default. |

Measure large-file behavior against the [bundle limits](../src/validate.ts) of 100 files and 10 MiB including encoded assets. Test local and hosted storage, preview, export and recovery together before raising a limit.

### Reuse and optional integrations

- Maintain shared templates, an asset library and brand kits. Explore daily and weekly reports generated into a private space with owner-configured inputs.
- Keep [Use That Harness](modules/agents.md#use-that-harness-as-an-optional-client) optional. Let a user promote a selected tool output into a durable artifact, turn a large result into a dashboard, or save research as a report. Verify the artifact survives expiry of the temporary output.
- Explore scoped discovery from UTH, wiki change indicators and shared workflow skills. Keep artifact searches separate from general tool discovery. An opt-in workflow may save completed work privately. It cannot publish through MCP.

### Deferred scope

Defer built-in AI chat and model infrastructure, simultaneous multi-user editing, enterprise directories, a plugin marketplace, mandatory cloud accounts and subscription billing. Prefer existing editors and open files. Revisit these choices only when a demonstrated workflow justifies the added complexity.

## First release gates

1. Install on a new host. Storage persists after restart, owner sessions expire and a missing credential fails closed.
2. Create a multi-file artifact with an agent. A different agent discovers it using summary metadata, reads a bounded section and edits one file. A simultaneous owner save must survive a stale agent write.
3. Create and edit examples for HTML, documents, slides, dashboards, polls, availability grids, design, design systems, whiteboards, mind maps, spreadsheets and structured data. Validate mobile layouts, malformed input, persistence and read-only rendering.
4. Ask an agent about a revision. Read the thread and reply without copying chat history. Restore an earlier revision as a new head.
5. Release a selected revision, mutate the working draft, and confirm the link remains pinned. Test password checks, expiry, explicit updates, revocation and private metadata exclusion.
6. Export original files. Restore the database to a separate host. Verify the intended owner and agent can find the same work.

## Delivery sequence

1. **Private workspace**. Run the release gates above and exercise recovery. Block release on a lost edit, private metadata in a reader response or an unrequested network dependency in the core flow.
2. **Handoff quality**. Compare agent runs using the same research set, a changed dataset and one stale write. Record wrong target selections, bytes read, missing citations and manual copy steps. Evaluate [context quality](architecture/context-quality.md) before adding more protocol tools.
3. **Richer documents**. Start with selection comments, then track suggested replacements against the original revision. Test conflicting changes to the same paragraph. Expand import and export using public fixtures. Do not treat a rendered image as editable interchange.
4. **Viewer access**. Add a separate identity model and resource ACL tests before accepting visitor comments, general shared app state or collaborative edits. Review retention and deletion of history, assets and backups together.
5. **Runtimes**. Enforce resource and egress controls outside the owner process before executing builds or exchanging credentials with connectors. Verify each integration using a separate disposable trust domain.

## Expansion gates

| Area | User-visible outcome and verification |
| --- | --- |
| Collaboration | Invite an editor or commenter, remove them, and verify every endpoint after access is removed. Two editors converge across reconnects without losing local changes. |
| Agent wake-up | Durable per-agent delivery with a cursor, cancellation and bounded retries. A comment cannot authorize external effects. |
| Documents | Select and suggest edits by block, resolve mentions, import and export DOCX and PDF. Test layout and data fidelity. |
| Slides | Direct manipulation, speaker notes, transitions and editable PPTX round trips. Confirm audience output hides private notes. |
| Dashboard | Audited data refresh, freshness and provenance. Isolate outbound requests and keep credentials outside published files. |
| Canvas | Nested layers, component variants, token installation and explicit updates. Interchange with vector and board formats must preserve geometry. |
| Sheets | XLSX round trips, reference updates on tab rename, pivots, charts and protected cells. Test formula safety and unsupported functions. |
| Application runtime | Per-viewer and shared state, opt-in connector capabilities and storage quotas. Require a separate isolation review before any privileged bridge. |
| Motion | Timeline, playback and portable video export. Validate frame accuracy and replacement of a single scene without overwriting the others. |
| Delivery | Scoped roles, custom domains, analytics with retention limits, static publication and offline portability. Add provider adapters only behind the same release contract. |

Prioritize data integrity and isolation before widening privileges. Review licenses and attribution before distributing third-party assets, code or fonts.
