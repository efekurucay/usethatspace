# Publishing a desktop snapshot

## Contract

An owner selects a saved local revision and a trusted server. Publishing sends the title, kind, entry path, every file of that revision and its local revision number to the server. Review the entire bundle before sending it. A hidden layer or unused file can contain private data. The server stores an independent artifact in the **Published** space with a fresh UUID, owner attribution, empty summary and empty source list. The local space, comments, checkpoints, history, flags and agent identity stay on the device.

The [HTTP handler](../../src/http.ts) authenticates the hosted owner. [routePublication](../../src/publication.ts) validates operations at `/api/publications/{key}`. The key is a stable 64-character lowercase hexadecimal identifier for a local artifact and destination. It provides no authorization. MCP clients have no publication tool. Trusted agents on the destination can read and edit the hosted copy like other private artifacts.

| Method | Request | Result |
| --- | --- | --- |
| GET | No body | Null if no active mapping exists, otherwise the hosted artifactId, shareId, current share revision rev and last submitted local sourceRev |
| PUT, create | expected equal to zero, positive sourceRev, title, kind, entry, files | A publication and one new reader token |
| PUT, update | The same snapshot fields, with expected equal to the observed rev and expectedShareId equal to the observed shareId | A new hosted revision under the same read-only link |
| DELETE | expected and expectedShareId from the reviewed mapping | Revokes only that link and removes its mapping |

The link grants read access to all bundled files without a password or expiry. Keep it private. Only the creation response contains the raw token. The server stores its digest. See [trust boundaries](security.md) for the reader flow.

## Conflicts and recovery

[Store.publish](../../src/store.ts) commits the snapshot, search index, publication mapping and share in a single SQLite write transaction. Each update submits a full replacement file set. Removing a file locally excludes it from the next shared revision. Local edits have no effect on an existing link until the owner publishes again.

An update requires the same share ID, share revision, last published remote revision, artifact kind and current hosted head. The local and remote revision counters are independent. **sourceRev** records the last submitted local revision even if a server owner repins the link elsewhere. An owner can deliberately publish a selected earlier local revision.

- A 409 means the request did not apply. Fetch the mapping again and inspect the server copy. Never retry a write automatically or convert an update into a creation.
- A direct edit to the hosted copy or a manual repin can block updates. To preserve that independent work, unpublish after checking the current link, then explicitly create a fresh publication. It gets a new artifact and a new URL.
- Revoking the link in the hosted sharing panel also clears the mapping. A stale update or deletion cannot act on a replacement link with the same revision number.
- After a transport failure, check the mapping before taking another action. If the creation response was lost, revoke the link and create another one to obtain a new token. A request with expected equal to zero creates a link whenever the mapping is absent, including after revocation.

Unpublishing retains the private hosted copy, its full revision history, other shares and any copies readers already saved. The hosted owner can archive the copy separately. A [database restore](backup.md) can bring back revoked grants. Recheck them before reopening access.

## Verification

Run `node --import tsx --test tests/publication.test.ts`. The [publication tests](../../tests/publication.test.ts) cover field validation, file replacement, stale writes, manual changes, independent grants and rollback after injected database failures. Confirm HTTP authentication separately with [HTTP tests](../../tests/http.test.ts).
