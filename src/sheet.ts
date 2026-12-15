import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { parseGrid, printGrid } from './grid.js';
import { type Artifact, type Service, Problem } from './model.js';
import { respond } from './tool-result.js';
import { filename, revision } from './validate.js';

const target = { id: z.string().uuid(), path: filename.optional() };
const cellLimit = 256;
const byteLimit = 16 * 1024;
const binary = /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i;

function position(address: string) {
  const match = /^([A-Za-z]{1,2})([1-9]\d{0,4})$/.exec(address);
  if (!match) throw new Problem(400, 'Use an A1 cell address');
  let column = 0;
  for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  return { row: Number(match[2]) - 1, column: column - 1 };
}

function checkBounds(row: number, column: number, height: number, width: number) {
  if (height < 1 || width < 1 || row + height > 10000 || column + width > 256)
    throw new Problem(400, 'Use a forward rectangle within A1:IV10000');
  if (height * width > cellLimit) throw new Problem(413, 'Select at most 256 cells');
}

function checkSize(value: unknown) {
  if (Buffer.byteLength(JSON.stringify(value)) > byteLimit)
    throw new Problem(413, 'Range exceeds 16 KiB of JSON. Use a smaller selection.');
}

function sheet(artifact: Artifact, path = artifact.entry) {
  if (artifact.kind !== 'sheets' || !/\.[ct]sv$/i.test(path))
    throw new Problem(400, 'Select a CSV or TSV file in a sheets artifact');
  if (!Object.hasOwn(artifact.files, path)) throw new Problem(404, 'File not found');
  const text = artifact.files[path];
  if (binary.test(text)) throw new Problem(400, 'Select a text file');
  const delimiter = /\.tsv$/i.test(path) ? '\t' : ',';
  try {
    return { path, delimiter, rows: parseGrid(text, delimiter) };
  } catch (error) {
    throw new Problem(400, error instanceof Error ? error.message : 'Invalid sheet');
  }
}

export function registerSheetRead(server: McpServer, store: Pick<Service, 'get'>): void {
  server.registerTool(
    'sheet_read',
    {
      description:
        'Read raw strings and revision from a sheets CSV/TSV. Path defaults to entry. Use A1 or A1:C5 within A1:IV10000, at most 256 cells and 16 KiB JSON. Formulas are unevaluated.',
      annotations: { readOnlyHint: true },
      inputSchema: { ...target, range: z.string().max(15) },
    },
    ({ id, path, range }) =>
      respond(async () => {
        const addresses = range.split(':');
        if (addresses.length > 2) throw new Problem(400, 'Use A1 or A1:C5');
        const { row, column } = position(addresses[0]);
        const end = position(addresses[1] ?? addresses[0]);
        const height = end.row - row + 1;
        const width = end.column - column + 1;
        checkBounds(row, column, height, width);
        const artifact = await store.get(id);
        const tab = sheet(artifact, path);
        const values = Array.from({ length: height }, (_, y) =>
          Array.from({ length: width }, (_, x) => tab.rows[row + y]?.[column + x] ?? ''),
        );
        const output = { id, path: tab.path, range: range.toUpperCase(), rev: artifact.rev, values };
        checkSize(output);
        return output;
      }),
  );
}

export function registerSheetEdit(server: McpServer, store: Service, agent: string): void {
  server.registerTool(
    'sheet_edit',
    {
      description:
        'Write a rectangle of raw strings from a top-left cell in a sheets CSV/TSV. Path defaults to entry. Use sheet_read for baseRev. At most 256 cells within A1:IV10000 and 16 KiB values JSON. Empty strings clear cells.',
      inputSchema: {
        ...target,
        baseRev: revision,
        cell: z.string().max(7),
        values: z
          .array(z.array(z.string().max(byteLimit)).min(1).max(cellLimit))
          .min(1)
          .max(cellLimit),
      },
    },
    ({ id, path, cell, baseRev, values }) =>
      respond(async () => {
        const { row, column } = position(cell);
        const width = values[0].length;
        if (values.some((line) => line.length !== width))
          throw new Problem(400, 'Expected rectangular values');
        checkBounds(row, column, values.length, width);
        checkSize(values);
        const artifact = await store.get(id);
        if (artifact.rev !== baseRev) throw new Problem(409, 'Revision conflict. Read the range again.');
        const tab = sheet(artifact, path);
        while (tab.rows.length < row + values.length) tab.rows.push(['']);
        values.forEach((line, y) => {
          const cells = tab.rows[row + y];
          while (cells.length < column) cells.push('');
          cells.splice(column, width, ...line);
        });
        const text = printGrid(tab.rows, tab.delimiter);
        if (text.length > 2_000_000) throw new Problem(413, 'Sheet exceeds 2M characters');
        if (binary.test(text)) throw new Problem(400, 'Sheet cannot start with a binary data URL');
        const saved = await store.update(id, baseRev, { files: { [tab.path]: text } }, agent);
        return {
          id,
          path: tab.path,
          rev: saved.rev,
          cell: cell.toUpperCase(),
          rows: values.length,
          columns: width,
        };
      }),
  );
}
