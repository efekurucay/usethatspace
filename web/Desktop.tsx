import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Fingerprint,
  Laptop,
  LoaderCircle,
  Plus,
  Server,
  Trash2,
} from 'lucide-react';
import { Brand, Copy, Modal, Notice, reason, request } from './ui.js';
import './desktop.css';

type Config = {
  started: boolean;
  servers: string[];
  dataDir?: string;
  mcp: { command: string; args: string[]; env?: Record<string, string> };
};

const DesktopContext = createContext<{ config: Config; update: (next: Config) => void } | null>(null);
export const useDesktop = () => useContext(DesktopContext);
const endpoint = '/api/desktop';

export function Desktop({ children, deepLink }: { children: ReactNode; deepLink: boolean }) {
  const [config, setConfig] = useState<Config>();
  const [error, setError] = useState('');
  const epoch = useRef(0);
  function update(next: Config) {
    // A pending focus refresh must not roll back an explicit profile change.
    epoch.current++;
    setConfig(next);
  }
  useEffect(() => {
    function refresh() {
      const ticket = ++epoch.current;
      request<Config>(endpoint)
        .then((next) => {
          if (ticket === epoch.current) setConfig(next);
        })
        .catch((e) => {
          if (ticket === epoch.current) setError(reason(e));
        });
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      epoch.current++;
    };
  }, []);
  if (!config)
    return (
      <main className="gate">
        {error ? (
          <div className="gate-card">
            <Notice message={error} />
            <button className="btn" onClick={() => location.reload()}>
              Retry
            </button>
          </div>
        ) : (
          <LoaderCircle className="spinner" aria-label="Opening workspace" />
        )}
      </main>
    );
  return (
    <DesktopContext.Provider value={{ config, update }}>
      {config.started || deepLink ? children : <Welcome />}
    </DesktopContext.Provider>
  );
}

function Welcome() {
  const { config, update } = useDesktop()!;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [servers, setServers] = useState(false);
  async function start() {
    setBusy(true);
    try {
      update(await request<Config>(endpoint + '/start', 'POST'));
    } catch (e) {
      setError(reason(e));
      setBusy(false);
    }
  }
  return (
    <main className="gate desktop-welcome">
      <section>
        <Brand />
        <h1>Where would you like to work?</h1>
        <p>Each workspace keeps its own library. You can use both on this device.</p>
        <div className="work-options">
          <button className="work-choice" disabled={busy} onClick={start} aria-label="On this device">
            <span className="work-art">
              <svg viewBox="0 0 300 136" aria-hidden>
                <rect x="79" y="21" width="142" height="92" rx="8" fill="#6679ed" />
                <rect x="85" y="27" width="130" height="78" rx="4" fill="white" />
                <path fill="#384bc0" d="M66 109h168q0 9-12 9H78q-12 0-12-9Z" />
                <path fill="#c7cffc" d="M130 109h40v4h-40z" />
                <rect x="95" y="38" width="28" height="56" rx="3" fill="#e3e7ff" />
                <path stroke="#93a3f6" strokeWidth="3" d="M101 46h16m-16 8h12m-12 8h14" />
                <rect x="131" y="38" width="33" height="25" rx="3" fill="#ffdea9" />
                <rect x="171" y="38" width="33" height="25" rx="3" fill="#abdfce" />
                <rect x="131" y="69" width="73" height="25" rx="3" fill="#dbe0ff" />
                <path d="m138 85 11-6 14 3 10-8 12 8 11-7" stroke="#6377ed" strokeWidth="3" fill="none" />
              </svg>
            </span>
            <strong>
              On this device
              <ArrowRight size={18} />
            </strong>
            <span>Work offline with local files and agents. No account required.</span>
          </button>
          <button
            className="work-choice"
            disabled={busy}
            onClick={() => setServers(true)}
            aria-label="Connect to a server"
          >
            <span className="work-art remote-art">
              <svg viewBox="0 0 300 136" aria-hidden>
                <path d="M59 68h182M150 95v19" stroke="#58ab95" strokeWidth="3" strokeDasharray="4 5" />
                {[58, 242].map((x) => (
                  <circle key={x} cx={x} cy="68" r="8" fill="#53ab95" stroke="white" strokeWidth="4" />
                ))}
                <circle cx="150" cy="114" r="6" fill="#197568" />
                {[27, 66].map((y) => (
                  <g key={y}>
                    <rect x="93" y={y + 4} width="114" height="30" rx="7" fill="#88ceba" />
                    <rect x="93" y={y} width="114" height="30" rx="7" fill="white" />
                    <circle cx="109" cy={y + 15} r="5" fill="#1e806b" />
                    <path
                      d={'M126 ' + (y + 15) + 'h38m7 0h22'}
                      stroke="#a7e1cf"
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                  </g>
                ))}
              </svg>
            </span>
            <strong>
              Connect to a server
              <ArrowRight size={18} />
            </strong>
            <span>Open a self-hosted library, work across devices and share links.</span>
          </button>
        </div>
        <Notice message={error} />
        {servers && <Servers adding={!config.servers.length} close={() => setServers(false)} />}
      </section>
    </main>
  );
}

export function openServer(origin: string) {
  return request(endpoint + '/open', 'POST', { origin });
}

