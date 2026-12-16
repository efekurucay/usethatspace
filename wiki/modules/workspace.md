# Browser workspace

## Contract

One owner manages a library of private artifacts. An agent can continue an artifact by its stable ID. Visitors see the revision selected for their link.

| Route        | Actor and result                                                                           | Implementation                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `/`          | The owner signs in and browses metadata.                                                   | [Owner and Gate](../../web/main.tsx), [Library](../../web/Library.tsx)                           |
| `/a/{id}`    | The owner inspects, edits, duplicates or exports a bundle. Signing in keeps the target ID. | [Studio and Workspace](../../web/Studio.tsx), [Source](../../web/Source.tsx)                     |
| `/s/{shareId}#{token}` or `/s#{token}` | A visitor views a revision and can answer an enabled [form](responses.md).                | [Public](../../web/main.tsx), [Viewer](../../web/Studio.tsx), [HTTP handlers](../../src/http.ts) |

### Find and create

Search with **Cmd/Ctrl K**. The library fetches metadata in batches of 200 and applies the selected space, type and sort order. Recent means edited within seven days. Archive is a separate scope. The illustrations describe the format and never execute user content. A space is the name on an artifact. Type a new space in the creation form or change it in **Details**. The rail lists spaces represented by active artifacts.

**New artifact** creates a private revision from a [template](../../web/editors/templates.ts). **Import ZIP** creates an independent artifact from a Use That Space export. **Source** shows the entry file and other files in the bundle. Uploaded text files remain editable. Other uploads are encoded as data URLs, which count toward the 10 MiB storage limit. Use **Details** to add a short purpose, source references and copy the ID for a trusted agent.

### Coordinate edits

The browser keeps a saved base and an in-memory draft. **Save** or **Cmd/Ctrl S** submits metadata and changed file contents. Deletions use `null`. The [workspace](../../web/Studio.tsx) checks the revision number every five seconds in a visible tab and on return to that tab. Checks pause during requests, share review, history preview or conflict resolution. A clean draft can follow an agent update. An unsaved draft stays open if the server advances.

[Comments](../../web/Panels.tsx) are independent of file edits. Select text in **Source** on a saved file with the Comments panel closed. **Comment on selection** opens the composer with a file and line range attached to the revision you selected. If the path and range exceed 256 characters, only the first line is referenced. The location can be edited. The note stays on that revision even when someone else saves a change while you type. Questions identify an agent by name. Use `default` for the key created by the setup command. [Agent tools](../../src/tools.ts) expose unresolved, addressed questions through `artifact_inbox` for active artifacts. The panel refreshes the thread list every 15 seconds while visible. An open question does not authorize execution. Its agent label routes questions within the same trust domain.

### Review and share

Open **History** to inspect a saved revision. **Compare with current** [compares](../../web/Comparison.tsx) metadata and one selected file at a time against the latest loaded revision. It trims matching leading and trailing lines and shows up to eight lines per side. Lines between separate edits may match. Binary assets, text over 65,536 UTF-16 units or a line over 320 units cause a size summary for the pair. Restoring requires confirmation and appends a revision.

**Name checkpoint** attaches a private label of up to 80 characters to a selected revision. Renaming and removal require the expected label. If another edit wins, reload the label before retrying. These actions leave artifact contents, revision numbers and links untouched.

**Share** opens a review dialog with the precise revision and a list of included paths. **Create link** grants read access to all files at that revision. Optional password and local expiration settings apply to this link. The raw link is displayed once. Copy it before leaving. Choose **Edit access** to add, change or remove a password or expiration. Review the settings before **Confirm access**. This keeps the URL and revision intact. Extending an expired link restores access for people who retained the URL and any required password. Updating a link to the current revision preserves these settings. [Responses](responses.md) are opt-in for each link and revision. Both revision updates and revocations require confirmation. A concurrent change invalidates the reviewed [link guard](publication.md).

### Link previews

Choose **Customize link preview** in Share or Publish to make a card public. Review the suggested title and first 300 characters of the summary. Replace private text. [The editor](../../web/LinkPreview.tsx) captures the saved revision locally at 1200 × 630. For HTML, a separate sandbox renders without app services. Fonts, animation and complex layouts may differ from the live view. Use **Capture again** or **Upload cover** to supply a JPEG, PNG or WebP up to 10 MiB. The card shows the center crop sent to the server. Confirm only after checking it.

Each revision update needs a fresh choice. Leaving the option off gives a generic card. Password protection removes the custom card. To give a fragment-only link a custom preview, create a fresh link. Messaging apps may retain cached text or images. See [reader access](security.md#readers) and the [browser checks](../../e2e/link-access.spec.ts).

## Invariants and failures

- The server verifies an owner session for private routes. Credentials for the MCP endpoint are separate. The browser stores its grid/list preference locally. It does not persist a draft. Text uploads must be UTF-8. Source preserves any leading byte order mark and rejects invalid text. Save before closing. If authorization expires, use another tab to sign in again.
- Every patch and restore supplies the base revision. On conflict, save an independent copy or explicitly discard the draft and reload. The client never automatically retries the rejected edit.
- A share URL carries a secret in the fragment. The viewer sends it to the same-origin view endpoint in a POST body. Private comments and workspace metadata stay outside the viewer. Files can still contain sensitive information. Anyone with access can copy the full bundle. Revocation blocks later reads and cannot remove copies already delivered.
- Archive, restoration and private edits do not republish or revoke a shared revision. Review every link separately.

## Verification

Run `npm run build` and `npm run e2e` with a Playwright browser. [Workspace tests](../../e2e/workspace.spec.ts) exercise document creation, comments, history, link pinning, revocation, HTML preview and phone-sized readers. [Handoff tests](../../e2e/handoff.spec.ts) run an isolated in-memory workspace on loopback port 18789. They verify direct sign-in at an artifact URL, agent refresh, conflict recovery, bounded comparisons, checkpoint conflicts, file upload and ZIP round trips. For manual conflict testing, open the same artifact in two sessions. Change the source in one and save a different edit in the other. The first draft must remain intact and offer to save a copy.
