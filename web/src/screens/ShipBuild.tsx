// Ship workshop, Build mode (canvas: Ship.dc.html). The main way to change one part is a comment
// pinned on it: click the model, confirm the tag (with a level picker), write the request; the AI
// answers in the pin's thread and offers Keep / Undo with before and after versions.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, errorText, modelUrl } from '../api';
import { undoHint } from '../lib/undo';
import { AiWorking, ChatPanel, ErrorNote, JobLines, PRIORITY, TopBar, useCarried } from '../components/common';
import { DerivedFromLink, useVariantDialog } from '../components/VariantDialog';
import { OtherWork, useProjectWork } from '../components/JobCenter';
import { useWatchedJobs } from '../components/ActivityFeed';
import { BuildLive } from '../components/BuildLive';
import { remember, useJobs, useLoad, useProject } from '../hooks';
import { awaitingApproval, buildTabLabel } from '../lib/designPlan';
import { liveBuildKind } from '../lib/buildProgress';
import { blenderToGltf, type ViewName } from '../lib/frames';
import { AttachmentList } from '../components/common';
import { readAsDataUrl } from '../lib/attachments';
import { hiddenParts, isStationName, jointsOf, levelsFor, partLabel } from '../lib/parts';
import { changesOf, historyList, SOURCE_TEXT, type DoneRow } from '../lib/history';
import { pinSummary, shortTime } from '../lib/pins';
import { paths } from '../lib/routing';
import type { Attachment, Part, Pin, Project, Vec3, VersionInfo } from '../types';
import { PIN_COLORS, ShipViewer, ViewButtons, type JointPreview, type PickResult, type ViewerHandle } from '../viewer/Viewer';
import { ModeSwitch } from './ShipResearch';
import { plainSummary } from '../lib/changeText';

const STATUS_TEXT: Record<string, string> = { open: 'Open', working: 'AI is working', waiting: 'Keep or undo?', resolved: 'Resolved' };
const STATUS_COLOR: Record<string, string> = { open: '#F0C978', working: '#9CC2FF', waiting: '#9CC2FF', resolved: '#7FDDB0' };

/** The toolbar's note while a custom ship's design plan waits for approval (CONTRACT §5). */
const APPROVAL_NOTE = 'Placeholder until you approve the design plan.';

interface Draft { part: string | null; chosen: string | null; point: Vec3 }

