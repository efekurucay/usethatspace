# Desktop runtime

## Run and package

Install Node.js 22.18+ and npm for development. The packaged application includes its runtime. Run on the target OS with a native Node installation. The build uses two lockfiles so web hosting does not install Electron. macOS requires command-line developer tools for ad hoc signing. Windows and Linux use the system tar utility. Use a graphical login for the full smoke test.

```sh
npm ci
npm --prefix desktop ci
npm run desktop:build
npm run desktop:test
```

[package.mjs](../../desktop/package.mjs) stages compiled code, web assets, production modules and notices. It does not include the repository, environment, tests or workspace files. The local output is under `desktop/dist/packages/`. The portable archives are in `desktop/dist/archives/`. The native builds are development artifacts. A macOS ad hoc signature verifies bundle integrity locally but provides no publisher identity. Public distribution through OS installers needs publisher signing and, on macOS, notarization.

## Release packages

Tag the tested main commit as `vX.Y.Z` and prepare a draft release for that tag. Run [Stage release packages](../../.github/workflows/release.yml) on main with the tag and the successful [Verify](../../.github/workflows/ci.yml) run ID. The job checks the source commit and each archive digest before uploading the three packages and `SHA256SUMS`. Review the draft before publishing. CI retains its source archives for seven days. The macOS build uses an ad hoc signature. Desktop downloads have no publisher notarization.

## Application icon

The [Avlu mark](../../web/mark.svg) is the source for the browser tab and the [shared wordmark](../../web/ui.tsx). Export the same artwork to [desktop/icons](../../desktop/icons) for packaging. Use a 512 px PNG for the Electron window and Linux, an ICO with 16, 32, 128 and 256 px frames for Windows, and an ICNS with 16, 32, 128, 256 and 512 pt sizes at both 1× and 2× for macOS. Verify the 16 px rendering and refresh the README screenshots from an empty test library.

## Device behavior

The [Electron main process](../../desktop/main.ts) owns the library, server windows and permissions. Opening the app creates the [device data folder](local-mcp.md) if necessary. Its `workspace.sqlite` holds artifacts, the `Browser` subdirectory contains shell data, and `workspaces.json` stores the local onboarding choice, canonical addresses and last checked publication metadata. For backup, point the [backup command](backup.md) at the device database explicitly. Keep encrypted sign-ins local to the Mac. Do not use network or sync folders for a live SQLite database.

- The loopback service starts with a new port and random in-memory credential on each launch. Electron injects authentication into requests for that exact origin. Private API requests require top-level fetches. Local owner login, public shares, agent HTTP calls and hosted publication routes are unavailable there.
- Local agents can launch the packaged executable directly using the JSON from **Connect an agent**. It includes an absolute executable path, the bundled stdio script, `ELECTRON_RUN_AS_NODE=1` and the same data directory. Regenerate the configuration after moving the app. The app can exit while a client keeps its own stdio process alive.
- Use **Open by ID** to navigate to a local artifact. The app also understands `usethatspace://local/a/{uuid}` when passed as an argument or opened by macOS through its bundle URL scheme. OS link registration can vary. A link is a locator and grants no permissions.
- Closing the last window exits the GUI and its private server. There is no login item. Remote cookies live only in the in-memory partition for their exact server address. Closing a remote window retains the session until sign-out, removal, expiry or app exit.
- [Settings and transfers](../../src/desktop.ts) accept bare HTTPS origins or loopback HTTP. A one-session sign-in is entered in the server window. A Mac owner can also explicitly [remember an HTTPS sign-in](desktop-ui.md). The host uses its session cookie for a fixed publication route on that origin. It never forwards redirects. Inspecting a mapping sends a derived identifier, with no file bodies. A publish reads the selected immutable local revision from storage. See [publication](publication.md).
- The native **Workspaces** menu focuses the local library or an explicitly saved origin. A remote window can request the fixed destination `usethatspace://local/` to focus the device library. It receives no handle, data or arbitrary navigation capability.
- Windows use sandboxing and context isolation with no Node access or preload API. The workspace origin handles normal traffic. Only the top-level studio may send a reviewed [external JSON request](api-access.md), without workspace credentials. A document link can prompt the user to copy the external address. The app does not automatically open it in the system browser. Only connect trusted servers. Refer to [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security) and [HTML preview limits](security.md).

## Verification

The [desktop API tests](../../tests/desktop.test.ts) check loopback access, invalid addresses, sign-in requirements and redirect refusal. The [packaged smoke test](../../desktop/smoke.mjs) starts the distributed MCP executable with a disposable directory, creates a document and exercises the GUI against an isolated server. It checks ZIP export, a reader link, explicit updates, revocation, sandboxed HTML and persistence across restart. For a runner without a desktop session run `npm run desktop:test -- --stdio-only` to verify just the packaged MCP entry. [CI](../../.github/workflows/ci.yml) builds on macOS, Windows and Linux and tests the full graphical workflow on macOS.

See the [workspace controls](desktop-ui.md) and [local MCP configuration](local-mcp.md).
