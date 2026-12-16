// Serialized into the sandbox as well as used by the read-only editors. Keep dependencies local.
export async function captureCover(root: HTMLElement, encode: typeof jpegCover): Promise<string> {
  await document.fonts.ready;
  const copy = root.cloneNode(true) as HTMLElement;
  if (root === document.documentElement) {
    // Inside foreignObject the body background no longer paints the viewport.
    copy.style.minHeight = '630px';
    if (getComputedStyle(root).display === 'block') copy.style.display = 'flow-root';
    if (getComputedStyle(root).backgroundColor === 'rgba(0, 0, 0, 0)')
      copy.style.backgroundColor = getComputedStyle(document.body).backgroundColor;
  }
  copy.querySelectorAll('script,link,style,iframe,object,embed,video,audio').forEach((node) => node.remove());
  const originals = root.querySelectorAll('canvas');
  copy.querySelectorAll('canvas').forEach((node, index) => {
    const image = document.createElement('img');
    image.src = originals[index].toDataURL();
    image.style.cssText = node.style.cssText;
    node.replaceWith(image);
  });
  const style = document.createElement('style');
  style.textContent = Array.from(document.styleSheets, (sheet) =>
    Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n'),
  ).join('\n');
  copy.insertBefore(style, copy.firstChild);
  const markup = new XMLSerializer().serializeToString(copy);
  if (markup.length > 16 * 1024 * 1024) throw Error('Preview too large');
  // A data image keeps the rendering inert. Never insert artifact markup into the owner document.
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">' +
    '<foreignObject width="1200" height="630">' +
    markup +
    '</foreignObject></svg>';
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();
  return encode(image);
}

export function jpegCover(image: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const context = canvas.getContext('2d')!;
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 630);
  const scale = Math.max(1200 / image.naturalWidth, 630 / image.naturalHeight);
  const w = image.naturalWidth * scale,
    h = image.naturalHeight * scale;
  context.drawImage(image, (1200 - w) / 2, (630 - h) / 2, w, h);
  for (const quality of [0.88, 0.72, 0.5]) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length <= 512 * 1024) return data;
  }
  throw Error('Choose a simpler image.');
}
