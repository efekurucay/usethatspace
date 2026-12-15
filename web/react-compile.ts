import { transform } from 'sucrase';
import type { Files } from '../src/model.js';

export function compile(entry: string, files: Files) {
  const encode = new TextEncoder();
  const modules: string[] = [];
  let size = 0;
  for (const [name, body] of Object.entries(files)) {
    if (!/\.(?:m?js|jsx|tsx?|json|css)$/i.test(name)) continue;
    let source: string;
    if (body.startsWith('data:') && /^data:[^,]*;base64,/i.test(body)) continue;
    if (/\.css$/i.test(name)) {
      source =
        'document.head.appendChild(document.createElement("style")).textContent=' +
        JSON.stringify(body) +
        ';';
    } else if (/\.json$/i.test(name)) {
      source = 'module.exports=JSON.parse(' + JSON.stringify(body) + ');';
    } else if (/^npm-[^/]+\.js$/.test(name)) {
      source = body;
    } else {
      if (encode.encode(body).length > 1024 * 1024)
        throw new Error(name + ' exceeds the 1 MiB compiler limit.');
      source = transform(body, {
        filePath: name,
        transforms: [
          'imports',
          ...(/\.tsx?$/i.test(name) ? ['typescript' as const] : []),
          ...(/\.[jt]sx$/i.test(name) ? ['jsx' as const] : []),
        ],
        jsxRuntime: 'automatic',
        production: true,
        disableESTransforms: true,
      }).code;
    }
    size += encode.encode(source).length;
    if (size > 6 * 1024 * 1024)
      throw new Error('Compiled React modules exceed 6 MiB. Reduce the bundle size.');
    modules.push('[' + JSON.stringify(name) + ',function(module,exports,require){\n' + source + '\n}]');
  }
  return 'SpaceReact.mount(' + JSON.stringify(entry) + ',new Map([' + modules.join(',') + ']));';
}
