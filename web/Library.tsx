import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Archive,
  ArrowDownAZ,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Clock3,
  FileArchive,
  Folder,
  Grid2x2,
  Plug,
  LibraryBig,
  List,
  LogOut,
  Menu,
  Plus,
  Search,
  SearchX,
  Star,
  X,
} from 'lucide-react';
import { kinds, type Artifact, type Draft, type Info, type Kind } from '../src/model.js';
import { templates } from './editors/index.js';
import { Age, Brand, Copy, Modal, Notice, reason, request, root } from './ui.js';
import { WorkspaceSwitch, OpenById, LocalConnection, useDesktop } from './Desktop.js';
import { Artwork, FormatIcon, formats } from './artwork.js';

const sections = [
  { name: 'Library', icon: LibraryBig },
  { name: 'Recent', icon: Clock3 },
  { name: 'Favorites', icon: Star },
  { name: 'Archive', icon: Archive },
] as const;

type View = (typeof sections)[number]['name'] | 'Space';

function Connection({ close }: { close: () => void }) {
  const endpoint = location.origin + '/mcp';
  const prompt =
    'Use the artifact tools to create a Markdown project brief in my Personal space. Include goals, open questions and next steps. Give me the private URL.';
  return (
    <Modal title="Connect an agent" onClose={close}>
      <div className="form-stack connection">
        <p>Add a Streamable HTTP server to your agent’s MCP settings. Use an address your agent can reach.</p>
        <div className="endpoint">
          <code>{endpoint}</code>
          <Copy text={endpoint} label="Copy URL" />
        </div>
        <p>
          Use your agent’s secret store to set the bearer token. The setup command creates an agent key called{' '}
          <code>UTS_AGENT_DEFAULT</code>. Keep the owner token private.
        </p>
        <p>
          Only connect trusted agents. Each can read and edit this workspace, including archived artifacts.
          Sharing stays under your control.
        </p>
        <div className="disclosure">
          <strong>Try this prompt</strong>
          <p>{prompt}</p>
          <Copy text={prompt} label="Copy prompt" />
        </div>
      </div>
    </Modal>
  );
}

