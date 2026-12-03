// The ship screen's one list: comments and history together. Pure, unit tested.
import type { HistoryEvent, Pin, VersionInfo } from '../types';

interface Input { version: number; versions: VersionInfo[]; pins: Pin[]; events?: HistoryEvent[] }

export type DoneRow =
  | { kind: 'pin'; key: string; at: string; pin: Pin; n: number; changes: VersionInfo[]; latest: VersionInfo | null; undone: boolean }
  | { kind: 'version'; key: string; at: string; v: VersionInfo }
  | { kind: 'undo'; key: string; at: string; event: HistoryEvent };

export const SOURCE_TEXT: Record<string, string> = {
  first: 'First build', comment: 'Comment', chat: 'Chat', edit: 'Direct edit', plan: 'Design plan', research: 'From research', copy: 'Copy', restore: 'Restore',
};

/** The versions a comment led to, oldest first. Older versions carry no source, so the pin's own record is used. */
export function changesOf(pin: Pin, versions: VersionInfo[]): VersionInfo[] {
  return versions.filter((v) => v.ok !== false && (v.source ? v.pin_id === pin.id : v.n === pin.after_version));
}

/**
 * "Needs you": comments the AI is working on or waiting for keep/undo. "Done": everything else,
 * newest first, a comment and its changes as one row. Nothing is left out.
 */
export function historyList(p: Input, working: (pin: Pin) => boolean = (x) => x.status === 'working') {
  const needs: { pin: Pin; n: number }[] = [];
  const done: DoneRow[] = [];
  const claimed = new Set<number>(); // versions shown inside a comment
  const events = p.events ?? [];
  p.pins.forEach((pin, i) => {
    const n = i + 1;
    const changes = changesOf(pin, p.versions);
    changes.forEach((v) => claimed.add(v.n));
    if (pin.status === 'waiting' || working(pin)) { needs.push({ pin, n }); return; }
    const latest = changes[changes.length - 1] ?? null;
    const undo = latest ? events.find((e) => e.kind === 'undo' && e.from === latest.n && e.at >= latest.at) : undefined;
    const at = undo?.at ?? latest?.at ?? pin.messages[pin.messages.length - 1]?.at ?? '';
    done.push({ kind: 'pin', key: `pin:${pin.id}`, at, pin, n, changes, latest, undone: !!undo });
  });
  for (const v of p.versions) if (!claimed.has(v.n)) done.push({ kind: 'version', key: `v:${v.n}`, at: v.at, v });
  events.forEach((event, i) => {
    if (!claimed.has(event.from)) done.push({ kind: 'undo', key: `undo:${i}`, at: event.at, event });
  });
  done.sort((a, b) => b.at.localeCompare(a.at));
  return { needs, done };
}
