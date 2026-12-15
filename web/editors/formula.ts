import { parseGrid } from '../../src/grid.js';

export const binaryDataUrl = /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i;

export function columnName(index: number): string {
  let result = '';
  while (index >= 0) {
    result = String.fromCharCode(65 + (index % 26)) + result;
    index = Math.floor(index / 26) - 1;
  }
  return result;
}

function coordinates(name: string) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,5})$/.exec(name);
  if (!match) throw Error('#REF!');
  const column = [...match[1]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);
  return [Number(match[2]) - 1, column - 1];
}

type Cell = string | number;

function sheet(name: string, rows: string[][]) {
  return { name, rows, width: rows.reduce((max, row) => Math.max(max, row.length), 0) };
}

type Sheet = ReturnType<typeof sheet>;

// Parse a small arithmetic grammar. Cell contents never run as JavaScript.
export function calculator(rows: string[][], file = '', files: Record<string, string> = {}) {
  const active = sheet(file, rows);
  const tabs = new Map<string, Sheet | null>([[file, active]]);
  const results = new Map<string, Cell>();
  const visiting = new Set<string>();
  let budget = 0;
  let depth = 0;

  function resolve(name: string): Sheet {
    if (!/\.[ct]sv$/i.test(name)) throw Error('#REF!');
    if (!tabs.has(name) && Object.hasOwn(files, name)) {
      const source = files[name];
      // Cache failures too, so repeated references cannot reparse a malformed tab.
      tabs.set(name, null);
      if (!binaryDataUrl.test(source)) {
        try {
          tabs.set(name, sheet(name, parseGrid(source, /\.tsv$/i.test(name) ? '\t' : ',')));
        } catch {
          throw Error('#REF!');
        }
      }
    }
    const target = tabs.get(name);
    if (!target) throw Error('#REF!');
    return target;
  }

  function read(tab: Sheet, r: number, c: number): Cell {
    if (--budget < 0) throw Error('#LIMIT!');
    if (r >= tab.rows.length || c >= tab.width || r < 0 || c < 0) throw Error('#REF!');
    const key = tab.name + ':' + r + ':' + c;
    if (results.has(key)) return results.get(key)!;
    if (visiting.has(key)) throw Error('#CYCLE!');
    const raw = tab.rows[r][c] ?? '';
    if (!raw.startsWith('=')) return raw;
    if (visiting.size >= 64 || raw.length > 512) throw Error('#LIMIT!');
    visiting.add(key);
    try {
      const value = parse(tab, raw.slice(1));
      if (typeof value === 'number' && !Number.isFinite(value)) throw Error('#VALUE!');
      results.set(key, value);
      return value;
    } finally {
      visiting.delete(key);
    }
  }

  function parse(tab: Sheet, text: string): Cell {
    const tokens = (text.match(/'(?:''|[^'])*'|[A-Za-z]+\d*|\d+\.?\d*|\.\d+|\S/g) ?? []).map((token) =>
      token.startsWith("'") ? token : token.toUpperCase(),
    );
    let i = 0;
    function consume(expected: string) {
      if (tokens[i] !== expected) return false;
      i++;
      return true;
    }
    function reference() {
      let target = tab;
      if (tokens[i]?.startsWith("'")) {
        const quoted = tokens[i++];
        if (quoted.length < 2 || !consume('!')) throw Error('#FORMULA!');
        target = resolve(quoted.slice(1, -1).replaceAll("''", "'"));
      }
      const [row, col] = coordinates(tokens[i++]);
      return { target, row, col };
    }
    function atom(): Cell {
      if (depth >= 128) throw Error('#LIMIT!');
      depth++;
      try {
        return operand();
      } finally {
        depth--;
      }
    }
    function operand(): Cell {
      if (consume('-')) return -Number(atom());
      if (consume('+')) return Number(atom());
      if (consume('(')) {
        const value = sum();
        if (!consume(')')) throw Error('#FORMULA!');
        return value;
      }
      const token = tokens[i];
      if (!token) throw Error('#FORMULA!');
      if (/^\d|^\./.test(token)) return Number(tokens[i++]);
      if (/^(SUM|AVERAGE|COUNT|MIN|MAX)$/.test(token)) {
        i++;
        if (!consume('(')) throw Error('#FORMULA!');
        const { target, row: r1, col: c1 } = reference();
        if (!consume(':')) throw Error('#FORMULA!');
        const [r2, c2] = coordinates(tokens[i++]);
        if (!consume(')') || r2 < r1 || c2 < c1) throw Error('#FORMULA!');
        const values: number[] = [];
        for (let r = r1; r <= r2; r++) {
          for (let c = c1; c <= c2; c++) {
            const value = read(target, r, c);
            if (String(value).trim() && Number.isFinite(Number(value))) values.push(Number(value));
          }
        }
        if (token === 'COUNT') return values.length;
        if (token === 'MIN') return values.length ? Math.min(...values) : 0;
        if (token === 'MAX') return values.length ? Math.max(...values) : 0;
        const total = values.reduce((a, b) => a + b, 0);
        if (token === 'AVERAGE' && values.length === 0) throw Error('#DIV/0!');
        return token === 'AVERAGE' ? total / values.length : total;
      }
      const { target, row, col } = reference();
      const value = read(target, row, col);
      if (typeof value === 'string' && value.length > 4096) throw Error('#LIMIT!');
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : value;
    }
    function product(): Cell {
      let value = atom();
      while (tokens[i] === '*' || tokens[i] === '/') {
        const operator = tokens[i++];
        const next = Number(atom());
        if (operator === '/' && next === 0) throw Error('#DIV/0!');
        value = operator === '*' ? Number(value) * next : Number(value) / next;
      }
      return value;
    }
    function sum(): Cell {
      let value = product();
      while (tokens[i] === '+' || tokens[i] === '-') {
        const operator = tokens[i++];
        const next = Number(product());
        value = Number(value) + (operator === '+' ? next : -next);
      }
      return value;
    }
    const result = sum();
    if (i !== tokens.length) throw Error('#FORMULA!');
    return result;
  }

  return (r: number, c: number): Cell => {
    budget = 10_001; // The displayed cell plus up to 10,000 referenced cells.
    try {
      return read(active, r, c);
    } catch (error) {
      return error instanceof Error && error.message.startsWith('#') ? error.message : '#FORMULA!';
    }
  };
}
