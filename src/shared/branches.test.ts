import { describe, expect, it } from 'vitest';
import { milestoneBranch, slugify } from './branches';

describe('slugify', () => {
  it('lowercases and joins words with dashes', () => {
    expect(slugify('  Teams SSO: v2!  ')).toBe('teams-sso-v2');
  });
});

describe('milestoneBranch', () => {
  it('joins the milestone id and the slug of its title', () => {
    expect(milestoneBranch({ id: 'm-1', title: 'Teams SSO' })).toBe('m-1-teams-sso');
  });

  it('uses the id alone when the milestone has no title of its own', () => {
    expect(milestoneBranch({ id: 'Release 2', title: 'Release 2' })).toBe('release-2');
  });
});
