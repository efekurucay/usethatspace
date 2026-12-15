import { compile } from './react-compile.js';

// The build supplies this script as text. Only the opaque preview frame executes it.
declare const SPACE_REACT_RUNTIME: string;

self.onmessage = ({ data }) => {
  try {
    const code = SPACE_REACT_RUNTIME + '\n' + compile(data.entry, data.files);
    self.postMessage({ code });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Unable to compile the React app.' });
  }
};
