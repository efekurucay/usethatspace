# Private app data

## Contract

Use one JSON value per saved web app. An owner opening an HTML, JSX or TSX artifact can approve access for that preview. The [React counter](react.md) demonstrates loading and saving. Provide an explicit action so users understand why access is requested.

```js
async function recordExpense(expense) {
  if (!window.space?.canUseServices) throw new Error('Open the saved app as its owner.');
  const { value, version } = await window.space.storage.read();
  return window.space.storage.write([...(value ?? []), expense], version);
}
```

- A first read returns `{value:null,version:0}`. A successful write returns the saved value and an incremented version. Write `null` with the latest version to clear the value.
- Use JSON-compatible values up to 256 KiB encoded as UTF-8. The trusted parent issues owner requests at `/api/artifacts/{id}/state`. GET requires a positive `rev` query parameter. PUT requires JSON containing `rev`, `expected` and `value`.
- [The frame](../../src/frame.ts) has no credentials. [Preview](../../web/Preview.tsx) binds operations to the exact artifact ID and revision. Closing the frame discards consent. Denial returns 403. Snapshot, shared, draft and conflicted previews cannot access the store.
- [SQLite](../../src/store.ts) checks the head and app data version inside a write transaction. [D1](../../cloudflare/store.ts) uses a conditional upsert. A stale write returns 409. Read and reconcile before retrying. Oversized payloads return 413.

## Boundaries

The value is separate from files, comments, version history, ZIP exports, MCP tools and publication. It is part of the private database and its backups. A restored revision sees the current data only after fresh approval. A duplicate or imported copy starts empty. Archiving retains the value. Data is not encrypted by the app. Never approve code you do not trust, including npm imports. Review outbound URLs for sensitive data.

## Verification

[Storage tests](../../tests/app-data.test.ts) cover isolation, recovery, limits and conflicts. [Browser tests](../../e2e/app-data.spec.ts) exercise consent and shared access, and [React tests](../../e2e/react.spec.ts) verify persistence across reload.
