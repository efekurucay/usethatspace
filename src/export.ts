import { zipSync } from 'fflate';
import type { Artifact } from './model.js';

export function bundle(artifact: Artifact) {
  const files = Object.create(null) as Record<string, Uint8Array>;
  const { files: content, id, rev, title, entry, space, kind, summary, sources } = artifact;
  const binary: Record<string, string> = Object.create(null);
  for (const [name, body] of Object.entries(content)) {
    const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(body);
    if (match) binary[name] = match[1];
    files['files/' + name] = Buffer.from(
      match ? body.slice(match[0].length) : body,
      match ? 'base64' : 'utf8',
    );
  }
  files['artifact.json'] = Buffer.from(
    JSON.stringify({ id, rev, title, entry, space, kind, summary, sources, binary }, null, 2),
  );
  return zipSync(files, { level: 0 });
}
