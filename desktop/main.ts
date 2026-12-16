import { app, BrowserWindow, clipboard, dialog, Menu, safeStorage, session, type Session } from 'electron';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { secret } from '../src/access.js';
import { apiDestination } from '../src/api-request.js';
import { desktopRoutes, type DesktopHost } from '../src/desktop.js';
import { application } from '../src/http.js';
import { localDirectory } from '../src/local-data.js';
import { Problem } from '../src/model.js';
import { Store } from '../src/store.js';
import { Credentials, signIn } from './credentials.js';

process.umask(0o077);
const directory = localDirectory();
const browser = join(directory, 'Browser');
mkdirSync(browser, { recursive: true, mode: 0o700 });
app.setPath('userData', browser);
app.setPath('sessionData', browser);
app.enableSandbox();

function destination(url: string) {
  return /^usethatspace:\/\/local(\/a\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(url)?.[1];
}

function workspaceSession(origin: string, key?: string, signOut?: () => void) {
  // In-memory partitions keep credentials isolated even for two servers on different loopback ports.
  const isolated = session.fromPartition('workspace-' + randomUUID(), { cache: false });
  function allowed(permission: string, main: boolean, url?: string) {
    return (
      main &&
      !!url &&
      url.startsWith(origin + '/') &&
      ['clipboard-sanitized-write', 'fullscreen'].includes(permission)
    );
  }
  isolated.setPermissionCheckHandler((_wc, permission, _origin, details) =>
    allowed(permission, details.isMainFrame, details.requestingUrl),
  );
  isolated.setPermissionRequestHandler((_wc, permission, reply, details) =>
    reply(allowed(permission, details.isMainFrame, details.requestingUrl)),
  );
  isolated.webRequest.onBeforeRequest((details, reply) => {
    const target = new URL(details.url);
    if (['data:', 'blob:', 'about:'].includes(target.protocol)) return reply({});
    if (target.origin !== origin) {
      const frame = details.frame;
      // The trusted studio handles one-time approval. Sandboxed frames cannot initiate external traffic.
      const permitted =
        details.resourceType === 'xhr' &&
        details.method === 'GET' &&
        details.initiatorOrigin === origin &&
        frame &&
        !frame.parent &&
        frame.origin === origin &&
        /^\/a\/[a-f0-9-]{36}$/.test(new URL(frame.url).pathname) &&
        apiDestination(details.url, origin);
      return reply({ cancel: !permitted });
    }
    if (
      signOut &&
      target.pathname === '/api/logout' &&
      details.method === 'POST' &&
      details.frame?.origin === origin &&
      !details.frame.parent &&
      details.resourceType === 'xhr'
    ) {
      try {
        signOut();
      } catch {
        return reply({ cancel: true });
      }
    }
    reply({ cancel: details.resourceType === 'subFrame' && target.pathname !== '/frame' });
  });
  isolated.webRequest.onBeforeSendHeaders((details, reply) => {
    const target = new URL(details.url);
    const headers = details.requestHeaders;
    if (target.origin !== origin) {
      for (const name of Object.keys(headers)) {
        if (/^(authorization|cookie|referer|proxy-authorization)$/i.test(name)) delete headers[name];
      }
      return reply({ requestHeaders: headers });
    }
    if (!key) return reply({});
    // Only trusted shell requests may authenticate the private API.
    if (
      target.pathname.startsWith('/api/') &&
      (!details.frame ||
        details.frame.parent ||
        details.frame.origin !== origin ||
        details.resourceType !== 'xhr')
    )
      return reply({ cancel: true });
    headers.Authorization = 'Bearer ' + key;
    reply({ requestHeaders: headers });
  });
  isolated.on('will-download', (event, item, _contents, frame) => {
    const target = new URL(item.getURL());
    if (frame?.parent || (target.origin !== origin && target.protocol !== 'blob:')) event.preventDefault();
  });
  return isolated;
}

function createWindow(partition: Session, origin: string, showLocal?: () => void) {
  const isLocal = !showLocal;
  const win = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 720,
    minHeight: 540,
    backgroundColor: '#fafafa',
    title: 'Use That Space',
    show: false,
    autoHideMenuBar: true,
    icon: join(app.getAppPath(), 'desktop', 'space.png'),
    webPreferences: {
      session: partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  const content = win.webContents;
  content.setWindowOpenHandler(({ url }) => {
    if (showLocal && url === 'usethatspace://local/' && new URL(content.getURL()).origin === origin) {
      showLocal();
      return { action: 'deny' };
    }
    const target = URL.parse(url);
    if (
      target &&
      ['http:', 'https:'].includes(target.protocol) &&
      !target.username &&
      !target.password &&
      url.length <= 4096
    ) {
      void dialog
        .showMessageBox(win, {
          type: 'question',
          message: 'External reference',
          detail: target.href,
          buttons: ['Cancel', 'Copy address'],
          cancelId: 0,
          defaultId: 0,
        })
        .then(({ response }) => {
          if (response === 1) clipboard.writeText(target.href);
        });
    }
    return { action: 'deny' };
  });
  content.on('will-attach-webview', (event) => event.preventDefault());
  content.on('will-frame-navigate', (event) => {
    const target = new URL(event.url);
    if (target.origin !== origin || (!event.isMainFrame && target.pathname !== '/frame'))
      event.preventDefault();
  });
  content.on('will-prevent-unload', (event) => {
    const leave = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Keep editing', 'Discard changes'],
      defaultId: 0,
      cancelId: 0,
      message: 'Discard unsaved changes?',
    });
    if (leave === 1) event.preventDefault();
  });
  win.on('page-title-updated', (event, title) => {
    event.preventDefault();
    win.setTitle(title + '  ·  ' + (isLocal ? 'On this device' : origin));
  });
  win.once('ready-to-show', () => win.show());
  return win;
}

