import { STATUSES } from '../constants.js';

/**
 * Pipeline order of statuses. Rejected and Withdrawn share the terminal rank.
 * Used for sorting now and for forward-only Gmail updates in Milestone 5.
 */
export const STATUS_RANK = Object.freeze({
  Applied: 1,
  Screening: 2,
  Assessment: 3,
  Interview: 4,
  Offer: 5,
  Rejected: 6,
  Withdrawn: 6,
});

export const CLOSED_STATUSES = Object.freeze(['Rejected', 'Withdrawn']);

export function rankOf(status) {
  const rank = STATUS_RANK[status];
  if (rank === undefined) throw new Error(`Unknown status: ${status}`);
  return rank;
}

// Guard against the two lists drifting apart.
for (const status of STATUSES) rankOf(status);
