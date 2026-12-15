import { convertToExcalidrawElements, restoreElements } from '@excalidraw/excalidraw';
import type { ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import { z } from 'zod';
import { contrast, parseShapes, type Shape } from './shapes.js';

const id = z
  .string()
  .min(1)
  .max(256)
  .refine((key) => !Object.hasOwn(Object.prototype, key) && key !== 'prototype');
const coordinate = z.number().min(-10_000_000).max(10_000_000);
const point = z.tuple([coordinate, coordinate]);
const paint = z
  .string()
  .max(80)
  .regex(/^(?:#[a-f\d]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d.,% /+-]+\))$/i);
const element = z.object({
  id,
  type: z.enum(['rectangle', 'ellipse', 'diamond', 'line', 'arrow', 'freedraw', 'text', 'image', 'frame']),
  x: coordinate,
  y: coordinate,
  width: coordinate,
  height: coordinate,
  text: z.string().optional(),
  originalText: z.string().optional(),
  fontSize: z.number().positive().max(10000).optional(),
  fontFamily: z.number().int().positive().optional(),
  lineHeight: z.number().positive().max(100).optional(),
  strokeColor: paint.optional(),
  backgroundColor: paint.optional(),
  groupIds: z.array(id).optional(),
  frameId: id.nullish(),
  containerId: id.nullish(),
  boundElements: z.array(z.object({ id, type: z.enum(['text', 'arrow']) })).nullish(),
  points: z.array(point).min(2).optional(),
  fileId: id.nullish(),
  link: z
    .string()
    .max(2048)
    .regex(/^(?:https?:\/\/|#|$)/i)
    .nullish(),
});
const image = z
  .object({
    id,
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']),
    dataURL: z.string(),
  })
  .refine(({ dataURL, mimeType }) => {
    const prefix = 'data:' + mimeType + ';base64,';
    return dataURL.startsWith(prefix) && /^[A-Za-z0-9+/]+={0,2}$/.test(dataURL.slice(prefix.length));
  });
const scene = z.object({
  type: z.literal('excalidraw'),
  version: z.literal(2),
  elements: z.array(element).max(3000),
  files: z.record(id, image).optional(),
  appState: z
    .object({
      viewBackgroundColor: paint.optional(),
      gridSize: z.number().min(1).max(10000).nullish(),
      gridStep: z.number().min(1).max(10000).optional(),
      gridModeEnabled: z.boolean().optional(),
    })
    .nullish(),
});

// The SDK restores omitted drawing defaults. Only forward presentation preferences from imported app state.
export function assertBoard(input: unknown): asserts input is ExcalidrawInitialDataState {
  const result = scene.safeParse(input);
  if (!result.success) {
    const field = result.error.issues[0]?.path.join('.');
    throw Error(
      'Check ' +
        (field || 'the scene') +
        ' in Source. Use Excalidraw JSON with up to 3,000 elements and embedded raster images.',
    );
  }
  const { elements, files } = result.data;
  const ids = new Set<string>();
  for (const item of elements) {
    if (ids.has(item.id)) throw Error('Each Excalidraw element needs a unique ID.');
    ids.add(item.id);
    if (item.type === 'image' && (!item.fileId || files?.[item.fileId]?.id !== item.fileId))
      throw Error('A whiteboard image is missing its embedded file.');
    if (['freedraw', 'arrow', 'line'].includes(item.type) && !item.points)
      throw Error('Lines, arrows and pen strokes need at least two points.');
    if (item.type === 'text' && item.text === undefined) throw Error('A label needs text.');
  }
}

function drawShape(shape: Shape, index: number): unknown[] {
  const { type, x, y, width, height, color, text, size = 22 } = shape;
  const base = { id: 'shape-' + index, x, y, width, height, seed: index + 1, roughness: 0 };
  if (type === 'arrow') {
    // Skeleton conversion shortens arrows. Preserve the exact signed displacement instead.
    return [
      {
        ...base,
        type,
        strokeColor: color,
        points: [
          [0, 0],
          [width, height],
        ],
        endArrowhead: 'arrow',
      },
    ];
  }
  if (type === 'pen') {
    const points = shape.points!;
    // A single pen tap is represented as a short stroke so the SDK keeps the dot.
    return [
      {
        ...base,
        type: 'freedraw',
        strokeColor: color,
        simulatePressure: true,
        pressures: [],
        points: points.length === 1 ? [points[0], [points[0][0] + 0.01, points[0][1] + 0.01]] : points,
      },
    ];
  }
  const ink = contrast('#ffffff', color) > contrast('#1d2730', color) ? '#ffffff' : '#1d2730';
  return convertToExcalidrawElements(
    [
      type === 'text'
        ? { type, id: base.id, x, y, text: text ?? '', strokeColor: color, fontSize: size }
        : {
            ...base,
            type: type === 'rect' || type === 'note' ? 'rectangle' : type,
            fillStyle: 'solid',
            strokeColor: color,
            backgroundColor: color,
            label: text ? { text, fontSize: size, strokeColor: ink } : undefined,
          },
    ],
    { regenerateIds: false },
  );
}

export function readBoard(text: string): ExcalidrawInitialDataState {
  const source = text.replace(/^\uFEFF/, '');
  let data: unknown = JSON.parse(source);
  if (Array.isArray(data)) {
    data = { type: 'excalidraw', version: 2, elements: parseShapes(source).flatMap(drawShape) };
  }
  assertBoard(data);
  const { viewBackgroundColor, gridSize, gridStep, gridModeEnabled } = data.appState ?? {};
  return {
    elements: restoreElements(data.elements, null, { repairBindings: true }),
    appState: { viewBackgroundColor, gridSize, gridStep, gridModeEnabled },
    files: data.files,
    scrollToContent: true,
  };
}
