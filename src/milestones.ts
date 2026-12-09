import type { BacklogTask, Milestone } from './shared/types';

/** Border colors given to the milestones in order. They repeat after the last one. */
export const MILESTONE_COLORS = [
  'oklch(0.62 0.19 255)',
  'oklch(0.65 0.2 30)',
  'oklch(0.64 0.17 150)',
  'oklch(0.62 0.2 300)',
  'oklch(0.75 0.16 75)',
  'oklch(0.66 0.13 200)',
  'oklch(0.63 0.21 350)',
  'oklch(0.55 0.12 110)',
] as const;

/** The milestones of the tasks, each once, sorted by id so `m-2` comes before `m-10`. */
export function milestonesOf(tasks: BacklogTask[]): Milestone[] {
  const byId = new Map<string, Milestone>();
  for (const task of tasks) {
    if (task.milestone && !byId.has(task.milestone.id)) {
      byId.set(task.milestone.id, task.milestone);
    }
  }

  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

/** The border color of each milestone id, in the order of the list. */
export function milestoneColors(milestones: Milestone[]): Map<string, string> {
  const colors = new Map<string, string>();
  milestones.forEach((milestone, index) => {
    colors.set(milestone.id, MILESTONE_COLORS[index % MILESTONE_COLORS.length]);
  });
  return colors;
}
