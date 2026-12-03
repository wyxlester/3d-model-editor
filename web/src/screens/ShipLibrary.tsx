// /ship without a ship: the library. The page holds what fits the window, with pages instead of a
// long scroll (Lester, 3 Dec). A rail narrows to Pinned, Needs you or a category; a search looks
// across everything. One click opens a ship; ☆ pins it; ⋯ renames, files, copies or deletes it.
// "+ New ship" holds both ways of making one. The view, section, filter and page live in the page
// address, so Back returns to the same place.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api';
import { ErrorNote, JobLines, TopBar } from '../components/common';
import { DeleteDialog } from '../components/DeleteDialog';
import { useJobCenter } from '../components/JobCenter';
import { NewShipDialog, type Base } from '../components/NewShipDialog';
import { useVariantDialog } from '../components/VariantDialog';
import { remember, useCatalog, useJobs, useProjects } from '../hooks';
import { briefFromCarried } from '../lib/designPlan';
import { draftBadge } from '../lib/draft';
import { activeFor, isActiveJob } from '../lib/jobcenter';
import { libraryList, needsYou, pageSize, paginate, sectionFrom, type Section } from '../lib/library';
import {
  DEFAULT_FILTER, UNCATEGORIZED, categoryCounts, categoryOf, filterFromParams, filterToParams, type ProjectFilter,
} from '../lib/projectFilter';
import { paths } from '../lib/routing';
import type { Message, ProjectSummary } from '../types';
import { useThumbnail } from '../viewer/thumbnail';
import { openPath, placeholder, urlOf } from './ProjectPicker';

const NARROW = '(max-width: 720px)';

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const m = window.matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** The room the ships have, so a page holds exactly what fits. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return { ref, ...size };
}

interface Menu { id: string; at: DOMRect }

