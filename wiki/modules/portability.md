# Portable artifact bundles

## Contract

The owner can export a single committed revision from a workspace via `GET /api/artifacts/{id}/export?rev={revision}`. [bundle](../../src/export.ts) packages the metadata and every file in that revision into an uncompressed ZIP. The archive includes the space, summary and source references. Check all of these and all bundled files for private data before distributing an export. Revoking an online share cannot revoke a downloaded copy.

The archive layout is deliberately small.

```text
artifact.json
files/report.md
files/assets/chart.png
```

The UTF-8 JSON manifest contains `id`, `rev`, `title`, `kind`, `entry`, `space`, `summary`, `sources` and `binary`. The entry and keys in the binary map are paths relative to `files/`. Binary values are MIME types such as `image/png`. Assets appear as raw bytes in the ZIP and as base64 data URLs in the workspace. Reserve the `data:<type>/<subtype>;base64,` prefix for binary assets. Other files use UTF-8 text. Keep file paths relative so references continue to work after extraction.

## Import and trust boundary

An authenticated owner sends the raw ZIP to `POST /api/import` with `Content-Type: application/zip`. [unpack](../../src/import.ts) accepts exports produced by this application. It validates the bytes in memory and returns a [Draft](../../src/model.ts). The owner creates a private artifact from that draft. The source UUID and revision are descriptive only. Each import gets a new UUID and starts at revision 1. History, comments, original author, favorites, archive state and sharing grants stay in the originating workspace. Use a [database backup](backup.md) for complete recovery.

Only import trusted work. File and checksum validation detects malformed input and accidental damage. It cannot authenticate the author, certify the content of an asset or make arbitrary JavaScript safe. The importer never executes code, reads external files or fetches URLs.

## Invariants and failures

- The raw archive limit is 12 MiB. The manifest is limited to 256 KiB. The ZIP must contain one manifest and 1–100 files.
- The reader accepts the exporter's single-volume, stored-entry layout. It rejects compressed, encrypted, duplicate, extra and out-of-order records. Repacking with general ZIP utilities can change the layout and make the archive ineligible.
- Local headers, directory records, names, sizes and CRC-32 must agree. UTF-8 text decoding is strict. Every binary map key must identify a bundled file.
- The complete draft must pass the [same checks as a new artifact](../../src/validate.ts). The 10 MiB content budget includes base64 expansion. A missing entry, ambiguous paths or invalid metadata fail the import before a store write.

## Verification

Run `node --import tsx --test tests/import.test.ts`. The [suite](../../tests/import.test.ts) checks byte-preserving round trips, independent private identities, malformed and duplicate records, path collisions, metadata constraints, file count and both size limits.
