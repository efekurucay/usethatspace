import Papa from 'papaparse';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { parseGrid } from '../../src/grid.js';
export { parseGrid, printGrid } from '../../src/grid.js';
export function readData(name: string, text: string): unknown {
  if (text.length > 2_000_000) throw Error('The interactive viewer supports up to 2M characters.');
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'csv' || ext === 'tsv') return parseGrid(text, ext === 'tsv' ? '\t' : ',');
  if (ext === 'yaml' || ext === 'yml') return parseYaml(text, { maxAliasCount: 0 });
  if (ext === 'xml') {
    if (/<!DOCTYPE|<!ENTITY/i.test(text))
      throw Error('XML declarations for document types and entities are disabled.');
    const result = XMLValidator.validate(text);
    if (result !== true) throw Error('XML line ' + result.err.line + ' · ' + result.err.msg);
    return new XMLParser({
      ignoreAttributes: false,
      ignoreDeclaration: true,
      processEntities: false,
      parseTagValue: false,
      trimValues: false,
    }).parse(text);
  }
  return JSON.parse(text);
}

export function tableFor(name: string, text: string) {
  const data = readData(name, text);
  if (!Array.isArray(data) || !data.length) throw Error('Use a nonempty CSV, TSV or JSON array of records.');
  if (data.length > 10001) throw Error('Limit the table to 10,000 rows.');
  if (data.every((row) => Array.isArray(row) && row.every((item) => typeof item === 'string'))) {
    if (data.some((row) => row.length !== data[0].length) || data[0].length > 256) {
      throw Error('Use up to 256 columns and the same column count on each row.');
    }
    return data as string[][];
  }
  if (!data.every((row) => row && typeof row === 'object' && !Array.isArray(row))) {
    throw Error('Use an array of records or a table with a header row.');
  }
  const columns = [...new Set(data.flatMap((row) => Object.keys(row)))];
  if (!columns.length || columns.length > 256 || columns.length * data.length > 250000) {
    throw Error('Use 1–256 columns and at most 250,000 cells.');
  }
  return [
    columns,
    ...data.map((row) =>
      columns.map((key) => {
        const value = Object.hasOwn(row, key) ? row[key] : '';
        return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '');
      }),
    ),
  ];
}

export function convertData(name: string, text: string, format: 'json' | 'yaml' | 'csv') {
  if (format === 'csv') return Papa.unparse(tableFor(name, text), { newline: '\n', escapeFormulae: true });
  const value = readData(name, text);
  if (format === 'yaml') return stringifyYaml(value);
  return JSON.stringify(value, null, 2);
}
