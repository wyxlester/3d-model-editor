// Which research claims still need confirming: one definition for the section nav, the Summary,
// the top bar and the Platform evidence filter, so their counts cannot disagree.
import type { AcceptedClaim } from '../types';

type Claim = AcceptedClaim & { status: string };

export const isWeak = (status: string): boolean => /Unverified|Secondary lead|Inference/.test(status);

/** Accepted only while the value and unit are still the ones the user accepted. */
export const isAccepted = (c: AcceptedClaim, accepted: AcceptedClaim[] | undefined): boolean =>
  (accepted ?? []).some((a) => a.claim === c.claim && (a.value ?? null) === (c.value ?? null) && (a.unit ?? null) === (c.unit ?? null));

export const needsConfirming = (c: Claim, accepted?: AcceptedClaim[]): boolean => isWeak(c.status) && !isAccepted(c, accepted);

export const toConfirmCount = (claims: Claim[] | undefined, accepted?: AcceptedClaim[]): number =>
  (claims ?? []).filter((c) => needsConfirming(c, accepted)).length;
