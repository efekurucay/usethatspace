import { SessionCookie, digest, equal, secret } from '../src/access.js';
import { Problem } from '../src/model.js';

export class CloudSessions extends SessionCookie {
  constructor(
    private db: D1Database,
    secure: boolean,
    private owner: string,
  ) {
    super(secure);
  }
  private key(value: string) {
    return digest(this.owner + '\n' + value);
  }

  async issue(header?: string) {
    const token = secret();
    await this.db.batch([
      this.db
        .prepare('DELETE FROM sessions WHERE hash=? OR expires<=?')
        .bind(this.key(this.read(header)), Date.now()),
      this.db
        .prepare('INSERT INTO sessions(hash,expires) VALUES(?,?)')
        .bind(this.key(digest(token)), Date.now() + 43200000),
      this.db.prepare(
        'DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions ORDER BY rowid DESC LIMIT -1 OFFSET 128)',
      ),
    ]);
    return this.set(token, 43200);
  }
  async active(header?: string) {
    if (!header) return false;
    return !!(await this.db
      .prepare('SELECT 1 FROM sessions WHERE hash=? AND expires>?')
      .bind(this.key(this.read(header)), Date.now())
      .first());
  }
  async logout(header?: string) {
    await this.db
      .prepare('DELETE FROM sessions WHERE hash=?')
      .bind(this.key(this.read(header)))
      .run();
    return this.set('', 0);
  }
  async attempt(key: string, limit = 12) {
    const now = Date.now();
    const [, result] = await this.db.batch<{ total: number; until: number }>([
      this.db.prepare('DELETE FROM attempts WHERE until<=?').bind(now),
      this.db
        .prepare(
          'INSERT INTO attempts(key,until,total) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET total=total+1 RETURNING total,until',
        )
        .bind(digest(key), now + 60_000),
    ]);
    if (Number(result.results[0].total) > limit) throw new Problem(429, 'Try again in one minute');
    return Number(result.results[0].until);
  }
  async verified(key: string, until: number) {
    await this.db
      .prepare('UPDATE attempts SET total=total-1 WHERE key=? AND until=? AND total>0')
      .bind(digest(key), until)
      .run();
  }
  async checkOwner(peer: string, owner: string, token: string) {
    const key = 'login:' + peer;
    await this.attempt(key);
    if (!equal(owner, token)) throw new Problem(401, 'Invalid owner token');
    await this.db.prepare('DELETE FROM attempts WHERE key=?').bind(digest(key)).run();
  }
}
