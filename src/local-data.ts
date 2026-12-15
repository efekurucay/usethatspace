import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

function dataRoot() {
  const { UTS_LOCAL_DIR, LOCALAPPDATA, XDG_DATA_HOME } = process.env;
  if (UTS_LOCAL_DIR !== undefined) {
    if (!isAbsolute(UTS_LOCAL_DIR)) throw new Error('UTS_LOCAL_DIR must be an absolute directory');
    return UTS_LOCAL_DIR;
  }
  const home = homedir();
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'Use That Space');
  if (process.platform === 'win32') {
    const appData = LOCALAPPDATA && isAbsolute(LOCALAPPDATA) ? LOCALAPPDATA : join(home, 'AppData', 'Local');
    return join(appData, 'Use That Space');
  }
  const base = XDG_DATA_HOME && isAbsolute(XDG_DATA_HOME) ? XDG_DATA_HOME : join(home, '.local', 'share');
  return join(base, 'usethatspace');
}

export function localDirectory(): string {
  const directory = dataRoot();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}
