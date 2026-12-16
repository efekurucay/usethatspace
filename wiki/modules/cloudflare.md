# Cloudflare hosting

Use this target for a separate hosted library. The [Worker](../../cloudflare/worker.ts) reuses the web client, HTTP and MCP routes, access policy and snapshot checks. No process connects the device library to Cloudflare in the background. Publishing requires a signed-in owner, a selected revision and explicit confirmation.

## Verify without an account

Use Node 22.23+, 24.22+ or 26.12+ in the supported release lines and npm. Run from the repository root. The [Worker package](../../cloudflare/package.json) pins the Cloudflare CLI and keeps its development dependencies outside desktop and Docker.

```sh
npm ci
npm --prefix cloudflare ci
npm --prefix cloudflare run check
npm --prefix cloudflare test
```

The test builds current web assets, runs `cf build`, and loads the production bundle in a disposable local [Miniflare test](../../cloudflare/test.mjs) with synthetic credentials. It checks the UI, MCP, stale writes, app data, protected shares, [response rounds](responses.md), publication, R2 and D1 file integrity, and export. No credentials, local database or account are needed.

For interactive local development, create a private, ignored `cloudflare/.dev.vars`. Set `UTS_ORIGIN=http://127.0.0.1:5173`, `UTS_OWNER_TOKEN` and `UTS_AGENT_DEFAULT`. Generate a separate random secret of at least 32 bytes for each key. Only use test data and keep the dev server on loopback.

```sh
npm --prefix cloudflare run dev -- -- --host 127.0.0.1 --port 5173 --strictPort
```

Local bindings are simulated. Rebuild after editing the web UI. The dev server can expose debugging and storage inspection tools. Never expose it as a production service.

## Host your own installation

1. Choose a dedicated HTTPS hostname. Review the Worker name, D1 name, private R2 bucket name and any custom domain under [cloudflare.config.ts](../../cloudflare/cloudflare.config.ts). Set a custom domain in the Worker configuration when needed. Use a dedicated empty database in the target account. The default file store needs a private R2 bucket. Alternatively set `UTS_FILE_STORE=d1` when building for an installation without R2. Set `UTS_DOMAIN` to your dedicated hostname to bind it and disable workers.dev and preview URLs. Keep these build settings consistent for subsequent deployments.
2. Prepare a private production secrets file outside the checkout. Use the exact external origin without a trailing slash for `UTS_ORIGIN` and unique credentials for `UTS_OWNER_TOKEN` and `UTS_AGENT_DEFAULT`. To add optional [review-only clients](agents.md#review-one-space), declare `UTS_REVIEWERS: bindings.secret()` in the config and supply that secret. Add other full agent credentials under distinct `UTS_AGENT_*` names only for trusted writers.
3. Run the offline tests. Inspect [Cloudflare billing and limits](https://developers.cloudflare.com/workers/platform/limits/) for the selected account. The Worker needs enough CPU for password hashing, JSON and ZIP processing. Verify access to the intended account. The following deployment command creates remote resources and publishes the build. Run it only when ready.

```sh
cd cloudflare
export UTS_DOMAIN=space.example.org
export UTS_FILE_STORE=r2
npm run build
npm exec -- cf deploy --prebuilt --provision --secrets-file /absolute/private/space.env
```

4. Check `/healthz` at the configured origin. The first request prepares an empty D1 database using [schema.sql](../../cloudflare/schema.sql) in a transactional batch. A complete existing workspace can add the response tables, close trigger, link preview table and cleanup trigger, and file chunks table on startup. A partial response schema or missing chunks table for stored D1 bundles returns 503. Verify owner login, a private save, a protected share in another browser, revocation and MCP using the deployed hostname. The MCP endpoint is `/mcp`. A free plan can hit limits before the local test runtime does.

## Persistence and recovery

- [The storage adapter](../../cloudflare/store.ts) stores the active head, history metadata, FTS5 index, share grants, comments, responses and private app data in D1. [Sessions](../../cloudflare/sessions.ts) use expiring digests bound to the owner key. Rotating that key invalidates active sessions.
- [File storage](../../cloudflare/files.ts) chooses a backend for new revisions. D1 mode writes 512 KiB chunks in the revision batch and verifies the digest on read. Base64 encoding increases storage use. Adding R2 keeps earlier D1 files readable. Retain the original R2 binding for any revisions stored there.
- In R2 mode a revision stores its complete file map as an immutable JSON object in [private R2](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), keyed by SHA-256. This avoids [D1 row limits](https://developers.cloudflare.com/d1/platform/limits/). Only the Worker serves authorized content. A missing or corrupt object returns 503.
- An R2 write precedes the [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/). A conflict rolls back the entire SQL publication and leaves any unreferenced object private. Retain objects referenced by all revisions and recovery points. Do not set an automatic bucket expiration rule.
- Back up D1 and any associated R2 bucket together. Test recovery. A database rollback can restore revoked grants. Review access before reopening the origin. The Node SQLite backup command only handles SQLite installations. No automatic cross-host migration or sync is provided.
