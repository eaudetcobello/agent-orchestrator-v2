import type { BacklogTask } from './shared/types';

/** For each task id, the ids of the tasks that depend on it directly. A dependency on a task outside the list is left out. */
export function dependentsMap(tasks: BacklogTask[]): Map<string, string[]> {
  const ids = new Set(tasks.map((task) => task.id));
  const map = new Map<string, string[]>();

  for (const task of tasks) {
    for (const dependency of task.dependencies) {
      if (!ids.has(dependency) || dependency === task.id) {
        continue;
      }
      const list = map.get(dependency);
      if (list) {
        list.push(task.id);
      } else {
        map.set(dependency, [task.id]);
      }
    }
  }
  return map;
}

/** Every task that depends on id, directly or transitively, without id itself. Safe on cycles. */
export function dependentsOf(map: Map<string, string[]>, id: string): Set<string> {
  const seen = new Set<string>();
  const queue = [id];

  for (let i = 0; i < queue.length; i++) {
    for (const next of map.get(queue[i]) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }

  seen.delete(id);
  return seen;
}

/** The tasks hidden by the folded tasks: everything that depends on one of them, except the folded tasks themselves. */
export function hiddenTasks(
  map: Map<string, string[]>,
  collapsed: ReadonlySet<string>,
): Set<string> {
  const hidden = new Set<string>();
  for (const root of collapsed) {
    for (const id of dependentsOf(map, root)) {
      hidden.add(id);
    }
  }

  for (const root of collapsed) {
    hidden.delete(root);
  }
  return hidden;
}
