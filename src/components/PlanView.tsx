import { type JSX, useEffect, useState } from 'react';
import type { TaskDetails } from '../shared/types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type PlanViewDialogProps = {
  taskId: string;
  onClose(): void;
};

// Shows a task's implementation plan. Refetches when Backlog.md files change.
export function PlanViewDialog({ taskId, onClose }: PlanViewDialogProps): JSX.Element {
  const [details, setDetails] = useState<TaskDetails | null>(null);

  useEffect(() => {
    function loadDetails(): void {
      window.electronAPI.getTask(taskId).then(setDetails);
    }

    loadDetails();
    return window.electronAPI.onTasksChanged(loadDetails);
  }, [taskId]);

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {taskId} {details?.title}
          </DialogTitle>
          <DialogDescription>Implementation plan</DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto text-sm whitespace-pre-wrap">
          {details === null && 'Loading...'}
          {details && (details.implementationPlan || 'No plan yet. Press Research to write one.')}
        </div>
      </DialogContent>
    </Dialog>
  );
}
