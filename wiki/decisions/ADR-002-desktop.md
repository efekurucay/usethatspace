# ADR-002 Desktop and hosted workspaces

Status: Accepted

## Context

A single user needs to keep local work accessible to several independent coding agents, even while the desktop application is closed. The user can also run a hosted workspace for remote access and client review. Sending files off the device must require a separate decision.

## Decision

Use one editor bundle and one TypeScript storage and tool contract. A desktop workspace belongs to an OS user. Each server origin identifies a separate trust domain. Saving an origin records an address only. Connecting opens that server in its own isolated session. No background agent or automatic replication is required.

The owner may explicitly remember a verified HTTPS login on macOS. [Keychain-backed encryption](../modules/security.md) binds a device record to one origin while the web partition remains ephemeral. Persisting the entire browser partition would retain unrelated server data and leave session expiration unresolved. Closing a window preserves this choice. Signing out in the app removes it.

The [desktop host](../../desktop/main.ts) embeds Electron and its Node runtime. It binds a loopback HTTP server on an ephemeral port with a per-launch credential. The browser sees the same React application as a hosted install. The [local MCP entry](../../src/local-mcp.ts) runs directly in the packaged executable's Node mode. Local writers use the same [SQLite revision checks](../modules/storage.md). Only the desktop host or a hosted owner session can initiate [publication](../modules/publication.md) through the application.

## Alternatives

A browser bookmark needs a running service. A system webview with a [Tauri sidecar](https://v2.tauri.app/develop/sidecar/) keeps the browser out of the distribution but requires separate runtime packaging for SQLite and stdio, plus editor tests across system webviews. Electron increases package size while providing one Chromium target and Node for both entry points. Desktop dependencies stay outside the hosted install. Reassess this trade-off using installer size, memory consumption and startup time on target devices.

## Consequences

The SQLite file and agent labels rely on local OS access. The server's owner secret never signs a device request. A published snapshot gets independent history and permissions on the target server. Concurrent remote changes can block a publication update. Follow the [recovery rules](../modules/publication.md) rather than retrying a lost response. Verify the packaged executable and the direct stdio path with [native smoke tests](../../desktop/smoke.mjs).
