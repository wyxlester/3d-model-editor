// The ship library: which section is shown, how many fit on a page, and which page. Pure, unit tested.
import type { ProjectSummary } from '../types';
import { isDraft } from './draft';
import { applyFilter, type FilterContext, type ProjectFilter } from './projectFilter';

/** The rail's entries that are not categories. A category section is `filter.category`. */
export type Section = 'all' | 'pinned' | 'needs';

export const sectionFrom = (v: string | null): Section => (v === 'pinned' || v === 'needs' ? v : 'all');

/** Waiting on the user: a plan to approve or a variant to review. */
export const needsYou = (p: ProjectSummary) => isDraft(p);

/** The ships on the library page. A search looks across the whole library, whatever section is open. */
export function libraryList(list: readonly ProjectSummary[], f: ProjectFilter, section: Section, ctx: FilterContext): ProjectSummary[] {
  if (f.q.trim()) return applyFilter(list, { ...f, category: null }, ctx);
  const within = section === 'pinned' ? list.filter((p) => p.pinned) : section === 'needs' ? list.filter(needsYou) : list;
  return applyFilter(within, section === 'all' ? f : { ...f, category: null }, ctx);
}

export const CARD = { minWidth: 210, height: 178, gap: 12 };
export const ROW = { height: 46, gap: 6 };

/** How many fit in a box of this size without scrolling; never less than one. */
export function pageSize(width: number, height: number, rows: boolean): number {
  const fit = (room: number, size: number, gap: number) => Math.max(1, Math.floor((room + gap) / (size + gap)));
  return rows ? fit(height, ROW.height, ROW.gap) : fit(width, CARD.minWidth, CARD.gap) * fit(height, CARD.height, CARD.gap);
}

export interface Page<T> { items: T[]; page: number; pages: number; from: number; to: number; total: number }

/** Page `page` (from 0), brought back into range when the list has shrunk or the window grown. */
export function paginate<T>(list: readonly T[], page: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const at = Math.min(Math.max(0, Math.floor(page) || 0), pages - 1);
  const items = list.slice(at * size, (at + 1) * size);
  return { items, page: at, pages, from: items.length ? at * size + 1 : 0, to: at * size + items.length, total: list.length };
}

/** "Sampan 4": the base's name with the first number no ship already has, counting from how many there are. */
export function suggestName(base: string, names: readonly string[]): string {
  const taken = new Set(names.map((n) => n.trim().toLowerCase()));
  let n = names.filter((x) => x.toLowerCase().startsWith(base.toLowerCase())).length + 1;
  while (taken.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}
