# ADR-003 App permissions and hosted persistence

Status: Accepted

## Context

An owner wants a small web app to keep its data across sessions. A different agent may edit the source, a reader may hold a link to one revision, and the owner may use a server where local disk writes are temporary.

## Decision

Keep the UI, HTTP routes and MCP tools common to the SQLite and Cloudflare targets. The [service contract](../../src/model.ts) allows asynchronous storage. [Desktop and Docker](../modules/storage.md) keep SQLite. [Workers](../modules/cloudflare.md) store metadata and mutable state in D1 with immutable file bundles in private R2 or D1 chunks. A unique revision key serializes competing appends in a transactional D1 batch.

[App data](../modules/app-data.md) has its own version. Rewriting source cannot reset private user data or publish it. No raw SQL or ambient workspace credential enters an artifact. Only the current saved owner preview can request access through a dedicated port. Review package code as part of the app. Each [API request](../modules/api-access.md) requires a separate owner decision. Reader frames have no persistent state or network bridge. [Responses](ADR-004-responses.md) run in the trusted viewer.

## Consequences

External HTTP calls use browser CORS and no credentials. Clients without this bridge must handle unavailable capabilities. Owner data survives source restores. Operational recovery must include the state tables. On Cloudflare, retain the private object bucket with the database. Interrupted writes can leave unreferenced objects. Treat every revision, backup and bucket object as private.