export function ShipBuild() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const { data: project, setData: setProject, error, reload } = useProject(id);
  const { jobs, run, dismiss, busy } = useJobs();
  const carried = useCarried();
  const viewer = useRef<ViewerHandle | null>(null);
  const variant = useVariantDialog();

  const [tab, setTab] = useState<'chat' | 'comments'>(carried?.length ? 'chat' : 'comments');
  const [pinMode, setPinMode] = useState(false);
  const [selPin, setSelPin] = useState<string | null>(null); // the comment open in the side panel
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftErr, setDraftErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [selPart, setSelPart] = useState<string | null>(search.get('part'));
  // The part lit on the model: only one the user asked to see (an issue marker or comment clicked,
  // "Show in Build"), never one just because the AI changed it. Cleared with its thread.
  const [shownPart, setShownPart] = useState<string | null>(search.get('part'));
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<ViewName>('port');
  const [viewNonce, setViewNonce] = useState(0);
  const [joints, setJoints] = useState<JointPreview>({});
  const [viewing, setViewing] = useState<number | null>(null); // an older version, read-only
  const [actionErr, setActionErr] = useState<string | null>(null);
  // Pins with an AI job in flight, and when it started: the spinner shows from the moment you send.
  const [aiPins, setAiPins] = useState<Record<string, number>>({});
  const trackPin = (pinId: string, on: boolean) => setAiPins((m) => {
    const next = { ...m };
    if (on) next[pinId] = Date.now(); else delete next[pinId];
    return next;
  });
  const aiWorking = (p: Pin) => p.status === 'working' || p.id in aiPins;

  useEffect(() => { if (id) remember('ship', id); }, [id]);
  useEffect(() => { if (search.get('part')) { setSelPart(search.get('part')); setShownPart(search.get('part')); setInspect(true); } }, [search]);
  const showVariant = variant.show;
  useEffect(() => {
    // Home routed here to make a variant: open the dialog with the request as the brief.
    if (id && search.get('variant')) showVariant(id, [...(carried ?? [])].reverse().find((m) => m.who === 'You')?.text ?? '');
  }, [id, search, carried, showVariant]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPinMode(false); setDraft(null); setSelPin(null); setShownPart(null); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  const current = project?.version ?? 0;
  const shownVersion = viewing ?? current;
  const olderParts = useLoad<Part[] | null>(() => (id && viewing ? api.parts(id, viewing) : Promise.resolve(null)), [id, viewing]);
  const parts = (viewing ? olderParts.data : null) ?? project?.parts ?? [];
  const partPaths = useMemo(() => parts.map((p) => p.path), [parts]);
  const url = !project ? null : viewing ? modelUrl(project.id, viewing) : project.model_url;
  // Comments are a record of the project, so they stay listed and pinned whichever version is shown.
  const pins = project?.pins ?? [];
  const pin = pins.find((p) => p.id === selPin) ?? null;
  const openCount = pins.filter((p) => p.status !== 'resolved').length;

  const afterJob = async () => { const p = await reload(); if (p) setProject(p); };
  // Work on this ship carries on while the user is on another model; when it finishes, show the result.
  const work = useProjectWork(id, () => void afterJob(), jobs);
  // The approved design plan being built, or the model being updated from the research: followed step
  // by step over the model, which is re-read every few seconds while it runs so each version shows as it
  // lands (unless an older one is picked).
  const live = useWatchedJobs(reload);
  const liveJobs = work.active.filter((j) => liveBuildKind(j));
  const liveKey = liveJobs.map((j) => j.id).join(',');
  useEffect(() => {
    liveJobs.forEach((j) => live.watch(j.id, j.label));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey, live.watch]);
  const [closedLive, setClosedLive] = useState<string[]>([]);
  const liveSection = [...live.sections].reverse().find((s) => !closedLive.includes(s.jobId)) ?? null;
  const liveSince = Date.parse(work.active.find((j) => j.id === liveSection?.jobId)?.created ?? '');
  const otherWork = work.others.filter((j) => !live.sections.some((s) => s.jobId === j.id));

  // One comment at a time: while the AI is on one, the ship can be turned but no other comment started.
  const commentBusy = sending || Object.keys(aiPins).length > 0 || (work.active.length > 0 && pins.some((p) => p.status === 'working'));

  const closeThread = () => { setSelPin(null); setShownPart(null); };
  /** Show a version on the model. An older one is read-only: nothing new can be picked on it. */
  const showVersion = (n: number) => { setViewing(n === current ? null : n); setDraft(null); setPinMode(false); };
  /** Open an issue's thread because the user clicked it: its part lights up. */
  const openPin = (p: Pin) => { setSelPin(p.id); setSelPart(p.part); setShownPart(p.part); setDraft(null); setPinMode(false); };

  const onPick = (r: PickResult) => {
    setPinMode(false);
    closeThread();
    setDraft({ part: r.part, chosen: r.part, point: r.point });
    setDraftText(''); setDraftErr(null);
    if (r.part) setSelPart(r.part);
  };

  const startHiddenDraft = (p: Part) => {
    const c: Vec3 = [(p.bounds_min[0] + p.bounds_max[0]) / 2, (p.bounds_min[1] + p.bounds_max[1]) / 2, (p.bounds_min[2] + p.bounds_max[2]) / 2];
    closeThread();
    setDraft({ part: p.path, chosen: p.path, point: blenderToGltf(c) });
    setSelPart(p.path); setDraftText(''); setDraftErr(null);
  };

  /** A picture of the user's view, uploaded to go with what they wrote. The comment goes without it if that fails. */
  const viewPicture = async (shot: string | undefined): Promise<string[]> => {
    if (!id || !shot) return [];
    try {
      const data = await readAsDataUrl(await (await fetch(shot)).blob());
      const r = await api.upload(id, { name: 'view.jpg', type: 'image/jpeg', data: data.slice(data.indexOf(',') + 1) });
      return [r.attachment.id];
    } catch {
      return [];
    }
  };

  const sendDraft = () => {
    if (!id || !draft?.chosen || commentBusy) return;
    if (!draftText.trim()) { setDraftErr('Write what you want changed first.'); return; }
    const d = draft, text = draftText;
    const shot = viewer.current?.snapshot(); // taken now, while the part is still outlined
    setDraft(null);
    setSending(true);
    setShownPart(d.chosen);
    let pinId: string | null = null;
    void run(`Working on ${partLabel(d.chosen!)}`, async () => {
      let r: Awaited<ReturnType<typeof api.addPin>>;
      try {
        r = await api.addPin(id, { part: d.chosen!, point: d.point, text, author: 'You', attachments: await viewPicture(shot) });
      } catch (e) {
        setDraft(d); // give the typed comment back
        throw e;
      }
      pinId = r.pin.id;
      trackPin(pinId, true);
      await afterJob();
      setSelPin(r.pin.id);
      setTab('comments');
      return r;
    }, afterJob, afterJob).finally(() => { setSending(false); if (pinId) trackPin(pinId, false); });
  };

  const replyPin = (pinId: string, part: string, text: string) => {
    if (!id) return;
    const shot = viewer.current?.snapshot();
    trackPin(pinId, true);
    void run(`Working on ${partLabel(part)}`, async () => { const r = await api.replyPin(id, pinId, text, await viewPicture(shot)); void afterJob(); return r; }, afterJob, afterJob)
      .finally(() => trackPin(pinId, false));
  };

  const pinAction = async (fn: () => Promise<unknown>) => {
    setActionErr(null);
    try { await fn(); await afterJob(); } catch (e) { setActionErr(errorText(e)); }
  };

  // A refused send (409: a custom ship whose design plan is not approved yet) shows the server's
  // sentence in the chat and gives the typed text back, rather than failing out of sight.
  const [chatErr, setChatErr] = useState<string | null>(null);
  const chat = async (message: string, atts: Attachment[] = []) => {
    if (!id) return;
    setChatErr(null);
    let job: { job_id: string };
    try {
      job = await api.chat(id, message, 'build', atts.map((a) => a.id));
    } catch (e) {
      setChatErr(errorText(e));
      return false;
    }
    await run('Working on the ship', async () => { void afterJob(); return job; }, afterJob, afterJob);
  };
  const waiting = awaitingApproval(project);

  const undo = () => pinAction(async () => { if (id) { const r = await api.undo(id); setProject(r.project); } });
  const restore = (n: number) => pinAction(async () => {
    if (!id) return;
    const r = await api.restore(id, n);
    setProject(r.project); setViewing(null); closeThread(); setTab('comments');
  });
  const history = project ? historyList(project, aiWorking) : { needs: [], done: [] };
  const viewedOk = project?.versions.find((v) => v.n === viewing)?.ok !== false;

  const report = project?.build_report ?? {};
  const building = !!project && !project.model_url;
  const hint = viewing ? `Viewing v${viewing}, read-only. Go back to current to comment.`
    : pinMode ? (hover ? `Pointing at ${partLabel(hover)}. Click to comment. Esc to cancel.` : 'Click any part of the model. Esc to cancel.')
      : 'Or click a pin to open its thread.';

  const status = project ? `${project.name} · ${current ? `v${current}` : 'not built yet'} · ${busy || work.active.length ? 'working…' : 'saved'}` : '';

  return (
    <>
      <TopBar title={project?.name} back="ship">
        {id && <ModeSwitch id={id} mode="build" buildLabel={buildTabLabel(project)} />}
        {/* Shrinks rather than overflows (back arrow, work list and a long Build label share the bar):
            the status line and the version list give way first; the buttons never do. */}
        <div className="topbar-right" style={{ minWidth: 0 }}>
          <span title={status} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{status}</span>
          <DerivedFromLink project={project} />
          {project && project.versions.length > 0 && (
            <select className="field" aria-label="Version shown" style={{ maxWidth: 300, minWidth: 90, flex: '0 1 auto' }} value={shownVersion} onChange={(e) => showVersion(Number(e.target.value))}>
              {[...project.versions].reverse().map((v) => (
                <option key={v.n} value={v.n}>v{v.n}{v.n === current ? ' (current)' : ''}{v.ok === false ? ' · failed' : ''} · {plainSummary(v.summary)}</option>
              ))}
            </select>
          )}
          <button className="btn" style={{ flexShrink: 0 }} onClick={() => id && variant.show(id)} disabled={!current || !!project?.draft || waiting}
            title={waiting ? 'Approve its design plan first' : 'A new ship copied from this one, changed as you describe; this one stays as it is'}>Make a variant</button>
          <button className="btn" style={{ flexShrink: 0 }} onClick={() => void undo()} disabled={!project || project.can_undo === false || busy || !!viewing}
            title={undoHint(project)}>Undo last change</button>
        </div>
      </TopBar>
      <div className="workspace">
        <aside className="side left" style={{ width: 320 }}>
          {viewing && (
            <div className="viewing-old" role="status">
              <b>Viewing v{viewing}</b>
              <span className="muted">Read-only. Your camera stays where it is.</span>
              <span style={{ display: 'flex', gap: 6 }}>
                <button className="btn sm primary" onClick={() => showVersion(current)}>Back to current</button>
                <button className="btn sm" onClick={() => void restore(viewing)} disabled={busy || work.active.length > 0 || !viewedOk}
                  title="Add a new version that is a copy of this one. Nothing is removed.">Restore v{viewing}</button>
              </span>
              {actionErr && <span className="bad">{actionErr}</span>}
            </div>
          )}
          {draft ? (
            <DraftPanel draft={draft} parts={parts} text={draftText} error={draftErr} busy={commentBusy}
              setText={(t) => { setDraftText(t); setDraftErr(null); }}
              setChosen={(c) => { setDraft({ ...draft, chosen: c }); setSelPart(c); }}
              onZoom={(part) => viewer.current?.zoomTo(part)}
              onCancel={() => setDraft(null)} onSend={sendDraft} onRetry={() => { setDraft(null); setPinMode(true); }} />
          ) : pin && project ? (
            <Thread key={pin.id} project={project} pin={pin} n={pins.indexOf(pin) + 1} shown={shownVersion}
              busy={busy} blocked={commentBusy} error={actionErr} working={aiWorking(pin)} since={aiPins[pin.id]}
              onClose={closeThread}
              onZoom={() => viewer.current?.zoomTo(pin.part)}
              onKeep={() => void pinAction(() => api.setPinStatus(project.id, pin.id, 'resolved'))}
              onUndo={() => void pinAction(async () => { const r = await api.undo(project.id); setProject(r.project); await api.setPinStatus(project.id, pin.id, 'open'); })}
              onReopen={() => void pinAction(() => api.setPinStatus(project.id, pin.id, 'open'))}
              onReply={(text) => replyPin(pin.id, pin.part, text)}
              onInspect={() => { setSelPart(pin.part); setShownPart(pin.part); setInspect(true); }}
              onShowVersion={showVersion}
            />
          ) : <>
          <div className="tabs" role="tablist">
            <button role="tab" className={`tab ${tab === 'chat' ? 'on' : ''}`} onClick={() => setTab('chat')}>Chat</button>
            <button role="tab" className={`tab ${tab === 'comments' ? 'on' : ''}`} onClick={() => setTab('comments')}>Comments &amp; history</button>
          </div>
          {tab === 'chat' ? (
            <ChatPanel messages={project?.messages ?? []} carried={carried} onSend={chat} busy={busy} projectId={id} working={work.chatWorking}
              label="Ask about the whole ship" placeholder="What's still unverified?"
              empty="For a change to one part, pin a comment on it: the AI will know exactly which part you mean. Use this chat for the whole ship."
              footer={chatErr ? <div className="jobline error" role="alert" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                <span>{chatErr}</span>
                {waiting && id && <Link to={paths.shipResearch(id)}>Open the design plan</Link>}
              </div> : null} />
          ) : (
            <HistoryTab needs={history.needs} done={history.done} current={current} shown={shownVersion} parts={parts} working={aiWorking}
              onPick={openPin} onShowVersion={showVersion}
              onHidden={startHiddenDraft} busy={commentBusy || !!viewing} />
          )}
          </>}
        </aside>

        <section className="stage">
          <div className="toolbar">
            <button className={`btn ${pinMode ? 'primary' : 'selected'}`} style={{ padding: '0 14px' }} disabled={!url || waiting || commentBusy || !!viewing}
              title={viewing ? 'Go back to current to comment' : commentBusy ? 'One comment at a time: wait for the AI to finish this one' : undefined}
              onClick={() => { setPinMode(!pinMode); closeThread(); setDraft(null); }}>
              {pinMode ? 'Placing a comment…' : 'Comment on a part'}
            </button>
            {waiting && id ? (
              <span className="warn toolbar-hint" title={`${APPROVAL_NOTE} Open the design plan in Research.`}>
                {APPROVAL_NOTE} <Link to={paths.shipResearch(id)}>Open the design plan</Link>
              </span>
            ) : <span className="faint toolbar-hint" title={hint}>{hint}</span>}
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              <ViewButtons view={view} onView={(v) => { setView(v); setViewNonce((n) => n + 1); }} />
              <button className={`btn ${inspect ? 'selected' : 'muted'}`} onClick={() => setInspect(!inspect)}>Inspect</button>
            </span>
          </div>
          <ShipViewer
            handle={viewer}
            holdCamera={id}
            url={url}
            emptyText={waiting && building ? 'No model yet: this ship is built from its design plan when you approve it in Research.' : building ? 'Building the first version… the model appears here when the build finishes.' : error ? 'Could not load the project.' : 'Loading…'}
            view={view} viewNonce={viewNonce}
            partPaths={partPaths}
            pickMode={pinMode}
            onPick={onPick}
            onHover={setHover}
            selectedPart={draft?.chosen ?? shownPart}
            joints={joints}
            pins={pins}
            selectedPinId={selPin}
            onPinClick={openPin}
            overlay={<>
              {liveSection && (
                <BuildLive section={liveSection} kind={liveBuildKind({ kind: 'build', label: liveSection.label }) ?? 'plan'} since={Number.isNaN(liveSince) ? undefined : liveSince} shown={shownVersion}
                  onShow={showVersion}
                  onClose={() => setClosedLive((c) => [...c, liveSection.jobId])} />
              )}
            </>}
          />
          <div style={{ padding: jobs.length || otherWork.length || error ? '8px 16px 0' : 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <ErrorNote error={error} retry={reload} />
            <JobLines jobs={jobs} dismiss={dismiss} />
            <OtherWork jobs={otherWork} />
          </div>
          <div className="statusbar">
            {project && !project.model_url && <span className="faint">No build yet</span>}
            {report.ok === true && <span className="ok">✓ Build passed its checks</span>}
            {report.ok === false && <span className="bad">✗ Build failed</span>}
            {(report.errors ?? []).map((e, i) => <span key={`e${i}`} className="bad">✗ {e}</span>)}
            {(report.warnings ?? []).map((w, i) => <span key={`w${i}`} className="warn">! {w}</span>)}
            {report.triangles !== undefined && <span className="muted">{report.triangles.toLocaleString()} triangles</span>}
            <span style={{ marginLeft: 'auto' }} className="muted">{openCount} open comments</span>
          </div>
        </section>

        {inspect && project && (
          <Inspect project={project} parts={parts} part={selPart} joints={joints} setJoints={setJoints} busy={busy || waiting}
            onClose={() => setInspect(false)}
            onPatch={(label, patch) => void run(label, () => api.patchSpec(project.id, patch), afterJob, afterJob)} />
        )}
      </div>
      {variant.dialog}
    </>
  );
}

const NUMBER: React.CSSProperties = { flexShrink: 0, width: 24, height: 24, borderRadius: 12, color: 'var(--on-accent)', fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' };
const CLAMP: React.CSSProperties = { overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' };

const dots = (...bits: (string | false | null | undefined)[]) => bits.filter(Boolean).join(' · ');

/** Comments and history as one list: what needs the user, then everything done, newest first. */
function HistoryTab({ needs, done, current, shown, parts, onPick, onShowVersion, onHidden, working, busy }: {
  needs: { pin: Pin; n: number }[]; done: DoneRow[]; current: number; shown: number; parts: Part[]; working: (p: Pin) => boolean;
  onPick: (p: Pin) => void; onShowVersion: (n: number) => void; onHidden: (p: Part) => void; busy: boolean;
}) {
  const hidden = hiddenParts(parts);
  const all = parts.filter((p) => !isStationName(p.path));
  const comment = (key: string, p: Pin, n: number, tag: string, meta: React.ReactNode) => (
    <button key={key} className="row-btn" onClick={() => onPick(p)}>
      <span style={{ ...NUMBER, background: PIN_COLORS[p.status] }}>{n}</span>
      <span className="history-body">
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, ...CLAMP }}>{pinSummary(p).first}</span>
          {tag && <span className="faint" style={{ fontSize: 11, flexShrink: 0 }}>{tag}</span>}
        </span>
        {meta}
      </span>
    </button>
  );
  const change = (key: string, title: string, tag: string, meta: string, v: number | null) => (
    <button key={key} className={`row-btn ${v === shown && v !== current ? 'on' : ''}`} disabled={v === null} onClick={() => v !== null && onShowVersion(v)}>
      <span className="history-body">
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, ...CLAMP }}>{title}</span>
          <span className="faint" style={{ fontSize: 11, flexShrink: 0 }}>{tag}</span>
        </span>
        <span className="muted" style={{ fontSize: 11 }}>{meta}</span>
      </span>
    </button>
  );
  const tagFor = (v: number) => (v === current ? `v${v} · current` : `v${v}`);
  return (
    <div className="scroll" style={{ flex: 1, minHeight: 0, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span className="faint" style={{ fontSize: 12 }}>Needs you{needs.length ? ` (${needs.length})` : ''}</span>
      {needs.map(({ pin: p, n }) => {
        const status = working(p) ? 'working' : p.status;
        return comment(p.id, p, n, '', (
          <span style={{ fontSize: 11, color: STATUS_COLOR[status], display: 'flex', alignItems: 'center', gap: 6 }}>
            {status === 'working' && <span className="spinner" aria-hidden="true" />}{STATUS_TEXT[status]} · {partLabel(p.part)}
          </span>
        ));
      })}
      {!needs.length && <span className="faint" style={{ fontSize: 12 }}>Nothing. Click a part of the ship to comment on it.</span>}
      <span className="faint" style={{ fontSize: 12, marginTop: 8 }}>Done</span>
      {done.map((row) => {
        if (row.kind === 'pin') {
          const p = row.pin;
          const state = row.undone ? 'Undone' : p.status === 'open' ? 'Open' : !row.latest && 'Resolved';
          return comment(row.key, p, row.n, row.latest ? tagFor(row.latest.n) : '', (
            <span className="muted" style={{ fontSize: 11 }}>
              {state && <span style={{ color: STATUS_COLOR[p.status] }}>{state} · </span>}
              {dots(partLabel(p.part), row.latest && plainSummary(row.latest.summary), shortTime(row.at), row.changes.length > 1 && `${row.changes.length} changes`)}
            </span>
          ));
        }
        if (row.kind === 'undo') {
          const e = row.event;
          return change(row.key, `Undid v${e.from}`, `back to v${e.to}`, dots('Undo', shortTime(e.at)), e.to);
        }
        const v: VersionInfo = row.v;
        return change(row.key, plainSummary(v.summary), v.ok === false ? `v${v.n} · failed` : tagFor(v.n),
          dots(v.part ? partLabel(v.part) : 'Whole ship', v.source && SOURCE_TEXT[v.source], shortTime(v.at)), v.ok === false ? null : v.n);
      })}
      <div style={{ marginTop: 8, borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="faint" style={{ fontSize: 12 }}>Can't click it? Comment on a hidden part</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {hidden.map((p) => <button key={p.path} disabled={busy} className="btn pill dashed" style={{ fontSize: 12 }} onClick={() => onHidden(p)}>{partLabel(p.path)}, underwater</button>)}
        </div>
        <select className="field" aria-label="Comment on any part" disabled={busy} value="" onChange={(e) => { const p = all.find((x) => x.path === e.target.value); if (p) onHidden(p); }}>
          <option value="">Any part, from the list…</option>
          {all.map((p) => <option key={p.path} value={p.path}>{partLabel(p.path)}</option>)}
        </select>
      </div>
    </div>
  );
}

/** The side panel while a comment is open or being written: nothing floats over the ship. */
function CommentPanel({ label, onBack, children }: { label: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} className="scroll comment-panel">
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={onBack}>← Back to list</button>
      {children}
    </div>
  );
}

function Thread({ project, pin, n, shown, busy, blocked, error, working, since, onClose, onZoom, onKeep, onUndo, onReopen, onReply, onInspect, onShowVersion }: {
  project: Project; pin: Pin; n: number; busy: boolean; blocked: boolean; error: string | null;
  working: boolean; since?: number;
  onClose: () => void; onZoom: () => void; onKeep: () => void; onUndo: () => void; onReopen: () => void; onReply: (t: string) => void; onInspect: () => void; onShowVersion: (n: number) => void;
  shown: number;
}) {
  const [reply, setReply] = useState('');
  const old = shown !== project.version;
  const changes = changesOf(pin, project.versions);
  const undoable = pin.after_version === project.version && project.can_undo !== false;
  const send = () => { if (reply.trim() && !blocked) { onReply(reply.trim()); setReply(''); } };
  return (
    <CommentPanel label="Comment thread" onBack={onClose}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span className="tag">{partLabel(pin.part)}</span>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: STATUS_COLOR[pin.status] }}>{STATUS_TEXT[pin.status] ?? pin.status}</span>
          <button className="btn sm" onClick={onZoom}>Zoom to part</button>
        </span>
      </div>
      <span className="faint" style={{ fontSize: 11 }}>Pin {n} · {pin.author} · attached to the part, follows it through rebuilds</span>
      {pin.messages.map((m, i) => (
        <div key={i} className={`msg ${m.who === 'AI' ? 'ai' : m.who === 'Customer' ? 'customer' : 'me'}`}>
          <span className="faint" style={{ fontSize: 11 }}>{m.who}{m.at ? ` · ${shortTime(m.at)}` : ''}</span><span>{m.text}</span>
          <AttachmentList items={m.attachments ?? []} />
        </div>
      ))}
      {working && <AiWorking text="The AI is making this change…" since={since} />}
      {!old && pin.before_version != null && pin.after_version != null && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6, fontSize: 11 }}>
          {[['Before', pin.before_version!], ['After', pin.after_version!]].map(([label, v]) => (
            <button key={label} aria-pressed={shown === v} onClick={() => onShowVersion(v as number)}
              style={{ height: 54, borderRadius: 6, border: shown === v ? '1px solid var(--accent)' : '1px solid transparent', background: shown === v ? 'var(--accent-bg)' : 'var(--bubble)', color: shown === v ? 'var(--accent-text)' : 'var(--text-3)' }}>
              {label} · v{v}<br />{shown === v ? 'showing' : 'show'}
            </button>
          ))}
        </div>
      )}
      {changes.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="faint" style={{ fontSize: 12 }}>Changes from this comment</span>
          {changes.map((v) => (
            <div key={v.n} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="muted" style={{ fontSize: 12 }}>{dots(plainSummary(v.summary), shortTime(v.at), v.n === project.version && 'current')}</span>
              <button className="btn sm" style={{ flexShrink: 0 }} aria-pressed={shown === v.n} onClick={() => onShowVersion(v.n)}>See v{v.n}</button>
            </div>
          ))}
        </div>
      )}
      {!old && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {pin.status === 'waiting' && <>
          <button className="btn sm primary" onClick={onKeep} disabled={busy}>Keep it</button>
          <button className="btn sm" onClick={onUndo} disabled={busy || !undoable}
            title={undoable ? 'Go back to the version before this change' : 'A later change was made on top of this one, so undo would remove the wrong change. Reply to ask for a fix instead.'}>Undo</button>
        </>}
        {pin.status === 'open' && <button className="btn sm primary" disabled={busy || blocked} onClick={() => onReply('Please make this change.')}>Ask AI to fix</button>}
        {pin.status === 'resolved' && <button className="btn sm" onClick={onReopen}>Reopen</button>}
        <button className="btn sm" onClick={onInspect}>Inspect</button>
      </div>}
      {error && <span className="bad" style={{ fontSize: 12 }}>{error}</span>}
      {!old && <>
        <label htmlFor="reply" className="sr-only">Reply</label>
        <input id="reply" className="field dark" style={{ height: 34, fontSize: 12 }} placeholder="Reply or ask for another change" value={reply}
          onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} disabled={working || blocked} />
      </>}
    </CommentPanel>
  );
}

