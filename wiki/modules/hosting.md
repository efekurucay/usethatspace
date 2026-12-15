# Self-hosting

Use one writable service per database and a persistent local filesystem. Node serves the compiled browser, JSON API, preview shell and MCP endpoint. There is no separate frontend server. See the [startup module](../../src/server.ts) and [Compose file](../../compose.yaml).

## Settings

| Name | Default and use |
| --- | --- |
| UTS_OWNER_TOKEN | Required. Long random sign-in secret for the owner. |
| UTS_AGENT_DEFAULT | Created by setup. Optional at runtime. Use a distinct key per trusted agent via UTS_AGENT_NAME. |
| UTS_REVIEWERS | Optional secret JSON array of read-only [space credentials](agents.md#review-one-space). |
| UTS_ORIGIN | Exact canonical browser origin. Default http://127.0.0.1:8787. No path or trailing slash. |
| UTS_HOST | Listen address. Native default 127.0.0.1. Container listens on all internal interfaces and Compose publishes on host loopback. |
| UTS_PORT | Native default 8787. Compose assumes this internal port. |
| UTS_DB | Native default data/workspace.sqlite. Container default /data/workspace.sqlite. |

Run `npm run setup` in a private directory or populate the environment from a secret manager. Owner and agent credentials must be unique, 32–256 characters of printable non-space ASCII. Generate random values, never reuse a password. Restrict the environment file to the service account. Restart after rotating credentials. Recreate a Compose container after editing its environment file.

## HTTPS deployment

Use a dedicated hostname with no untrusted sibling services on other ports. Place a TLS reverse proxy on the same machine. Set `UTS_ORIGIN=https://space.example.org` to match the real hostname. Preserve the external Host and Origin headers. Do not expose the upstream port to other machines. This Caddy example assumes an operator-controlled domain pointing at the proxy.

```caddyfile
space.example.org {
    request_body {
        max_size 16MB
    }
    reverse_proxy 127.0.0.1:8787
}
```

Allow at least 30 seconds for inbox waits. Do not log request bodies, Authorization headers, cookies or response bodies. Disable proxy caching for the API, MCP, HTML shell and preview. Add rate limits at the trusted edge. Never put the database or backups under the web root. Only hashed static assets are long-lived.

## Operational checks

Run `docker build -t usethatspace:test .` and `node scripts/verify-compose.mjs` to check persistence. The [verification script](../../scripts/verify-compose.mjs) creates an isolated Compose project with a temporary secret, recreates the container and checks that a document survives but its browser session does not. It removes only the test project's volume.

1. Verify GET /healthz returns HTTP 200 with the configured Host header. Verify anonymous GET /api/artifacts and POST /mcp return 401.
2. Sign in and create a synthetic document. Restart the server and sign in again. The document should remain, and sessions should expire.
3. Connect a test agent and make a revision. Open a pinned link in a private browser, revoke it and reload. Ensure no private comments or sources were sent.
4. Rehearse [backup and recovery](backup.md) using a second file before accepting important work. Monitor free space. Retained revisions have no automatic garbage collection.
5. For Compose, use `docker compose stop` to stop the application without removing its volume. Keep snapshots outside the running service. Removing the data volume destroys the workspace.

The [Dockerfile](../../Dockerfile) uses an unprivileged runtime. A new named volume inherits the data directory's ownership. For a bind mount, give the container's node account write access to that directory only. Do not share a SQLite file over a network filesystem or run multiple replicas.
