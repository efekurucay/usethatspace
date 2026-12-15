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

// Parse a small arithmetic grammar. Cell contents never run as JavaScript.
export function calculator(rows: string[][]) {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const results = new Map<string, Cell>();
  const visiting = new Set<string>();
  let budget = 0;

  function read(r: number, c: number): Cell {
    if (r >= rows.length || c >= width || r < 0 || c < 0) throw Error('#REF!');
    const key = r + ':' + c;
    if (results.has(key)) return results.get(key)!;
    if (visiting.has(key)) throw Error('#CYCLE!');
    const raw = rows[r][c] ?? '';
    if (!raw.startsWith('=')) return raw;
    if (visiting.size >= 64 || raw.length > 512) throw Error('#LIMIT!');
    visiting.add(key);
    try {
      const value = parse(raw.slice(1).toUpperCase());
      if (!Number.isFinite(value)) throw Error('#VALUE!');
      results.set(key, value);
      return value;
    } finally {
      visiting.delete(key);
    }
  }

  function parse(text: string) {
    const tokens = text.match(/[A-Z]+\d*|\d+\.?\d*|\.\d+|\S/g) ?? [];
    let i = 0;
    function consume(expected: string) {
      if (tokens[i] !== expected) return false;
      i++;
      return true;
    }
    function atom(): number {
      if (consume('-')) return -atom();
      if (consume('+')) return atom();
      if (consume('(')) {
        const value = sum();
        if (!consume(')')) throw Error('#FORMULA!');
        return value;
      }
      const token = tokens[i++];
      if (!token) throw Error('#FORMULA!');
      if (/^\d|^\./.test(token)) return Number(token);
      if (/^(SUM|AVERAGE|COUNT|MIN|MAX)$/.test(token)) {
        if (!consume('(')) throw Error('#FORMULA!');
        const [r1, c1] = coordinates(tokens[i++]);
        if (!consume(':')) throw Error('#FORMULA!');
        const [r2, c2] = coordinates(tokens[i++]);
        if (!consume(')') || r2 < r1 || c2 < c1) throw Error('#FORMULA!');
        const values: number[] = [];
        for (let r = r1; r <= r2; r++) {
          for (let c = c1; c <= c2; c++) {
            if (--budget < 0) throw Error('#LIMIT!');
            const value = read(r, c);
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
      const [r, c] = coordinates(token);
      return Number(read(r, c));
    }
    function product() {
      let value = atom();
      while (tokens[i] === '*' || tokens[i] === '/') {
        const operator = tokens[i++];
        const next = atom();
        if (operator === '/' && next === 0) throw Error('#DIV/0!');
        value = operator === '*' ? value * next : value / next;
      }
      return value;
    }
    function sum() {
      let value = product();
      while (tokens[i] === '+' || tokens[i] === '-') {
        const operator = tokens[i++];
        const next = product();
        value += operator === '+' ? next : -next;
      }
      return value;
    }
    const result = sum();
    if (i !== tokens.length) throw Error('#FORMULA!');
    return result;
  }

  return (r: number, c: number): Cell => {
    budget = 10_000;
    try {
      return read(r, c);
    } catch (error) {
      return error instanceof Error && error.message.startsWith('#') ? error.message : '#FORMULA!';
    }
  };
}
