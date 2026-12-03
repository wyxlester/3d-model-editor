import { expect, test } from 'vitest';
import { headline, researchProgress } from './researchProgress';

test('the waiting line is not a step, so a run that has just started says so', () => {
  const p = researchProgress(['• Waiting for the change before it on this model to finish', 'Started']);
  expect(headline(p.now)).toBe('Starting the research');
});
