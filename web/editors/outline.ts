export interface Branch {
  name: string;
  line: number;
  children: Branch[];
}

export function outline(text: string) {
  const root: Branch = { name: '', line: -1, children: [] };
  const stack = [root];
  let heading = 0;
  let size = 0;
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    if (++size > 500) throw Error('Mind maps support up to 500 items.');
    const title = /^(#{1,6})\s+/.exec(line);
    const bullet = /^(\s*)[-+*]\s+/.exec(line);
    if (title) heading = title[1].length;
    const indent = bullet ? Math.floor(bullet[1].replaceAll('\t', '  ').length / 2) : 0;
    const depth = Math.min(title ? heading : heading + 1 + indent, stack.length, 12);
    const prefix = title?.[0] ?? bullet?.[0] ?? '';
    const node: Branch = { name: line.slice(prefix.length).trim() || 'Untitled', line: index, children: [] };
    stack[depth - 1].children.push(node);
    stack.length = depth;
    stack.push(node);
  });
  return root.children;
}

// Preserve dividers inside fenced code samples.
export function splitSlides(text: string) {
  const slides: string[] = [];
  let lines: string[] = [];
  let fence = '';
  for (const line of text.split(/\r?\n/)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (fence && marker?.startsWith(fence) && line.trim() === marker) fence = '';
    else if (!fence && marker) fence = marker;
    if (!fence && /^---\s*$/.test(line)) {
      slides.push(lines.join('\n'));
      lines = [];
    } else lines.push(line);
  }
  slides.push(lines.join('\n'));
  return slides;
}
