import { type JSX, useEffect, useMemo, useRef, useState } from 'react';
import {
  isDone,
  sameSubject,
  type BacklogTask,
  type ChatEvent,
  type ChatSubject,
  type AskAnswer,
  type GraphLayout,
  type ImportResult,
  type Model,
  type ModelKind,
  type ProgressItem,
  type Project,
  type Run,
  type RunKind,
  type Sequence,
  type TaskModels,
  type TaskStatus,
} from './shared/types';
import { taskReadiness, unfinishedPrerequisites, type TaskChats } from './shared/readiness';
import { errorMessage } from './lib/errors';
import { type CanvasFocus, type GraphView, TaskGraph } from './components/TaskGraph';
import { ChangesViewDialog } from './components/ChangesView';
import { TaskHistoryDialog } from './components/TaskHistoryDialog';
import { PlanViewDialog } from './components/PlanView';
import { CHAT_KINDS, ChatDialog, type ChatTarget, chatPanels } from './components/ChatDialog';
import type { ChatProgress } from './components/ProgressCard';
import { clearFinished, followProgress, type LiveChat } from './progress';
import { ProjectSidebar } from './components/ProjectSidebar';
import { WorkLogDialog } from './components/WorkLogDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { ApprovedFoldersDialog } from './components/ApprovedFoldersDialog';
import { AskDialog } from './components/Ask';
import { SlackImportDialog } from './components/SlackImportDialog';
import { HistoryIcon, SparklesIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type TaskActions, TaskActionsContext } from './TaskActionsContext';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';

/** Following a prerequisite keeps the previous review and its position for Back. */
type Review = { queue: string[]; index: number; previous?: Review };

/** Counts the events of the selected project, so an older answer never replaces a newer event. */
type EventCounts = {
  tasks: number;
  runs: Map<string, number>;
  sequence: number;
  /** Model choices made by the user. */
  models: number;
};

function newEventCounts(): EventCounts {
  return { tasks: 0, runs: new Map(), sequence: 0, models: 0 };
}

/** The changes the changes view shows: a task branch before Merge when mergeCommit is null, otherwise that merge. */
type ChangesTarget = {
  taskId: string;
  mergeCommit: string | null;
};

/** The progress card lines of one project. */
type ProjectProgress = {
  projectId: string;
  items: ProgressItem[];
};

/** A chat whose dialog was closed while its agent answers. It leaves the list when the answer ends or its dialog opens again. */
type BackgroundChat = {
  projectId: string;
  target: ChatTarget;
  activity: string | null;
  /** True while its agent waits for the user to answer what it asks. */
  asking: boolean;
};

function chatKey(projectId: string, subject: ChatSubject): string {
  return `${projectId}:${subject.kind}:${subject.id}`;
}

function isChat(chat: BackgroundChat, projectId: string, subject: ChatSubject): boolean {
  return chat.projectId === projectId && sameSubject(chat.target.subject, subject);
}

/** Follows a chat event: the end of an answer drops its chat, a new activity or ask replaces the one shown. */
function followChatEvent(chats: BackgroundChat[], event: ChatEvent): BackgroundChat[] {
  const index = chats.findIndex((chat) => isChat(chat, event.projectId, event.subject));
  if (index === -1) {
    return chats;
  }

  if (event.kind === 'end') {
    return chats.toSpliced(index, 1);
  }
  if (event.kind === 'activity') {
    return chats.with(index, { ...chats[index], activity: event.activity });
  }
  if (event.kind === 'ask') {
    return chats.with(index, { ...chats[index], asking: event.ask !== null });
  }
  return chats;
}

/** The answering chats of a project whose dialog was closed, as the progress card shows them. */
function liveChats(chats: BackgroundChat[], projectId: string | null): LiveChat[] {
  const shown = chats.filter((background) => background.projectId === projectId);
  return shown.map((background) => {
    const { subject, title } = background.target;
    return {
      key: `${subject.kind}:${subject.id}`,
      label: `${CHAT_KINDS[subject.kind].label} · ${title}`,
      activity: background.activity,
      target: background.target,
      asking: background.asking,
    };
  });
}

