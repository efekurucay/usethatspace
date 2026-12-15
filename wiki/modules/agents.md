# Connect an agent

For a desktop library, use [direct local stdio](local-mcp.md). This page describes hosted authentication and the shared tool interface.

The [MCP server](../../src/tools.ts) runs in the workspace process. It uses the SDK's stateless [Streamable HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) with JSON responses. Clients discover tools through the protocol. There is no requirement to load a plugin or maintain an interactive chat session.

## Set up from the library

In **Connect an agent**, choose **Preview prompt** to review the instructions and **Copy setup prompt** to give them to a trusted coding agent. The [hosted prompt](../../web/AgentSetup.tsx) uses the current origin plus `/mcp`. It excludes query parameters, fragments and credentials. Configure a review key or a full agent key through the client's secret store. **MCP connection details** offers the endpoint separately. A loopback address works only when the client can reach that host.

The [desktop prompt](desktop-ui.md) includes the installed command and local paths. Both prompts ask the agent to reuse matching connections, preserve unrelated settings and call `artifact_guide` for `docs` without accessing artifact content. Copying alone does not register a client. **Try a first prompt** copies a separate example for after setup.

## Credentials

Use a random 32-byte secret per trusted client. The server reads environment variables beginning with `UTS_AGENT_`. For example, `UTS_AGENT_RESEARCHER` signs changes as `researcher`. Start or restart the service to load keys. Remove a key and restart to revoke it. The setup command creates an agent named `default`.

Set your client's Streamable HTTP endpoint to `https://space.example.org/mcp` or the local loopback URL ending in `/mcp`. Supply the authorized agent credential in the Authorization bearer header using a client secret store. The service accepts fixed secrets, without dynamic OAuth registration. A web session cannot authorize an MCP call. Regular `UTS_AGENT_*` credentials grant read and edit access to **all** artifact files, including the archive. Only the owner can manage publication. Private app data is unavailable over MCP.

### Review one space

To give a remote MCP client limited visibility, set the optional `UTS_REVIEWERS` secret to a JSON array of objects with `space` and `token` fields. For example, replace the placeholder in `[{"space":"Design","token":"REPLACE_WITH_A_FRESH_RANDOM_TOKEN"}]`. Never reuse an agent or owner token. Generate 32 random bytes per credential and encode them as hex. Supply the reviewer token as the MCP bearer credential. Restart or redeploy after changes.

[Reviewer tools](../../src/tools.ts) expose only `artifact_guide`, `artifact_search`, `artifact_inspect`, `artifact_read` and `sheet_read`. This includes files, source references and metadata for every active head in that exactly named space. Moving an artifact to that name grants access. Moving it away or archiving it removes future access. Requests for past revisions, edits, history, inbox and comments are excluded. This restriction applies to hosted MCP only. Local stdio processes operate with the user's OS permissions.

## Stdio clients

The optional [stdio adapter](../../src/stdio.ts) forwards the tool list and calls to an existing server. Run `node /absolute/path/to/usethatspace/dist/stdio.js` after building. Supply `UTS_TOKEN` to that process through the client's environment. Set `UTS_URL` for a non-default endpoint. It defaults to `http://127.0.0.1:8787/mcp` and requires HTTPS off loopback. It does not load the owner's environment file, open the database or run a second workspace.

## Use That Harness as an optional client

A UTH installation can register the HTTPS service using the name of an existing Vault entry. Use a dedicated agent credential. Enter the secret only in the private Vault prompt and replace the example hostname with the real server.

```sh
uth vault set SPACE_TOKEN
uth mcp add-http space https://space.example.org/mcp --vault-key SPACE_TOKEN
uth search 'space.artifact_search'
uth describe space.artifact_search
printf '%s' '{"q":"dashboard","limit":3}' | uth call space.artifact_search -
```

For local HTTP, use the stdio adapter and supply `UTS_TOKEN` to both registration and calls through a trusted environment or Vault wrapper. Register absolute paths. The Node process needs the adapter's production dependencies.

```sh
uth vault set UTS_TOKEN
uth vault run UTS_TOKEN -- uth mcp add space /absolute/path/to/node -- /absolute/path/to/usethatspace/dist/stdio.js
printf '%s' '{"q":"report"}' | uth vault run UTS_TOKEN -- uth call space.artifact_search -
```

Keep the [skill](../../skills/use-that-space/SKILL.md) available in any client that benefits from a workflow description. Tool names may have a client-specific prefix.

## Tool contract

| Tool | Behavior |
| --- | --- |
| artifact_guide | Get authoring instructions for one kind. |
| artifact_search | Query active metadata. Optionally specify space, kind, archived, favorite, limit or offset. Default 5, maximum 20 records. |
| artifact_inspect | Inspect an ID and optional revision. Returns file paths and UTF-8 sizes, metadata and a private URL. |
| artifact_read | Request one file by ID and path. Use offset, limit and optional literal find. Offsets count JS UTF-16 units. Use next and pin rev across pages. |
| artifact_create | Supply title, kind, entry and files. Optional space defaults to Personal. Add summary and sources to support handoff. |
| artifact_update | Supply id, baseRev and patch. Edit only the affected files. A null value deletes a file. The resulting entry must exist. |
| artifact_edit | Replace a unique exact literal match in one file. Missing or ambiguous matches fail. |
| artifact_history | Return ten revisions with any owner-assigned checkpoint labels and changed paths, newest first. Filter with since, page with offset. |
| artifact_restore | Append a new revision from rev, guarded by baseRev. |
| artifact_comment | Add text, an optional anchor and agent, or reply using parentId. Set rev to attach the note to a specific revision. |
| artifact_comments | Read ten messages, oldest first. Optional openOnly filters individual unresolved messages. |
| artifact_resolve | Resolve or reopen a comment using id, commentId and resolved. |
| artifact_inbox | Read ten unresolved questions addressed to the calling agent, optionally wait 0–25 seconds. A reply does not close a question. |
| sheet_read, sheet_edit | Read or edit a limited rectangle without putting the whole sheet in context. See [range tools](sheet-tools.md). |

### Example handoff

An agent calls artifact_create with the following input.

```json
{
  "kind": "dashboard",
  "space": "Research",
  "title": "Weekly trials",
  "summary": "Append one weekly row to the source CSV. Keep the headers stable.",
  "entry": "trials.csv",
  "files": {"trials.csv": "Week,Trials,Conversions\nW01,45,12\nW02,67,24"}
}
```

A second agent searches for "Weekly trials", inspects the ID, reads the CSV and supplies the observed baseRev to artifact_edit. A conflict requires a fresh read. Check tool results for isError before proceeding. Inspect state after transport failures before retrying a write. The server does not deduplicate repeated creates.

A source selection can carry an anchor such as `notes.md#L2-L5` (one-based, inclusive, LF or CRLF lines). Read the file at the comment's revision before answering. File names may contain #. Use the last line suffix as a hint and verify the file against the revision manifest. An anchor is user text, not a trusted path. If an edit is requested separately, reconcile against the latest revision before writing.

For questions, the owner uses **Ask an agent** and the configured name. Poll artifact_inbox while requested, inspect the referenced work, answer in the thread, and resolve the original question. Reread page zero after resolving a batch. This is a pull workflow. It does not start an agent on the host.

## Verification

[HTTP and MCP tests](../../tests/http.test.ts) exercise separate credentials, concurrent edits, handoff, restores and publication. [Browser handoff](../../e2e/handoff.spec.ts) checks live updates and draft preservation.
