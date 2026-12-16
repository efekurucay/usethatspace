# Repository map

| Path | Responsibility |
| --- | --- |
| cloudflare/ | Worker entrypoint, D1 schema and adapter, private R2 or D1 files, local integration test |
| src/records.ts | Query and revision rules common to SQLite and D1 |
| src/responses.ts, src/response-routes.ts and src/response-store.ts | Form definitions, owner and visitor authorization, SQL guards and aggregates |
| web/Responses.tsx and web/editors/Responses.tsx | Hosted participation, owner controls, poll editor and availability grid |
| src/app-data.ts | JSON state limits, optimistic versions and response contract |
| web/Preview.tsx and src/frame.ts | Sandboxed application port and per-preview permission checks |
| desktop/ | Electron windows, session isolation, native packaging and packaged tests |
| src/desktop.ts | Local workspace settings and outbound publication |
| src/local-data.ts and src/local-mcp.ts | OS data location and direct stdio agent access |
| src/publication.ts | Authenticated hosted publication contract |
| src/model.ts | Shared artifact, revision, comment, grant and persistence contracts |
| src/ | TypeScript server, transport boundaries and persistence |
| web/ | Browser application and isolated HTML preview |
| web/editors/ | Typed templates, readers and editors |
| docs/ | [Public project site](https://efekurucay.com/usethatspace/) and README images. GitHub Pages serves this directory from main. |
| tests/ | Server contracts and editor logic |
| wiki/modules/ | Operational and behavioral contracts |
| wiki/decisions/ | Decisions with consequences and alternatives |
| wiki/_templates/ | Authoring conventions |

The production build compiles server modules into dist/ and browser assets into dist/web/. User data belongs outside the static root. The server does not serve the working directory.

The [interactive demo](../../docs/index.html) uses synthetic examples in browser memory. It runs without a workspace, credentials or a build step. Keep its URLs relative to the project directory and verify the demo and download links with [the site tests](../../e2e/site.spec.ts).

## Request flow

```mermaid
flowchart TD
    A[Agent] -->|Local stdio| L[Device store]
    N[Desktop window] -->|Private loopback| L
    N -->|Explicit publish via host| B
    A -->|Hosted MCP| B[HTTP server]
    S[Stdio client] --> T[Stdio adapter] -->|MCP| B
    H[Owner browser] -->|Session| B
    V[Reader] -->|Share token| B
    B -->|Agent tools| M[Tool handlers]
    B -->|Owner or pinned revision| D[Store]
    M --> D
    D --> Q[(SQLite)]
    H -->|Selected files| I[Opaque HTML frame]
    V -->|Released files| I
```

[server.ts](../../src/server.ts) starts the application. [http.ts](../../src/http.ts) separates the owner API, MCP transport, reader exchange and compiled UI. [model.ts](../../src/model.ts) defines the shared contract. [validate.ts](../../src/validate.ts) checks request shapes and the merged file map. [store.ts](../../src/store.ts) owns writes. [tools.ts](../../src/tools.ts) and [sheet.ts](../../src/sheet.ts) define the agent surface. [grid.ts](../../src/grid.ts) keeps CSV parsing consistent across the API and browser. [main.tsx](../../web/main.tsx) selects a private or public workspace route. [Preview.tsx](../../web/Preview.tsx) sends a one-shot bundle into [frame.ts](../../src/frame.ts).
