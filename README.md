# Use That Space

[Try the interactive demo](https://efekurucay.com/usethatspace/#demo) · [Download the desktop app](https://efekurucay.com/usethatspace/#downloads) · [Self-host](#run-the-web-server)

An offline desktop app and self-hosted workspace for one person and their coding agents. Start a report with one agent, refine it in the browser and pick it up from a different client. Share a reviewed revision while keeping later edits private.

![Choose a local workspace or a server](docs/desktop.png)

**Early access.** One installation is one trust domain. Use it with trusted collaborators and tools. You own the database and can export the open files in each revision. There is no required model, AI account, external database or cloud service.

## Choose where your work lives

| | On this device | Self-hosted |
| --- | --- | --- |
| Open | Desktop app, no sign-in | Browser or a separate desktop window |
| Storage | SQLite under your OS user account | SQLite on your server, or [Cloudflare D1 with optional R2](wiki/modules/cloudflare.md) |
| Agent access | Local stdio, even when the window is closed | Authenticated HTTP MCP or stdio relay |
| Sharing | Explicitly publish one saved snapshot to a connected server | Share a reviewed revision, optionally with a password and expiration |

These are independent libraries. There is no automatic upload, background sync or account service. Each uses the same editors and revision checks. Connect only to servers you trust.

### Desktop

Download the archive for your platform from the [latest release](https://github.com/efekurucay/usethatspace/releases/latest), verify it against `SHA256SUMS` and extract the complete archive. These are early access builds with no publisher certificate or notarization. See [building from source](wiki/modules/desktop.md) if your OS blocks a downloaded build.

- **macOS** — Move Use That Space.app to Applications. The bundle has an ad hoc signature.
- **Windows** — Run Use That Space.exe with its companion files in place.
- **Linux** — Launch the Use That Space executable from the extracted folder. Keep Chromium sandboxing enabled.

Choose **On this device** to work offline. The packaged app includes its own runtime. Move the app into its permanent location. Choose **Connect an agent → Copy setup prompt** and paste it into a trusted coding agent on this device. It includes the local launch paths. Expand **MCP configuration** to copy just the JSON. Choose **Open by ID** to open a local link from an agent.

Choose **Connect to a server → Copy setup prompt** to plan and set up a private server with your coding agent. Review the hosting choice, cost and destination together. Once ready, select **I have a server URL**, paste the server address and sign in separately.

Use **Workspaces** to switch windows. Cmd/Ctrl+1 opens the device library and Cmd/Ctrl+2 opens the first server. On a trusted Mac, choose **On this device → Remember sign-in…** next to a saved HTTPS server. The app protects the owner token with macOS Keychain. Close the window to keep the saved sign-in. Signing out of the server in the app forgets it.

**Published r3** identifies a linked revision. **Draft** means the work differs from that revision. The device displays the last checked state. Use **Publish → Check server** to refresh it without sending files.

To send local work, choose **Publish** on a saved artifact, review the destination and every file, and confirm. Set an optional password and expiration. This creates a separate hosted copy and a read-only link. Edit the access settings in place without changing the URL. Copy the URL immediately. Updates and revocation require explicit confirmation. The hosted copy remains after revocation. See [publication details](wiki/modules/publication.md).

![The empty library with starter templates](docs/library.png)

## Run the web server

Use Node.js 22.18+ with npm. The server uses the built-in experimental SQLite module. Run the following from the repository root.

```sh
npm ci
npm run setup
npm run build
npm start
```

Open [127.0.0.1:8787](http://127.0.0.1:8787). Copy the value of `UTS_OWNER_TOKEN` from the local `.env` into the sign-in form. Keep this file out of Git and chat. Setup creates it only when absent. The default database is `data/workspace.sqlite`.

### Docker Compose

Docker Compose requires no local Node installation. From the project root, generate the same private environment file with a one-off container, then start the service.

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/workspace" -w /workspace node:22-bookworm-slim node scripts/setup.mjs
docker compose up --build -d
```

Compose binds the host's loopback address and uses a named volume. **Local Node and Docker have separate databases.** Choose one method, or move data explicitly. For a server accessible from other machines, configure a dedicated HTTPS origin, TLS proxy, backups and credentials using the [hosting guide](wiki/modules/hosting.md).

## Use it

- Pick a template or import an exported ZIP. Name the space when creating your artifact. Search by title, space, summary, source or file path.
- Edit the visual content or switch to **Source** to manage files. Save with Ctrl/Cmd+S. If another writer saved first, keep a copy of your draft or reload the current state.
- Use **Details** to write a concise handoff and references. Select saved text in **Source** to comment on specific lines. **Comments** can address an agent. The agent must check its inbox to answer.
- Choose **History** to name a checkpoint, compare a snapshot with the current revision or restore it as a new revision. Archive only removes work from the active library.
- Choose **Share** to release a read-only revision. Review every file, including embedded data and notes. A password and expiration are optional. Copy the URL immediately. Update or revoke it in the same panel. Anyone with access can copy the entire bundle.
- Use **Export ZIP** to keep the source files. Use a [database backup](wiki/modules/backup.md) to preserve the whole workspace.

## Connect a coding agent

Open **Connect an agent** in the library you want to use. **Preview prompt** shows the exact text before you copy it. The setup prompt asks your agent to reuse a matching connection and test it with `artifact_guide` without opening your work. A hosted prompt includes the server endpoint. Enter agent credentials only through a secret store.

For a local desktop workspace, use [local MCP](wiki/modules/local-mcp.md). For a self-hosted instance, point a Streamable HTTP MCP client at `http://127.0.0.1:8787/mcp`. Provide the separate `UTS_AGENT_DEFAULT` value through the client's secret store as a bearer credential. The owner token is never needed by an agent. Full agent keys can read and edit the artifact library. [Reviewer keys](wiki/modules/agents.md#review-one-space) restrict a hosted client to the active revisions of one space. Neither can manage shared links or read private app data through MCP.

Try asking a connected agent:

> Create a dashboard in Research using a CSV with month, signups and revenue. Add the data source to its metadata and return the private URL.

Then ask another agent:

> Find the Research dashboard, inspect its files and add the latest month without changing the rest. Check for open questions.

The [agent guide](wiki/modules/agents.md) covers per-agent keys, stdio clients, optional Use That Harness integration, revision checks and the tool reference. A [portable skill](skills/use-that-space/SKILL.md) describes the workflow.

## Formats and boundaries

| Content | Editable source | Browser support |
| --- | --- | --- |
| Web app | HTML, CSS, JS, JSX, TSX and bundled assets | Isolated preview, React components, private app data and approved API reads |
| Document | Markdown | GFM, local images, supported Mermaid diagrams |
| Slides | Markdown | Slide editor, ordering, presentation, print |
| Dashboard | CSV, TSV, JSON | Filters, sorting, metrics and charts |
| Poll | JSON | Single or multiple choices, anonymous responses and totals |
| Availability | JSON | Time zone conversion, availability heatmap and common meeting times |
| Design | JSON | Shapes, layers, text, SVG and PNG export |
| Whiteboard | Excalidraw JSON | Infinite canvas, arrows, freehand drawing, local images, Excalidraw, SVG and PNG export |
| Design system | JSON | Color, spacing, typography and CSS variable export |
| Mind map | Markdown outline | Interactive branch navigation |
| Spreadsheet | CSV or TSV tabs | Grid, ranges and cross-tab formulas |
| Data | JSON, YAML, XML, CSV, TSV | Source, validation and structured navigation |

Choose **New artifact → Whiteboard** to start with a sample board or import a `.excalidraw` file. The editor and fonts load from the app. Save a revision to keep your work. Shared readers can explore the drawing and download a copy.

The bundle limit is 100 files and 10 MiB of UTF-8 content including base64 assets. Editors have additional limits. See [format contracts](wiki/modules/editors.md). This release does not provide synchronized collaborative cursors, team roles, Office document fidelity, arbitrary cloud code execution or automatic external data refresh. See the [capability comparison](wiki/research.md) and [roadmap](wiki/roadmap.md).

## Collect responses

Ask your agent to create a **Poll** or **Availability** artifact. Preview it locally. On a server, choose **Share → Create link**. From the desktop, **Publish** the reviewed revision to your own server. Copy the link, then choose **Responses → Start collecting**. Show totals only if you want participants to see them.

Visitors need no account. A browser key lets them update their own answer. Close responses to preserve results, or revoke the link to delete all its rounds. A web app can add a [native response form](wiki/modules/responses.md) using `responses.json`.

## Build a small app

Choose **Web app → Source → New file → Add React starter**. Save the app and use **Load saved count** to approve private data access. Save a count, close the preview and load it again. A shared reader starts with an empty counter.

- [React and npm](wiki/modules/react.md) covers offline JSX/TSX compilation and bundling installed packages with `npm run vendor`. The preview never installs dependencies.
- [Private app data](wiki/modules/app-data.md) provides up to 256 KiB of JSON per web app with a version check on every write. Exports and publications exclude it.
- [External API reads](wiki/modules/api-access.md) require a user action and approval of each HTTPS GET. Use public JSON endpoints that allow browser access. Shared pages have neither capability.

## Development

```sh
npm run check
npm test
npm run build
npx playwright install chromium
npm run e2e
```

For the desktop target, also run `npm --prefix desktop ci`, `npm run desktop:build` and `npm run desktop:test` after installing root dependencies.

Browser tests run a separate in-memory workspace. Set `UTS_TEST_BROWSER` to a compatible Chromium executable to use an existing installation.

[Engineering wiki](wiki/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Apache-2.0](LICENSE)

The frontend build generates third-party notices at `/licenses.txt`.
