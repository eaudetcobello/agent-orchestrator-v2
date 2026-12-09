import { createHash } from 'node:crypto';

/** The user's decision on a plan. */
export type Verdict = 'approved' | 'disapproved';

/** A verdict, and the hash of the plan text it was given on. */
export type PlanReview = { planHash: string; verdict: Verdict };

/** The hash a verdict stores for a plan text. Line endings and outer whitespace do not count. */
export function planHash(plan: string): string {
  const normalized = plan.replace(/\r\n/g, '\n').trim();
  return createHash('sha256').update(normalized).digest('hex');
}

/** The verdict that counts for a plan: the review's, while the plan still has the hash it was given on. Null without a plan or a review. */
export function currentVerdict(
  plan: string | null,
  review: PlanReview | undefined,
): Verdict | null {
  if (plan === null || review === undefined) {
    return null;
  }
  return review.planHash === planHash(plan) ? review.verdict : null;
}
