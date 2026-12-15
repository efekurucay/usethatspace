# Use That Space

A self-hosted workspace for one person and their coding agents. Start a report with one agent, refine it in the browser and pick it up from a different client. Share a reviewed revision while keeping later edits private.

![The empty library with ten starter templates](docs/library.png)

**Early access.** One installation is one trust domain. Use it with trusted collaborators and tools. You own the database and can export the open files in each revision. There is no required model, AI account, external database or cloud service.

## Run locally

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

Point a Streamable HTTP MCP client at `http://127.0.0.1:8787/mcp`. Provide the separate `UTS_AGENT_DEFAULT` value through the client's secret store as a bearer credential. The owner token is never needed by an agent. Agent keys can read and edit the whole workspace. They cannot create or change shared links.

Try asking a connected agent:

> Create a dashboard in Research using a CSV with month, signups and revenue. Add the data source to its metadata and return the private URL.

Then ask another agent:

> Find the Research dashboard, inspect its files and add the latest month without changing the rest. Check for open questions.

The [agent guide](wiki/modules/agents.md) covers per-agent keys, stdio clients, optional Use That Harness integration, revision checks and the tool reference. A [portable skill](skills/use-that-space/SKILL.md) describes the workflow.

## Formats and boundaries

| Content | Editable source | Browser support |
| --- | --- | --- |
| Web app | HTML, CSS, JS and bundled assets | Isolated preview with relative files |
| Document | Markdown | GFM, local images, supported Mermaid diagrams |
| Slides | Markdown | Slide editor, ordering, presentation, print |
| Dashboard | CSV, TSV, JSON | Filters, sorting, metrics and charts |
| Design and whiteboard | JSON | Shapes, layers, text, SVG and PNG export |
| Design system | JSON | Color, spacing, typography and CSS variable export |
| Mind map | Markdown outline | Interactive branch navigation |
| Spreadsheet | CSV or TSV tabs | Grid, ranges and cross-tab formulas |
| Data | JSON, YAML, XML, CSV, TSV | Source, validation and structured navigation |

The bundle limit is 100 files and 10 MiB of UTF-8 content including base64 assets. Editors have additional limits. See [format contracts](wiki/modules/editors.md). This release does not provide synchronized collaborative cursors, team roles, Office document fidelity, arbitrary cloud code execution or automatic external data refresh. See the [capability comparison](wiki/research.md) and [roadmap](wiki/roadmap.md).

## Development

```sh
npm run check
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Browser tests run a separate in-memory workspace. Set `UTS_TEST_BROWSER` to a compatible Chromium executable to use an existing installation.

[Engineering wiki](wiki/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Apache-2.0](LICENSE)

The frontend build generates third-party notices at `/licenses.txt`.
