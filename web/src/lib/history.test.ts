import { describe, expect, it } from 'vitest';
import type { Pin, VersionInfo } from '../types';
import { changesOf, historyList } from './history';

const v = (n: number, extra: Partial<VersionInfo> = {}): VersionInfo => ({ n, at: `2026-12-0${n}T10:00:00Z`, summary: `s${n}`, ok: true, ...extra });
const pin = (id: string, status: Pin['status'], extra: Partial<Pin> = {}): Pin => ({
  id, part: 'Roof__Light', point: [0, 0, 0], status, author: 'You', messages: [{ who: 'You', text: id, at: '2026-12-01T09:00:00Z' }], ...extra,
});
const keys = (rows: ReturnType<typeof historyList>['done']) => rows.map((r) => r.key);

describe('history list', () => {
  it('puts a comment and its changes in one row, newest first', () => {
    const l = historyList({ version: 4, pins: [pin('a', 'resolved')], events: [], versions: [
      v(1, { source: 'first' }), v(2, { source: 'comment', pin_id: 'a' }), v(3, { source: 'edit' }), v(4, { source: 'comment', pin_id: 'a' }),
    ] });
    expect(keys(l.done)).toEqual(['pin:a', 'v:3', 'v:1']);
    const row = l.done[0];
    expect(row.kind === 'pin' && [row.n, row.latest?.n, row.changes.length]).toEqual([1, 4, 2]);
  });

  it('keeps waiting and working comments under Needs you, out of Done', () => {
    const l = historyList({ version: 2, pins: [pin('a', 'waiting'), pin('b', 'open')], events: [], versions: [v(1), v(2, { source: 'comment', pin_id: 'a' })] }, (p) => p.id === 'b');
    expect(l.needs.map((x) => [x.pin.id, x.n])).toEqual([['a', 1], ['b', 2]]);
    expect(keys(l.done)).toEqual(['v:1']);
  });

  it('keeps a comment that changed nothing', () => {
    const l = historyList({ version: 1, pins: [pin('a', 'open')], events: [], versions: [v(1)] });
    expect(keys(l.done)).toEqual(['v:1', 'pin:a']); // by time: v1 is 10:00, the comment 09:00
  });

  it('gives an undo its own row, unless it undid a comment change', () => {
    const events = [{ kind: 'undo' as const, at: '2026-12-05T10:00:00Z', from: 2, to: 1 }, { kind: 'undo' as const, at: '2026-12-06T10:00:00Z', from: 3, to: 1 }];
    const l = historyList({ version: 1, pins: [pin('a', 'open')], events, versions: [v(1), v(2, { source: 'edit' }), v(3, { source: 'comment', pin_id: 'a' })] });
    expect(keys(l.done)).toEqual(['pin:a', 'undo:0', 'v:2', 'v:1']);
    const row = l.done[0];
    expect(row.kind === 'pin' && row.undone).toBe(true);
  });

  it('finds the change of a comment made before changes were recorded', () => {
    const p = pin('a', 'resolved', { before_version: 1, after_version: 2 });
    expect(changesOf(p, [v(1), v(2)]).map((x) => x.n)).toEqual([2]);
    expect(keys(historyList({ version: 2, pins: [p], versions: [v(1), v(2)] }).done)).toEqual(['pin:a', 'v:1']);
  });

  it('does not count a failed build as a comment change', () => {
    expect(changesOf(pin('a', 'open'), [v(1), v(2, { source: 'comment', pin_id: 'a', ok: false })])).toEqual([]);
  });
});
