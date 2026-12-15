const supported =
  /^(?:graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|xychart(?:-beta)?)\b/i;

export async function diagramImage(source: string) {
  const text = source.trim();
  if (!supported.test(text) || text.length > 4000 || text.split(/[;\n]/).length > 80) return null;
  if (/(?:%%\{|@import|url\s*\(|\b(?:click|classDef|style|linkStyle)\b|<\s*\/?[a-z])/i.test(text))
    return null;
  try {
    const { renderMermaidSVG } = await import('beautiful-mermaid');
    // The renderer includes a font import. Only self-contained images are allowed.
    const svg = renderMermaidSVG(text, { font: 'Arial', transparent: true }).replace(
      /^\s*@import url\('https:\/\/fonts\.googleapis\.com\/.*'\);/gm,
      '',
    );
    if (
      svg.length > 500000 ||
      /@import|url\((?!#)|\bhref\s*=|<(?:script|foreignObject|iframe|image)\b/i.test(svg)
    )
      return null;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  } catch {
    return null;
  }
}