async function start() {
  const keys = process.platform === 'darwin' ? new Credentials(directory, safeStorage) : undefined;
  type Remote = { partition: Session; win?: BrowserWindow; pending?: Promise<string | undefined> };
  const remotes = new Map<string, Remote>();
  const windows = new Set<BrowserWindow>();
  function forget(origin: string) {
    if (remotes.get(origin)?.pending) throw new Problem(409, 'Wait for sign-in to finish.');
    keys?.forget(origin);
  }
  function remote(origin: string) {
    let profile = remotes.get(origin);
    if (!profile) {
      profile = { partition: workspaceSession(origin, undefined, () => forget(origin)) };
      remotes.set(origin, profile);
    }
    return profile;
  }
  async function authenticate(origin: string, profile: Remote, supplied?: string) {
    const name = origin.startsWith('https:') ? '__Host-uts' : 'uts';
    const url = origin + '/';
    if (!supplied) {
      const [cookie] = await profile.partition.cookies.get({ url, name, httpOnly: true });
      if (cookie && /^[\w-]{43}$/.test(cookie.value)) return name + '=' + cookie.value;
      if (!keys?.has(origin)) return;
    }
    if (!keys) return;
    try {
      const token = supplied ?? (await keys.read(origin));
      const value = await signIn(origin, token);
      if (supplied) await keys.save(origin, supplied);
      await profile.partition.cookies.set({
        url,
        name,
        value,
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'strict',
        expirationDate: Date.now() / 1000 + 43195,
      });
      const visible = profile.win?.webContents;
      if (visible?.getURL() === url) visible.reload();
      return name + '=' + value;
    } catch (error) {
      if (error instanceof Problem) {
        if (!supplied && error.status === 403) keys.forget(origin);
        throw error;
      }
      throw new Problem(502, 'Could not sign in. Check your connection and unlock the Mac keychain.');
    }
  }
  function connect(origin: string, supplied?: string) {
    const profile = remote(origin);
    if (supplied && profile.pending) throw new Problem(409, 'Wait for sign-in to finish.');
    profile.pending ??= authenticate(origin, profile, supplied).finally(() => {
      profile.pending = undefined;
    });
    return profile.pending;
  }
  let saved: string[] = [];
  const host: DesktopHost = {
    keychain: keys && {
      has: (origin) => keys.has(origin),
      remember: async (origin, token) => {
        await connect(origin, token);
      },
      forget,
    },
    serversChanged(servers) {
      saved = servers;
      const menu = Menu.buildFromTemplate([
        ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
        { role: 'fileMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        {
          label: 'Workspaces',
          submenu: [
            { id: 'local-library', label: 'On this device', accelerator: 'CmdOrCtrl+1', click: () => open() },
            ...servers.map((target, i) => ({
              id: 'server-' + i,
              label: target,
              accelerator: i < 8 ? 'CmdOrCtrl+' + (i + 2) : undefined,
              click: () => {
                if (saved.includes(target))
                  void host
                    .open(target)
                    .catch(() =>
                      dialog.showErrorBox(
                        'Use That Space',
                        'Could not open this server. Check your connection.',
                      ),
                    );
              },
            })),
          ],
        },
        { role: 'windowMenu' },
      ]);
      Menu.setApplicationMenu(menu);
    },
    mcp: {
      command: process.execPath,
      args: [join(app.getAppPath(), 'src', 'local-mcp.js'), '--agent', 'default'],
      env: { ELECTRON_RUN_AS_NODE: '1', UTS_LOCAL_DIR: directory },
    },
    async open(origin) {
      const profile = remote(origin);
      if (keys?.has(origin)) {
        // Manual sign-in remains available if Keychain is locked or the server rotated its token.
        await connect(origin).catch(() => undefined);
        if (remotes.get(origin) !== profile) return;
      }
      if (profile.win) {
        if (profile.win.isMinimized()) profile.win.restore();
        profile.win.focus();
        return;
      }
      const win = createWindow(profile.partition, origin, () => open());
      profile.win = win;
      win.on('closed', () => {
        profile.win = undefined;
      });
      try {
        await win.loadURL(origin + '/');
      } catch {
        if (!win.isDestroyed()) win.destroy();
        throw new Problem(502, 'Could not open this server. Verify the address and TLS certificate.');
      }
    },
    forget(origin) {
      const profile = remotes.get(origin);
      if (profile?.pending) throw new Problem(409, 'Wait for sign-in to finish.');
      if (profile?.win) throw new Problem(409, 'Close the server window before removing it.');
      if (profile) void profile.partition.clearStorageData();
      remotes.delete(origin);
    },
    async cookie(origin) {
      return connect(origin);
    },
  };
  const store = new Store(join(directory, 'workspace.sqlite'));
  const owner = secret();
  const server = application(store, {
    origin: 'http://127.0.0.1',
    owner,
    agents: {},
    desktop: desktopRoutes(store, directory, host),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Could not bind the local workspace');
  const origin = 'http://127.0.0.1:' + address.port;
  const partition = workspaceSession(origin, owner);
  function open(path = '/') {
    const existing = [...windows].find((win) => win.webContents.getURL() === origin + path);
    if (existing) {
      if (existing.isMinimized()) existing.restore();
      existing.focus();
      return;
    }
    const win = createWindow(partition, origin);
    windows.add(win);
    win.on('closed', () => windows.delete(win));
    void win.loadURL(origin + path).catch(() => {
      if (!win.isDestroyed()) dialog.showErrorBox('Use That Space', 'Could not open the local workspace.');
    });
  }
  app.on('will-quit', () => {
    server.close();
    server.closeAllConnections();
    store.close();
  });
  app.on('activate', () => open());
  onOpen = open;
  open(pending);
}

let pending = process.argv.map(destination).find(Boolean);
let onOpen: (path?: string) => void = (path) => {
  pending = path;
};
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('open-url', (event, url) => {
    event.preventDefault();
    const path = destination(url);
    if (path) onOpen(path);
  });
  app.on('second-instance', (_event, argv) => onOpen(argv.map(destination).find(Boolean)));
  app.on('window-all-closed', () => app.quit());
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      console.error('Workspace startup failed.', error instanceof Error ? error.name : 'Unknown error');
      dialog.showErrorBox(
        'Use That Space',
        'Check access to the local data folder and the workspace settings file.',
      );
      app.quit();
    });
}
