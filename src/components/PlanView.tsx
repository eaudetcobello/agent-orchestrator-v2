import { type JSX, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  ArrowLeftIcon,
  CheckIcon,
  CheckSquareIcon,
  CircleCheckIcon,
  HistoryIcon,
  LoaderCircleIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  SquareIcon,
  ThumbsDownIcon,
  XIcon,
} from 'lucide-react';
import { isDone, type BacklogTask, type Run, type Task } from '../shared/types';
import { taskReadiness, type Readiness, type TaskChats } from '../shared/readiness';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { ChatPanel } from './ChatPanel';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

/** The position of the open plan view in a list of plan views. `onMove(1)` opens the next one, `onMove(-1)` the previous one. */
export type ReviewWalk = {
  index: number;
  total: number;
  onMove(step: number): void;
};

type PlanViewDialogProps = {
  projectId: string;
  taskId: string;
  prerequisites: BacklogTask[];
  onOpenPrerequisite(taskId: string): void;
  previousTaskId?: string;
  onBack(): void;
  chats: TaskChats | undefined;
  run: Run | undefined;
  onClose(): void;
  /** Starts a research run that writes the plan of the shown task. */
  onResearch(taskId: string): void;
  /** Opens the history of the shown task above the plan view. */
  onShowHistory(taskId: string): void;
  walk?: ReviewWalk;
};

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'task'; task: Task };

type TaskContentProps = {
  task: Task;
};

