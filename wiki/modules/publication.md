# Publishing a desktop snapshot

## Contract

An owner selects a saved local revision and a trusted server. Publishing sends any explicitly approved [link preview](workspace.md#link-previews), the title, kind, entry path, every file of that revision and its local revision number to the server. Review the entire bundle before sending it. A hidden layer or unused file can contain private data. The server stores an independent artifact in the **Published** space with a fresh UUID, owner attribution, empty summary and empty source list. The local space, comments, checkpoints, history, flags and agent identity stay on the device.

## Publication badges

The hosted owner catalog shows the highest revision with an unexpired link. The device shows the highest unexpired source revision seen during an explicit check or transfer. Only the destination, local artifact ID, source revision and expiry are cached. The tooltip lists known destinations. A differing head or unsaved edit adds **Draft**. The space name alone never implies access. After a server-side change, use **Publish → Check server** on the device to verify the link. A revoke or an empty check clears that destination's badge.

The [HTTP handler](../../src/http.ts) authenticates the hosted owner. [routePublication](../../src/publication.ts) validates operations at `/api/publications/{key}`. The key is a stable 64-character lowercase hexadecimal identifier for a local artifact and destination. It provides no authorization. MCP clients have no publication tool. Trusted agents on the destination can read and edit the hosted copy like other private artifacts.

| Method | Request | Result |
| --- | --- | --- |
| GET | No body | Null if no mapping exists, otherwise the hosted artifactId, shareId, share revision rev, local sourceRev, protected flag, expiresAt and accessTag |
| PUT, create | expected equal to zero, positive sourceRev, title, kind, entry, files and optional password and expiresAt | A publication and one new reader token |
| PUT, update | Snapshot fields and the reviewed link guard | A new hosted revision under the same read-only link and access policy |
| PATCH | Reviewed link guard, expiresAt and optional password | Updates access in place without sending files or changing the revision |
| DELETE | Reviewed link guard | Revokes only that link and removes its mapping |

POST to the publication's `/responses` subpath to inspect or manage [responses](responses.md). Repinning closes the previous round. Revocation removes the associated rounds and ballots.

Both PUT operations accept an optional `preview` with a title, description and base64 JPEG. A server supporting preview routes sets `X-Space-Link-Preview: 1` so the desktop host can construct `/s/{shareId}#{token}`. Without this header the host returns a fragment-only link. Upgrade the server before sending a custom card. Only the card is public without a token.

The link grants read access to all bundled files. A password and expiration are optional. Only the creation response contains the raw token. The server stores its digest and a salted hash of any password. A share password travels to the selected server, so choose a separate password for each link. See [trust boundaries](security.md) for the reader flow.

The guard carries `expected`, `expectedShareId` and `expectedTag` from the observed `rev`, `shareId` and `accessTag`. [Link access](../../src/shares.ts) derives the opaque tag from the grant ID, pinned revision, password hash and expiration. A tag is a consistency check and grants no access. Hosted owner requests to `/api/artifacts/{id}/shares/{shareId}` also require the observed `expectedTag` for PATCH or DELETE. A PATCH either sets `rev` or changes access. To change access, omit `password` to retain the existing one, supply 8–256 characters to replace it, or pass null to remove it. Set `expiresAt` to a future ISO timestamp with a timezone, or null to remove the limit. Changing access can reactivate an expired link. Review the confirmation first.

## Conflicts and recovery

[Store.publish](../../src/store.ts) commits the snapshot, search index, publication mapping and share in a single SQLite write transaction. Each update submits a full replacement file set. Removing a file locally excludes it from the next shared revision. Local edits have no effect on an existing link until the owner publishes again.

An update requires the same share ID, access tag, share revision, last published remote revision, artifact kind and current hosted head. The local and remote revision counters are independent. **sourceRev** records the last submitted local revision even if a server owner repins the link elsewhere. An owner can deliberately publish a selected earlier local revision.

- A 409 means the request did not apply. Fetch the mapping again and inspect the server copy. Never retry a write automatically or convert an update into a creation.
- A direct edit to the hosted copy or a manual repin can block updates. To preserve that independent work, unpublish after checking the current link, then explicitly create a fresh publication. It gets a new artifact and a new URL.
- Revoking the link in the hosted sharing panel also clears the mapping. A stale update or deletion cannot act on a replacement link with the same revision number.
- After a transport failure, check the mapping before taking another action. If the creation response was lost, revoke the link and create another one to obtain a new token. A request with expected equal to zero creates a link whenever the mapping is absent, including after revocation.

Unpublishing retains the private hosted copy, its full revision history, other shares and any copies readers already saved. The hosted owner can archive the copy separately. A [database restore](backup.md) can bring back revoked grants. Recheck them before reopening access.

## Verification

Run `node --import tsx --test tests/publication.test.ts`. The [publication tests](../../tests/publication.test.ts) cover field validation, file replacement, stale writes, manual changes, independent grants and rollback after injected database failures. The [HTTP tests](../../tests/http.test.ts) verify authentication, password rotation, stale access changes and revocation. The [browser tests](../../e2e/link-access.spec.ts) exercise a protected reader and a private revision under the same URL.