export function ShipLibrary() {
  const nav = useNavigate();
  // Home's conversation (and files) passes through the library to the ship chosen.
  const carried = useLocation().state as { carried?: Message[] } | null;
  const [params, setParams] = useSearchParams();
  // The search text is kept here and copied to the address: read back from the address, fast
  // typing would lose letters while each update lands.
  const fromAddress = filterFromParams(params);
  const [q, setQ] = useState(fromAddress.q);
  const filter: ProjectFilter = { ...fromAddress, q, group: false };
  const section = sectionFrom(params.get('sec'));
  const list = params.get('view') === 'list';
  const pageAsked = Number(params.get('page') ?? 1) - 1;
  const go = (next: { filter?: Partial<ProjectFilter>; section?: Section; list?: boolean; page?: number }) => {
    const f = { ...filter, ...next.filter };
    if (next.filter?.q !== undefined) setQ(next.filter.q);
    const sec = next.section ?? section;
    const asList = next.list ?? list;
    const page = next.page ?? 0; // anything but turning the page starts at the first one
    setParams({
      ...filterToParams(f), ...(sec !== 'all' ? { sec } : {}), ...(asList ? { view: 'list' } : {}),
      ...(page > 0 ? { page: String(page + 1) } : {}),
    }, { replace: true, state: carried });
  };

  const projects = useProjects();
  const catalog = useCatalog();
  const { jobs, run, dismiss, busy } = useJobs();
  const variant = useVariantDialog();
  const ships = useMemo(() => (projects.data ?? []).filter((p) => p.kind === 'ship'), [projects.data]);
  // Models being changed in the background: marked on their card, and re-read when a change
  // finishes so the picture shows the new version.
  const center = useJobCenter();
  const finishedHere = ships.reduce((n, p) => n + (center.finished[p.id] ?? 0), 0);
  const reload = projects.reload;
  useEffect(() => { if (finishedHere) void reload(); }, [finishedHere, reload]);

  const types = catalog.data?.ships ?? [];
  const baseLabel = (b: string) => types.find((x) => x.type === b)?.name ?? b;
  const bases: Base[] = types.filter((t) => t.type !== 'custom').map((t) => {
    const built = ships.filter((p) => p.base === t.type && p.version);
    const eg = built.find((p) => !p.derived_from) ?? built[0];
    return { base: t.type as Base['base'], name: t.name, description: t.description, pictureOf: eg ? urlOf(eg) : null };
  });
  const working = new Set(center.jobs.filter(isActiveJob).map((j) => j.project).filter((p): p is string => !!p));
  const shown = libraryList(ships, filter, section, { working, baseLabel });
  const defaults = catalog.data?.categories?.ship ?? [];
  const categories = categoryCounts(ships, defaults).filter((c) => c.count > 0);
  const choices = categoryCounts(ships, defaults).map((c) => c.category).filter((c) => c !== UNCATEGORIZED);
  const usedBases = [...new Set(ships.map((p) => p.base).filter((b): b is string => !!b))];

  const narrow = useNarrow();
  const box = useSize();
  const size = narrow ? (list ? 12 : 6) : pageSize(box.width, box.height, list);
  const page = paginate(shown, pageAsked, size);

  const searching = !!q.trim();
  const allOf: Section | null = searching || filter.category ? null : section;
  const heading = searching ? 'Search results' : filter.category ?? (section === 'pinned' ? 'Pinned' : section === 'needs' ? 'Needs you' : 'All ships');
  const extra = [filter.status !== 'all', filter.origin !== 'all', !!filter.base].filter(Boolean).length;

  const [creating, setCreating] = useState(() => {
    const start = briefFromCarried(carried?.carried ?? null);
    return !!start.text || start.attachments.length > 0;
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const [menu, setMenu] = useState<Menu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuShip = menu ? ships.find((p) => p.id === menu.id) : undefined;

  // "/" jumps to the search box; Escape in it clears it.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== '/' || document.querySelector('dialog[open], .scrim')) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const create = (base: Base, name: string) => {
    let id = '';
    void run(`Building ${name}`, async () => {
      const r = await api.createProject('ship', base.base, name);
      id = r.project.id;
      return { job_id: r.job_id };
    }, () => { remember('ship', id); nav(paths.shipBuild(id), { state: carried }); });
  };
  const pin = async (p: ProjectSummary) => {
    setPinError(null);
    try { await api.patchProject(p.id, { pinned: !p.pinned }); await reload(); } catch (e) { setPinError(errorText(e)); }
  };

  const rail = (label: React.ReactNode, count: number, on: boolean, click: () => void, key?: string) => (
    <button key={key} className={`rail-item ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined} onClick={click}>
      <span>{label}</span><span className="faint">{count}</span>
    </button>
  );
  const toSection = (s: Section) => go({ section: s, filter: { q: '', category: null } });

  return (
    <>
      <TopBar />
      <main className="library">
        <div className="library-head">
          <h1 className="title" style={{ margin: 0 }}>Ship workshop</h1>
          <input ref={searchRef} type="search" className="field library-search" value={q} placeholder="Search ships  ( / )" aria-label="Search ships"
            onChange={(e) => go({ filter: { q: e.target.value } })}
            onKeyDown={(e) => { if (e.key === 'Escape') go({ filter: { q: '' } }); }} />
          <span style={{ position: 'relative' }}>
            <button className={`btn ${extra || filterOpen ? 'selected' : ''}`} aria-expanded={filterOpen} onClick={(e) => { e.currentTarget.focus(); setFilterOpen((o) => !o); }}>
              Filter{extra ? ` (${extra})` : ''}
            </button>
            {filterOpen && (
              <Popover className="filter-pop" onClose={() => setFilterOpen(false)}>
                <label>Status
                  <select className="field" value={filter.status} onChange={(e) => go({ filter: { status: e.target.value as ProjectFilter['status'] } })}>
                    <option value="all">Any status</option>
                    <option value="working">Working on a change</option>
                    <option value="draft">Drafts (not approved yet)</option>
                    <option value="final">Final</option>
                    <option value="approval">Variants awaiting approval</option>
                    <option value="built">Built</option>
                    <option value="unbuilt">Not built yet</option>
                  </select>
                </label>
                <label>Originals or variants
                  <select className="field" value={filter.origin} onChange={(e) => go({ filter: { origin: e.target.value as ProjectFilter['origin'] } })}>
                    <option value="all">Originals and variants</option>
                    <option value="originals">Originals only</option>
                    <option value="variants">Variants only</option>
                  </select>
                </label>
                {usedBases.length > 1 && (
                  <label>Base type
                    <select className="field" value={filter.base ?? ''} onChange={(e) => go({ filter: { base: e.target.value || null } })}>
                      <option value="">Any type</option>
                      {usedBases.map((b) => <option key={b} value={b}>{baseLabel(b)}</option>)}
                    </select>
                  </label>
                )}
                <label>Sort
                  <select className="field" value={filter.sort} onChange={(e) => go({ filter: { sort: e.target.value as ProjectFilter['sort'] } })}>
                    <option value="recent">Recently changed</option>
                    <option value="name">Name, A to Z</option>
                    <option value="name_desc">Name, Z to A</option>
                    <option value="versions">Most versions</option>
                  </select>
                </label>
                <button className="btn sm" disabled={!extra} onClick={() => go({ filter: { status: DEFAULT_FILTER.status, origin: DEFAULT_FILTER.origin, base: null } })}>
                  Clear filters
                </button>
              </Popover>
            )}
          </span>
          <button className="btn" onClick={() => go({ list: !list })}>{list ? 'Picture view' : 'List view'}</button>
          <button className="btn primary" onClick={() => setCreating(true)}>+ New ship</button>
        </div>

        <div className="library-body">
          <nav className="library-rail" aria-label="Sections">
            {rail('All ships', ships.length, allOf === 'all', () => toSection('all'))}
            {rail('★ Pinned', ships.filter((p) => p.pinned).length, allOf === 'pinned', () => toSection('pinned'))}
            {rail('Needs you', ships.filter(needsYou).length, allOf === 'needs', () => toSection('needs'))}
            {categories.length > 0 && <span className="rail-gap" />}
            {categories.map((c) => rail(c.category, c.count, !searching && filter.category === c.category,
              () => go({ section: 'all', filter: { q: '', category: c.category } }), c.category))}
          </nav>

          <section className="library-main" aria-label={heading}>
            <div className="faint" style={{ fontSize: 13 }}>
              {heading}{searching ? ' · searching all ships' : ''}{extra ? ' · filtered' : ''}
            </div>
            <ErrorNote error={projects.error} retry={reload} />
            <ErrorNote error={catalog.error} retry={catalog.reload} />
            <ErrorNote error={pinError} />
            {!creating && <JobLines jobs={jobs} dismiss={dismiss} />}
            <div ref={box.ref} className="library-room">
              {!projects.loading && !projects.error && !page.total && (
                <span className="faint">
                  {!ships.length ? 'No ships yet. Press + New ship.'
                    : !searching && !extra && !filter.category && section === 'pinned' ? 'Nothing pinned yet. Press ☆ on a ship.'
                      : 'No ships match.'}
                </span>
              )}
              <ul className={list ? 'ship-rows' : 'ship-cards'}>
                {page.items.map((p) => (
                  <ShipItem key={p.id} p={p} list={list} working={activeFor(center.jobs, p.id).length > 0} carried={carried}
                    onPin={() => void pin(p)} menuOpen={menu?.id === p.id}
                    onMenu={(at) => setMenu((m) => (m?.id === p.id ? null : { id: p.id, at }))} />
                ))}
              </ul>
            </div>
            <div className="library-pager">
              <span className="faint">{page.total ? `${page.from}–${page.to} of ${page.total}` : '0 ships'}</span>
              {page.pages > 1 && (
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center' }}>
                  <button className="btn sm" disabled={page.page === 0} onClick={() => go({ page: page.page - 1 })}>← Previous</button>
                  <span className="faint">Page {page.page + 1} of {page.pages}</span>
                  <button className="btn sm" disabled={page.page >= page.pages - 1} onClick={() => go({ page: page.page + 1 })}>Next →</button>
                </span>
              )}
            </div>
          </section>
        </div>
      </main>

      {menu && menuShip && (
        <ShipMenu key={menu.id} p={menuShip} at={menu.at} choices={choices} variantBlocked={
          menuShip.draft ? 'Approve this variant before making variants of it' : placeholder(menuShip) ? 'Approve its design plan first'
            : !menuShip.version ? 'Not built yet' : busy ? 'A build is running' : null}
          onClose={closeMenu} onSaved={() => void reload()}
          onVariant={() => { closeMenu(); variant.show(menuShip.id); }}
          onDelete={() => { closeMenu(); setDeleting(menuShip); }} />
      )}
      {creating && (
        <NewShipDialog bases={bases} names={ships.map((p) => p.name)} carried={carried?.carried ?? null}
          busy={busy} jobs={jobs} dismiss={dismiss} onCreate={create} onClose={() => setCreating(false)} />
      )}
      {variant.dialog}
      {deleting && (
        <DeleteDialog project={deleting} category={categoryOf(deleting)} onCancel={() => setDeleting(null)}
          onDeleted={() => { setDeleting(null); void reload().then(() => setTimeout(() => searchRef.current?.focus(), 0)); }} />
      )}
    </>
  );
}

/** A small panel that closes on Escape or a press outside it. */
function Popover({ className, style, onClose, children }: {
  className: string; style?: React.CSSProperties; onClose: () => void; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Read while first rendering: by effect time the popover's own autoFocus has taken focus.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    // The button that opened it toggles it itself, so a press there is not "outside".
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !before?.contains(t)) onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); before?.focus(); } };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [onClose, before]);
  return <div ref={ref} className={`popover ${className}`} style={style}>{children}</div>;
}

function ShipItem({ p, list, working, carried, onPin, menuOpen, onMenu }: {
  p: ProjectSummary; list: boolean; working: boolean; carried: { carried?: Message[] } | null;
  onPin: () => void; menuOpen: boolean; onMenu: (at: DOMRect) => void;
}) {
  const { src, failed } = useThumbnail(urlOf(p), 'orbit');
  const pic = (
    <span className="pic">
      {src ? <img src={src} alt="" />
        : !p.version || failed ? <span className="faint">{p.version ? 'No preview' : 'Not built yet'}</span>
          : <span className="spinner" aria-label="Drawing a preview" />}
    </span>
  );
  const state = working
    ? <span className="chip blue"><span className="spinner" aria-hidden="true" />Working on a change</span>
    : needsYou(p) ? <span className="chip amber" title={draftBadge(p) ?? undefined}>{p.draft ? 'Approve variant' : 'Approve plan'}</span>
      : <span className="faint">{p.version ? `v${p.version}` : ''}</span>;
  const from = p.derived_from ? ` · variant of ${p.derived_from.name} v${p.derived_from.version}` : '';
  return (
    <li className={list ? 'ship-row' : 'ship-card'}>
      <Link className="ship-open" to={openPath(p)} state={carried} onClick={() => remember('ship', p.id)} title={`Open ${p.name}${from}`}>
        {pic}
        <span className="ship-text">
          <span className="ship-line"><span className="ship-name">{p.name}</span>{state}</span>
          <span className="ship-cat faint">{categoryOf(p)}</span>
        </span>
      </Link>
      <button className={`ship-btn ship-pin ${p.pinned ? 'on' : ''}`} onClick={onPin} aria-pressed={!!p.pinned}
        aria-label={`${p.pinned ? 'Unpin' : 'Pin'} ${p.name}`} title={p.pinned ? 'Unpin' : 'Pin'}>{p.pinned ? '★' : '☆'}</button>
      <button className="ship-btn ship-more" aria-haspopup="true" aria-expanded={menuOpen} aria-label={`More for ${p.name}`} title="More"
        onClick={(e) => { e.currentTarget.focus(); onMenu(e.currentTarget.getBoundingClientRect()); }}>⋯</button>
    </li>
  );
}

const NEW = '\u0000new';

/** The ⋯ menu: Rename, Make a variant, Change category, Delete. Rename and category happen in place. */
function ShipMenu({ p, at, choices, variantBlocked, onClose, onSaved, onVariant, onDelete }: {
  p: ProjectSummary; at: DOMRect; choices: string[]; variantBlocked: string | null;
  onClose: () => void; onSaved: () => void; onVariant: () => void; onDelete: () => void;
}) {
  const [mode, setMode] = useState<'menu' | 'rename' | 'category'>('menu');
  const current = p.category?.trim() ?? '';
  const [name, setName] = useState(p.name);
  const [category, setCategory] = useState(current);
  const [fresh, setFresh] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = async (fields: { name?: string; category?: string }) => {
    try { await api.patchProject(p.id, fields); onSaved(); onClose(); } catch (e) { setErr(errorText(e)); }
  };
  // Opens upwards near the bottom of the window, so it is never cut off.
  const style: React.CSSProperties = {
    position: 'fixed',
    left: Math.max(8, Math.min(at.right - 220, window.innerWidth - 228)),
    ...(at.bottom > window.innerHeight - 200 ? { bottom: window.innerHeight - at.top + 4 } : { top: at.bottom + 4 }),
  };
  const options = current && !choices.includes(current) ? [current, ...choices] : choices;
  return (
    <Popover className="ship-menu" style={style} onClose={onClose}>
      {mode === 'menu' && <>
        <button autoFocus onClick={() => setMode('rename')}>Rename</button>
        <button onClick={onVariant} disabled={!!variantBlocked} title={variantBlocked ?? undefined}>Make a variant</button>
        <button onClick={() => setMode('category')}>Change category</button>
        <button className="bad" onClick={onDelete} title="You confirm first. Files are kept in the trash folder.">Delete</button>
      </>}
      {mode === 'rename' && (
        <form onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n && n !== p.name) void save({ name: n }); else onClose(); }}>
          <input className="field dark" autoFocus aria-label="New name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <button className="btn sm primary">Save</button>
        </form>
      )}
      {mode === 'category' && (
        <form onSubmit={(e) => { e.preventDefault(); const c = (category === NEW ? fresh : category).trim(); if (c && c !== current) void save({ category: c }); else onClose(); }}>
          <select className="field" autoFocus aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {!current && <option value="">{UNCATEGORIZED}</option>}
            {options.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value={NEW}>New category…</option>
          </select>
          {category === NEW && <input className="field dark" autoFocus aria-label="New category" placeholder="e.g. Pilot boats" value={fresh} maxLength={60} onChange={(e) => setFresh(e.target.value)} />}
          <button className="btn sm primary">Save</button>
        </form>
      )}
      {err && <span className="bad" style={{ fontSize: 12, padding: '0 8px' }}>{err}</span>}
    </Popover>
  );
}
