import type { Milestone } from './types';

/** A short branch slug of a title: lowercase, runs of other characters as `-`, at most 40 characters. */
export function slugify(title: string): string {
  function trimDashes(text: string): string {
    return text.replace(/^-+|-+$/g, '');
  }
  const slug = trimDashes(title.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
  return trimDashes(slug.slice(0, 40));
}

/** The branch that the tasks of a milestone merge into: `<milestone id>-<title slug>`, or the id slug alone when the milestone has no title of its own. */
export function milestoneBranch(milestone: Milestone): string {
  const id = slugify(milestone.id);
  const title = milestone.title === milestone.id ? '' : slugify(milestone.title);
  return title ? `${id}-${title}` : id;
}
