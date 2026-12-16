import { randomUUID } from 'node:crypto';
import { loadFiles, stageFiles } from './files.js';
import { asData, dataConflict, encodeData } from '../src/app-data.js';
import {
  Problem,
  type Artifact,
  type Draft,
  type Grant,
  type Info,
  type LinkPreview,
  type Note,
  type Patch,
  type PublicationTarget,
  type PublicationWrite,
  type Query,
  type Service,
} from '../src/model.js';
import {
  asComment,
  asRevision,
  catalogQuery,
  changedFiles,
  nextRevision,
  page,
  patchArtifact,
  searchText,
  snapshot,
} from '../src/records.js';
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
} from '../src/response-store.js';
import type { Settings, Vote } from '../src/responses.js';
import { previewQuery, previewInsert } from '../src/link-preview.js';
import { asShare, checkExpiration } from '../src/shares.js';
import { validateDraft } from '../src/validate.js';

const conflict = () => new Problem(409, 'The saved version or link changed. Refresh before retrying.');
const missing = () => new Problem(404, 'Artifact or revision not found');
type Row = Record<string, unknown>;
type Guard = { key: string; row: Row };

const reviewed = 'id=? AND artifactId=? AND rev=? AND passwordHash IS ? AND expiresAt IS ?';
const values = (row: Row) => [row.id, row.artifactId, row.rev, row.passwordHash, row.expiresAt];

export class CloudStore implements Service {
  constructor(
    private db: D1Database,
    private files?: R2Bucket,
  ) {}
  close() {}
  private sql(text: string, ...params: unknown[]) {
    return this.db.prepare(text).bind(...params);
  }

  async list(query: Query = {}, includeLinks = false) {
    const search = catalogQuery(query, includeLinks);
    if (!search) return [];
    const rows = await this.sql(search.sql, ...search.params).all();
    return rows.results.map((row) => JSON.parse(String(row.info)) as Info);
  }
  private async revision(id: string, rev?: number) {
    const row = await this.sql(
      `SELECT r.info,r.objectKey FROM revisions r JOIN artifacts a
      ON a.id=r.artifactId AND r.rev=coalesce(?,a.head) WHERE a.id=?`,
      rev ?? null,
      id,
    ).first();
    if (!row) throw missing();
    return { info: JSON.parse(String(row.info)) as Info, objectKey: String(row.objectKey) };
  }
  async head(id: string) {
    const row = await this.sql('SELECT head FROM artifacts WHERE id=?', id).first();
    if (!row) throw missing();
    return Number(row.head);
  }
  async get(id: string, rev?: number): Promise<Artifact> {
    const { info, objectKey } = await this.revision(id, rev);
    return { ...info, files: await loadFiles(this.db, this.files, objectKey) };
  }

