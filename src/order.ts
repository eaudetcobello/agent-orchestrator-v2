import type { BacklogTask } from './shared/types';

function byId(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/** The ids sorted so each task comes after the tasks it depends on among the ids. Ties and the tasks of a cycle go by id, so `TASK-2` comes before `TASK-10`. */
export function inDependencyOrder(tasks: BacklogTask[], ids: Iterable<string>): string[] {
  const wanted = new Set(ids);

  // Each wanted task and the wanted tasks it still waits on.
  const waits = new Map<string, Set<string>>();
  for (const task of tasks) {
    if (wanted.has(task.id)) {
      const dependencies = task.dependencies.filter((id) => wanted.has(id) && id !== task.id);
      waits.set(task.id, new Set(dependencies));
    }
  }

  const order: string[] = [];
  while (waits.size > 0) {
    const ready = [...waits]
      .filter(([, dependencies]) => dependencies.size === 0)
      .map(([id]) => id)
      .sort(byId);
    // A cycle leaves no ready task: its tasks go by id.
    const next = ready[0] ?? [...waits.keys()].sort(byId)[0];

    order.push(next);
    waits.delete(next);
    for (const dependencies of waits.values()) {
      dependencies.delete(next);
    }
  }
  return order;
}
