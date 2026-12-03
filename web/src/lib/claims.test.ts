import { describe, expect, it } from 'vitest';
import { isWeak, needsConfirming, toConfirmCount } from './claims';

const c = (status: string, value: number | null = 20) => ({ claim: 'Beam', value, unit: 'm', status });

describe('claims to confirm', () => {
  it('flags weak evidence only', () => {
    for (const s of ['Unverified', 'Secondary lead', 'Inference']) expect(isWeak(s)).toBe(true);
    for (const s of ['Official', 'Photographed', 'Photo reading', 'Comparison only']) expect(isWeak(s)).toBe(false);
  });
  it('drops a claim the user accepted, until its value changes', () => {
    const accepted = [{ claim: 'Beam', value: 20, unit: 'm' }];
    expect(needsConfirming(c('Secondary lead'), accepted)).toBe(false);
    expect(needsConfirming(c('Secondary lead', 21), accepted)).toBe(true);
  });
  it('counts them', () => {
    expect(toConfirmCount([c('Official'), c('Secondary lead'), c('Unverified')])).toBe(2);
    expect(toConfirmCount([c('Secondary lead')], [{ claim: 'Beam', value: 20, unit: 'm' }])).toBe(0);
    expect(toConfirmCount(undefined)).toBe(0);
  });
});
