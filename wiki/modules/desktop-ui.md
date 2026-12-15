# Desktop workspace and release controls

## Choose a workspace

[Owner](../../web/main.tsx) enters the [desktop shell](../../web/Desktop.tsx) only for an authenticated session with `desktop: true`. Other installations use the browser sign-in and sharing flow. The desktop renderer calls same-origin HTTP endpoints. It receives no remote sign-in token.

- **On this device** records the local choice. Future launches open the local library directly. A direct artifact link can open the editor even before a local workspace has been selected.
- **Connect to a server** saves an origin and asks the desktop host to open a separate server window. Use HTTPS or HTTP on loopback. Enter credentials only in the server's own window. Each workspace has an independent library.
- In the local [library](../../web/Library.tsx), choose **On this device** in the sidebar to manage workspaces. Close a server window before removing the saved address. Forgetting an address leaves its files and published links in place.
- Returning focus to the local window refreshes saved addresses and the library listing. An open editor keeps its draft and uses the [revision check](workspace.md) to handle incoming edits.
- **Connect an agent** provides the local MCP client configuration, including the installed executable and arguments. Only give it to clients trusted to access every local artifact. Use **Open by ID** with the UUID or a `usethatspace://local/a/{id}` link from the agent.

**Export ZIP** downloads the selected saved revision through the authenticated window. A local ZIP includes private metadata, so review it before distributing it. If clipboard access is unavailable, copy controls open a read-only text dialog with the content selected for manual copying.

## Publish a saved revision

1. Open a local artifact. Save the draft or select a saved revision from **History**. [Studio](../../web/Studio.tsx) blocks publishing drafts and pauses live refresh during review.
2. Choose **Publish**, pick a destination, then **Check server**. If prompted, open the destination, sign in there as its owner, return to the local window and check again. Choosing a destination sends no files.
3. Inspect the destination, local revision, title and every included path. Anyone with the read-only link can copy every bundled file. Source references, handoff summaries and private discussion stay local. Remove secrets from the files before publishing.
4. Choose **Publish revision** and **Confirm publish**. Copy the URL immediately. A new link has no password or expiration. The server keeps its own copy. Subsequent local edits leave that copy untouched.
5. To change the linked version, inspect again and use **Update link** followed by **Confirm update**. To stop reads through this link, use **Revoke link** and **Confirm revoke**. Revoking the link leaves any downloads and the remote artifact's history intact.

[The publication dialog](../../web/Publish.tsx) sends only the local ID, selected destination, action and revision guards to the [desktop host](../../src/desktop.ts). The host handles the transfer. Updates and revocations submit the inspected remote revision and share ID together. Changing the destination clears the inspected state and confirmation. A conflict or network error requires a fresh check. A failed response can occur after the server committed the operation. Verify the remote state before trying again.

## Verification

[Desktop browser tests](../../e2e/desktop-ui.spec.ts) exercise the chooser, origin management, local ID navigation, draft guard, sign-in error, server switch, publishing, updating and revoking using a simulated desktop transport and an isolated HTTP workspace. Run `npm run build` followed by `npx playwright test e2e/desktop-ui.spec.ts`. Verify the native window and real server session separately using disposable workspaces.