// The description, acceptance criteria and implementation plan of a task. Raw HTML in the markdown shows as text.
function TaskContent({ task }: TaskContentProps): JSX.Element {
  return (
    <div className="prose prose-sm prose-neutral max-w-none">
      <h3>Description</h3>
      {task.description ? <Markdown>{task.description}</Markdown> : <p>None.</p>}

      <h3>Acceptance criteria</h3>
      {task.acceptanceCriteria.length > 0 ? (
        <ul className="not-prose list-none space-y-1 pl-0">
          {task.acceptanceCriteria.map((criterion) => (
            <li key={criterion.index} className="flex items-start gap-2">
              {criterion.checked ? (
                <CheckSquareIcon className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <SquareIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              )}
              <span>{criterion.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>None.</p>
      )}

      <h3>Implementation plan</h3>
      {task.implementationPlan ? (
        <Markdown>{task.implementationPlan}</Markdown>
      ) : (
        <p>No plan yet.</p>
      )}
    </div>
  );
}

type ApprovalBarProps = {
  task: Task;
  run: Run | undefined;
  chats: TaskChats | undefined;
  /** True while an approval change is being saved. */
  saving: boolean;
  error: string | null;
  onApprove(): void;
  onDisapprove(): void;
  onResearch(): void;
};

type ResearchBarProps = {
  readiness: Readiness;
  run: Run | undefined;
  onResearch(): void;
};

// The footer of a task without a plan: a Research button that writes one, disabled while readiness refuses it.
function ResearchBar({ readiness, run, onResearch }: ResearchBarProps): JSX.Element {
  const researching = run?.state === 'running' && run.kind === 'research';
  const refusal = readiness.research;

  let state = 'Use Research to create a plan for review.';
  if (researching) {
    state = 'Research is underway. The plan will appear here.';
  } else if (refusal !== null) {
    state = refusal.message;
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-t pt-3">
      <span className="text-sm text-muted-foreground">{state}</span>
      <Button size="sm" className="ml-auto" disabled={refusal !== null} onClick={onResearch}>
        {researching && <LoaderCircleIcon className="animate-spin" />}
        Research
      </Button>
    </div>
  );
}

// The footer under the plan: whether it is approved, and the Approve and Disapprove buttons. A task without a plan gets the Research bar instead.
function ApprovalBar({
  task,
  run,
  chats,
  saving,
  error,
  onApprove,
  onDisapprove,
  onResearch,
}: ApprovalBarProps): JSX.Element {
  const readiness = taskReadiness(task, run, chats);
  if (!task.hasPlan) {
    return <ResearchBar readiness={readiness} run={run} onResearch={onResearch} />;
  }

  let state = readiness.start?.message ?? 'Approved.';
  if (task.planDisapproved && readiness.start?.reason === 'approval') {
    state = 'Ask the chat for changes, then approve the revised plan before starting work.';
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-t pt-3">
      <span className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
        {error ?? state}
      </span>
      <Button
        variant="outline"
        size="sm"
        className="ml-auto"
        disabled={saving}
        onClick={onDisapprove}
      >
        {task.planDisapproved ? <XIcon className="text-destructive" /> : <ThumbsDownIcon />}
        {task.planDisapproved ? 'Disapproved' : 'Disapprove'}
      </Button>
      <Button size="sm" disabled={saving} onClick={onApprove}>
        <CheckIcon />
        {task.planApproved ? 'Approved' : 'Approve'}
      </Button>
    </div>
  );
}

// Shows a task's description, acceptance criteria and plan, with its chat in a sidebar the header button shows or hides. Refetches when Backlog.md files change.
// Approve records the approval and moves to the next plan of the walk; the view stays open; Disapprove marks it disapproved and focuses the chat.
export function PlanViewDialog({
  projectId,
  taskId,
  prerequisites,
  onOpenPrerequisite,
  previousTaskId,
  onBack,
  run,
  chats,
  onClose,
  onResearch,
  onShowHistory,
  walk,
}: PlanViewDialogProps): JSX.Element {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [saving, setSaving] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  // Stays as it is when a review walk moves to the next plan.
  const [chatOpen, setChatOpen] = useState(true);

  useEffect(() => {
    let ignore = false;
    setLoad({ kind: 'loading' });
    setApprovalError(null);

    function loadTask(): void {
      window.electronAPI.getTask(projectId, taskId).then(
        (task) => {
          if (!ignore) {
            setLoad({ kind: 'task', task });
          }
        },
        (error: unknown) => {
          if (!ignore) {
            setLoad({ kind: 'error', message: errorMessage(error) });
          }
        },
      );
    }

    loadTask();
    const stopListening = window.electronAPI.onTasksChanged((change) => {
      if (change.projectId === projectId) {
        loadTask();
      }
    });

    return () => {
      ignore = true;
      stopListening();
    };
  }, [projectId, taskId]);

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  const task = load.kind === 'task' && load.task.id === taskId ? load.task : null;

  async function approve(shown: Task): Promise<void> {
    setSaving(true);
    setApprovalError(null);
    try {
      await window.electronAPI.approvePlan(projectId, shown.id, shown.implementationPlan ?? '');
    } catch (error) {
      setApprovalError(errorMessage(error));
      return;
    } finally {
      setSaving(false);
    }

    if (walk && walk.index < walk.total - 1) {
      walk.onMove(1);
    }
  }

  async function disapprove(shown: Task): Promise<void> {
    setSaving(true);
    setApprovalError(null);
    try {
      await window.electronAPI.disapprovePlan(projectId, shown.id);
    } catch (error) {
      setApprovalError(errorMessage(error));
      return;
    } finally {
      setSaving(false);
    }
    // The chat may be hidden: focus it once it shows.
    setChatOpen(true);
    requestAnimationFrame(() => chatInput.current?.focus());
  }
  const generatedBy = task?.researchModel ? ` - Generated by ${task.researchModel}` : '';

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-6xl">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-8">
            <DialogTitle className="min-w-0 leading-snug wrap-anywhere">
              {isDone(task?.status) && (
                <CircleCheckIcon
                  className="mr-1 inline size-4 text-success"
                  aria-label="Completed"
                />
              )}
              {taskId} {task?.title}
            </DialogTitle>
            <div className="flex shrink-0 items-center gap-2">
              {previousTaskId && (
                <Button variant="outline" size="sm" disabled={saving} onClick={onBack}>
                  <ArrowLeftIcon />
                  Back to {previousTaskId}
                </Button>
              )}
              {walk && (
                <>
                  <span className="text-sm text-muted-foreground">
                    Reviewing task {walk.index + 1}/{walk.total}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={walk.index === 0}
                    onClick={() => walk.onMove(-1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={walk.index === walk.total - 1}
                    onClick={() => walk.onMove(1)}
                  >
                    Next
                  </Button>
                </>
              )}
              <Button
                variant="outline"
                size="sm"
                title="Your actions on the task and the merges of its branch"
                onClick={() => onShowHistory(taskId)}
              >
                <HistoryIcon />
                History
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-pressed={chatOpen}
                title={chatOpen ? 'Hide the chat' : 'Show the chat'}
                onClick={() => setChatOpen((open) => !open)}
              >
                {chatOpen ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
                Chat
              </Button>
            </div>
          </div>
          <DialogDescription>
            {task?.hasPlan ? `Implementation plan${generatedBy}` : 'Task details'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex h-[70vh] gap-4">
          {/* The buttons sit under the scrolling plan, so they never cover its text. */}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div key={taskId} className="min-h-0 flex-1 overflow-y-auto pr-2 text-sm">
              {prerequisites.length > 0 && (
                <section className="mb-4 rounded-md bg-muted p-3">
                  <h3 className="font-medium">Unfinished prerequisites</h3>
                  <p className="text-xs text-muted-foreground">
                    Prerequisites set the order within a sequence. They don’t block individual runs.
                  </p>
                  <ul className="mt-2 space-y-1">
                    {prerequisites.map((prerequisite) => (
                      <li key={prerequisite.id}>
                        <button
                          type="button"
                          className="cursor-pointer text-left wrap-anywhere underline underline-offset-2"
                          disabled={saving}
                          onClick={() => onOpenPrerequisite(prerequisite.id)}
                        >
                          {prerequisite.id} · {prerequisite.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {load.kind === 'loading' && <p className="text-muted-foreground">Loading...</p>}
              {load.kind === 'error' && (
                <p className="text-destructive">Cannot load the task: {load.message}</p>
              )}
              {task && <TaskContent task={task} />}
            </div>
            {task && (
              <ApprovalBar
                task={task}
                run={run}
                chats={chats}
                saving={saving}
                error={approvalError}
                onApprove={() => void approve(task)}
                onDisapprove={() => void disapprove(task)}
                onResearch={() => onResearch(task.id)}
              />
            )}
          </div>

          <div className={chatOpen ? 'w-96 shrink-0 border-l pl-4' : 'hidden'}>
            <ChatPanel
              key={taskId}
              projectId={projectId}
              subject={{ kind: 'plan', id: taskId }}
              inputRef={chatInput}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
