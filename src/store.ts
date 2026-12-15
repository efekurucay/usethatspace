import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import { Problem } from './model.js';
import type {
  Artifact,
  Comment,
  Draft,
  Grant,
  InboxItem,
  Info,
  Library,
  Note,
  Patch,
  Publication,
  PublicationTarget,
  PublicationWrite,
  Query,
  Revision,
  Share,
} from './model.js';
import { querySchema, validateDraft } from './validate.js';

const schema = `
  PRAGMA busy_timeout = 3000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS revisions (
    artifactId TEXT NOT NULL,
    rev INTEGER NOT NULL CHECK (rev > 0),
    info TEXT NOT NULL,
    changed TEXT NOT NULL,
    PRIMARY KEY (artifactId, rev)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS checkpoints (
    artifactId TEXT NOT NULL,
    rev INTEGER NOT NULL,
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
    PRIMARY KEY (artifactId, rev),
    FOREIGN KEY (artifactId, rev) REFERENCES revisions(artifactId, rev)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS artifacts (
    searchId INTEGER PRIMARY KEY,
    id TEXT UNIQUE NOT NULL,
    head INTEGER NOT NULL,
    FOREIGN KEY (id, head) REFERENCES revisions(artifactId, rev)
  ) STRICT;
  CREATE VIRTUAL TABLE IF NOT EXISTS catalog USING fts5(
    title, summary, space, kind, sources, paths, id, tokenize='unicode61 remove_diacritics 2'
  );
  CREATE TABLE IF NOT EXISTS blobs (
    digest TEXT PRIMARY KEY,
    body TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS files (
    artifactId TEXT NOT NULL,
    rev INTEGER NOT NULL,
    path TEXT NOT NULL,
    digest TEXT NOT NULL REFERENCES blobs(digest),
    PRIMARY KEY (artifactId, rev, path),
    FOREIGN KEY (artifactId, rev) REFERENCES revisions(artifactId, rev)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    artifactId TEXT NOT NULL,
    rev INTEGER NOT NULL,
    parentId TEXT,
    body TEXT NOT NULL,
    resolved INTEGER NOT NULL CHECK (resolved IN (0,1)),
    UNIQUE (artifactId, id),
    FOREIGN KEY (artifactId, rev) REFERENCES revisions(artifactId, rev),
    FOREIGN KEY (artifactId, parentId) REFERENCES comments(artifactId, id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS questions_by_agent
    ON comments (lower(trim(json_extract(body, '$.agent'))))
    WHERE resolved = 0 AND parentId IS NULL;
  CREATE TABLE IF NOT EXISTS shares (
    id TEXT PRIMARY KEY,
    artifactId TEXT NOT NULL,
    rev INTEGER NOT NULL,
    tokenHash TEXT UNIQUE NOT NULL,
    passwordHash TEXT,
    expiresAt TEXT,
    FOREIGN KEY (artifactId, rev) REFERENCES revisions(artifactId, rev)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS shares_by_artifact ON shares(artifactId);
  CREATE TABLE IF NOT EXISTS publications (
    key TEXT PRIMARY KEY,
    shareId TEXT UNIQUE NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
    publishedRev INTEGER NOT NULL CHECK (publishedRev > 0),
    sourceRev INTEGER NOT NULL CHECK (sourceRev > 0)
  ) STRICT;
`;

type Row = Record<string, SQLOutputValue>;

function asRevision(row: Row): Revision {
  const { rev, author, updatedAt } = JSON.parse(String(row.info)) as Info;
  return {
    rev,
    author,
    createdAt: updatedAt,
    changed: JSON.parse(String(row.changed)),
    ...(row.label ? { label: String(row.label) } : {}),
  };
}

function asShare(row: Row): Share {
  return {
    id: String(row.id),
    rev: Number(row.rev),
    expiresAt: row.expiresAt as string | null,
    protected: row.passwordHash !== null,
  };
}

function asComment(row: Row): Comment {
  return { ...JSON.parse(String(row.body)), resolved: Boolean(row.resolved) };
}

