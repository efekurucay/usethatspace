import { crc32 } from 'node:zlib';
import { unzipSync } from 'fflate';
import { z } from 'zod';
import { Problem, type Draft } from './model.js';
import { draftSchema, filename, revision, validateDraft } from './validate.js';

export const MAX_BUNDLE_BYTES = 12 * 1024 * 1024;
const manifest = draftSchema.omit({ files: true }).extend({
  id: z.string().uuid(),
  rev: revision,
  binary: z.record(
    filename,
    z
      .string()
      .max(255)
      .regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i),
  ),
});

function invalid(): never {
  throw new Problem(400, 'Expected an intact Use That Space export');
}

function entries(bytes: Buffer) {
  // Our exporter writes a single volume, stored entries and no comments or ZIP64 records.
  const end = bytes.length - 22;
  if (
    end < 0 ||
    bytes.readUInt32LE(end) !== 0x06054b50 ||
    bytes.readUInt32LE(end + 4) !== 0 ||
    bytes.readUInt16LE(end + 20) !== 0
  )
    invalid();
  const count = bytes.readUInt16LE(end + 10);
  const directory = bytes.readUInt32LE(end + 16);
  if (
    count < 2 ||
    count > 101 ||
    bytes.readUInt16LE(end + 8) !== count ||
    directory + bytes.readUInt32LE(end + 12) !== end
  )
    invalid();

  const names = new Set<string>();
  let local = 0,
    central = directory;
  const result = unzipSync(bytes, {
    filter({ name, compression, size, originalSize, attrs }) {
      if (compression !== 0 || size !== originalSize || attrs !== 0 || names.has(name) || names.size >= count)
        invalid();
      if (name === 'artifact.json') {
        if (size > 256 * 1024) invalid();
      } else if (!name.startsWith('files/') || !filename.safeParse(name.slice(6)).success) invalid();

      // fflate exposes directory metadata. Also check the paired local header and CRC
      // before accepting the bytes, so a damaged archive cannot silently change a file.
      const label = Buffer.from(name);
      const start = local + 30 + label.length;
      const next = central + 46 + label.length;
      if (
        start + size > directory ||
        next > end ||
        bytes.readUInt32LE(central) !== 0x02014b50 ||
        bytes.readUInt32LE(local) !== 0x04034b50 ||
        bytes.readUInt32LE(central + 42) !== local ||
        bytes.readUInt16LE(central + 32) !== 0 ||
        bytes.readUInt16LE(local + 28) !== 0 ||
        bytes.readUInt16LE(local + 26) !== label.length ||
        (bytes.readUInt16LE(local + 6) & ~0x0800) !== 0 ||
        !bytes.subarray(local + 4, local + 30).equals(bytes.subarray(central + 6, central + 32)) ||
        !bytes.subarray(local + 30, start).equals(label) ||
        !bytes.subarray(central + 46, next).equals(label) ||
        crc32(bytes.subarray(start, start + size)) !== bytes.readUInt32LE(local + 14)
      )
        invalid();
      names.add(name);
      local = start + size;
      central = next;
      return true;
    },
  });
  if (local !== directory || central !== end || names.size !== count || !names.has('artifact.json'))
    invalid();
  return result;
}

export function unpack(data: Uint8Array): Draft {
  if (data.byteLength > MAX_BUNDLE_BYTES) throw new Problem(413, 'Archive exceeds 12 MiB');
  try {
    const parts = entries(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const parsed = manifest.safeParse(JSON.parse(utf8.decode(parts['artifact.json'])));
    if (!parsed.success) invalid();
    const { binary, title, kind, entry, space, summary, sources } = parsed.data;
    for (const name of Object.keys(binary)) if (!Object.hasOwn(parts, 'files/' + name)) invalid();

    const files: Record<string, string> = {};
    let remaining = 10 * 1024 * 1024;
    for (const [path, body] of Object.entries(parts)) {
      if (path === 'artifact.json') continue;
      const name = path.slice(6);
      const prefix = Object.hasOwn(binary, name) ? 'data:' + binary[name] + ';base64,' : '';
      remaining -= prefix ? prefix.length + 4 * Math.ceil(body.length / 3) : body.length;
      if (remaining < 0) throw new Problem(413, 'Artifact exceeds 10 MiB');
      if (prefix) {
        files[name] = prefix + Buffer.from(body).toString('base64');
      } else {
        const text = utf8.decode(body);
        if (/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i.test(text)) invalid();
        files[name] = text;
      }
    }
    const draft = { title, kind, entry, space, summary, sources, files };
    validateDraft(draft);
    return draft;
  } catch (err) {
    if (err instanceof Problem) throw err;
    invalid();
  }
}
