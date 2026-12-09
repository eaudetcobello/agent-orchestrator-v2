import { describe, expect, it } from 'vitest';
import { currentVerdict, planHash } from './verdict';

describe('currentVerdict', () => {
  const plan = '1. Read the code\n2. Change it';

  it('keeps the verdict while the plan is the one it was given on', () => {
    const review = { planHash: planHash(plan), verdict: 'approved' as const };

    expect(currentVerdict(plan, review)).toBe('approved');
  });

  it('drops an approval once the plan is edited', () => {
    const review = { planHash: planHash(plan), verdict: 'approved' as const };

    expect(currentVerdict(`${plan}\n3. Test it`, review)).toBeNull();
  });

  it('drops a disapproval once the plan is edited', () => {
    const review = { planHash: planHash(plan), verdict: 'disapproved' as const };

    expect(currentVerdict('A new plan', review)).toBeNull();
  });

  it('ignores line endings and outer whitespace', () => {
    const review = { planHash: planHash(plan), verdict: 'approved' as const };

    expect(currentVerdict(`\n  ${plan.replace(/\n/g, '\r\n')}  \n`, review)).toBe('approved');
  });

  it('gives no verdict without a plan or a review', () => {
    const review = { planHash: planHash(plan), verdict: 'approved' as const };

    expect(currentVerdict(null, review)).toBeNull();
    expect(currentVerdict(plan, undefined)).toBeNull();
  });
});
