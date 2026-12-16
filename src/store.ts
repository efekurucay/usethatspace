import { asData, dataConflict, encodeData } from './app-data.js';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Problem } from './model.js';
import { previewQuery, previewInsert } from './link-preview.js';
import { asShare, checkExpiration } from './shares.js';
import type {
  Artifact,
  Comment,
  Draft,
  Grant,
  InboxItem,
  Info,
  Library,
  LinkPreview,
  Note,
  Patch,
  Publication,
  PublicationTarget,
  PublicationWrite,
  Query,
  Revision,
  Share,
} from './model.js';
import {
  asRevision,
  asComment,
  page,
  catalogQuery,
  searchText,
  snapshot,
  nextRevision,
  patchArtifact,
  changedFiles,
} from './records.js';
import {
  asResponseRevisions,
  asResponseState,
  configureRound,
  readResponseRevisions,
  readResponses,
  recordVote,
  responseConflict,
  voteFailure,
  voteStatus,
} from './response-store.js';
import type { Settings, Vote } from './responses.js';
import { validateDraft } from './validate.js';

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
  CREATE TABLE IF NOT EXISTS app_data (
    artifactId TEXT PRIMARY KEY REFERENCES artifacts(id),
    version INTEGER NOT NULL CHECK (version > 0),
    body TEXT NOT NULL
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
  CREATE TABLE IF NOT EXISTS link_previews (
    shareId TEXT PRIMARY KEY REFERENCES shares(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    image TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS clear_link_preview AFTER UPDATE OF rev, passwordHash ON shares
  BEGIN
    DELETE FROM link_previews WHERE shareId=NEW.id AND (rev<>NEW.rev OR NEW.passwordHash IS NOT NULL);
  END;
  CREATE TABLE IF NOT EXISTS response_rounds (
    shareId TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    open INTEGER NOT NULL CHECK (open IN (0,1)),
    showResults INTEGER NOT NULL CHECK (showResults IN (0,1)),
    PRIMARY KEY (shareId, rev)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS responses (
    shareId TEXT NOT NULL,
    rev INTEGER NOT NULL,
    participant TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    choices TEXT NOT NULL,
    PRIMARY KEY (shareId, rev, participant),
    FOREIGN KEY (shareId, rev) REFERENCES response_rounds(shareId, rev) ON DELETE CASCADE
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS close_response_round AFTER UPDATE OF rev ON shares
  WHEN NEW.rev <> OLD.rev
  BEGIN
    UPDATE response_rounds SET open=0, showResults=0, version=version+1
      WHERE shareId=OLD.id AND rev=OLD.rev;
  END;
  CREATE TABLE IF NOT EXISTS publications (
    key TEXT PRIMARY KEY,
    shareId TEXT UNIQUE NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
    publishedRev INTEGER NOT NULL CHECK (publishedRev > 0),
    sourceRev INTEGER NOT NULL CHECK (sourceRev > 0)
  ) STRICT;
`;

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

  list(query: Query = {}, includeLinks = false): Info[] {
    const search = catalogQuery(query, includeLinks);
    if (!search) return [];
    return this.db
      .prepare(search.sql)
      .all(...search.params)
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

  readData(id: string, rev: number) {
    const row = this.db
      .prepare(
        `
      SELECT d.version, d.body, a.head, r.info FROM artifacts a
      JOIN revisions r ON (a.id, a.head) = (r.artifactId, r.rev)
      LEFT JOIN app_data d ON a.id = d.artifactId WHERE a.id = ?
    `,
      )
      .get(id);
    if (!row || JSON.parse(String(row.info)).kind !== 'html') throw new Problem(404, 'Web app not found');
    if (row.head !== rev) throw dataConflict();
    return asData(row);
  }

  writeData(id: string, rev: number, expected: number, value: unknown) {
    const body = encodeData(value);
    return this.write(() => {
      if (this.readData(id, rev).version !== expected) throw dataConflict();
      this.db
        .prepare(
          `
        INSERT INTO app_data (artifactId, version, body) VALUES (?, ?, ?)
        ON CONFLICT(artifactId) DO UPDATE SET version=excluded.version, body=excluded.body
      `,
        )
        .run(id, expected + 1, body);
      return { version: expected + 1, value };
    });
  }

  private append(next: Artifact, base?: Artifact): Artifact {
    validateDraft(next);
    const { files, ...info } = next;
    const { id, rev, title, summary, space, kind, sources } = info;
    const changed = changedFiles(next, base);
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
    return this.append(snapshot(draft, author, base), base);
  }

  create(draft: Draft, author: string): Artifact {
    return this.write(() => this.snapshot(draft, author));
  }

  private revise(id: string, baseRev: number, author: string, edit: (base: Artifact) => Artifact): Artifact {
    return this.write(() => {
      const base = this.get(id);
      if (base.rev !== baseRev)
        throw new Problem(409, `Revision conflict. Read revision ${base.rev} before retrying.`);
      return this.append(nextRevision(base, edit(base), author), base);
    });
  }

  update(id: string, baseRev: number, patch: Patch, author: string): Artifact {
    return this.revise(id, baseRev, author, (base) => patchArtifact(base, patch));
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
      SELECT s.artifactId, s.id, s.rev, p.sourceRev, s.passwordHash, s.expiresAt
      FROM publications p JOIN shares s ON p.shareId = s.id WHERE p.key = ?
    `,
      )
      .get(key);
    if (!row) return null;
    const { id: shareId, ...access } = asShare(row);
    return { artifactId: String(row.artifactId), shareId, ...access, sourceRev: Number(row.sourceRev) };
  }

  publish(key: string, input: PublicationWrite): Publication {
    return this.write(() => {
      const { title, entry, files, kind, sourceRev } = input;
      const draft: Draft = { title, entry, files, kind, space: 'Published', summary: '', sources: [] };
      const current = this.publication(key);
      if ('tokenHash' in input) {
        if (current) throw new Problem(409, 'This artifact is already published. Refresh its publication.');
        const copy = this.snapshot(draft, 'owner');
        const grant = this.insertShare(
          copy.id,
          copy.rev,
          input.tokenHash,
          input.passwordHash,
          input.expiresAt,
          input.preview,
        );
        this.db
          .prepare('INSERT INTO publications (key,shareId,publishedRev,sourceRev) VALUES (?, ?, ?, ?)')
          .run(key, grant.id, copy.rev, sourceRev);
        return this.publication(key)!;
      }
      if (
        !current ||
        current.shareId !== input.expectedShareId ||
        current.rev !== input.expected ||
        current.accessTag !== input.expectedTag
      )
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
      this.db.prepare('UPDATE shares SET rev = ? WHERE id = ?').run(copy.rev, current.shareId);
      if (!current.protected) this.savePreview(current.shareId, copy.rev, input.preview);
      return this.publication(key)!;
    });
  }

  unpublish(key: string, target: PublicationTarget): void {
    this.write(() => {
      const current = this.publication(key);
      if (
        !current ||
        current.shareId !== target.expectedShareId ||
        current.rev !== target.expected ||
        current.accessTag !== target.expectedTag
      )
        throw new Problem(409, 'The publication changed. Refresh it before revoking.');
      this.db.prepare('DELETE FROM shares WHERE id = ?').run(current.shareId);
    });
  }

  responseState(id: string, shareId: string, rev: number, participant?: string) {
    const { sql, params } = readResponses(id, shareId, rev, participant);
    return asResponseState(this.db.prepare(sql).all(...params));
  }

  responseRevisions(id: string, shareId: string) {
    return asResponseRevisions(this.db.prepare(readResponseRevisions).all(id, shareId));
  }

  configureResponses(id: string, shareId: string, rev: number, tag: string, settings: Settings) {
    const row = this.reviewedShare(id, shareId, tag);
    const { sql, params } = configureRound(id, shareId, rev, row, settings);
    if (!this.db.prepare(sql).run(...params).changes) throw responseConflict();
  }

  submitResponse(grant: Grant, participant: string, vote: Vote) {
    const { sql, params } = recordVote(grant, participant, vote);
    if (!this.db.prepare(sql).run(...params).changes) {
      const row = this.db.prepare(voteStatus).get(participant, grant.id, grant.artifactId);
      throw voteFailure(row, grant, vote);
    }
  }

  shares(id: string): Share[] {
    this.info(id);
    return this.db
      .prepare('SELECT id, rev, expiresAt, passwordHash FROM shares WHERE artifactId = ? ORDER BY rowid DESC')
      .all(id)
      .map(asShare);
  }

  preview(shareId: string, image: boolean) {
    const row = this.db.prepare(previewQuery(image)).get(shareId, Date.now());
    return row
      ? { title: String(row.title), description: String(row.description), image: String(row.image) }
      : null;
  }

  private savePreview(id: string, rev: number, preview?: LinkPreview) {
    if (preview)
      this.db.prepare(previewInsert).run(id, rev, preview.title, preview.description, preview.image);
  }

  share(
    id: string,
    rev: number,
    tokenHash: string,
    passwordHash: string | null,
    expiresAt: string | null,
    preview?: LinkPreview,
  ) {
    return this.write(() => this.insertShare(id, rev, tokenHash, passwordHash, expiresAt, preview));
  }

  private insertShare(
    id: string,
    rev: number,
    tokenHash: string,
    passwordHash: string | null,
    expiresAt: string | null,
    preview?: LinkPreview,
  ): Share {
    this.info(id, rev);
    checkExpiration(expiresAt);
    const shareId = randomUUID();
    this.db
      .prepare(
        'INSERT INTO shares (id, artifactId, rev, tokenHash, passwordHash, expiresAt) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(shareId, id, rev, tokenHash, passwordHash, expiresAt);
    if (!passwordHash) this.savePreview(shareId, rev, preview);
    return asShare({ id: shareId, rev, expiresAt, passwordHash });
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

  private reviewedShare(id: string, shareId: string, expectedTag: string) {
    const row = this.db
      .prepare('SELECT id, rev, expiresAt, passwordHash FROM shares WHERE artifactId = ? AND id = ?')
      .get(id, shareId);
    if (!row) throw new Problem(404, 'Share not found');
    if (asShare(row).accessTag !== expectedTag)
      throw new Problem(409, 'Link settings changed. Review the current link and try again.');
    return row;
  }

  protect(
    id: string,
    shareId: string,
    expectedTag: string,
    passwordHash: string | null | undefined,
    expiresAt: string | null,
  ): Share {
    return this.write(() => {
      const row = this.reviewedShare(id, shareId, expectedTag);
      checkExpiration(expiresAt);
      const hash = passwordHash === undefined ? row.passwordHash : passwordHash;
      this.db
        .prepare('UPDATE shares SET passwordHash = ?, expiresAt = ? WHERE id = ?')
        .run(hash, expiresAt, shareId);
      return asShare({ ...row, passwordHash: hash, expiresAt });
    });
  }

  repin(id: string, shareId: string, rev: number, expectedTag: string, preview?: LinkPreview): Share {
    return this.write(() => {
      const row = this.reviewedShare(id, shareId, expectedTag);
      this.info(id, rev);
      this.db.prepare('UPDATE shares SET rev = ? WHERE id = ?').run(rev, shareId);
      if (!row.passwordHash) this.savePreview(shareId, rev, preview);
      return asShare({ ...row, rev });
    });
  }

  revoke(id: string, shareId: string, expectedTag: string): void {
    this.write(() => {
      this.reviewedShare(id, shareId, expectedTag);
      this.db.prepare('DELETE FROM shares WHERE id = ?').run(shareId);
    });
  }
}
