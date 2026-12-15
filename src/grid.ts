import Papa from 'papaparse';
export function parseGrid(text: string, delimiter = ','): string[][] {
  if (!text) return [['']];
  if (text.length > 2_000_000)
    throw Error('Use a smaller data file for the interactive preview (2M characters).');
  const { data, errors } = Papa.parse<string[]>(text, { delimiter, preview: 10002 });
  if (errors.length) throw Error(errors[0].message);
  if (data.at(-1)?.length === 1 && data.at(-1)?.[0] === '' && /[\r\n]$/.test(text)) data.pop();
  if (data.length > 10000 || data.some((row) => row.length > 256)) {
    throw Error('The interactive table supports 10,000 rows and 256 columns.');
  }
  return data;
}

export function printGrid(rows: string[][], delimiter = ',') {
  return Papa.unparse(rows, { delimiter, newline: '\n', quotes: (cells) => cells === '' });
}