function Create({
  kind,
  space,
  spaces,
  close,
  select,
  open,
}: {
  kind: Kind | null;
  space: string;
  spaces: string[];
  close: () => void;
  select: (kind: Kind | null) => void;
  open: (id: string) => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const importer = useRef<HTMLInputElement>(null);
  async function importZip(file: File | undefined) {
    if (!file || busy) return;
    if (file.size > 12 * 1024 * 1024) {
      setError('Choose a ZIP file smaller than 12 MiB.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to import archive.');
      open(result.id);
    } catch (e) {
      setError(reason(e));
      setBusy(false);
    }
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!kind || busy) return;
    const form = new FormData(e.currentTarget);
    const draft: Draft = {
      ...templates[kind],
      kind,
      title: String(form.get('title')).trim(),
      space: String(form.get('space')).trim(),
      summary: String(form.get('summary')).trim(),
      sources: [],
    };
    if (!draft.title || !draft.space) {
      setError('Give your artifact a title and a space.');
      return;
    }
    setBusy(true);
    try {
      const result = await request<Artifact>(root, 'POST', draft);
      open(result.id);
    } catch (e) {
      setBusy(false);
      setError(reason(e));
    }
  }
  if (!kind)
    return (
      <Modal
        title="New artifact"
        onClose={() => {
          if (!busy) close();
        }}
        large
      >
        <div className="picker">
          {kinds.map((type) => (
            <button
              key={type}
              disabled={busy}
              aria-label={formats[type].label}
              className="picker-row"
              onClick={() => {
                setError('');
                select(type);
              }}
            >
              <span className="picker-icon" style={{ background: formats[type].tint }}>
                <FormatIcon kind={type} size={21} />
              </span>
              <span>
                {formats[type].label}
                <small>{formats[type].description}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="importer">
          <button type="button" className="btn" disabled={busy} onClick={() => importer.current?.click()}>
            <FileArchive size={16} />
            {busy ? 'Importing…' : 'Import ZIP'}
          </button>
          <input
            ref={importer}
            aria-label="Import archive"
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(event) => {
              void importZip(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <small>Open a Use That Space export as a new artifact.</small>
        </div>
        <Notice message={error} onClose={() => setError('')} />
      </Modal>
    );
  return (
    <Modal
      key={kind}
      title={'New ' + formats[kind].label.toLowerCase()}
      onClose={() => {
        if (!busy) close();
      }}
      onBack={() => {
        if (!busy) select(null);
      }}
    >
      <form onSubmit={create} className="form-stack">
        <label className="field">
          Title
          <input
            data-focus
            name="title"
            required
            maxLength={160}
            defaultValue={templates[kind].title}
            onFocus={(e) => e.target.select()}
          />
        </label>
        <label className="field">
          Space
          <input list="space-options" required name="space" maxLength={80} defaultValue={space} />
          <datalist id="space-options">
            {spaces.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          <small>Choose a space or type a name to create one.</small>
        </label>
        <label className="field">
          Description (optional)
          <textarea
            name="summary"
            maxLength={1200}
            rows={3}
            placeholder="Give your agents context to pick up this work."
          />
        </label>
        <Notice message={error} />
        <button className="btn primary" disabled={busy} type="submit">
          {busy ? 'Creating…' : 'Create artifact'}
        </button>
      </form>
    </Modal>
  );
}

async function listing(query: URLSearchParams, cancelled: () => boolean) {
  const all: Info[] = [];
  query.set('limit', '200');
  while (!cancelled()) {
    query.set('offset', String(all.length));
    const batch = await request<Info[]>(root + '?' + query);
    all.push(...batch);
    if (batch.length < 200) break;
  }
  return [...new Map(all.map((item) => [item.id, item])).values()];
}

export function Library({
  onOpen,
  onSignOut,
}: {
  onOpen: (id: string) => void;
  onSignOut: () => Promise<void>;
}) {
  const desktop = useDesktop();
  const [items, setItems] = useState<Info[]>([]);
  const [spaces, setSpaces] = useState<string[]>([]);
  const [section, setSection] = useState<View>('Library');
  const [space, setSpace] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Kind | ''>('');
  const [sort, setSort] = useState('modified');
  const [grid, setGrid] = useState(localStorage.getItem('uts-layout') !== 'list');
  const [menu, setMenu] = useState(false);
  const [connection, setConnection] = useState(false);
  const [creating, setCreating] = useState<Kind | null>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [epoch, setEpoch] = useState(0);
  const [busy, setBusy] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'Library · Use That Space';
    function shortcuts(e: KeyboardEvent) {
      if (creating !== undefined || connection || document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchBox.current?.focus();
        searchBox.current?.select();
      }
      if (e.key === 'Escape') {
        setMenu(false);
        setSearch('');
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [creating, connection]);

  useEffect(() => {
    function refresh() {
      if (!document.hidden) setEpoch((i) => i + 1);
    }
    document.addEventListener('visibilitychange', refresh);
    if (desktop) window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [desktop]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(
      async () => {
        try {
          const query = new URLSearchParams();
          if (search.trim()) query.set('q', search.trim());
          if (section === 'Archive') query.set('archived', 'true');
          const results = await listing(query, () => cancelled);
          if (cancelled) return;
          setItems(results);
          if (!search.trim() && section !== 'Archive')
            setSpaces([...new Set(results.map((x) => x.space))].sort((a, b) => a.localeCompare(b)));
          setError('');
        } catch (e) {
          if (!cancelled) setError(reason(e));
        } finally {
          if (!cancelled) setLoading(false);
        }
      },
      search ? 180 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, section, epoch]);

  async function favorite(item: Info) {
    setBusy(true);
    try {
      await request(root + '/' + item.id, 'PATCH', { baseRev: item.rev, favorite: !item.favorite });
      setEpoch((i) => i + 1);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }

  function move(next: View, selectedSpace = '') {
    setSection(next);
    setSpace(selectedSpace);
    setMenu(false);
    setSearch('');
    setFilter('');
    setSort('modified');
  }

  const recent = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const visible = items.filter(
    (item) =>
      (!space || item.space === space) &&
      (!filter || item.kind === filter) &&
      (section !== 'Favorites' || item.favorite) &&
      (section !== 'Recent' || Date.parse(item.updatedAt) >= recent),
  );
  if (sort === 'title') visible.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === 'created') visible.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (sort === 'modified' && search) visible.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const empty = section === 'Library' && !items.length && !search && !filter && !loading && !error;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="workspace">
      {menu && <button className="backdrop" aria-label="Close navigation" onClick={() => setMenu(false)} />}
      <aside className={'rail' + (menu ? ' open' : '')}>
        <div className="brand-row">
          <Brand />
          <button className="icon mobile" aria-label="Close menu" onClick={() => setMenu(false)}>
            <X size={18} />
          </button>
        </div>
        {desktop && <WorkspaceSwitch />}
        <nav aria-label="Workspace">
          <div className="eyebrow">Workspace</div>
          {sections.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className="side-link"
              aria-current={section === name ? 'page' : undefined}
              onClick={() => move(name)}
            >
              <Icon size={18} />
              {name}
            </button>
          ))}
          <div className="eyebrow">Spaces</div>
          {spaces.map((s, i) => (
            <button
              key={s}
              className="side-link"
              aria-current={space === s ? 'page' : undefined}
              onClick={() => move('Space', s)}
            >
              <Folder size={17} style={{ color: ['#6377bc', '#468875', '#aa6651', '#9c60ac'][i % 4] }} />
              <span>{s}</span>
            </button>
          ))}
          {!spaces.length && <p className="rail-hint">Spaces appear here when you create an artifact.</p>}
        </nav>
        <button
          className="side-link"
          onClick={() => {
            setMenu(false);
            setConnection(true);
          }}
        >
          <Plug size={17} />
          Connect an agent
        </button>
        {desktop ? (
          <OpenById onOpen={onOpen} />
        ) : (
          <button className="side-link signout" onClick={() => onSignOut().catch((e) => setError(reason(e)))}>
            <LogOut size={17} />
            Sign out
          </button>
        )}
      </aside>

      <main className="library">
        <header className="lib-header">
          <button className="icon mobile" aria-label="Open menu" onClick={() => setMenu(true)}>
            <Menu size={21} />
          </button>
          <div className="search-box">
            <Search size={17} />
            <input
              ref={searchBox}
              aria-label="Search artifacts"
              placeholder="Search artifacts…"
              value={search}
              maxLength={240}
              onChange={(e) => setSearch(e.target.value)}
            />
            {!search && <kbd>{mac ? '⌘ K' : 'Ctrl K'}</kbd>}
            {search && (
              <button className="icon" aria-label="Clear search" onClick={() => setSearch('')}>
                <X size={15} />
              </button>
            )}
          </div>
          <button className="btn primary new" aria-label="New artifact" onClick={() => setCreating(null)}>
            <Plus size={18} />
            New<span>artifact</span>
          </button>
        </header>
        <div className="lib-content">
          {error && (
            <div className="lib-error">
              <Notice message={error} />
              <button className="btn" onClick={() => setEpoch((i) => i + 1)}>
                Retry
              </button>
            </div>
          )}
          <div className="lib-heading">
            <h1>{space || section}</h1>
            {!empty && (
              <>
                <span className="count">{loading ? '…' : visible.length}</span>
                <div className="controls">
                  <label className="control">
                    {filter ? formats[filter].label : 'All types'}
                    <ChevronDown size={14} />
                    <select
                      aria-label="Artifact type"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value as Kind | '')}
                    >
                      <option value="">All types</option>
                      {kinds.map((k) => (
                        <option key={k} value={k}>
                          {formats[k].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="control">
                    {sort === 'title' ? <ArrowDownAZ size={15} /> : <ArrowUpDown size={15} />}
                    {sort === 'modified' ? 'Last edited' : sort === 'title' ? 'Name' : 'Created'}
                    <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
                      <option value="modified">Last edited</option>
                      <option value="title">Name</option>
                      <option value="created">Created</option>
                    </select>
                  </label>
                  <div className="switcher">
                    <button
                      className="icon"
                      aria-pressed={grid}
                      aria-label="Grid view"
                      onClick={() => {
                        setGrid(true);
                        localStorage.setItem('uts-layout', 'grid');
                      }}
                    >
                      <Grid2x2 size={16} />
                    </button>
                    <button
                      className="icon"
                      aria-pressed={!grid}
                      aria-label="List view"
                      onClick={() => {
                        setGrid(false);
                        localStorage.setItem('uts-layout', 'list');
                      }}
                    >
                      <List size={18} />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
          {section === 'Recent' && <p className="lib-sub">Edited in the past seven days</p>}
          {empty ? (
            <>
              <p className="lib-sub">
                Start with a template or ask a connected agent to create your first artifact.
              </p>
              <div className="art-grid starter">
                {kinds.map((kind) => (
                  <button key={kind} className="starter-card" onClick={() => setCreating(kind)}>
                    <Artwork kind={kind} />
                    <span>
                      <FormatIcon kind={kind} />
                      {formats[kind].label}
                      <ChevronRight size={15} />
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : visible.length ? (
            <section className={grid ? 'art-grid' : 'art-list'} aria-label="Artifacts" aria-busy={loading}>
              {visible.map((item) => (
                <article className="artifact-card" key={item.id}>
                  <button className="card-main" onClick={() => onOpen(item.id)}>
                    {grid && <Artwork kind={item.kind} />}
                    <span className="card-info">
                      <span className="card-title">
                        <FormatIcon kind={item.kind} />
                        <strong title={item.title}>{item.title}</strong>
                      </span>
                      <span className="card-sub">
                        <span>{item.space}</span>
                        <Age date={item.updatedAt} />
                      </span>
                    </span>
                  </button>
                  <button
                    className={'icon fav' + (item.favorite ? ' liked' : '')}
                    disabled={busy}
                    aria-label={(item.favorite ? 'Unfavorite ' : 'Favorite ') + item.title}
                    onClick={() => favorite(item)}
                  >
                    <Star size={16} fill={item.favorite ? 'currentColor' : 'none'} />
                  </button>
                </article>
              ))}
            </section>
          ) : (
            !loading &&
            !error && (
              <div className="no-results">
                <SearchX size={32} />
                <h2>
                  {search || filter
                    ? 'No matching artifacts'
                    : section === 'Archive'
                      ? 'Your archive is empty'
                      : section === 'Favorites'
                        ? 'No favorites yet'
                        : 'Nothing here yet'}
                </h2>
                {search || filter ? (
                  <button
                    className="btn"
                    onClick={() => {
                      setFilter('');
                      setSearch('');
                    }}
                  >
                    Clear filters
                  </button>
                ) : (
                  <button className="btn" onClick={() => move('Library')}>
                    Back to library
                  </button>
                )}
              </div>
            )
          )}
        </div>
      </main>
      {creating !== undefined && (
        <Create
          kind={creating}
          space={space || 'Personal'}
          spaces={spaces}
          select={setCreating}
          close={() => setCreating(undefined)}
          open={onOpen}
        />
      )}
      {connection &&
        (desktop ? (
          <LocalConnection close={() => setConnection(false)} />
        ) : (
          <Connection close={() => setConnection(false)} />
        ))}
    </div>
  );
}