  private async append(next: Artifact, base?: Artifact, links: D1PreparedStatement[] = [], guard?: Guard) {
    validateDraft(next);
    const { files, ...info } = next;
    const { id, rev, title, summary, kind, space, sources } = info;
    const { objectKey, chunks } = await stageFiles(this.db, this.files, files);
    const searchId = '(SELECT searchId FROM artifacts WHERE id=?)';
    // A stale publication makes the revision NOT NULL constraint fail, rolling back the whole batch.
    const revExpr = guard
      ? `(SELECT ? FROM shares WHERE ${reviewed} AND id IN
      (SELECT shareId FROM publications WHERE key=? AND publishedRev=?))`
      : '?';
    try {
      await this.db.batch([
        this.sql(
          `INSERT INTO revisions(artifactId,rev,info,changed,objectKey) VALUES(?,${revExpr},?,?,?)`,
          id,
          rev,
          ...(guard ? [...values(guard.row), guard.key, rev - 1] : []),
          JSON.stringify(info),
          JSON.stringify(changedFiles(next, base)),
          objectKey,
        ),
        this.sql(
          'INSERT INTO artifacts(id,head) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET head=excluded.head',
          id,
          rev,
        ),
        this.sql('DELETE FROM catalog WHERE rowid=' + searchId, id),
        this.sql(
          `INSERT INTO catalog(rowid,title,summary,space,kind,sources,paths,id) VALUES(${searchId},?,?,?,?,?,?,?)`,
          id,
          ...[title, summary, space, kind, sources.join(' '), Object.keys(files).join(' '), id].map(
            searchText,
          ),
        ),
        ...chunks,
        ...links,
      ]);
    } catch (e) {
      if (e instanceof Error && /NOT NULL constraint failed: bundle_chunks\.body/i.test(e.message))
        throw new Problem(503, 'File verification failed');
      if (
        e instanceof Error &&
        /(?:UNIQUE|NOT NULL) constraint failed: (?:revisions|publications|shares)\./i.test(e.message)
      )
        throw conflict();
      throw e;
    }
    return next;
  }
  create(draft: Draft, author: string) {
    return this.append(snapshot(draft, author));
  }
  async update(id: string, baseRev: number, patch: Patch, author: string) {
    const base = await this.get(id);
    if (base.rev !== baseRev) throw conflict();
    return this.append(nextRevision(base, patchArtifact(base, patch), author), base);
  }
  async restore(id: string, baseRev: number, rev: number, author: string) {
    const base = await this.get(id);
    if (base.rev !== baseRev) throw conflict();
    return this.append(nextRevision(base, await this.get(id, rev), author), base);
  }
  async history(id: string, since = 0, limit?: number, offset = 0) {
    await this.head(id);
    const rows = await this.sql(
      `SELECT info,changed,label FROM revisions LEFT JOIN checkpoints USING(artifactId,rev)
      WHERE artifactId=? AND rev>? ORDER BY rev DESC LIMIT ? OFFSET ?`,
      id,
      since,
      ...page(limit, offset),
    ).all();
    return rows.results.map(asRevision);
  }
  async checkpoint(id: string, rev: number, label: string, expected: string) {
    const row = await this.sql(
      'SELECT info,changed FROM revisions WHERE artifactId=? AND rev=?',
      id,
      rev,
    ).first();
    if (!row) throw missing();
    if (!label && !expected) {
      if (await this.sql('SELECT 1 FROM checkpoints WHERE artifactId=? AND rev=?', id, rev).first())
        throw conflict();
    } else {
      const change = !label
        ? this.sql('DELETE FROM checkpoints WHERE artifactId=? AND rev=? AND label=?', id, rev, expected)
        : !expected
          ? this.sql(
              'INSERT INTO checkpoints(artifactId,rev,label) VALUES(?,?,?) ON CONFLICT DO NOTHING',
              id,
              rev,
              label,
            )
          : this.sql(
              'UPDATE checkpoints SET label=? WHERE artifactId=? AND rev=? AND label=?',
              label,
              id,
              rev,
              expected,
            );
      if (!(await change.run()).meta.changes) throw conflict();
    }
    return asRevision({ ...row, label });
  }

  async readData(id: string, rev: number) {
    const row = await this.sql(
      `SELECT a.head, d.body, d.version FROM artifacts a JOIN revisions r ON (a.id,a.head)=(r.artifactId,r.rev)
      LEFT JOIN app_data d ON d.artifactId=a.id WHERE a.id=? AND json_extract(r.info,'$.kind')='html'`,
      id,
    ).first();
    if (!row) throw missing();
    if (row.head !== rev) throw dataConflict();
    return asData(row);
  }
  async writeData(id: string, rev: number, expected: number, value: unknown) {
    const body = encodeData(value);
    const result = await this.sql(
      `INSERT INTO app_data(artifactId,version,body)
      SELECT a.id,?,? FROM artifacts a JOIN revisions r ON (a.id,a.head)=(r.artifactId,r.rev)
      LEFT JOIN app_data d ON d.artifactId=a.id
      WHERE a.id=? AND a.head=? AND json_extract(r.info,'$.kind')='html' AND coalesce(d.version,0)=?
      ON CONFLICT(artifactId) DO UPDATE SET version=excluded.version,body=excluded.body`,
      expected + 1,
      body,
      id,
      rev,
      expected,
    ).run();
    if (!result.meta.changes) {
      await this.readData(id, rev);
      throw dataConflict();
    }
    return { version: expected + 1, value };
  }

  async comments(id: string, limit?: number, offset = 0, openOnly = false) {
    await this.head(id);
    const rows = await this.sql(
      `SELECT body,resolved FROM comments WHERE artifactId=? AND (?=0 OR resolved=0)
      ORDER BY rowid LIMIT ? OFFSET ?`,
      id,
      Number(openOnly),
      ...page(limit, offset),
    ).all();
    return rows.results.map(asComment);
  }
  async inbox(agent: string, limit = 10, offset = 0) {
    if (!agent.trim()) return [];
    const rows = await this.sql(
      `SELECT c.artifactId,c.body,c.resolved,json_extract(r.info,'$.title') AS title
      FROM comments c JOIN artifacts a ON a.id=c.artifactId JOIN revisions r ON (a.id,a.head)=(r.artifactId,r.rev)
      WHERE c.resolved=0 AND c.parentId IS NULL AND lower(trim(json_extract(c.body,'$.agent')))=lower(?)
      AND json_extract(r.info,'$.archived')=0 ORDER BY c.rowid LIMIT ? OFFSET ?`,
      agent.trim(),
      ...page(limit, offset),
    ).all();
    return rows.results.map((row) => ({
      ...asComment(row),
      artifactId: String(row.artifactId),
      title: String(row.title),
    }));
  }
  async comment(id: string, note: Note, author: string, target?: number) {
    const {
      info: { rev },
    } = await this.revision(id, target);
    if (
      note.parentId !== null &&
      !(await this.sql('SELECT 1 FROM comments WHERE artifactId=? AND id=?', id, note.parentId).first())
    )
      throw new Problem(404, 'Parent comment not found');
    const comment = { ...note, id: randomUUID(), rev, createdAt: new Date().toISOString(), author };
    await this.sql(
      'INSERT INTO comments(id,artifactId,rev,parentId,body,resolved) VALUES(?,?,?,?,?,0)',
      comment.id,
      id,
      rev,
      note.parentId,
      JSON.stringify(comment),
    ).run();
    return { ...comment, resolved: false };
  }
  async resolve(id: string, commentId: string, resolved: boolean) {
    const row = await this.sql(
      'UPDATE comments SET resolved=? WHERE artifactId=? AND id=? RETURNING body,resolved',
      Number(resolved),
      id,
      commentId,
    ).first();
    if (!row) throw new Problem(404, 'Comment not found');
    return asComment(row);
  }

