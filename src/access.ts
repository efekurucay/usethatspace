import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Problem } from './model.js';

export const secret = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function equal(a: string, b: string) {
  return timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
}

export async function passwordHash(password: string, salt = secret()) {
  const key = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
  return salt + '.' + key.toString('hex');
}

export class SessionCookie {
  private cookie: string;
  constructor(private secure: boolean) {
    this.cookie = secure ? '__Host-uts' : 'uts';
  }
  protected read(header = '') {
    return digest(
      header
        .split(';')
        .map((entry) => entry.trim())
        .find((entry) => entry.startsWith(this.cookie + '='))
        ?.split('=')[1] ?? '',
    );
  }
  protected set(token: string, age: number) {
    return (
      this.cookie +
      '=' +
      token +
      '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
      age +
      (this.secure ? '; Secure' : '')
    );
  }
}

export class Sessions extends SessionCookie {
  private sessions = new Map<string, number>();
  private attempts = new Map<string, { until: number; count: number }>();
  issue(header?: string) {
    this.logout(header);
    const token = secret();
    this.sessions.set(digest(token), Date.now() + 43200000);
    if (this.sessions.size > 128) this.sessions.delete(this.sessions.keys().next().value!);
    return this.set(token, 43200);
  }
  active(header?: string) {
    return (this.sessions.get(this.read(header)) ?? 0) > Date.now();
  }
  logout(header?: string) {
    this.sessions.delete(this.read(header));
    return this.set('', 0);
  }
  checkOwner(peer: string, owner: string, token: string) {
    const key = 'login:' + peer;
    this.attempt(key);
    if (!equal(owner, token)) throw new Problem(401, 'Invalid owner token');
    this.attempts.delete(key);
  }
  attempt(key: string, limit = 12) {
    const now = Date.now();
    let budget = this.attempts.get(key);
    if (!budget || now >= budget.until) {
      budget = { count: 0, until: now + 60_000 };
      this.attempts.set(key, budget);
      if (this.attempts.size > 2048) this.attempts.delete(this.attempts.keys().next().value!);
    }
    if (++budget.count > limit) throw new Problem(429, 'Try again in one minute');
    return budget.until;
  }
  verified(key: string, until: number) {
    const budget = this.attempts.get(key);
    if (budget?.until === until && budget.count > 0) budget.count--;
  }
}