function DraftPanel({ draft, parts, text, error, busy, setText, setChosen, onZoom, onCancel, onSend, onRetry }: {
  draft: Draft; parts: Part[]; text: string; error: string | null; busy: boolean; onZoom: (part: string) => void;
  setText: (t: string) => void; setChosen: (c: string) => void; onCancel: () => void; onSend: () => void; onRetry: () => void;
}) {
  if (!draft.part) {
    return (
      <CommentPanel label="New comment" onBack={onCancel}>
        <span>That spot isn't a named part, so a comment there would not follow anything.</span>
        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
          <button className="btn sm" onClick={onCancel}>Cancel</button>
          <button className="btn sm primary" onClick={onRetry}>Try again</button>
        </div>
      </CommentPanel>
    );
  }
  const levels = levelsFor(draft.part, parts);
  return (
    <CommentPanel label="New comment" onBack={onCancel}>
      <span className="faint" style={{ fontSize: 12 }}>You're pointing at</span>
      <span className="tag" style={{ fontSize: 13, padding: '4px 10px', alignSelf: 'flex-start' }}>{partLabel(draft.chosen ?? draft.part)}</span>
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => onZoom(draft.chosen ?? draft.part!)}>Zoom to part</button>
      {levels.length > 1 && <>
        <span className="faint" style={{ fontSize: 11 }}>Not quite? Pick the right level:</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {levels.map((l) => <button key={l.path} className={`level ${l.path === draft.chosen ? 'on' : ''}`} onClick={() => setChosen(l.path)}>{l.label}</button>)}
        </div>
      </>}
      <label htmlFor="draftText" className="sr-only">Comment</label>
      <textarea id="draftText" rows={4} className="field dark" autoFocus value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Too far forward compared with the photos" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onSend(); }} />
      {error && <span className="bad" style={{ fontSize: 12 }}>{error}</span>}
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button className="btn sm" onClick={onCancel}>Cancel</button>
        <button className="btn sm primary" onClick={onSend} disabled={busy}>Send to AI</button>
      </div>
      <span className="faint" style={{ fontSize: 11 }}>A picture of your view goes with the comment.</span>
    </CommentPanel>
  );
}