// unicode61 folds dotted I, but leaves Turkish dotless i distinct from uppercase I.
function searchText(text: string) {
  return text.normalize('NFC').replaceAll('ı', 'i');
}

function page(limit?: number, offset = 0): [number, number] {
  if (!querySchema.safeParse({ limit, offset }).success) throw new Problem(400, 'Invalid page');
  return [limit ?? -1, offset];
}

export class Store implements Library {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    try {
      this.db.exec(schema);
    } catch (err) {
      this.db.close();
      throw err;
    }
  }

  close() {
    this.db.close();
  }

  private write<T>(apply: () => T): T {
    // Reserve the writer before reading the head, including across separate CLI processes.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = apply();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw err;
    }
  }

  list(query: Query = {}): Info[] {
    const parsed = querySchema.safeParse(query);
    if (!parsed.success) throw new Problem(400, 'Invalid search query');
    const { q = '', space, kind, archived = false, favorite, limit = 100, offset = 0 } = parsed.data;
    // Treat query text as terms, never as an FTS expression.
    const terms = searchText(q).match(/[\p{L}\p{N}]+/gu) ?? [];
    if (q.trim() && !terms.length) return [];
    const expression = terms.map((term) => `"${term}"*`).join(' AND ');
    const rows = this.db.prepare(`
      SELECT r.info FROM artifacts a
      JOIN revisions r ON (r.artifactId, r.rev) = (a.id, a.head)
      ${expression ? 'JOIN catalog ON catalog.rowid = a.searchId' : ''}
      WHERE json_extract(r.info, '$.archived') = ?
        AND (? IS NULL OR json_extract(r.info, '$.favorite') = ?)
        AND (? IS NULL OR json_extract(r.info, '$.space') = ?)
        AND (? IS NULL OR json_extract(r.info, '$.kind') = ?)
        ${expression ? 'AND catalog MATCH ?' : ''}
      ORDER BY ${expression ? 'bm25(catalog, 8, 4, 2, 1, 1, 1, 8),' : ''} r.rowid DESC
      LIMIT ? OFFSET ?
    `);
    const flag = favorite == null ? null : Number(favorite);
    return rows
      .all(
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
      )
      .map((row) => JSON.parse(String(row.info)));
  }

  private info(id: string, rev?: number): Info {
    const row = this.db
      .prepare(
        `
      SELECT r.info FROM artifacts a JOIN revisions r
        ON r.artifactId = a.id AND r.rev = coalesce(?, a.head)
      WHERE a.id = ?
    `,
      )
      .get(rev ?? null, id);
    if (!row) throw new Problem(404, 'Artifact or revision not found');
    return JSON.parse(String(row.info));
  }

  head(id: string): number {
    const row = this.db.prepare('SELECT head FROM artifacts WHERE id = ?').get(id);
    if (!row) throw new Problem(404, 'Artifact not found');
    return Number(row.head);
  }

  get(id: string, rev?: number): Artifact {
    const info = this.info(id, rev);
    // Pin the immutable revision across both reads even if a new head is committed.
    const rows = this.db
      .prepare(
        `
      SELECT path, body FROM files JOIN blobs USING (digest)
      WHERE artifactId = ? AND rev = ? ORDER BY path
    `,
      )
      .all(id, info.rev);
    const files = Object.fromEntries(rows.map((row) => [String(row.path), JSON.parse(String(row.body))]));
    return { ...info, files };
  }

  private append(next: Artifact, base?: Artifact): Artifact {
    validateDraft(next);
    const { files, ...info } = next;
    const { id, rev, title, summary, space, kind, sources } = info;
    const paths = new Set([...Object.keys(base?.files ?? {}), ...Object.keys(files)]);
    const changed = [...paths].filter((path) => files[path] !== base?.files[path]).sort();
    this.db
      .prepare('INSERT INTO revisions (artifactId, rev, info, changed) VALUES (?, ?, ?, ?)')
      .run(id, rev, JSON.stringify(info), JSON.stringify(changed));
    const addBlob = this.db.prepare(
      'INSERT INTO blobs (digest, body) VALUES (?, ?) ON CONFLICT (digest) DO NOTHING',
    );
    const addFile = this.db.prepare('INSERT INTO files (artifactId, rev, path, digest) VALUES (?, ?, ?, ?)');
    const keepFile = this.db.prepare(`
      INSERT INTO files (artifactId, rev, path, digest)
      SELECT artifactId, ?, path, digest FROM files WHERE artifactId = ? AND rev = ? AND path = ?
    `);
    for (const [path, content] of Object.entries(files)) {
      if (base && base.files[path] === content) {
        keepFile.run(rev, id, base.rev, path);
        continue;
      }
      // Encode text as JSON to preserve embedded NULs across SQLite TEXT reads.
      const body = JSON.stringify(content);
      const digest = createHash('sha256').update(body).digest('hex');
      addBlob.run(digest, body);
      addFile.run(id, rev, path, digest);
    }
    const head = this.db
      .prepare(
        `
      INSERT INTO artifacts (id, head) VALUES (?, ?)
      ON CONFLICT (id) DO UPDATE SET head = excluded.head RETURNING searchId
    `,
      )
      .get(id, rev)!;
    this.db.prepare('DELETE FROM catalog WHERE rowid = ?').run(head.searchId);
    this.db
      .prepare(
        'INSERT INTO catalog (rowid, title, summary, space, kind, sources, paths, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        head.searchId,
        ...[title, summary, space, kind, sources.join(' '), Object.keys(files).join(' '), id].map(searchText),
      );
    return next;
  }

  private snapshot(draft: Draft, author: string, base?: Artifact): Artifact {
    const now = new Date().toISOString();
    return this.append(
      {
        ...draft,
        id: base?.id ?? randomUUID(),
        rev: (base?.rev ?? 0) + 1,
        createdAt: base?.createdAt ?? now,
        updatedAt: now,
        author,
        archived: false,
        favorite: false,
      },
      base,
    );
  }

  create(draft: Draft, author: string): Artifact {
    return this.write(() => this.snapshot(draft, author));
  }

  private revise(id: string, baseRev: number, author: string, edit: (base: Artifact) => Artifact): Artifact {
    return this.write(() => {
      const base = this.get(id);
      if (base.rev !== baseRev)
        throw new Problem(409, `Revision conflict. Read revision ${base.rev} before retrying.`);
      return this.append(
        {
          ...edit(base),
          id,
          kind: base.kind,
          rev: base.rev + 1,
          createdAt: base.createdAt,
          updatedAt: new Date().toISOString(),
          author,
        },
        base,
      );
    });
  }

  update(id: string, baseRev: number, patch: Patch, author: string): Artifact {
    return this.revise(id, baseRev, author, (base) => {
      const files = new Map(Object.entries(base.files));
      for (const [path, value] of Object.entries(patch.files ?? {})) {
        if (value === null) files.delete(path);
        else files.set(path, value);
      }
      return { ...base, ...patch, files: Object.fromEntries(files) };
    });
  }

  history(id: string, since = 0, limit?: number, offset?: number): Revision[] {
    this.info(id);
    return this.db
      .prepare(
        `
      SELECT info, changed, label FROM revisions LEFT JOIN checkpoints USING (artifactId, rev)
      WHERE artifactId = ? AND rev > ? ORDER BY rev DESC LIMIT ? OFFSET ?
    `,
      )
      .all(id, since, ...page(limit, offset))
      .map(asRevision);
  }

  checkpoint(id: string, rev: number, label: string, expected: string): Revision {
    return this.write(() => {
      const current = this.db
        .prepare(
          `SELECT info, changed, label FROM revisions
        LEFT JOIN checkpoints USING (artifactId, rev) WHERE artifactId = ? AND rev = ?`,
        )
        .get(id, rev);
      if (!current) throw new Problem(404, 'Revision not found');
      if ((current.label ?? '') !== expected)
        throw new Problem(409, 'Checkpoint changed. Reopen History to review its name.');
      if (label) {
        this.db
          .prepare(
            `INSERT INTO checkpoints(artifactId, rev, label) VALUES (?, ?, ?)
          ON CONFLICT(artifactId, rev) DO UPDATE SET label = excluded.label`,
          )
          .run(id, rev, label);
      } else {
        this.db.prepare('DELETE FROM checkpoints WHERE artifactId = ? AND rev = ?').run(id, rev);
      }
      return asRevision({ ...current, label });
    });
  }

  restore(id: string, baseRev: number, rev: number, author: string): Artifact {
    return this.revise(id, baseRev, author, () => this.get(id, rev));
  }

  comments(id: string, limit?: number, offset?: number, openOnly = false): Comment[] {
    this.info(id);
    return this.db
      .prepare(
        `
      SELECT body, resolved FROM comments WHERE artifactId = ? AND (? = 0 OR resolved = 0)
      ORDER BY rowid LIMIT ? OFFSET ?
    `,
      )
      .all(id, Number(openOnly), ...page(limit, offset))
      .map(asComment);
  }

  inbox(agent: string, limit = 10, offset = 0): InboxItem[] {
    const bounds = page(limit, offset);
    if (!agent.trim()) return [];
    const rows = this.db.prepare(`
      SELECT c.artifactId, c.body, c.resolved, json_extract(r.info, '$.title') AS title
      FROM comments c
      JOIN artifacts a ON a.id = c.artifactId
      JOIN revisions r ON (r.artifactId, r.rev) = (a.id, a.head)
      WHERE c.resolved = 0 AND c.parentId IS NULL
        AND lower(trim(json_extract(c.body, '$.agent'))) = lower(?)
        AND json_extract(r.info, '$.archived') = 0
      ORDER BY c.rowid LIMIT ? OFFSET ?
    `);
    return rows.all(agent.trim(), ...bounds).map((row) => ({
      ...asComment(row),
      artifactId: String(row.artifactId),
      title: String(row.title),
    }));
  }

  comment(id: string, note: Note, author: string, target?: number): Comment {
    return this.write(() => {
      const { rev } = this.info(id, target);
      if (
        note.parentId !== null &&
        !this.db.prepare('SELECT 1 FROM comments WHERE artifactId = ? AND id = ?').get(id, note.parentId)
      ) {
        throw new Problem(404, 'Parent comment not found');
      }
      const comment = { ...note, id: randomUUID(), rev, createdAt: new Date().toISOString(), author };
      this.db
        .prepare(
          'INSERT INTO comments (id, artifactId, rev, parentId, body, resolved) VALUES (?, ?, ?, ?, ?, 0)',
        )
        .run(comment.id, id, rev, note.parentId, JSON.stringify(comment));
      return { ...comment, resolved: false };
    });
  }

  resolve(id: string, commentId: string, resolved: boolean): Comment {
    const row = this.db
      .prepare(
        `
      UPDATE comments SET resolved = ? WHERE artifactId = ? AND id = ? RETURNING body, resolved
    `,
      )
      .get(Number(resolved), id, commentId);
    if (!row) throw new Problem(404, 'Comment not found');
    return asComment(row);
  }

  publication(key: string): Publication | null {
    const row = this.db
      .prepare(
        `
      SELECT s.artifactId, p.shareId, s.rev, p.sourceRev
      FROM publications p JOIN shares s ON p.shareId = s.id WHERE p.key = ?
    `,
      )
      .get(key);
    if (!row) return null;
    return {
      artifactId: String(row.artifactId),
      shareId: String(row.shareId),
      rev: Number(row.rev),
      sourceRev: Number(row.sourceRev),
    };
  }

  publish(key: string, input: PublicationWrite): Publication {
    return this.write(() => {
      const { title, entry, files, kind, sourceRev } = input;
      const draft: Draft = { title, entry, files, kind, space: 'Published', summary: '', sources: [] };
      const current = this.publication(key);
      if ('tokenHash' in input) {
        if (current) throw new Problem(409, 'This artifact is already published. Refresh its publication.');
        const copy = this.snapshot(draft, 'owner');
        const grant = this.share(copy.id, copy.rev, input.tokenHash, null, null);
        this.db
          .prepare('INSERT INTO publications (key,shareId,publishedRev,sourceRev) VALUES (?, ?, ?, ?)')
          .run(key, grant.id, copy.rev, sourceRev);
        return { artifactId: copy.id, shareId: grant.id, rev: copy.rev, sourceRev };
      }
      if (!current || current.shareId !== input.expectedShareId || current.rev !== input.expected)
        throw new Problem(409, 'The publication changed. Refresh it before updating.');
      const base = this.get(current.artifactId);
      if (base.rev !== input.expected || base.kind !== kind)
        throw new Problem(409, 'The remote copy changed. Review it on the server before publishing again.');
      // A manual repin to a newer private head can make the share and head agree again.
      const result = this.db
        .prepare('UPDATE publications SET publishedRev = ?, sourceRev = ? WHERE key = ? AND publishedRev = ?')
        .run(base.rev + 1, sourceRev, key, input.expected);
      if (!result.changes)
        throw new Problem(409, 'The link was repinned on the server. Review it before publishing again.');
      const copy = this.snapshot(draft, 'owner', base);
      this.repin(copy.id, current.shareId, copy.rev);
      return { ...current, rev: copy.rev, sourceRev };
    });
  }

  unpublish(key: string, target: PublicationTarget): void {
    const result = this.db
      .prepare(
        `
      DELETE FROM shares WHERE id = ? AND rev = ? AND id = (SELECT shareId FROM publications WHERE key = ?)
    `,
      )
      .run(target.expectedShareId, target.expected, key);
    if (!result.changes) throw new Problem(409, 'The publication changed. Refresh it before revoking.');
  }

  shares(id: string): Share[] {
    this.info(id);
    return this.db
      .prepare('SELECT id, rev, expiresAt, passwordHash FROM shares WHERE artifactId = ? ORDER BY rowid DESC')
      .all(id)
      .map(asShare);
  }

  share(
    id: string,
    rev: number,
    tokenHash: string,
    passwordHash: string | null,
    expiresAt: string | null,
  ): Share {
    this.info(id, rev);
    if (expiresAt !== null && !(Date.parse(expiresAt) > Date.now())) {
      throw new Problem(400, 'Expiration must be in the future');
    }
    const shareId = randomUUID();
    this.db
      .prepare(
        'INSERT INTO shares (id, artifactId, rev, tokenHash, passwordHash, expiresAt) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(shareId, id, rev, tokenHash, passwordHash, expiresAt);
    return { id: shareId, rev, expiresAt, protected: passwordHash !== null };
  }

  grant(tokenHash: string): Grant {
    const row = this.db
      .prepare('SELECT id, artifactId, rev, expiresAt, passwordHash FROM shares WHERE tokenHash = ?')
      .get(tokenHash);
    if (!row || (row.expiresAt !== null && !(Date.parse(String(row.expiresAt)) > Date.now()))) {
      throw new Problem(404, 'Share not found');
    }
    return {
      ...asShare(row),
      artifactId: String(row.artifactId),
      passwordHash: row.passwordHash as string | null,
    };
  }

  repin(id: string, shareId: string, rev: number): Share {
    this.info(id, rev);
    const row = this.db
      .prepare(
        `
      UPDATE shares SET rev = ? WHERE artifactId = ? AND id = ? RETURNING id, rev, expiresAt, passwordHash
    `,
      )
      .get(rev, id, shareId);
    if (!row) throw new Problem(404, 'Share not found');
    return asShare(row);
  }

  revoke(id: string, shareId: string): void {
    const result = this.db.prepare('DELETE FROM shares WHERE artifactId = ? AND id = ?').run(id, shareId);
    if (!result.changes) throw new Problem(404, 'Share not found');
  }
}
