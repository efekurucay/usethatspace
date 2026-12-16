import { z } from 'zod';
import type { LinkPreview } from './model.js';

// Check the JPEG frame size without decoding pixels on the server.
function validCover(value: string) {
  if (value.length > 512 * 1024 || value.length % 4 !== 0) return false;
  const bytes = Buffer.from(value, 'base64');
  if (bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return false;
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1];
    const length = bytes.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > bytes.length) return false;
    if (marker === 0xc0 || marker === 0xc2)
      return length >= 11 && bytes.readUInt16BE(i + 5) === 630 && bytes.readUInt16BE(i + 7) === 1200;
    if (marker === 0xda) return false;
    i += 2 + length;
  }
  return false;
}

export const previewSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(300),
    image: z
      .string()
      .max(512 * 1024)
      .regex(/^\/9j\/[A-Za-z0-9+/]*={0,2}$/)
      .refine(validCover),
  })
  .optional();

export const previewInsert =
  'INSERT OR REPLACE INTO link_previews(shareId,rev,title,description,image) VALUES(?,?,?,?,?)';

export function previewQuery(image: boolean) {
  return `SELECT p.title,p.description,${image ? 'p.image' : "'' AS image"}
    FROM link_previews p JOIN shares s ON p.shareId=s.id AND p.rev=s.rev
    WHERE s.id=? AND s.passwordHash IS NULL
    AND (s.expiresAt IS NULL OR julianday(s.expiresAt)>julianday(?/1000.0,'unixepoch'))`;
}

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function previewHead(origin: string, path: string, preview: LinkPreview | null) {
  const title = escape(preview?.title ?? 'Use That Space');
  const description = escape(preview?.description || 'Open a shared artifact in Use That Space.');
  const image = escape(origin + (preview ? path + '/cover.jpg' : '/social.jpg'));
  return `<title>${title}</title>
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Use That Space">
    <meta property="og:url" content="${escape(origin + path)}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${title}">
    <meta name="twitter:card" content="summary_large_image">`;
}
