import '@fontsource-variable/geist/index.css';
import './styles.css';
import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, LockKeyhole, LoaderCircle } from 'lucide-react';
import { Problem, type Artifact } from '../src/model.js';
import { Brand, Notice, request } from './ui.js';
import { Library } from './Library.js';
import { Desktop, ServerWorkspace } from './Desktop.js';
import { Studio, Viewer } from './Studio.js';

function Gate({
  shared = false,
  onEnter,
  error,
  busy,
}: {
  shared?: boolean;
  onEnter: (secret: string) => void;
  error: string;
  busy: boolean;
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onEnter(String(new FormData(event.currentTarget).get('secret') || ''));
  };
  return (
    <main className="gate">
      <form className="gate-card" onSubmit={submit}>
        <Brand />
        {!shared && <ServerWorkspace />}
        <h1>{shared ? 'Protected artifact' : 'Open your workspace'}</h1>
        <p>
          {shared
            ? 'Enter the password from the person who shared this link.'
            : 'Sign in to create, review and share work with your agents.'}
        </p>
        <label className="field">
          {shared ? 'Password' : 'Owner token'}
          <input
            type="password"
            name="secret"
            required
            autoComplete="current-password"
            placeholder={shared ? 'Enter password' : 'Enter your owner token'}
            autoFocus
          />
        </label>
        <Notice message={error} />
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? 'Opening…' : shared ? 'View artifact' : 'Sign in'}
          <ArrowRight size={17} />
        </button>
        {!shared && (
          <small>
            <LockKeyhole size={14} /> Self-hosted · Private by default
          </small>
        )}
      </form>
    </main>
  );
}

function Loading() {
  return (
    <main className="gate" role="status" aria-label="Loading workspace">
      <LoaderCircle className="spinner" size={24} />
    </main>
  );
}

function Owner() {
  const [desktop, setDesktop] = useState(false);
  const [authenticated, setAuthenticated] = useState<boolean>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [route, setRoute] = useState(location.pathname);
  const [dirty, setDirty] = useState(false);
  const id = route.match(/^\/a\/([\w-]+)$/)?.[1];

  useEffect(() => {
    request<{ authenticated: boolean; desktop?: boolean }>('/api/session')
      .then((data) => {
        setDesktop(data.desktop === true);
        setAuthenticated(data.authenticated);
      })
      .catch(() => {
        setError('Cannot reach your server. Check the connection and try again.');
        setAuthenticated(false);
      });
  }, []);

  useEffect(() => {
    const back = () => {
      if (dirty && !window.confirm('Leave without saving your edits?')) {
        history.pushState(null, '', route);
        return;
      }
      setDirty(false);
      setRoute(location.pathname);
    };
    window.addEventListener('popstate', back);
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    if (dirty) window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('popstate', back);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, route]);

  function go(id?: string, copied = false) {
    if (dirty && !copied && !window.confirm('Leave without saving your edits?')) return;
    const next = id ? '/a/' + encodeURIComponent(id) : '/';
    history.pushState(null, '', next);
    setDirty(false);
    setRoute(next);
    window.scrollTo(0, 0);
  }

  async function login(token: string) {
    setBusy(true);
    setError('');
    try {
      await request('/api/login', 'POST', { token });
      setAuthenticated(true);
    } catch (e) {
      setError(
        e instanceof Problem && e.status === 401
          ? 'Check your owner token and try again.'
          : 'Unable to sign in. Check your connection or try again later.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (authenticated === undefined) return <Loading />;
  if (!authenticated) return <Gate onEnter={login} error={error} busy={busy} />;
  const content = id ? (
    <Studio key={id} id={id} onExit={() => go()} onDirty={setDirty} onOpen={(next) => go(next, true)} />
  ) : (
    <Library
      onOpen={go}
      onSignOut={async () => {
        await request('/api/logout', 'POST');
        setAuthenticated(false);
      }}
    />
  );
  return desktop ? <Desktop deepLink={!!id}>{content}</Desktop> : content;
}

function Public() {
  const [artifact, setArtifact] = useState<Artifact & { responseProof?: string }>();
  const [protectedLink, setProtectedLink] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function open(password?: string) {
    setBusy(true);
    setError('');
    try {
      const data = await request<Artifact>('/api/view', 'POST', {
        token: location.hash.slice(1),
        shareId: location.pathname.split('/')[2],
        password,
      });
      setArtifact(data);
      document.title = data.title + ' · Use That Space';
    } catch (e) {
      if (e instanceof Problem && e.status === 401) {
        setProtectedLink(true);
        if (password) setError('Incorrect password. Try again.');
      } else {
        setError('This link could not be opened. It may have expired or been revoked.');
        setProtectedLink(false);
      }
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void open();
    const refresh = () => location.reload();
    window.addEventListener('hashchange', refresh);
    return () => window.removeEventListener('hashchange', refresh);
  }, []);
  if (artifact) return <Viewer artifact={artifact} />;
  if (protectedLink) return <Gate shared onEnter={open} error={error} busy={busy} />;
  if (error)
    return (
      <main className="gate">
        <div className="gate-card">
          <Brand />
          <h1>Link unavailable</h1>
          <p>{error}</p>
          <button className="btn" onClick={() => open()}>
            Try again
          </button>
        </div>
      </main>
    );
  return <Loading />;
}

createRoot(document.getElementById('root')!).render(
  location.pathname === '/s' || location.pathname.startsWith('/s/') ? <Public /> : <Owner />,
);
