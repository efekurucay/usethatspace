import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { digest } from '../src/access.js';
import { Problem } from '../src/model.js';

type Encryption = {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(bytes: Buffer): Promise<{ result: string }>;
};

function check(origin: string, token: string) {
  if (!origin.startsWith('https://') || new URL(origin).origin !== origin || !/^[!-~]{32,256}$/.test(token))
    throw new Problem(400, 'Use an HTTPS server and a valid owner token.');
}

// Only a successful login to this exact origin can authorize a new saved credential.
export async function signIn(origin: string, token: string) {
  check(origin, token);
  const response = await fetch(origin + '/api/login', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  await response.body?.cancel();
  if (response.status === 401) throw new Problem(403, 'Check the owner token for this server.');
  const header = response.headers.getSetCookie().find((s) => s.startsWith('__Host-uts='));
  const value = header?.match(/^__Host-uts=([\w-]{43});/)?.[1];
  if (response.status !== 200 || !value) throw new Problem(502, 'Could not verify server sign-in.');
  return value;
}

export class Credentials {
  constructor(
    private directory: string,
    private storage: Encryption,
  ) {}

  private file(origin: string) {
    return join(this.directory, 'server-' + digest(origin) + '.enc');
  }

  has(origin: string) {
    return existsSync(this.file(origin));
  }

  forget(origin: string) {
    rmSync(this.file(origin), { force: true });
  }

  async save(origin: string, token: string) {
    check(origin, token);
    if (!(await this.storage.isAsyncEncryptionAvailable())) throw new Error('Keychain unavailable');
    const bytes = await this.storage.encryptStringAsync(JSON.stringify({ origin, token }));
    const target = this.file(origin);
    const tmp = target + '.' + randomUUID();
    try {
      writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o600 });
      renameSync(tmp, target);
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  async read(origin: string): Promise<string> {
    const bytes = readFileSync(this.file(origin));
    const { result } = await this.storage.decryptStringAsync(bytes);
    const saved = JSON.parse(result);
    if (saved.origin !== origin || typeof saved.token !== 'string') throw new Error('Wrong server');
    check(origin, saved.token);
    return saved.token;
  }
}
