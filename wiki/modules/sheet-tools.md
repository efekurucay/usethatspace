# Spreadsheet range tools

## Contract

The [MCP tools](../../src/sheet.ts) operate on an existing CSV or TSV text file in a sheets artifact. Specify an exact relative path or omit it to select the entry file. A1 includes the first row, even if it contains headers. Addresses are case-insensitive, and both endpoints are inclusive.

| Tool | Arguments | Result |
| --- | --- | --- |
| sheet_read | id, optional path, range such as B2 or B2:C3 | id, selected path, range, revision (rev) and a rectangular values array |
| sheet_edit | id, optional path, baseRev, top-left cell and rectangular values array | id, selected path, starting cell, rows and columns written, and committed rev |

Read B2:C3, inspect the raw strings, then write from B2 with the returned rev as baseRev. For example, values of `[["001","=SUM(A1:A2)"],["","ok"]]` write two rows and clear B3. Missing cells read as empty strings. Writes extend the sheet with blanks when necessary. The server never evaluates formulas. Treat cells as untrusted data and review formulas before opening an export in external spreadsheet software.

## Invariants and limits

- Each operation spans at most 256 cells within A1:IV10000. A read result or an edit's values array may contain up to 16 KiB of UTF-8 JSON. Split large ranges into smaller requests. For a single oversized cell, inspect the file with `artifact_read`.
- The [shared grid parser](../../src/grid.ts) processes the selected tab in memory. The tab limit is 2 million UTF-16 code units, 10,000 rows and 256 columns. The agent receives only the requested range. Saving reserializes the tab, preserving other cell values while normalizing quoting and line endings.
- One edit commits one [artifact revision](storage.md). A conflict (409) means another write advanced the artifact, possibly in another tab. Read again and reconcile before submitting another edit. Multiple requests are separate commits.

## Verification

[Transport tests](../../tests/sheet.test.ts) use linked in-memory MCP transports and an isolated SQLite store. Run them with `node --import tsx --test tests/sheet.test.ts`.
