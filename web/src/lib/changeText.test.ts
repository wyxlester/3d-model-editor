import { describe, expect, it } from 'vitest';
import { plainSummary } from './changeText';

describe('plainSummary', () => {
  it('names the part or setting that changed', () => {
    expect(plainSummary('AI edit: overrides.Funnel__Port')).toBe('AI changed Funnel › Port');
    expect(plainSummary('AI edit: params.hull_color')).toBe('AI changed hull colour');
    expect(plainSummary('AI edit: custom_ops')).toBe('AI changed extra details');
    expect(plainSummary('Edited in Inspect: params.tiers')).toBe('You changed tiers');
  });
  it('lists several once each and keeps the count of the rest', () => {
    expect(plainSummary('AI edit: params.hull_color, custom_ops')).toBe('AI changed hull colour and extra details');
    expect(plainSummary('Edited in Inspect: joint_limits.Crane__Boom.max_deg, joint_limits.Crane__Boom.min_deg'))
      .toBe('You changed Crane › Boom movement limits');
    expect(plainSummary('AI edit: custom_ops, name, params.a, params.b and 3 more'))
      .toBe('AI changed extra details, name, a, b and 3 more');
    expect(plainSummary('AI edit: overrides.Roof__Light.color')).toBe('AI changed Roof › Light colour');
  });
  it('leaves other summaries alone', () => {
    for (const s of ['AI edit', 'Restored v3', 'Built from the approved design plan', 'Added: port rail', '']) {
      expect(plainSummary(s)).toBe(s);
    }
  });
});
