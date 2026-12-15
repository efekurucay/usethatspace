# Desktop agents over stdio

## Contract

A trusted MCP client launches the [local entry point](../../src/local-mcp.ts) as a child process and exchanges protocol messages on stdin and stdout. The process opens the desktop database directly through [Store](../../src/store.ts). It can work while the desktop window is closed. There is no HTTP listener, account, bearer key or persistent background service in this path. A client can keep the process open for the duration of its session. Closing stdin cancels outstanding inbox waits and closes SQLite.

Use **Connect an agent** in the local library for the installed application’s launch settings. For a source checkout, build the project and point your client at the absolute paths for Node.js and the compiled entry point. For example, a client with an MCP server map can use this configuration.

```json
{
  "mcpServers": {
    "space-local": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/usethatspace/dist/local-mcp.js", "--agent", "researcher"]
    }
  }
}
```

Use the [agent tool reference](agents.md) for search, reads, guarded writes, spreadsheets and questions. The optional `--agent` label defaults to `default`. It accepts 1–80 ASCII letters, digits, hyphens or underscores, beginning with a letter or digit. The process lowercases the label. The name `owner` is reserved. Labels identify the writer and route inbox questions. Anyone who can run the command as the local user can choose a label and access every space and revision in that database. Only grant this access to trusted clients. No local MCP tool publishes content.

Local references use `usethatspace://local/a/{id}`. They identify a record on this device. Keep the ID if your client cannot open the reference. A shared HTTPS address requires a separate owner action on a server. To work on a hosted workspace directly, connect to its [HTTP endpoint or stdio relay](agents.md) instead.

## Data location and writes

The desktop and local agent use [localDirectory](../../src/local-data.ts) and the filename `workspace.sqlite`.

| Platform | Default directory |
| --- | --- |
| macOS | `~/Library/Application Support/Use That Space` |
| Windows | `%LOCALAPPDATA%\Use That Space` with a fallback to the home profile’s `AppData\Local\Use That Space` |
| Linux | `$XDG_DATA_HOME/usethatspace` or `~/.local/share/usethatspace` |

Set `UTS_LOCAL_DIR` to the same absolute directory for both processes when overriding this location. Include it in the client's environment if that client filters environment variables such as `XDG_DATA_HOME`. Relative overrides fail before opening the database. The hosted service's `UTS_DB` and `.env` settings are independent. Keep the directory on local storage under the user's control. Newly created directories and database files use owner-only permissions on Unix. Existing permissions and Windows access controls remain the operator's responsibility.

An agent and desktop instance can open separate connections to the same database. The [revision transaction](storage.md) serializes competing writes. Send the observed `baseRev` on each edit. A conflict requires inspecting the latest revision and reconciling the intended change. Keep requests bounded. The local stdio read buffer allows 16 MiB including JSON framing, and the stored artifact limit is 10 MiB. Use range operations for large sheets and targeted edits for text.

## Verification

Run `node --import tsx --test tests/local-mcp.test.ts`. The [tests](../../tests/local-mcp.test.ts) use temporary directories, two independent MCP clients and a desktop-style SQLite connection. They check discovery, handoff, competing edits, persistence, invalid settings and exit on client disconnect.
