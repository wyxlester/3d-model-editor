import { describe, expect, it } from 'vitest';
import type { ProjectSummary } from '../types';
import { libraryList, pageSize, paginate, suggestName } from './library';
import { DEFAULT_FILTER } from './projectFilter';

const ship = (id: string, more: Partial<ProjectSummary> = {}): ProjectSummary =>
  ({ id, kind: 'ship', name: id, base: 'sampan', version: 1, category: 'Small craft', updated: id, ...more });
const list = [ship('tug', { pinned: true }), ship('ferry', { category: 'Passenger' }), ship('yacht', { base: 'custom', plan_built: false })];
const ctx = { working: new Set<string>(), baseLabel: (b: string) => b };
const ids = (l: ProjectSummary[]) => l.map((p) => p.id).sort();

describe('libraryList', () => {
  it('narrows to a section', () => {
    expect(ids(libraryList(list, DEFAULT_FILTER, 'pinned', ctx))).toEqual(['tug']);
    expect(ids(libraryList(list, DEFAULT_FILTER, 'needs', ctx))).toEqual(['yacht']);
    expect(ids(libraryList(list, { ...DEFAULT_FILTER, category: 'Passenger' }, 'all', ctx))).toEqual(['ferry']);
  });
  it('searches the whole library whatever is open', () => {
    expect(ids(libraryList(list, { ...DEFAULT_FILTER, q: 'ferry' }, 'pinned', ctx))).toEqual(['ferry']);
    expect(ids(libraryList(list, { ...DEFAULT_FILTER, q: 'ferry', category: 'Small craft' }, 'all', ctx))).toEqual(['ferry']);
  });
  it('keeps the other filters in a section and in a search', () => {
    expect(libraryList(list, { ...DEFAULT_FILTER, status: 'draft' }, 'pinned', ctx)).toEqual([]);
    expect(libraryList(list, { ...DEFAULT_FILTER, q: 'tug', status: 'draft' }, 'all', ctx)).toEqual([]);
  });
});

describe('paging', () => {
  it('fits whole cards and rows only, at least one', () => {
    expect(pageSize(210 * 3 + 24, 178 * 2 + 12, false)).toBe(6);
    expect(pageSize(210 * 3 + 23, 178 * 2 + 11, false)).toBe(2);
    expect(pageSize(500, 46 * 5 + 24, true)).toBe(5);
    expect(pageSize(0, 0, false)).toBe(1);
  });
  it('slices a page and comes back into range', () => {
    const l = Array.from({ length: 20 }, (_, i) => i);
    expect(paginate(l, 1, 8)).toMatchObject({ from: 9, to: 16, pages: 3, page: 1 });
    expect(paginate(l, 9, 8)).toMatchObject({ page: 2, from: 17, to: 20 });
    expect(paginate(l, NaN, 8).page).toBe(0);
    expect(paginate([], 3, 8)).toMatchObject({ page: 0, pages: 1, from: 0, to: 0 });
  });
});

describe('suggestName', () => {
  it('skips names in use', () => {
    expect(suggestName('Sampan', [])).toBe('Sampan 1');
    expect(suggestName('Sampan', ['Sampan', 'Sampan 3'])).toBe('Sampan 4');
    expect(suggestName('Sampan', ['sampan 2'])).toBe('Sampan 3');
  });
});
