import { randomUUID } from 'node:crypto';
import {
  Problem,
  type Info,
  type Revision,
  type Comment,
  type Artifact,
  type Draft,
  type Patch,
  type Query,
} from './model.js';
import { querySchema } from './validate.js';

type Row = Record<string, unknown>;

export function asRevision(row: Row): Revision {
  const { rev, author, updatedAt } = JSON.parse(String(row.info)) as Info;
  return {
    rev,
    author,
    createdAt: updatedAt,
    changed: JSON.parse(String(row.changed)),
    ...(row.label ? { label: String(row.label) } : {}),
  };
}

export function asComment(row: Row): Comment {
  return { ...JSON.parse(String(row.body)), resolved: Boolean(row.resolved) };
}

// unicode61 folds dotted I, but leaves Turkish dotless i distinct from uppercase I.
export function searchText(text: string) {
  return text.normalize('NFC').replaceAll('ı', 'i');
}

export function page(limit?: number, offset = 0): [number, number] {
  if (!querySchema.safeParse({ limit, offset }).success) throw new Problem(400, 'Invalid page');
  return [limit ?? -1, offset];
}

export function catalogQuery(query: Query, includeLinks = false) {
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) throw new Problem(400, 'Invalid search query');
  const { q = '', space, kind, archived = false, favorite, limit = 100, offset = 0 } = parsed.data;
  // Treat query text as terms, never as an FTS expression.
  const terms = searchText(q).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (q.trim() && !terms.length) return null;
  const expression = terms.map((term) => `"${term}"*`).join(' AND ');
  // Only the hosted owner's catalog needs the active link revision. Keep MCP searches metadata-only.
  const info = includeLinks
    ? `json_patch(r.info, json_object('publishedRev', (
    SELECT max(s.rev) FROM shares s WHERE s.artifactId = a.id
      AND (s.expiresAt IS NULL OR julianday(s.expiresAt) > julianday('now'))
  )))`
    : 'r.info';
  const sql = `
      SELECT ${info} AS info FROM artifacts a
      JOIN revisions r ON (r.artifactId, r.rev) = (a.id, a.head)
      ${expression ? 'JOIN catalog ON catalog.rowid = a.searchId' : ''}
      WHERE json_extract(r.info, '$.archived') = ?
        AND (? IS NULL OR json_extract(r.info, '$.favorite') = ?)
        AND (? IS NULL OR json_extract(r.info, '$.space') = ?)
        AND (? IS NULL OR json_extract(r.info, '$.kind') = ?)
        ${expression ? 'AND catalog MATCH ?' : ''}
      ORDER BY ${expression ? 'bm25(catalog, 8, 4, 2, 1, 1, 1, 8),' : ''} r.rowid DESC
      LIMIT ? OFFSET ?
    `;
  const flag = favorite == null ? null : Number(favorite);
  return {
    sql,
    params: [
      Number(archived),
      flag,
      flag,
      space ?? null,
      space ?? null,
      kind ?? null,
      kind ?? null,
      ...(expression ? [expression] : []),
      limit,
      offset,
    ],
  };
}

export function snapshot(draft: Draft, author: string, base?: Artifact): Artifact {
  const now = new Date().toISOString();
  return {
    ...draft,
    id: base?.id ?? randomUUID(),
    rev: (base?.rev ?? 0) + 1,
    createdAt: base?.createdAt ?? now,
    updatedAt: now,
    author,
    archived: false,
    favorite: false,
  };
}
export function patchArtifact(base: Artifact, patch: Patch): Artifact {
  const files = new Map(Object.entries(base.files));
  for (const [path, value] of Object.entries(patch.files ?? {})) {
    if (value === null) files.delete(path);
    else files.set(path, value);
  }
  return { ...base, ...patch, files: Object.fromEntries(files) };
}
export function nextRevision(base: Artifact, content: Artifact, author: string): Artifact {
  return {
    ...content,
    id: base.id,
    kind: base.kind,
    rev: base.rev + 1,
    createdAt: base.createdAt,
    updatedAt: new Date().toISOString(),
    author,
  };
}
export function changedFiles(next: Artifact, base?: Artifact) {
  const paths = new Set([...Object.keys(base?.files ?? {}), ...Object.keys(next.files)]);
  return [...paths].filter((path) => next.files[path] !== base?.files[path]).sort();
}
