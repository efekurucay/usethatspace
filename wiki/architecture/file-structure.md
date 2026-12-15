# Repository map

| Path | Responsibility |
| --- | --- |
| src/model.ts | Shared artifact, revision, comment, grant and persistence contracts |
| src/ | TypeScript server, transport boundaries and persistence |
| web/ | Browser application and isolated HTML preview |
| web/editors/ | Typed templates, readers and editors |
| tests/ | Server contracts and editor logic |
| wiki/modules/ | Operational and behavioral contracts |
| wiki/decisions/ | Decisions with consequences and alternatives |
| wiki/_templates/ | Authoring conventions |

The production build compiles server modules into dist/ and browser assets into dist/web/. User data belongs outside the static root. The server does not serve the working directory.
