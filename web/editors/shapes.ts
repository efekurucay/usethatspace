import { z } from 'zod';

const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const number = z.number().min(-4096).max(4096);
const shape = z
  .strictObject({
    type: z.enum(['text', 'rect', 'ellipse', 'diamond', 'arrow', 'note', 'pen']),
    x: number,
    y: number,
    width: number,
    height: number,
    color,
    text: z.string().max(1000).optional(),
    size: z.number().min(8).max(120).optional(),
    points: z
      .array(z.tuple([number, number]))
      .max(1500)
      .optional(),
  })
  .refine((s) =>
    s.type === 'pen' ? !!s.points?.length : s.type === 'arrow' || (s.width > 0 && s.height > 0),
  );
export type Shape = z.infer<typeof shape>;

const theme = z.strictObject({
  colors: z.strictObject({ surface: color, ink: color, accent: color, highlight: color }),
  font: z.enum(['serif', 'sans-serif', 'monospace']),
  spacing: z.number().min(0).max(64),
  radius: z.number().min(0).max(64),
});

export function parseShapes(text: string) {
  const result = z.array(shape).max(300).safeParse(JSON.parse(text));
  if (!result.success)
    throw Error(
      'Use a JSON array of up to 300 shapes. Check shape ' +
        (Number(result.error.issues[0]?.path[0] ?? 0) + 1) +
        ' in Source.',
    );
  return result.data;
}

export function parseTheme(text: string) {
  const result = theme.safeParse(JSON.parse(text));
  if (!result.success)
    throw Error('Check ' + (result.error.issues[0].path.join('.') || 'the design tokens') + ' in Source.');
  return result.data;
}

export function contrast(a: string, b: string) {
  function luminance(color: string) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const n = parseInt(color.slice(i, i + 2), 16) / 255;
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const l = luminance(a),
    r = luminance(b);
  return (Math.max(l, r) + 0.05) / (Math.min(l, r) + 0.05);
}
