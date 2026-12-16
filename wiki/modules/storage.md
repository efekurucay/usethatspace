# Workspace storage

## Contract

[Store](../../src/store.ts) implements [Library](../../src/model.ts) for one owner. The service opens a local SQLite database with foreign keys enabled. Keep each hosted database outside the static root and run one service per volume. On desktop, the application and [local MCP](local-mcp.md) use separate connections to the same device database on a local disk. Treat the whole volume, including SQLite journals and [backups](backup.md), as private. The database contains plaintext work.

Hosted HTTP and MCP handlers authenticate the caller and supply the author. Local stdio relies on OS account access and accepts an agent label for attribution. Store accepts validated input and never runs artifact code or fetches source URLs.

## Revisions

An artifact has a stable UUID, a current revision number and an ordered history. Creation starts at revision 1. An update merges only the specified paths and metadata. A file value of `null` removes the path. The entry must still exist in the merged tree. [validateDraft](../../src/validate.ts) bounds the file count, paths and total bytes.

| Record | Contract |
| --- | --- |
| `response_rounds` and `responses` | [Collection settings and participant ballots](responses.md) scoped to a share and revision |
| `artifacts` | Maps the artifact UUID to one committed head and a stable search row |
| `revisions` | Immutable metadata, author, timestamps and the sorted paths added, changed or removed |
| `files` and `blobs` | Each revision has a complete path map. Exact JSON-encoded text bodies share SHA-256 keys |
| `checkpoints` | A private owner-assigned label on a committed revision, also visible to agents through history |
| `app_data` | [Private JSON](app-data.md) per artifact with an independent write version |
| `catalog` | FTS5 index of current metadata |
| `comments` | Private notes on the selected revision or the head at submission, targeted questions, parent references and resolution state |
| `publications` | Maps a device publication key to its hosted grant, last published remote revision and submitted source revision. Deleting the grant clears the mapping. |
| `shares` | Independent grants pinned to a specific artifact and revision |
| `link_previews` | One optional [public card](workspace.md#link-previews) per share. The image is bounded to 512 KiB of base64 and excluded from metadata queries. The card commits with its grant. A trigger removes it on password protection or a different pinned revision. Revocation cascades. |

An owner can PUT `{label, expected}` to `/api/artifacts/{id}/checkpoints/{rev}` to name a revision. An empty label clears the name. Supply the observed name in `expected` or an empty string when absent. Names allow up to 80 UTF-16 units. The [HTTP handler](../../src/http.ts) validates the input. A stale expectation returns 409. Names never move the head, alter file contents, follow a restore or appear in share responses and ZIP exports.

The writer reserves a [SQLite write transaction](https://www.sqlite.org/lang_transaction.html) with `BEGIN IMMEDIATE` before reading the latest head. An update or restore must provide the observed `baseRev`. If it differs, Store returns a conflict (409). Read changed paths and current file content before deciding how to merge. A lock timeout is a database failure, distinct from a stale revision.

A successful write commits the snapshot, file map, head and search index together. Other readers can keep using an earlier revision by its number. Restore appends a new revision using the target files, entry, metadata, favorite and archive flags. The UUID and original creation time stay fixed. Events outside the snapshot, including comments and shares, stay in place. History returns newest first with `rev > since`. A metadata-only update has an empty changed-path list. History grows with use. Removing a file or archiving work preserves the historical content.

## Discovery

`Store.list` returns metadata for active artifacts by default. Exact space, kind, favorite and archive filters apply before pagination. An empty query returns the latest writes first. A text query uses [FTS5](https://www.sqlite.org/fts5.html) over title, summary, space, kind, sources, file paths and UUID. It matches every word as a literal prefix, folds Latin diacritics and maps Turkish dotless i to i. BM25 gives the strongest weight to titles and IDs. File bodies, comments and historical titles stay out of the index.

List pages default to 100 results. An explicit page limit must be 1–200. The history and comment methods accept the same explicit limit and a zero-based offset. Callers omitting those arguments receive all matching history or comments. Pagination reflects current state and can shift when another writer commits.

## Comments and links

A new comment records the head when received. Its optional parent must belong to the same artifact. Notes are ordered oldest first. Resolving a comment changes only that note. The open-only filter applies before pagination. The agent label routes a question within the trusted workspace. It grants no authority.

`Store.inbox` lists unresolved top-level questions addressed to the named agent across active artifacts, oldest first. ASCII case and surrounding spaces do not affect the match. Unaddressed notes and replies stay in their threads. Each item carries its original comment revision, the artifact ID and the current title. The query reads no files. Archiving hides pending questions until the artifact is active again. Reading the inbox leaves questions open. Callers should resolve the original question explicitly after replying. The default page size is 10 and the offset is zero-based. Resolving an item shifts the next one forward, so fetch the first page again after processing a batch.

Share creation requires a committed revision and a future expiry or no expiry. Store receives a token digest and an optional password hash. The management list returns a protection flag and includes expired links until revoked. Lookup by token digest rejects missing, expired and revoked shares with the same 404 response. The HTTP layer verifies any password before returning files. A repin selects another committed revision on the same artifact without changing access conditions. Archiving has no effect on links. Revoke a share explicitly to block further lookups. People can keep copies they already received.

## Verification

Run `node --import tsx --test tests/store.test.ts`. The [tests](../../tests/store.test.ts) cover concurrent owner and agent edits through two connections, rollback after an injected SQLite failure, persistence across reopen, content reuse, metadata search, pagination, agent inbox routing, scoped replies, expiry, repinning and revocation.
