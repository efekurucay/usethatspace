import { digest } from '../src/access.js';
import { Problem, type Files } from '../src/model.js';

const unavailable = () => new Problem(503, 'Artifact files unavailable');
const corrupt = () => new Problem(503, 'File verification failed');
const chunkSize = 512 * 1024;

// Base64 keeps the 10 MiB file budget bounded even for control characters
// that expand to six bytes in JSON. ASCII chunks cannot split a UTF-8 character.
function encode(files: Files) {
  return JSON.stringify(
    Object.entries(files).map((pair) => pair.map((text) => Buffer.from(text).toString('base64'))),
  );
}

export async function stageFiles(db: D1Database, bucket: R2Bucket | undefined, files: Files) {
  const chunks: D1PreparedStatement[] = [];
  if (bucket) {
    const body = JSON.stringify(files);
    const objectKey = 'bundles/' + digest(body);
    // An interrupted transaction can leave an unreferenced object in the private bucket.
    const stored = await bucket.put(objectKey, body, { onlyIf: { etagDoesNotMatch: '*' } });
    if (!stored && (await (await bucket.get(objectKey))?.text()) !== body) throw corrupt();
    return { objectKey, chunks };
  }

  const body = encode(files);
  const objectKey = 'd1/' + digest(body);
  // Reuse identical parts. A mismatch must abort the whole revision batch via NOT NULL.
  const insert = db.prepare(`INSERT INTO bundle_chunks(objectKey,part,body) VALUES(?,?,?)
    ON CONFLICT(objectKey,part) DO UPDATE SET body=NULL WHERE body<>excluded.body`);
  for (let offset = 0; offset < body.length; offset += chunkSize) {
    chunks.push(insert.bind(objectKey, chunks.length, body.slice(offset, offset + chunkSize)));
  }
  return { objectKey, chunks };
}

export async function loadFiles(
  db: D1Database,
  bucket: R2Bucket | undefined,
  objectKey: string,
): Promise<Files> {
  // The revision determines the backend. Adding a bucket never strands existing D1 bundles.
  if (objectKey.startsWith('bundles/')) {
    const object = await bucket?.get(objectKey);
    if (!object) throw unavailable();
    const body = await object.text();
    if ('bundles/' + digest(body) !== objectKey) throw corrupt();
    return JSON.parse(body);
  }
  if (!objectKey.startsWith('d1/')) throw corrupt();
  const chunks: string[] = [];
  const page = db.prepare(
    'SELECT part,body FROM bundle_chunks WHERE objectKey=? AND part>=? ORDER BY part LIMIT 8',
  );
  for (;;) {
    const { results } = await page.bind(objectKey, chunks.length).all<{ part: number; body: string }>();
    for (const row of results) {
      if (row.part !== chunks.length) throw corrupt();
      chunks.push(row.body);
    }
    if (results.length < 8) break;
  }
  if (!chunks.length) throw unavailable();
  const body = chunks.join('');
  if ('d1/' + digest(body) !== objectKey) throw corrupt();
  const files: string[][] = JSON.parse(body);
  return Object.fromEntries(
    files.map((pair) => pair.map((text) => Buffer.from(text, 'base64').toString('utf8'))),
  );
}