  async responseState(id: string, shareId: string, rev: number, participant?: string) {
    const { sql, params } = readResponses(id, shareId, rev, participant);
    const rows = await this.sql(sql, ...params).all();
    return asResponseState(rows.results);
  }
  async responseRevisions(id: string, shareId: string) {
    const rows = await this.sql(readResponseRevisions, id, shareId).all();
    return asResponseRevisions(rows.results);
  }
  async configureResponses(id: string, shareId: string, rev: number, tag: string, settings: Settings) {
    const row = await this.reviewed(id, shareId, tag);
    const { sql, params } = configureRound(id, shareId, rev, row, settings);
    if (!(await this.sql(sql, ...params).run()).meta.changes) throw responseConflict();
  }
  async submitResponse(grant: Grant, participant: string, vote: Vote) {
    const { sql, params } = recordVote(grant, participant, vote);
    if (!(await this.sql(sql, ...params).run()).meta.changes) {
      const row = await this.sql(voteStatus, participant, grant.id, grant.artifactId).first();
      throw voteFailure(row, grant, vote);
    }
  }

  async shares(id: string) {
    await this.head(id);
    const rows = await this.sql('SELECT * FROM shares WHERE artifactId=? ORDER BY rowid DESC', id).all();
    return rows.results.map(asShare);
  }
  private grantInsert(
    id: string,
    rev: number,
    shareId: string,
    tokenHash: string,
    passwordHash: string | null,
    expiresAt: string | null,
  ) {
    checkExpiration(expiresAt);
    return this.sql(
      'INSERT INTO shares(id,artifactId,rev,tokenHash,passwordHash,expiresAt) VALUES(?,?,?,?,?,?)',
      shareId,
      id,
      rev,
      tokenHash,
      passwordHash,
      expiresAt,
    );
  }
  async preview(shareId: string, image: boolean) {
    return this.sql(previewQuery(image), shareId, Date.now()).first<LinkPreview>();
  }
  private previewWrites(id: string, rev: number, preview?: LinkPreview) {
    return preview
      ? [this.sql(previewInsert, id, rev, preview.title, preview.description, preview.image)]
      : [];
  }
  async share(
    id: string,
    rev: number,
    tokenHash: string,
    passwordHash: string | null,
    expiresAt: string | null,
    preview?: LinkPreview,
  ) {
    await this.revision(id, rev);
    const shareId = randomUUID();
    await this.db.batch([
      this.grantInsert(id, rev, shareId, tokenHash, passwordHash, expiresAt),
      ...this.previewWrites(shareId, rev, passwordHash ? undefined : preview),
    ]);
    return asShare({ id: shareId, rev, passwordHash, expiresAt });
  }
  async grant(tokenHash: string) {
    const row = await this.sql('SELECT * FROM shares WHERE tokenHash=?', tokenHash).first();
    if (!row || (row.expiresAt !== null && !(Date.parse(String(row.expiresAt)) > Date.now())))
      throw new Problem(404, 'Share not found');
    return {
      ...asShare(row),
      artifactId: String(row.artifactId),
      passwordHash: row.passwordHash as string | null,
    };
  }
  private async reviewed(id: string, shareId: string, expectedTag: string) {
    const row = await this.sql('SELECT * FROM shares WHERE id=? AND artifactId=?', shareId, id).first();
    if (!row) throw new Problem(404, 'Share not found');
    if (asShare(row).accessTag !== expectedTag) throw conflict();
    return row;
  }
  async protect(
    id: string,
    shareId: string,
    tag: string,
    passwordHash: string | null | undefined,
    expiresAt: string | null,
  ) {
    const row = await this.reviewed(id, shareId, tag);
    checkExpiration(expiresAt);
    const hash = passwordHash === undefined ? row.passwordHash : passwordHash;
    const next = await this.sql(
      'UPDATE shares SET passwordHash=?,expiresAt=? WHERE ' + reviewed + ' RETURNING *',
      hash,
      expiresAt,
      ...values(row),
    ).first();
    if (!next) throw conflict();
    return asShare(next);
  }
  async repin(id: string, shareId: string, rev: number, tag: string, preview?: LinkPreview) {
    const row = await this.reviewed(id, shareId, tag);
    await this.revision(id, rev);
    const writes = [];
    // Guard the card with the same observed grant as the revision update.
    if (preview && !row.passwordHash)
      writes.push(
        this.sql(
          'INSERT OR REPLACE INTO link_previews(shareId,rev,title,description,image) SELECT id,?,?,?,? FROM shares WHERE ' +
            reviewed,
          rev,
          preview.title,
          preview.description,
          preview.image,
          ...values(row),
        ),
      );
    writes.push(this.sql('UPDATE shares SET rev=? WHERE ' + reviewed + ' RETURNING *', rev, ...values(row)));
    const next = (await this.db.batch<Row>(writes)).at(-1)!.results[0];
    if (!next) throw conflict();
    return asShare(next);
  }
  async revoke(id: string, shareId: string, tag: string) {
    const row = await this.reviewed(id, shareId, tag);
    if (!(await this.sql('DELETE FROM shares WHERE ' + reviewed, ...values(row)).run()).meta.changes)
      throw conflict();
  }