const fmt = (v: number) => (Math.round(v * 100) / 100).toString();

function Inspect({ project, parts, part, joints, setJoints, busy, onClose, onPatch }: {
  project: Project; parts: Part[]; part: string | null; joints: JointPreview; setJoints: (j: JointPreview) => void; busy: boolean;
  onClose: () => void; onPatch: (label: string, patch: Record<string, unknown>) => void;
}) {
  const p = parts.find((x) => x.path === part) ?? null;
  const allJoints = jointsOf(parts, project.spec.joint_limits);
  const mine = allJoints.find((j) => j.part.path === part) ?? null;
  const others = allJoints.filter((j) => j.part.path !== part);
  const art = (project.research?.articulation ?? []).find((a) => a.part === part);
  const ov = (part && project.spec.overrides?.[part]) || {};
  const [offset, setOffset] = useState<Vec3>(ov.offset_m ?? [0, 0, 0]);
  const [rotate, setRotate] = useState<Vec3>(ov.rotate_deg ?? [0, 0, 0]);
  const [scale, setScale] = useState<Vec3>(ov.scale ?? [1, 1, 1]);
  const [hiddenFlag, setHidden] = useState<boolean>(!!ov.hidden);
  const [params, setParams] = useState<Record<string, string>>({});
  useEffect(() => {
    const o = (part && project.spec.overrides?.[part]) || {};
    setOffset(o.offset_m ?? [0, 0, 0]); setRotate(o.rotate_deg ?? [0, 0, 0]); setScale(o.scale ?? [1, 1, 1]); setHidden(!!o.hidden);
  }, [part, project.spec.overrides]);

  const slider = (path: string, j: { axis: string; min_deg: number; max_deg: number }, label: string) => {
    const v = joints[path]?.deg ?? 0;
    return (
      <div key={path} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor={`j-${path}`} style={{ display: 'flex', justifyContent: 'space-between' }} className="muted">
          <span>{label}</span><span style={{ color: 'var(--text)' }}>{Math.round(v)}°</span>
        </label>
        <input id={`j-${path}`} type="range" min={j.min_deg} max={j.max_deg} step={1} value={v}
          onChange={(e) => setJoints({ ...joints, [path]: { axis: j.axis, deg: Number(e.target.value) } })} />
        <span className="faint" style={{ fontSize: 11 }}>{j.min_deg}° to {j.max_deg}° about {j.axis.toUpperCase()} · preview only, not saved</span>
      </div>
    );
  };
  const vec = (label: string, v: Vec3, set: (v: Vec3) => void, step: number) => (
    <>
      <span>{label}</span>
      <span style={{ display: 'flex', gap: 4 }}>
        {v.map((x, i) => (
          <input key={i} aria-label={`${label} ${'xyz'[i]}`} className="field dark" type="number" step={step} value={x} style={{ height: 28, width: '100%', padding: '0 6px', fontSize: 12 }}
            onChange={(e) => { const n = [...v] as Vec3; n[i] = Number(e.target.value); set(n); }} />
        ))}
      </span>
    </>
  );
  const numericParams = Object.entries(project.spec.params ?? {}).filter(([, v]) => typeof v === 'number') as [string, number][];

  return (
    <aside className="side right scroll" style={{ width: 320, padding: 16, gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="faint" style={{ fontSize: 12 }}>Inspect</span>
        <button className="btn sm" aria-label="Close inspect" onClick={onClose} style={{ width: 30, justifyContent: 'center', padding: 0 }}>×</button>
      </div>
      {p ? <>
        <span style={{ fontSize: 16, fontWeight: 500 }}>{partLabel(p.path)}</span>
        <span style={{ display: 'flex', gap: 8 }}>
          {mine ? <span className={`chip ${PRIORITY[mine.joint.priority] ?? 'grey'}`}>{mine.joint.priority} · moves</span> : <span className="chip green">Fixed</span>}
          {art && <span className="chip blue">In research: {art.motion}</span>}
        </span>
        {mine && slider(p.path, mine.joint, `${mine.joint.kind === 'revolute' ? 'Rotation' : mine.joint.kind}`)}
        <div className="kv">
          <span>Path</span><span className="mono" style={{ fontSize: 12 }}>{p.path}</span>
          <span>Inside</span><span>{p.parent ? partLabel(p.parent) : 'Top level'}</span>
          <span>Size</span><span>{[0, 1, 2].map((i) => fmt(p.bounds_max[i] - p.bounds_min[i])).join(' × ')} m</span>
          {p.origin_m && <><span>Pivot</span><span>{p.origin_m.map(fmt).join(', ')} m</span></>}
          <span>Triangles</span><span>{p.triangles.toLocaleString()}</span>
        </div>
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="faint" style={{ fontSize: 12 }}>Exact values (Blender frame: +X bow, +Y port, +Z up)</span>
          <div className="kv" style={{ alignItems: 'center' }}>
            {vec('Move, m', offset, setOffset, 0.05)}
            {vec('Rotate, °', rotate, setRotate, 1)}
            {vec('Scale', scale, setScale, 0.05)}
            <span>Hidden</span><span><input type="checkbox" checked={hiddenFlag} onChange={(e) => setHidden(e.target.checked)} /></span>
          </div>
          <button className="btn" disabled={busy} onClick={() => onPatch(`Rebuilding with ${partLabel(p.path)} changed`, { overrides: { [p.path]: { ...ov, offset_m: offset, rotate_deg: rotate, scale, hidden: hiddenFlag } } })}>Apply and rebuild</button>
        </div>
        <Link to={paths.shipResearch(project.id)} className="btn" style={{ justifyContent: 'center', height: 34, borderRadius: 8, fontSize: 12 }}>Open in Research</Link>
      </> : <span className="muted">Click a pin or a part (in comment mode) to inspect it.</span>}

      {others.length > 0 && (
        <details style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <summary className="muted" style={{ cursor: 'pointer' }}>Other moving parts ({others.length})</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
            {others.map((j) => slider(j.part.path, j.joint, partLabel(j.part.path)))}
            <button className="btn sm" onClick={() => setJoints({})}>Reset all to rest</button>
          </div>
        </details>
      )}

      {numericParams.length > 0 && (
        <details style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <summary className="muted" style={{ cursor: 'pointer' }}>Ship parameters</summary>
          <div className="kv" style={{ marginTop: 10, alignItems: 'center', gridTemplateColumns: '120px minmax(0, 1fr)' }}>
            {numericParams.map(([k, v]) => (
              <span key={k} style={{ display: 'contents' }}>
                <label htmlFor={`param-${k}`}>{k.replace(/_/g, ' ')}</label>
                <input id={`param-${k}`} className="field dark" type="number" style={{ height: 28, fontSize: 12 }} value={params[k] ?? String(v)} onChange={(e) => setParams({ ...params, [k]: e.target.value })} />
              </span>
            ))}
          </div>
          <button className="btn" style={{ marginTop: 10 }} disabled={busy || !Object.keys(params).length}
            onClick={() => { const patch = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Number(v)])); onPatch('Rebuilding with new parameters', { params: patch }); setParams({}); }}>Apply and rebuild</button>
        </details>
      )}
    </aside>
  );
}