export function Servers({ adding, close }: { adding: boolean; close: () => void }) {
  const { config, update } = useDesktop()!;
  const [form, setForm] = useState(adding);
  const [removing, setRemoving] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(operation: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await operation();
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = String(new FormData(event.currentTarget).get('origin')).trim();
    void run(async () => {
      const url = new URL(raw);
      if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== '/' ||
        !['https:', 'http:'].includes(url.protocol)
      )
        throw Error('Enter only the server origin, such as https://space.example.org.');
      const { origin } = url;
      if (!config.servers.includes(origin))
        update(await request<Config>(endpoint + '/servers', 'POST', { origin }));
      setForm(false);
      await openServer(origin);
      close();
    });
  }
  const back = () => {
    setError('');
    setRemoving('');
    setForm(false);
  };
  return (
    <Modal
      title={form ? 'Connect to a server' : 'Workspaces'}
      onClose={() => {
        if (!busy) close();
      }}
      onBack={form && !busy && config.servers.length ? back : undefined}
    >
      <div className="form-stack">
        <Notice message={error} />
        {form ? (
          <form className="form-stack" onSubmit={submit}>
            <label className="field">
              Server URL
              <input
                required
                type="url"
                data-focus
                name="origin"
                autoComplete="off"
                placeholder="https://space.example.org"
                disabled={busy}
              />
              <small>Use HTTPS or a loopback address. Never enter a token here.</small>
            </label>
            <div className="disclosure">
              Only connect to servers you trust. Sign in when the new window opens. Local artifacts stay on
              this device.
            </div>
            <button className="btn primary" disabled={busy}>
              Save and open
              <ArrowUpRight size={16} />
            </button>
          </form>
        ) : (
          <>
            {config.started && (
              <div className="server-item">
                <Laptop size={19} />
                <div>
                  <strong>On this device</strong>
                  <small className="quiet">{config.dataDir || 'Local library'}</small>
                </div>
                <Check size={16} />
              </div>
            )}
            {config.servers.map((origin) => (
              <div key={origin} className="server-item">
                <Server size={18} />
                {removing === origin ? (
                  <div className="form-stack">
                    <strong>Remove {origin}?</strong>
                    <small className="quiet">
                      This forgets the saved address. Published links and server files remain available.
                    </small>
                    <div className="row">
                      <button className="btn small" disabled={busy} onClick={back}>
                        Cancel
                      </button>
                      <button
                        className="btn small danger"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            update(await request<Config>(endpoint + '/servers', 'DELETE', { origin }));
                            back();
                          })
                        }
                      >
                        Confirm removal
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      className="server-open"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await openServer(origin);
                          close();
                        })
                      }
                    >
                      {origin}
                      <ArrowUpRight size={16} />
                    </button>
                    <button
                      className="icon danger"
                      disabled={busy}
                      aria-label={'Remove ' + origin}
                      onClick={() => setRemoving(origin)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </div>
            ))}
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                setError('');
                setForm(true);
                setRemoving('');
              }}
            >
              <Plus size={16} />
              Connect to a server
            </button>
            <small className="quiet">
              Each server opens in a separate window. Saving an address does not sync your files.
            </small>
          </>
        )}
      </div>
    </Modal>
  );
}

export function WorkspaceSwitch() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="side-link workspace-switch"
        aria-label="Workspaces"
        title="Workspaces"
        onClick={() => setOpen(true)}
      >
        <Laptop size={17} />
        On this device
        <ChevronDown size={15} />
      </button>
      {open && <Servers adding={false} close={() => setOpen(false)} />}
    </>
  );
}

export function OpenById({ onOpen }: { onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('id')).trim();
    const match = /^(?:usethatspace:\/\/local\/a\/)?([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.exec(value);
    if (!match) {
      setError('Paste a local artifact ID or a local Use That Space link.');
      return;
    }
    onOpen(match[1].toLowerCase());
  }
  return (
    <>
      <button
        className="side-link"
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        <Fingerprint size={17} />
        Open by ID
      </button>
      {open && (
        <Modal title="Open local artifact" onClose={() => setOpen(false)}>
          <form className="form-stack" onSubmit={submit}>
            <label className="field">
              Artifact ID or local link
              <input
                required
                data-focus
                name="id"
                autoComplete="off"
                placeholder="Paste the ID from your agent"
              />
            </label>
            <Notice message={error} />
            <button className="btn primary">Open artifact</button>
          </form>
        </Modal>
      )}
    </>
  );
}

export function LocalConnection({ close }: { close: () => void }) {
  const { config } = useDesktop()!;
  const snippet = JSON.stringify({ mcpServers: { space: config.mcp } }, null, 2);
  return (
    <Modal title="Connect an agent" onClose={close}>
      <div className="form-stack connection">
        <p>
          Add this stdio server to a trusted MCP client on this device. It can access your library even when
          the desktop app is closed.
        </p>
        <pre className="mcp-config">{snippet}</pre>
        <Copy text={snippet} label="Copy configuration" />
        <div className="disclosure">
          The agent can read and edit your whole local library, including archived artifacts. Only you can
          publish.
        </div>
      </div>
    </Modal>
  );
}
