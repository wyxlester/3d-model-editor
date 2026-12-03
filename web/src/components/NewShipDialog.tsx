// "+ New ship": describe one (researched first, built once its plan is approved) or start from a
// base. Nothing is built until a button that says so is pressed.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorText } from '../api';
import { briefFromCarried } from '../lib/designPlan';
import { suggestName } from '../lib/library';
import { paths } from '../lib/routing';
import { startDescribedShip } from '../screens/ProjectPicker';
import type { Message, ProjectBase } from '../types';
import { ErrorNote, JobLines, useAttachPicker } from './common';
import type { RunningJob } from '../hooks';
import { useThumbnail } from '../viewer/thumbnail';

/** `pictureOf`: the model of a ship already built from this base, the only picture a base has. */
export interface Base { base: ProjectBase; name: string; description?: string; pictureOf: string | null }

export function NewShipDialog({ bases, names, carried, busy, jobs, dismiss, onCreate, onClose }: {
  bases: Base[];
  /** Every ship's name, so the suggested one is free. */
  names: string[];
  carried: Message[] | null;
  busy: boolean;
  jobs: RunningJob[];
  dismiss: (key: number) => void;
  onCreate: (base: Base, name: string) => void;
  onClose: () => void;
}) {
  const nav = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const [start] = useState(() => briefFromCarried(carried));
  const [text, setText] = useState(start.text);
  const [empty, setEmpty] = useState(false);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<Base | null>(null);
  const [name, setName] = useState('');
  // No project exists yet, so files are held on the server like Home's and named by the Research chat.
  const files = useAttachPicker((f) => api.uploadHome(f), start.attachments);
  const fromHome = start.attachments.length > 0 && files.ready.some((a) => start.attachments.some((s) => s.id === a.id));

  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);

  const research = async () => {
    if (files.uploading || creating) return;
    const brief = text.trim() || (files.ready.length ? 'Create a ship model to look like the attached pictures.' : '');
    if (!brief) { setEmpty(true); return; }
    setCreating(true); setErr(null);
    try {
      const { id, state } = await startDescribedShip(brief, files.ready);
      nav(paths.shipResearch(id), { state });
    } catch (e) {
      setErr(errorText(e));
      setCreating(false);
    }
  };
  // A base build carries on if the dialog is closed (the page shows it); only a starting research holds it open.
  const locked = busy || creating;

  return (
    <dialog ref={ref} className="new-ship" aria-labelledby="new-ship-title"
      onCancel={(e) => { e.preventDefault(); if (!creating) onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !creating) onClose(); }}>
      <div className="new-ship-body">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span id="new-ship-title" style={{ fontSize: 18, fontWeight: 500 }}>New ship</span>
          <button className="btn sm" onClick={onClose} disabled={creating}>Close</button>
        </div>
        <div className="new-ship-cols">
          <section {...files.dropProps} className={files.dragging ? 'dropping' : ''}>
            <span style={{ fontWeight: 500 }}>Describe it</span>
            <span className="muted">Any type. The AI researches it first, then builds it.</span>
            {files.chips}
            {fromHome && <span className="faint" style={{ fontSize: 12 }}>Carried from Home</span>}
            <label htmlFor="describe-ship" className="sr-only">Describe the ship</label>
            <textarea id="describe-ship" autoFocus rows={5} className="field dark" value={text} placeholder="A 38 m motor yacht like the one in the photo"
              onChange={(e) => { setText(e.target.value); setEmpty(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void research(); } }}
              onPaste={files.onPaste} style={{ padding: '10px 12px', fontSize: 14 }} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {files.button}
              <button className="btn primary" style={{ marginLeft: 'auto' }} disabled={locked || files.uploading} onClick={() => void research()}>
                {creating && <span className="spinner" aria-hidden="true" />}{creating ? 'Starting…' : 'Research and build'}
              </button>
            </div>
            {empty && <span className="bad" style={{ fontSize: 12 }}>Describe the ship, or attach a photo, first.</span>}
            {files.note}
            <ErrorNote error={err} />
          </section>
          <section>
            <span style={{ fontWeight: 500 }}>Or start from a base</span>
            {bases.map((b) => (
              <BaseRow key={b.base} base={b} on={picked?.base === b.base} disabled={locked}
                onClick={() => { setPicked(b); setName(suggestName(b.name, names)); }} />
            ))}
            {picked && (
              <form style={{ display: 'flex', gap: 8, alignItems: 'center' }}
                onSubmit={(e) => { e.preventDefault(); if (name.trim() && !locked) onCreate(picked, name.trim()); }}>
                <label htmlFor="base-name" className="faint">Name</label>
                <input id="base-name" className="field dark" value={name} maxLength={60} style={{ flex: 1, minWidth: 0 }} onChange={(e) => setName(e.target.value)} />
                <button className="btn primary" disabled={locked || !name.trim()}>Create</button>
              </form>
            )}
            <JobLines jobs={jobs} dismiss={dismiss} />
          </section>
        </div>
      </div>
    </dialog>
  );
}

function BaseRow({ base, on, disabled, onClick }: { base: Base; on: boolean; disabled: boolean; onClick: () => void }) {
  const { src } = useThumbnail(base.pictureOf, 'orbit');
  return (
    <button type="button" className={`row-btn ${on ? 'on' : ''}`} aria-pressed={on} disabled={disabled} onClick={onClick}
      style={{ alignItems: 'center', gap: 10, textAlign: 'left' }}>
      <span className="base-pic">{src && <img src={src} alt="" />}</span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 500 }}>{base.name}</span>
        {base.description && <span className="faint" style={{ display: 'block', fontSize: 12 }}>{base.description}</span>}
      </span>
    </button>
  );
}
