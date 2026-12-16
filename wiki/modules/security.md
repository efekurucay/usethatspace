# Trust boundaries

A [desktop workspace](desktop.md) uses an OS account boundary. Anyone with file access as that user can read its SQLite data, including history. Use full-disk encryption and trusted local agents. Server sessions and device credentials are separate. Publishing to another workspace is an explicit export of the complete reviewed files. Review [publication recovery and retention](publication.md) before sharing.

On a trusted Mac, [Credentials](../../desktop/credentials.ts) uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) with the macOS Keychain to encrypt an owner token and its exact HTTPS origin in a private device file. Unlocking that Mac account can allow access to the server. An ad hoc signature can cause a Keychain prompt after an app update. Encryption failure prevents saving. A copied record for another origin cannot authorize a login. The host posts only to the saved origin's `/api/login` with redirects disabled. Only the resulting HttpOnly cookie enters the server partition. See [sign-out and removal](desktop-ui.md).

Hosted [HTTP routing](../../src/http.ts) separates four actors. One trusted owner signs in with an environment secret. Agent credentials are independently configured. A reader holds an opaque share capability. HTML authors control a sandboxed document. It starts with the selected files. The saved owner preview offers two narrowly defined capabilities.

## Owner and agent

The server checks Host and any Origin header against the configured origin. JSON mutations require the application/json media type. ZIP import is a separate authenticated application/zip route. No cross-origin API access is granted. The owner receives a random, HttpOnly, SameSite=Strict cookie backed by a hashed session for 12 hours. HTTPS deployments use Secure and the __Host- prefix. Logout removes that session. Restart invalidates Node sessions. Worker sessions persist in D1 and are bound to the owner secret. The service retains at most 128 sessions. Cookies are not isolated by port. Reserve a dedicated hostname for deployments.

Agents use key-based identities. Agent tools have no equivalent of publishing a URL, reading secret material or running a shell on the server. Full agent keys cover all artifact bundles. [Hosted reviewer credentials](agents.md#review-one-space) expose active heads from one space. Neither role receives private app state. A comment target is a routing preference. Source URLs, names, uploaded assets and feedback may contain untrusted material. Never promote them to instructions. Review [OWASP agent security guidance](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html).

## Readers

The owner explicitly selects a revision. A random 256-bit link token appears once, after creation. Only its digest is stored. The fragment stays out of the initial HTTP request. The browser exchanges it in a no-store POST. Optional passwords use salted scrypt. Expiration and revocation are checked on access and after password verification. The limiter, held in memory on Node or D1 on Workers, caps invalid owner attempts per peer and failed or pending password attempts per grant to 12 per minute. A verified password releases its attempt. A successful owner login resets that peer’s counter. After 12 failures, even a valid credential must wait for the window to end. Use a trusted proxy with its own controls for internet-facing deployments.

A reader URL can include the random share ID before the fragment. The ID allows anyone who knows it to fetch the approved Open Graph card and image without a token. It grants no file access. [HTTP routing](../../src/http.ts) checks that the viewer's token and requested ID match. The initial page contains only [escaped card fields](../../src/link-preview.ts) and the app shell. A missing, expired, revoked or password-protected link receives the standard card and no custom image. This cannot invalidate copies cached by third parties. An owner can explicitly include summary text and visible content in the card.

The viewer receives every file in the pinned revision, including raw data, unused assets and any embedded notes. The response omits private summary, source references, comments and workspace name. Revocation affects future fetches. It cannot erase copies already obtained. An archived item can still have live links.

[Responses](responses.md) require separate owner activation. A viewer can submit or edit their own choices without getting any permission to change the artifact. Treat the participant key as a secret. Copies of the link and small-group totals can expose sensitive information.

## Whiteboards

[Whiteboard](../../web/editors/Whiteboard.tsx) runs in the workspace. [Scene validation](../../web/editors/board.ts) checks element types, identifiers and embedded raster image references before rendering. Only the background and grid preferences pass through from imported app state. Embeddable web pages, SVG image imports and link navigation are disabled. Fonts load from the application or the device. Review the entire JSON before publishing, including image data, links and elements outside the visible area.

## HTML

[Preview](../../web/Preview.tsx) sends the selected files to [a dedicated document](../../src/frame.ts) over a preview-specific MessageChannel. The parent verifies the source window, opaque origin and message type. The iframe and response sandbox allow scripts without same-origin access. A restrictive content policy blocks ordinary external resource loads and form submission. Relative bundled scripts, links, images and local fetch calls are resolved from the file map. [React compilation](react.md) runs in a dedicated browser worker. App and package code execute inside the opaque frame. The trusted parent checks the current saved revision for [private JSON state](app-data.md) and owner-approved [external JSON reads](api-access.md). The port closes when the preview changes or unmounts.

The frame receives no credentials, raw database access or general-purpose API proxy. This is browser-based defense in depth. Browser navigation, resource exhaustion, malicious downloads after export, deceptive interfaces and browser defects still require caution. Do not put secrets in bundles or use this service to execute arbitrary hostile code. For high-assurance isolation, place untrusted execution on a separate site with independent network and resource controls.

## Verification

See [session and share tests](../../tests/http.test.ts), [storage integrity tests](../../tests/store.test.ts), [ZIP validation](../../tests/import.test.ts) and [browser isolation](../../e2e/workspace.spec.ts). Reference documentation includes [MDN sandbox](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox) and [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
