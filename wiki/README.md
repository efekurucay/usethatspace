# Use That Space engineering wiki

Use That Space is a local or self-hosted library of editable work shared by a person and their coding agents. A workspace is one installation. A space groups artifacts. An artifact is one revisioned bundle of open files. A share points at an explicitly selected revision.

## Start here

1. [Contributor workflow](CLAUDE.md)
2. [Context quality](architecture/context-quality.md)
3. [File structure](architecture/file-structure.md)
4. [Maintaining this wiki](WIKI-CREATOR.md)
5. [Module template](_templates/module.md) and [decision template](_templates/decision.md)

## Product and architecture

- [Research and capability map](research.md)
- [Product roadmap](roadmap.md) · [Weekly priorities](roadmap.md#weekly-priorities) · [Feature backlog](roadmap.md#feature-backlog) · [Release checks](roadmap.md#first-release-gates)
- [ADR-001 Single owner, self-hosted workspace](decisions/ADR-001-workspace.md)
- [ADR-002 Desktop and server boundaries](decisions/ADR-002-desktop.md)
- [ADR-003 App permissions and hosted persistence](decisions/ADR-003-app-services.md)
- [ADR-004 Responses on reviewed links](decisions/ADR-004-responses.md)

## Module contracts

| Module | Read when working on |
| --- | --- |
| [Responses](modules/responses.md) | Polls, scheduling, participant edits, results and retention |
| [Private app data](modules/app-data.md) | Saved JSON, consent, revision guards and exclusions |
| [React and npm](modules/react.md) | JSX and TSX entries, offline compilation and local dependencies |
| [External API permission](modules/api-access.md) | Explicit approval and browser request restrictions |
| [Cloudflare hosting](modules/cloudflare.md) | Worker build, D1 setup, R2 storage and verification |
| [Desktop runtime](modules/desktop.md) | Native packaging, device identity, process lifetime and verification |
| [Desktop workspace](modules/desktop-ui.md) | Local setup, server windows and publication controls |
| [Local MCP](modules/local-mcp.md) | Offline agent configuration and data directories |
| [Publication](modules/publication.md) | Publishing a reviewed desktop snapshot and revoking a link |
| [Browser workspace](modules/workspace.md) | Navigation, stale drafts, templates, history and sharing |
| [Editors](modules/editors.md) | Formats, syntax, rendering limits and interaction |
| [Agents](modules/agents.md) | MCP, stdio, agent identity, handoff and inbox |
| [Sheet tools](modules/sheet-tools.md) | Cell-level reads and guarded range updates |
| [Storage](modules/storage.md) | SQLite, FTS, immutable revisions, comments and grants |
| [Portable bundles](modules/portability.md) | ZIP contract, binary assets and safe re-import |
| [Security](modules/security.md) | Roles, credentials, sandbox and sharing limits |
| [Hosting](modules/hosting.md) | Configuration, TLS, health checks and Compose |
| [Backup](modules/backup.md) | Database snapshots, rollback and revoked links |
