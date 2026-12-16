# Desktop workspace and release controls

## Choose a workspace

[Owner](../../web/main.tsx) enters the [desktop shell](../../web/Desktop.tsx) only for an authenticated session with `desktop: true`. Other installations use the browser sign-in and sharing flow. The desktop renderer calls same-origin HTTP endpoints. Saved tokens and session cookies are never returned to the renderer.

- Choose **Workspaces** from the app menu in either window. Cmd/Ctrl+1 focuses the local library. Cmd/Ctrl+2 through 9 open the first eight saved servers. The sidebar offers direct access to the first three. The server window also offers **On this device** at sign-in and in the library. Switching keeps open drafts intact.
- On macOS, select **On this device → Remember sign-in…** beside a saved HTTPS destination. Verify the origin and enter its owner token. The app checks the login before saving it with [Keychain protection](security.md). Opening that server or checking a publication can establish a new session. Ordinary local browsing stays offline.
- Close the window to keep the sign-in. **Forget token** removes the saved credential and keeps the current session. **Sign out** in the desktop server window also ends the server session. Removing the address deletes the device's saved credential and publication badges for it. Sign-in in an external browser is independent.

- **On this device** records the local choice. Future launches open the local library directly. A direct artifact link can open the editor even before a local workspace has been selected.
- **Connect to a server → Copy setup prompt** prepares a conversation about single-owner hosting with Docker, Node.js or Cloudflare. The [setup prompt](../../web/AgentSetup.tsx) asks the agent to obtain approval before provisioning or deploying and return a verified origin. Copying does not contact a provider, register a destination or send any files.
- **I have a server URL → Save and open** saves the origin and asks the desktop host to open a separate server window. Use HTTPS or HTTP on loopback. Enter credentials only in the server's own window. Each workspace has an independent library.
- In the local [library](../../web/Library.tsx), choose **On this device** in the sidebar to manage workspaces. Close a server window before removing the saved address. Forgetting an address leaves its files and published links in place.
- Returning focus to the local window refreshes saved addresses and the library listing. An open editor keeps its draft and uses the [revision check](workspace.md) to handle incoming edits.
- **Connect an agent → Copy setup prompt** includes the [local MCP](local-mcp.md) configuration for this installation. **MCP configuration → Copy configuration** copies the JSON alone. Both include local paths. Only share them with a trusted agent that may read and edit every local artifact. The prompt carries only the executable, arguments and the Electron and local directory settings. Use **Open by ID** with the UUID or a `usethatspace://local/a/{id}` link from the agent.

**Export ZIP** downloads the selected saved revision through the authenticated window. A local ZIP includes private metadata, so review it before distributing it. **Preview prompt** displays exactly what **Copy setup prompt** copies. If clipboard access is unavailable, the copy control opens a read-only dialog with the text selected. Escape dismisses just that dialog.

## Publish a saved revision

1. Open a local artifact. Save the draft or select a saved revision from **History**. [Studio](../../web/Studio.tsx) blocks publishing drafts and pauses live refresh during review.
2. Choose **Publish**, pick a destination, then **Check server**. If prompted, open the destination, sign in there as its owner, return to the local window and check again. Choosing a destination sends no files.
3. Inspect the destination, local revision, title and every included path. Anyone with the read-only link can copy every bundled file. Source references, handoff summaries and private discussion stay local. Remove secrets from the files before publishing.
4. Review the optional [public link preview](workspace.md#link-previews). Optionally set a password of 8–256 characters and an expiration in local time. Choose **Publish revision**, review the destination and access settings, then **Confirm publish**. Copy the URL immediately. The server keeps its own copy. Subsequent local edits leave that copy untouched.
5. To change reader permissions, inspect again and choose **Edit access**. A blank replacement keeps the current password. **Remove password** disables the password prompt. Clear the date to remove the expiration. Choose **Review access** and **Confirm access**. The original URL and pinned revision stay the same. Reopening an expired link gives access to people who retained it.
6. To change the linked version, inspect again and use **Update link** followed by **Confirm update**. This preserves the link password and expiration. To stop reads through this link, use **Revoke link** and **Confirm revoke**. Revoking the link leaves any downloads and the remote artifact's history intact.

[The publication dialog](../../web/Publish.tsx) sends the local ID, selected destination, action, guards and any approved preview and access settings to the [desktop host](../../src/desktop.ts). The host handles the transfer. Password and expiry edits do not upload the artifact. Updates and revocations include the inspected remote revision, share ID and access tag. Changing the destination clears the inspected state and confirmation. A conflict or network error requires a fresh check. A failed response can occur after the server committed the operation. Verify the remote state before trying again.

## Verification

[Desktop browser tests](../../e2e/desktop-ui.spec.ts) exercise the chooser, local and hosted prompt contents, clipboard fallback, origin management, local ID navigation, draft guard, sign-in error, server switch, protected publishing, access changes, updating and revoking using a simulated desktop transport and an isolated HTTP workspace. Run `npm run build` followed by `npx playwright test e2e/desktop-ui.spec.ts`. Verify the native window and real server session separately using disposable workspaces.