  private mapping(key: string) {
    return this.sql(
      'SELECT s.*,p.sourceRev,p.publishedRev FROM shares s JOIN publications p ON s.id=p.shareId WHERE p.key=?',
      key,
    ).first();
  }
  async publication(key: string) {
    const row = await this.mapping(key);
    if (!row) return null;
    const { id: shareId, ...access } = asShare(row);
    return { ...access, shareId, artifactId: String(row.artifactId), sourceRev: Number(row.sourceRev) };
  }
  private async target(key: string, target: PublicationTarget) {
    const row = await this.mapping(key);
    if (
      !row ||
      row.id !== target.expectedShareId ||
      row.rev !== target.expected ||
      asShare(row).accessTag !== target.expectedTag
    )
      throw conflict();
    return row;
  }
  async publish(key: string, input: PublicationWrite) {
    const { title, entry, files, kind, sourceRev } = input;
    const draft = { title, entry, files, kind, summary: '', space: 'Published', sources: [] };
    let row: Row;
    if ('tokenHash' in input) {
      const copy = snapshot(draft, 'owner');
      const shareId = randomUUID();
      const { tokenHash, passwordHash, expiresAt } = input;
      await this.append(copy, undefined, [
        this.grantInsert(copy.id, copy.rev, shareId, tokenHash, passwordHash, expiresAt),
        ...this.previewWrites(shareId, copy.rev, passwordHash ? undefined : input.preview),
        this.sql(
          'INSERT INTO publications(key,shareId,publishedRev,sourceRev) VALUES(?,?,?,?)',
          key,
          shareId,
          copy.rev,
          sourceRev,
        ),
      ]);
      row = { id: shareId, artifactId: copy.id, rev: copy.rev, passwordHash, expiresAt };
    } else {
      const current = await this.target(key, input);
      const base = await this.get(String(current.artifactId));
      if (base.rev !== input.expected || current.publishedRev !== input.expected || base.kind !== kind)
        throw conflict();
      const copy = snapshot(draft, 'owner', base);
      await this.append(
        copy,
        base,
        [
          this.sql('UPDATE shares SET rev=? WHERE id=?', copy.rev, current.id),
          ...this.previewWrites(
            String(current.id),
            copy.rev,
            current.passwordHash ? undefined : input.preview,
          ),
          this.sql(
            'UPDATE publications SET publishedRev=?,sourceRev=? WHERE key=?',
            copy.rev,
            sourceRev,
            key,
          ),
        ],
        { key, row: current },
      );
      row = { ...current, rev: copy.rev };
    }
    const { id: shareId, ...access } = asShare(row);
    return { ...access, shareId, artifactId: String(row.artifactId), sourceRev };
  }
  async unpublish(key: string, target: PublicationTarget) {
    const row = await this.target(key, target);
    if (
      !(
        await this.sql(
          'DELETE FROM shares WHERE ' +
            reviewed +
            ' AND id IN (SELECT shareId FROM publications WHERE key=?)',
          ...values(row),
          key,
        ).run()
      ).meta.changes
    )
      throw conflict();
  }
}
