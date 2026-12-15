# ADR-001 Single-owner self-hosting

Status: Accepted

## Context

An owner wants to resume one report from several independent machines and coding agents. A client should see a reviewed revision while edits continue privately. No specific model, agent, account provider or orchestration tool is required.

## Decision

Run one Node service with a persistent SQLite volume. The service is authoritative for revisions. Open text and encoded asset files travel as a bundle. Keep publication grants independent of the editable artifact. Use browser sessions for the owner and a separate tool interface for agents. An external discovery CLI can connect as a client.

## Alternatives and consequences

A folder convention is sufficient for agents sharing one checkout, but provides no remote owner session or revocable client view. An independent database service would add administration for a single writer. SQLite gives transactional updates on a local disk. Keep one writable service per database volume. Back up the database, including any active journal, using a consistent snapshot. Offline edits outside the service require an explicit import. Exported files alone do not reconstruct comments or publication grants.