function showError(action: string, error: unknown): void {
  window.alert(`${action}: ${errorMessage(error)}`);
}

export default function App(): JSX.Element {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [slackDialogOpen, setSlackDialogOpen] = useState(false);
  const [slackImporting, setSlackImporting] = useState(false);

  // Null while the tasks of the selected project load.
  const [tasks, setTasks] = useState<BacklogTask[] | null>(null);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [taskChats, setTaskChats] = useState<Record<string, TaskChats>>({});
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [models, setModels] = useState<Record<string, TaskModels>>({});
  const [sequence, setSequence] = useState<Sequence | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  // The changes shown: of a task branch before Merge, or of one of its merges.
  const [changes, setChanges] = useState<ChangesTarget | null>(null);
  // The task whose history is shown.
  const [historyTaskId, setHistoryTaskId] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatTarget | null>(null);
  const [backgroundChats, setBackgroundChats] = useState<BackgroundChat[]>([]);
  // The progress card lines of the selected project, null while they load.
  const [progress, setProgress] = useState<ProjectProgress | null>(null);
  const [workLogOpen, setWorkLogOpen] = useState(false);
  // True when the work log was opened by the sparkle button, so it asks for the daily recap at once.
  const [workLogRecap, setWorkLogRecap] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The project whose approved folders are shown, null when the dialog is closed.
  const [foldersProject, setFoldersProject] = useState<Project | null>(null);
  // The task whose run's ask shows in a dialog, until the ask is answered or ends.
  const [askTaskId, setAskTaskId] = useState<string | null>(null);
  // How the board draws its arrows, from the settings.
  const [graphLayout, setGraphLayout] = useState<GraphLayout>('overlap');
  // The task or milestone the canvas was last asked to show.
  const [canvasFocus, setCanvasFocus] = useState<CanvasFocus | null>(null);

  const eventCounts = useRef<EventCounts>(newEventCounts());
  // The canvas view of each project opened this session, by project id.
  const graphViews = useRef(new Map<string, GraphView>());

  const project = projects.find((candidate) => candidate.id === projectId) ?? null;
  // A change of folder reloads the project like a new selection.
  const projectPath = project?.path ?? null;
  const doneCount = (tasks ?? []).filter((task) => isDone(task.status)).length;

  // Loads the projects and the selection of the last run of the app.
  useEffect(() => {
    async function loadProjects(): Promise<void> {
      const [list, selected] = await Promise.all([
        window.electronAPI.listProjects(),
        window.electronAPI.getSelectedProject(),
      ]);
      setProjects(list);
      setProjectId(selected ?? list[0]?.id ?? null);
    }
    loadProjects().catch((error: unknown) => showError('Cannot load the projects', error));
  }, []);

  useEffect(() => {
    window.electronAPI.getSettings().then((settings) => {
      setGraphLayout(settings.graphLayout);
    }, console.error);
  }, []);

  // Follows the answers of chats whose dialog was closed, in every project.
  useEffect(() => {
    return window.electronAPI.onChatEvent((event) => {
      setBackgroundChats((current) => followChatEvent(current, event));
    });
  }, []);

  // Loads the progress card lines of the selected project.
  useEffect(() => {
    setProgress(null);
    if (projectId === null) {
      return;
    }

    let ignore = false;
    window.electronAPI.getProgress(projectId).then((items) => {
      if (!ignore) {
        setProgress({ projectId, items });
      }
    }, console.error);

    return () => {
      ignore = true;
    };
  }, [projectId]);

  // Adds the runs, sequences and chat answers that start to the progress card, and follows their state.
  const progressProjectId = progress?.projectId ?? null;
  useEffect(() => {
    if (progressProjectId === null || progressProjectId !== projectId) {
      return;
    }
    const live = {
      sequence,
      runs: Object.values(runs),
      chats: liveChats(backgroundChats, projectId),
    };
    setProgress((current) => {
      if (current === null || current.projectId !== progressProjectId) {
        return current;
      }
      const items = followProgress(current.items, live);
      return items === current.items ? current : { ...current, items };
    });
  }, [progressProjectId, projectId, sequence, runs, backgroundChats]);

  // Stores the progress card lines on each change, so they outlive the app.
  useEffect(() => {
    if (progress !== null) {
      window.electronAPI.saveProgress(progress.projectId, progress.items).catch(console.error);
    }
  }, [progress]);

  function clearProgress(): void {
    setProgress((current) =>
      current === null ? null : { ...current, items: clearFinished(current.items) },
    );
  }

  // Watches the selected project, loads its state and follows its events.
  useEffect(() => {
    setTasks(null);
    setTasksError(null);
    setRuns({});
    setTaskChats({});
    setModels({});
    setSequence(null);
    setReview(null);
    setChanges(null);
    setHistoryTaskId(null);
    setChat(null);
    setWorkLogOpen(false);
    setCanvasFocus(null);
    if (projectId === null) {
      return;
    }

    let ignore = false;
    const counts = newEventCounts();
    eventCounts.current = counts;

    // Listens before loading, so no event sent during the loads is missed.
    const stopTasks = window.electronAPI.onTasksChanged((change) => {
      if (change.projectId === projectId) {
        counts.tasks += 1;
        setTasks(change.tasks);
      }
    });
    const stopRuns = window.electronAPI.onRunChanged((run) => {
      if (run.projectId === projectId) {
        counts.runs.set(run.taskId, (counts.runs.get(run.taskId) ?? 0) + 1);
        setRuns((current) => ({ ...current, [run.taskId]: run }));
      }
    });

    // The progress card omits open chats. Readiness needs them even after a reload.
    let chatRevision = 0;
    function refreshTaskChats(id: string): void {
      const revision = ++chatRevision;
      window.electronAPI.listTaskChats(id).then((active) => {
        if (!ignore && revision === chatRevision) {
          setTaskChats(active);
        }
      }, console.error);
    }

    const stopChats = window.electronAPI.onChatEvent((event) => {
      const kind = event.subject.kind;
      if (event.projectId !== projectId || (kind !== 'plan' && kind !== 'changes')) {
        return;
      }
      const started = event.kind === 'message' && event.message.role === 'assistant';
      if (started || event.kind === 'end' || event.kind === 'cleared') {
        refreshTaskChats(projectId);
      }
    });
    refreshTaskChats(projectId);

    const stopSequence = window.electronAPI.onSequenceChanged((next) => {
      if (next.projectId === projectId) {
        counts.sequence += 1;
        setSequence(next);
      }
    });

    window.electronAPI
      .selectProject(projectId)
      .catch((error: unknown) => showError('Cannot watch the project', error));

    const tasksBefore = counts.tasks;
    window.electronAPI.listTasks(projectId).then(
      (list) => {
        if (!ignore && counts.tasks === tasksBefore) {
          setTasks(list);
        }
      },
      (error: unknown) => {
        if (!ignore) {
          setTasksError(errorMessage(error));
        }
      },
    );

    const runsBefore = new Map(counts.runs);
    window.electronAPI.listRuns(projectId).then((list) => {
      if (ignore) {
        return;
      }
      // A run with an event since the request keeps the run of its event.
      setRuns((current) => {
        const next: Record<string, Run> = {};
        for (const run of list) {
          next[run.taskId] = run;
        }
        for (const [taskId, count] of counts.runs) {
          if (runsBefore.get(taskId) !== count && current[taskId]) {
            next[taskId] = current[taskId];
          }
        }
        return next;
      });
    }, console.error);

    const sequenceBefore = counts.sequence;
    window.electronAPI.getSequence(projectId).then((next) => {
      if (!ignore && counts.sequence === sequenceBefore) {
        setSequence(next);
      }
    }, console.error);

    const modelsBefore = counts.models;
    window.electronAPI.listModels(projectId).then((next) => {
      if (!ignore && counts.models === modelsBefore) {
        setModels(next);
      }
    }, console.error);

    return () => {
      ignore = true;
      stopTasks();
      stopRuns();
      stopChats();
      stopSequence();
    };
  }, [projectId, projectPath]);

  const actions = useMemo((): TaskActions => {
    /** Shows the run as running at once, then applies the answer unless a run event of the task came first. */
    function launch(taskId: string, kind: RunKind, begin: (id: string) => Promise<Run>): void {
      if (projectId === null) {
        return;
      }
      const counts = eventCounts.current;
      const before = counts.runs.get(taskId) ?? 0;

      // The answer of another project's start, or an answer older than a run event, is dropped.
      function apply(run: Run): void {
        if (eventCounts.current === counts && (counts.runs.get(taskId) ?? 0) === before) {
          setRuns((current) => ({ ...current, [taskId]: run }));
        }
      }

      // A placeholder until the main process answers: its empty id matches no run, so Stop on it is refused.
      const run: Run = {
        id: '',
        projectId,
        taskId,
        kind,
        state: 'running',
        startedAt: new Date().toISOString(),
        stopRequested: false,
        step: '',
        sessionId: null,
        error: null,
        branch: null,
        ask: null,
      };
      apply(run);
      begin(taskId).then(apply, (error: unknown) => {
        apply({ ...run, state: 'failed', error: `Cannot start: ${errorMessage(error)}` });
      });
    }

    function research(taskId: string): void {
      launch(taskId, 'research', (id) => window.electronAPI.researchTask(projectId ?? '', id));
    }

    function start(taskId: string): void {
      launch(taskId, 'work', (id) => window.electronAPI.startTask(projectId ?? '', id));
    }

    // The main process sends the stopped run before it answers, so the answer is not needed.
    function stop(taskId: string, runId: string): void {
      if (projectId !== null) {
        window.electronAPI.stopRun(projectId, taskId, runId).catch(console.error);
      }
    }

    // The main process sends the run without its ask before it answers, so the answer is not needed.
    function answerAsk(askId: string, answer: AskAnswer): void {
      window.electronAPI
        .answerAsk(askId, answer)
        .catch((error: unknown) => showError('Cannot answer the agent', error));
    }

    function openAsk(taskId: string): void {
      setAskTaskId(taskId);
    }

    // Merge also comes here: the changes view merges.
    function showChanges(taskId: string): void {
      setChanges({ taskId, mergeCommit: null });
    }

    function showHistory(taskId: string): void {
      setHistoryTaskId(taskId);
    }

    function reviewTask(taskId: string): void {
      setReview({ queue: [taskId], index: 0 });
    }

    function setStatus(taskId: string, status: TaskStatus): void {
      if (projectId !== null) {
        window.electronAPI
          .setTaskStatus(projectId, taskId, status)
          .catch((error: unknown) => showError(`Cannot change the status of ${taskId}`, error));
      }
    }

    function archive(taskId: string): void {
      if (projectId !== null) {
        window.electronAPI
          .archiveTask(projectId, taskId)
          .catch((error: unknown) => showError(`Cannot archive ${taskId}`, error));
      }
    }

    // Shows the choice at once. A failed save reloads the choices, so the screen matches what is saved.
    function setModel(taskId: string, kind: ModelKind, model: Model | null): void {
      if (projectId === null) {
        return;
      }
      const counts = eventCounts.current;
      counts.models += 1;

      setModels((current) => {
        const taskModels = current[taskId] ?? { research: null, work: null };
        return { ...current, [taskId]: { ...taskModels, [kind]: model } };
      });

      window.electronAPI.setModel(projectId, taskId, kind, model).catch((error: unknown) => {
        showError(`Cannot change the model of ${taskId}`, error);
        const before = counts.models;
        window.electronAPI.listModels(projectId).then((saved) => {
          if (eventCounts.current === counts && counts.models === before) {
            setModels(saved);
          }
        }, console.error);
      });
    }

    // The task graph provides folding and chats itself.
    function ignore(): void {}

    return {
      research,
      review: reviewTask,
      start,
      stop,
      answerAsk,
      openAsk,
      showChanges,
      showHistory,
      setStatus,
      archive,
      setModel,
      hideDependents: ignore,
      showDependents: ignore,
      chatAboutTask: ignore,
      chatAboutMilestone: ignore,
    };
  }, [projectId]);

  // The ask of the run whose dialog is open. The dialog closes once the ask ends, so a later ask does not open it again.
  const shownAsk = askTaskId === null ? null : (runs[askTaskId]?.ask ?? null);
  useEffect(() => {
    if (askTaskId !== null && shownAsk === null) {
      setAskTaskId(null);
    }
  }, [askTaskId, shownAsk]);

  // The chats a dialog shows now, by chatKey. A chat closed and shown again before its answer loads stays out of the progress card.
  const shownChats = useRef(new Set<string>());

  /** A dialog shows the chat: it leaves the progress card. */
  function showChat(chatProjectId: string, target: ChatTarget): void {
    shownChats.current.add(chatKey(chatProjectId, target.subject));
    setBackgroundChats((current) =>
      current.filter((background) => !isChat(background, chatProjectId, target.subject)),
    );
  }

  /** No dialog shows the chat anymore: it goes to the progress card while its agent answers. */
  function hideChat(chatProjectId: string, target: ChatTarget): void {
    shownChats.current.delete(chatKey(chatProjectId, target.subject));
    keepIfAnswering(chatProjectId, target).catch(console.error);
  }

  /** Opens a chat dialog. Its chats leave the progress card, since the dialog shows them. */
  function openChat(target: ChatTarget): void {
    if (project === null) {
      return;
    }
    for (const panel of chatPanels(project.id, project.name, target)) {
      showChat(project.id, panel);
    }
    setChat(target);
  }

  /** Asks the milestone chat to open the milestone's pull request, then opens that chat so the answer shows. */
  function openMilestonePr(target: ChatTarget): void {
    if (project === null) {
      return;
    }
    window.electronAPI.openMilestonePr(project.id, target.subject.id).then(
      () => openChat(target),
      (error: unknown) => showError('Cannot open the pull request', error),
    );
  }

  /** Closes the chat dialog. Its chats that still answer go to the progress card. */
  function closeChat(): void {
    if (chat !== null && project !== null) {
      for (const panel of chatPanels(project.id, project.name, chat)) {
        hideChat(project.id, panel);
      }
    }
    setChat(null);
  }

  // An answer that ends before the conversation loads sends its end event after it, so the chat never stays in the list.
  async function keepIfAnswering(chatProjectId: string, target: ChatTarget): Promise<void> {
    const conversation = await window.electronAPI.getChat(chatProjectId, target.subject);
    if (!conversation.answering || shownChats.current.has(chatKey(chatProjectId, target.subject))) {
      return;
    }

    const kept: BackgroundChat = {
      projectId: chatProjectId,
      target,
      activity: conversation.activity,
      asking: conversation.ask !== null,
    };
    setBackgroundChats((current) => {
      const others = current.filter(
        (background) => !isChat(background, chatProjectId, target.subject),
      );
      return [...others, kept];
    });
  }

  // The plan view and the changes view hold the plan chat and the changes chat of their task. Closing the view, or a review moving to the next plan, sends a chat that still answers to the progress card.
  const planTaskId = review === null ? null : (review.queue[review.index] ?? null);
  const prerequisites = useMemo(() => {
    return tasks && planTaskId ? unfinishedPrerequisites(tasks, planTaskId) : [];
  }, [tasks, planTaskId]);
  const changesTaskId = changes?.taskId ?? null;
  useEffect(() => showEmbeddedChat('plan', planTaskId), [projectId, planTaskId]);
  useEffect(() => showEmbeddedChat('changes', changesTaskId), [projectId, changesTaskId]);

  /** Shows the chat of a view while the view is open. Returns the effect cleanup that hides it. */
  function showEmbeddedChat(
    kind: 'plan' | 'changes',
    taskId: string | null,
  ): (() => void) | undefined {
    if (projectId === null || taskId === null) {
      return undefined;
    }

    const viewProjectId = projectId;
    const target: ChatTarget = {
      subject: { kind, id: taskId },
      title: taskTitle(taskId) ?? taskId,
    };
    showChat(viewProjectId, target);

    function hide(): void {
      hideChat(viewProjectId, target);
    }
    return hide;
  }

  /** The progress card rows of the selected project's answering chats whose dialog was closed. */
  function chatProgress(): ChatProgress[] {
    return liveChats(backgroundChats, projectId).map((chat) => {
      const { subject } = chat.target;
      const aboutTask =
        subject.kind === 'task' || subject.kind === 'plan' || subject.kind === 'changes';
      return {
        key: chat.key,
        label: chat.label,
        activity: chat.activity,
        taskId: aboutTask ? subject.id : undefined,
      };
    });
  }

  // The sequence events show the progress; the answer only fills in when no event came first.
  function runSequence(kind: RunKind, taskIds: string[]): void {
    if (projectId === null) {
      return;
    }
    const counts = eventCounts.current;
    const before = counts.sequence;
    window.electronAPI.startSequence(projectId, kind, taskIds).then(
      (next) => {
        if (eventCounts.current === counts && counts.sequence === before) {
          setSequence(next);
        }
      },
      (error: unknown) => showError('Cannot start', error),
    );
  }

  function stopRunningSequence(): void {
    if (projectId !== null) {
      window.electronAPI.stopSequence(projectId).catch(console.error);
    }
  }

  function reviewAll(taskIds: string[]): void {
    setReview({ queue: taskIds, index: 0 });
  }

  function openPrerequisite(taskId: string): void {
    if (review) {
      setReview({ queue: [taskId], index: 0, previous: review });
    }
  }

  function moveReview(step: number): void {
    setReview((current) => {
      if (current === null) {
        return null;
      }
      const index = Math.min(Math.max(current.index + step, 0), current.queue.length - 1);
      return { ...current, index };
    });
  }

  /** True when the canvas has the task or a task of the milestone, so it can show it. */
  /** Opens the work log, asking for the daily recap at once when `withRecap` is true. */
  function openWorkLog(withRecap: boolean): void {
    setWorkLogRecap(withRecap);
    setWorkLogOpen(true);
  }

  function canFocus(kind: CanvasFocus['kind'], id: string): boolean {
    const shown = tasks ?? [];
    if (kind === 'task') {
      return shown.some((task) => task.id === id);
    }
    return shown.some((task) => task.milestone?.id === id);
  }

  /** Closes the work log and shows the task or milestone on the canvas. */
  function focusOnCanvas(kind: CanvasFocus['kind'], id: string): void {
    setWorkLogOpen(false);
    setCanvasFocus((current) => ({ kind, id, serial: (current?.serial ?? 0) + 1 }));
  }

  function taskTitle(taskId: string): string | null {
    return tasks?.find((task) => task.id === taskId)?.title ?? null;
  }

  function mergeRefusal(taskId: string): string | null {
    const task = tasks?.find((candidate) => candidate.id === taskId);
    if (!task) {
      return 'The task is unavailable.';
    }
    return taskReadiness(task, runs[taskId], taskChats[taskId]).merge?.message ?? null;
  }

  async function importProject(): Promise<void> {
    setImportError(null);
    await showImported(await window.electronAPI.importProject());
  }

  /** Has Claude turn the Slack thread into a new project, which can take minutes. */
  async function importFromSlack(threadUrl: string): Promise<void> {
    setSlackDialogOpen(false);
    setImportError(null);
    setSlackImporting(true);
    try {
      await showImported(await window.electronAPI.importFromSlack(threadUrl));
    } finally {
      setSlackImporting(false);
    }
  }

  /** Selects the imported project, or shows the import error. */
  async function showImported(result: ImportResult): Promise<void> {
    if (result === null) {
      return;
    }
    if ('error' in result) {
      setImportError(result.error);
      return;
    }

    setProjects(await window.electronAPI.listProjects());
    setProjectId(result.project.id);
  }

  /** Points the project at a folder the user chooses. The project keeps its id, so its chats and work log stay. */
  async function changeProjectFolder(changed: Project): Promise<void> {
    setImportError(null);
    const result = await window.electronAPI.changeProjectFolder(changed.id);
    if (result === null) {
      return;
    }
    if ('error' in result) {
      setImportError(result.error);
      return;
    }
    setProjects(await window.electronAPI.listProjects());
  }

  async function removeProject(removed: Project): Promise<void> {
    const confirmed = window.confirm(
      `Remove ${removed.name} from the list? Its chats are forgotten and its running agents stop. The folder stays on disk.`,
    );
    if (!confirmed) {
      return;
    }

    await window.electronAPI.removeProject(removed.id);
    const list = await window.electronAPI.listProjects();
    setProjects(list);
    if (removed.id === projectId) {
      setProjectId(list[0]?.id ?? null);
    }
  }

  function renderCanvas(): JSX.Element {
    if (project === null) {
      return <p className="p-8 text-muted-foreground">Import a project to start.</p>;
    }
    if (tasksError !== null) {
      return <p className="p-8 text-destructive">Cannot load the tasks: {tasksError}</p>;
    }
    if (tasks === null) {
      return <p className="p-8 text-muted-foreground">Loading the tasks...</p>;
    }
    if (tasks.length === 0) {
      return <p className="p-8 text-muted-foreground">This backlog has no tasks.</p>;
    }

    return (
      <TaskGraph
        // Each project has its own canvas, which restores the view it had when the project was left.
        key={project.id}
        savedView={graphViews.current.get(project.id)}
        onSaveView={(view) => graphViews.current.set(project.id, view)}
        tasks={tasks}
        graphLayout={graphLayout}
        runs={runs}
        taskChats={taskChats}
        models={models}
        sequence={sequence}
        onSequence={runSequence}
        onReviewAll={reviewAll}
        onStopSequence={stopRunningSequence}
        onChat={openChat}
        onOpenMilestonePr={openMilestonePr}
        onProjectChat={(milestone) =>
          openChat({ subject: { kind: 'project', id: project.id }, title: project.name, milestone })
        }
        chats={chatProgress()}
        progress={progress?.projectId === project.id ? progress.items : []}
        onClearProgress={clearProgress}
        focus={canvasFocus}
      />
    );
  }

  return (
    <SidebarProvider className="h-full min-h-0">
      <ProjectSidebar
        projects={projects}
        selectedId={projectId}
        importError={importError}
        slackImporting={slackImporting}
        onSelect={setProjectId}
        onImport={() => {
          importProject().catch((error: unknown) => setImportError(errorMessage(error)));
        }}
        onImportFromSlack={() => setSlackDialogOpen(true)}
        onChangeFolder={(changed) => {
          changeProjectFolder(changed).catch((error: unknown) =>
            setImportError(errorMessage(error)),
          );
        }}
        onShowFolders={setFoldersProject}
        onRemove={(removed) => {
          removeProject(removed).catch((error: unknown) =>
            showError('Cannot remove the project', error),
          );
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <SidebarInset className="min-w-0">
        {/* Replaces the native title bar; dragging it moves the window. With the sidebar
            collapsed, the padding clears the macOS traffic lights. */}
        <header className="flex h-9 shrink-0 items-center gap-2 border-b px-2 text-xs font-medium [-webkit-app-region:drag] group-has-data-[collapsible=offcanvas]/sidebar-wrapper:pl-20">
          <SidebarTrigger className="[-webkit-app-region:no-drag]" />
          Agent Orchestrator
          {project && <span className="text-muted-foreground">{project.name}</span>}
          {project && (
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto gap-1 [-webkit-app-region:no-drag]"
              title="Your actions in this project"
              onClick={() => openWorkLog(false)}
            >
              <HistoryIcon />
              Work log
            </Button>
          )}
          {project && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="[-webkit-app-region:no-drag]"
              title="Summarize your work for the daily"
              onClick={() => openWorkLog(true)}
            >
              <SparklesIcon className="text-primary" />
            </Button>
          )}
        </header>

        <div className="min-h-0 flex-1">
          <TaskActionsContext.Provider value={actions}>
            {renderCanvas()}
          </TaskActionsContext.Provider>
        </div>

        <footer className="flex h-6 shrink-0 items-center gap-3 border-t px-3 text-[11px] text-muted-foreground">
          {project && (
            <span className="min-w-0 truncate" title={project.path}>
              {project.path}
            </span>
          )}
          <span>{tasks?.length ?? 0} tasks</span>
          <span>{doneCount} done</span>
        </footer>
      </SidebarInset>

      {review && planTaskId && projectId && (
        <PlanViewDialog
          projectId={projectId}
          taskId={planTaskId}
          run={runs[planTaskId]}
          chats={taskChats[planTaskId]}
          prerequisites={prerequisites}
          onOpenPrerequisite={openPrerequisite}
          previousTaskId={review.previous?.queue[review.previous.index]}
          onBack={() => setReview(review.previous ?? null)}
          onClose={() => setReview(null)}
          onResearch={actions.research}
          onShowHistory={setHistoryTaskId}
          walk={
            review.queue.length > 1
              ? { index: review.index, total: review.queue.length, onMove: moveReview }
              : undefined
          }
        />
      )}

      {historyTaskId && projectId && (
        <TaskHistoryDialog
          projectId={projectId}
          taskId={historyTaskId}
          title={taskTitle(historyTaskId)}
          onShowChanges={(mergeCommit) => setChanges({ taskId: historyTaskId, mergeCommit })}
          onClose={() => setHistoryTaskId(null)}
        />
      )}

      {workLogOpen && project && (
        <WorkLogDialog
          projectId={project.id}
          projectName={project.name}
          onShowChanges={(taskId, mergeCommit) => setChanges({ taskId, mergeCommit })}
          canFocus={canFocus}
          onFocus={focusOnCanvas}
          recapOnOpen={workLogRecap}
          onClose={() => setWorkLogOpen(false)}
        />
      )}

      {/* After the history, the plan view and the work log, so it opens above them. */}
      {changes && projectId && (
        <ChangesViewDialog
          projectId={projectId}
          taskId={changes.taskId}
          mergeCommit={changes.mergeCommit}
          mergeRefusal={mergeRefusal(changes.taskId)}
          title={taskTitle(changes.taskId)}
          onClose={() => setChanges(null)}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          onSettingsChange={(settings) => setGraphLayout(settings.graphLayout)}
        />
      )}
      {askTaskId !== null && shownAsk && (
        <AskDialog
          taskId={askTaskId}
          ask={shownAsk}
          onAnswer={actions.answerAsk}
          onClose={() => setAskTaskId(null)}
        />
      )}
      {foldersProject && (
        <ApprovedFoldersDialog project={foldersProject} onClose={() => setFoldersProject(null)} />
      )}
      {slackDialogOpen && (
        <SlackImportDialog
          onImport={(threadUrl) => {
            importFromSlack(threadUrl).catch((error: unknown) =>
              setImportError(errorMessage(error)),
            );
          }}
          onClose={() => setSlackDialogOpen(false)}
        />
      )}

      {chat && project && (
        <ChatDialog
          projectId={project.id}
          projectName={project.name}
          target={chat}
          onClose={closeChat}
        />
      )}
    </SidebarProvider>
  );
}
