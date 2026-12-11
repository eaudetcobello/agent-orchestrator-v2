import { type JSX, useEffect, useState } from 'react';
import { CpuIcon, type LucideIcon, PlugIcon, SlidersHorizontalIcon } from 'lucide-react';
import {
  CLAUDE_AI_CONNECTORS,
  DEFAULT_MODEL_KINDS,
  FALLBACK_MODELS,
  GRAPH_LAYOUTS,
  MODELS,
} from '../shared/types';
import type {
  AppSettings,
  Connector,
  ConnectorReport,
  ConnectorStatus,
  DefaultModelKind,
  GraphLayout,
  Model,
} from '../shared/types';
import { Button } from './ui/button';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

type SettingsDialogProps = {
  onClose(): void;
  /** Called with the settings the main process saved after each change. */
  onSettingsChange(settings: AppSettings): void;
};

type ModelRowProps = {
  kind: DefaultModelKind;
  model: Model | null;
  onChange(kind: DefaultModelKind, model: Model | null): void;
};

const MODEL_NAMES: Record<Model, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };

const KIND_LABELS: Record<DefaultModelKind, { title: string; hint: string }> = {
  research: { title: 'Research', hint: 'Research runs of tasks on Default' },
  work: { title: 'Work', hint: 'Work runs of tasks on Default' },
  taskChat: { title: 'Task chat', hint: 'Plan, task and changes chats of tasks on Default' },
  milestoneChat: { title: 'Milestone chat', hint: 'Chats about a milestone' },
  projectChat: { title: 'Project chat', hint: 'The chat in the project root' },
  recap: { title: 'Work log summary', hint: 'The daily recap of the work log' },
};

type SectionId = 'general' | 'models' | 'connectors';

type Section = {
  id: SectionId;
  title: string;
  description: string;
  icon: LucideIcon;
};

/** The sections of the settings, in the order of the sidebar. */
const SECTIONS: Section[] = [
  {
    id: 'general',
    title: 'General',
    description: 'How the app shows your tasks.',
    icon: SlidersHorizontalIcon,
  },
  {
    id: 'models',
    title: 'Models',
    description: 'The default model of each agent. A task with its own model keeps it.',
    icon: CpuIcon,
  },
  {
    id: 'connectors',
    title: 'Connectors',
    description:
      'Enabled connectors are available to milestone pull requests. Other chats and runs request access per project. Add or remove servers with claude mcp add and claude mcp remove.',
    icon: PlugIcon,
  },
];

// The Select value of the Claude Code default, since Select values cannot be null.
const CLAUDE_DEFAULT_VALUE = 'claude-default';

// One default model choice: its label on the left, the model on the right.
function ModelRow({ kind, model, onChange }: ModelRowProps): JSX.Element {
  const label = KIND_LABELS[kind];
  // A kind with a fallback model always has a model, so it offers no Claude Code default.
  const allowsClaudeDefault = FALLBACK_MODELS[kind] === undefined;

  function handleValueChange(value: string): void {
    const chosen = value === CLAUDE_DEFAULT_VALUE ? null : (value as Model);
    onChange(kind, chosen);
  }

  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="font-medium">{label.title}</div>
        <div className="text-xs text-muted-foreground">{label.hint}</div>
      </div>
      <Select value={model ?? CLAUDE_DEFAULT_VALUE} onValueChange={handleValueChange}>
        <SelectTrigger size="sm" className="w-40" aria-label={label.title}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {allowsClaudeDefault && (
            <SelectItem value={CLAUDE_DEFAULT_VALUE}>Claude Code default</SelectItem>
          )}
          {MODELS.map((choice) => (
            <SelectItem key={choice} value={choice}>
              {MODEL_NAMES[choice]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type ModelsSectionProps = {
  defaultModels: AppSettings['defaultModels'];
  onChange(kind: DefaultModelKind, model: Model | null): void;
};

// The default model of each kind.
function ModelsSection({ defaultModels, onChange }: ModelsSectionProps): JSX.Element {
  return (
    <section className="grid gap-4">
      {DEFAULT_MODEL_KINDS.map((kind) => (
        <ModelRow key={kind} kind={kind} model={defaultModels[kind]} onChange={onChange} />
      ))}
    </section>
  );
}

const GRAPH_LAYOUT_NAMES: Record<GraphLayout, string> = {
  overlap: 'Overlap allowed',
  noOverlap: 'No overlap',
};

type GeneralSectionProps = {
  graphLayout: GraphLayout;
  onGraphLayoutChange(layout: GraphLayout): void;
};

// The settings that are not about models.
function GeneralSection({ graphLayout, onGraphLayoutChange }: GeneralSectionProps): JSX.Element {
  function handleValueChange(value: string): void {
    onGraphLayoutChange(value as GraphLayout);
  }

  return (
    <section className="grid gap-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">Graph layout</div>
          <div className="text-xs text-muted-foreground">
            Whether the arrows of the board can cross the cards
          </div>
        </div>
        <Select value={graphLayout} onValueChange={handleValueChange}>
          <SelectTrigger size="sm" className="w-40" aria-label="Graph layout">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GRAPH_LAYOUTS.map((layout) => (
              <SelectItem key={layout} value={layout}>
                {GRAPH_LAYOUT_NAMES[layout]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </section>
  );
}

const STATUS_LABELS: Record<ConnectorStatus['status'], { text: string; className: string }> = {
  connected: { text: 'Connected', className: 'text-green-600' },
  'needs-auth': { text: 'Needs sign-in', className: 'text-amber-600' },
  failed: { text: 'Failed', className: 'text-destructive' },
  pending: { text: 'No answer', className: 'text-muted-foreground' },
  disabled: { text: 'Disabled', className: 'text-muted-foreground' },
  missing: { text: 'Not found', className: 'text-amber-600' },
  timeout: { text: 'Timed out', className: 'text-amber-600' },
};

type StatusTextProps = {
  status: ConnectorStatus;
};

// How a server answered the check: its state, then its tool count once connected or its error otherwise.
function StatusText({ status }: StatusTextProps): JSX.Element {
  const label = STATUS_LABELS[status.status];
  let hint = '';
  if (status.status === 'connected') {
    hint = `${status.tools} ${status.tools === 1 ? 'tool' : 'tools'}`;
  } else if (status.error) {
    hint = status.error;
  }

  return (
    <span className="text-xs" title={hint}>
      <span className={label.className}>{label.text}</span>
      {hint && <span className="text-muted-foreground"> · {hint}</span>}
    </span>
  );
}

type ActionTextProps = {
  status: ConnectorStatus | undefined;
};

// The next step for a connector that did not connect, under its row.
function ActionText({ status }: ActionTextProps): JSX.Element | null {
  if (!status?.action) {
    return null;
  }
  return <div className="text-xs text-muted-foreground">{status.action}</div>;
}

type ConnectorRowProps = {
  connector: Connector;
  /** How the server answered the last check, if it was checked. */
  status: ConnectorStatus | undefined;
  /** For the claude.ai row, how each claude.ai connector answered the last check. */
  children?: JSX.Element[];
  onToggle(name: string, enabled: boolean): void;
};

// One connector: its name and where it runs on the left, its check result, and its switch on the right.
function ConnectorRow({ connector, status, children, onToggle }: ConnectorRowProps): JSX.Element {
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="font-medium">{connector.name}</div>
          <div className="truncate text-xs text-muted-foreground" title={connector.detail}>
            {connector.detail}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {status && <StatusText status={status} />}
          <input
            type="checkbox"
            className="size-4 accent-primary"
            aria-label={`Use ${connector.name}`}
            checked={connector.enabled}
            onChange={(event) => onToggle(connector.name, event.target.checked)}
          />
        </div>
      </div>

      <ActionText status={status} />
      {children && children.length > 0 && <div className="grid gap-1 pl-4">{children}</div>}
    </div>
  );
}

/** The non-zero counts of a report, such as "2 connected · 1 timed out". */
function countsText(report: ConnectorReport): string {
  const parts: string[] = [];
  for (const [status, count] of Object.entries(report.counts)) {
    if (count > 0) {
      const label = STATUS_LABELS[status as ConnectorStatus['status']].text.toLowerCase();
      parts.push(`${count} ${label}`);
    }
  }
  return parts.join(' · ');
}

type ReportSummaryProps = {
  /** Null before the first check. */
  report: ConnectorReport | null;
};

// When the last check ended, its counts, and what to do next. A new time shows that a check ran even when nothing else changed.
export function ReportSummary({ report }: ReportSummaryProps): JSX.Element {
  if (report === null) {
    return (
      <p className="text-xs text-muted-foreground" aria-live="polite">
        Not checked yet.
      </p>
    );
  }

  const time = new Date(report.checkedAt).toLocaleTimeString();
  const counts = countsText(report);
  return (
    <div className="grid gap-1 text-xs" aria-live="polite">
      <p>
        Last checked at {time}
        {counts && <span className="text-muted-foreground"> · {counts}</span>}
      </p>
      {report.nextStep && <p className="text-muted-foreground">{report.nextStep}</p>}
      {report.stale && (
        <p className="text-amber-600">Connectors changed since this check. Check again.</p>
      )}
    </div>
  );
}

type ConnectorsSectionProps = {
  onError(message: string | null): void;
};

// The connectors of the PR agent, each with a switch, and a button that checks how the ones turned on connect.
function ConnectorsSection({ onError }: ConnectorsSectionProps): JSX.Element {
  // Null while the connectors load.
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  // Null until the first check ends.
  const [report, setReport] = useState<ConnectorReport | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    window.electronAPI.listConnectors().then(setConnectors, (error: unknown) => {
      onError(errorMessage(error));
    });
    window.electronAPI.getConnectorReport().then(setReport, (error: unknown) => {
      onError(errorMessage(error));
    });
  }, [onError]);

  // Shows the new connectors, then the last report, which a change makes stale.
  function showToggled(saved: Connector[]): void {
    setConnectors(saved);
    window.electronAPI.getConnectorReport().then(setReport, (error: unknown) => {
      onError(errorMessage(error));
    });
  }

  function toggle(name: string, enabled: boolean): void {
    onError(null);
    window.electronAPI.setConnectorEnabled(name, enabled).then(showToggled, (error: unknown) => {
      onError(errorMessage(error));
    });
  }

  function check(): void {
    onError(null);
    setChecking(true);
    window.electronAPI
      .checkConnectors()
      .then(setReport, (error: unknown) => onError(errorMessage(error)))
      .finally(() => setChecking(false));
  }

  function userStatus(name: string): ConnectorStatus | undefined {
    return report?.statuses.find((status) => status.name === name && status.scope !== 'claudeai');
  }

  // The claude.ai row's own status: only present when the account showed no connectors.
  function claudeAiStatus(): ConnectorStatus | undefined {
    return report?.statuses.find(
      (status) => status.name === CLAUDE_AI_CONNECTORS && status.scope === 'claudeai',
    );
  }

  function claudeAiRows(): JSX.Element[] {
    const rows =
      report?.statuses.filter(
        (status) => status.scope === 'claudeai' && status.name !== CLAUDE_AI_CONNECTORS,
      ) ?? [];
    return rows.map((status) => (
      <div key={status.name} className="grid gap-0.5">
        <div className="flex items-center justify-between gap-4 text-xs">
          <span className="truncate">{status.name}</span>
          <StatusText status={status} />
        </div>
        <ActionText status={status} />
      </div>
    ));
  }

  if (connectors === null) {
    return <section />;
  }

  return (
    <section className="grid gap-4">
      {connectors.map((connector) =>
        connector.source === 'claudeai' ? (
          <ConnectorRow
            key={connector.name}
            connector={connector}
            status={claudeAiStatus()}
            onToggle={toggle}
          >
            {claudeAiRows()}
          </ConnectorRow>
        ) : (
          <ConnectorRow
            key={connector.name}
            connector={connector}
            status={userStatus(connector.name)}
            onToggle={toggle}
          />
        ),
      )}

      <div className="grid gap-2">
        <div>
          <Button size="sm" variant="outline" disabled={checking} onClick={check}>
            {checking ? 'Checking...' : 'Check connections'}
          </Button>
        </div>
        <ReportSummary report={report} />
      </div>
    </section>
  );
}

// The settings of the app, shared by every project: the sections on the left, the chosen one on the right. Each change saves at once.
export function SettingsDialog({ onClose, onSettingsChange }: SettingsDialogProps): JSX.Element {
  const [sectionId, setSectionId] = useState<SectionId>('general');
  // Null while the settings load.
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.electronAPI.getSettings().then(setSettings, (loadError: unknown) => {
      setError(errorMessage(loadError));
    });
  }, []);

  function showSaved(saved: AppSettings): void {
    setSettings(saved);
    onSettingsChange(saved);
  }

  // Shows the error of a save, then what the main process holds.
  function showSaveError(saveError: unknown): void {
    setError(errorMessage(saveError));
    window.electronAPI.getSettings().then(showSaved, console.error);
  }

  // Shows the choice at once, then shows what the main process saved, or the error.
  function changeGraphLayout(layout: GraphLayout): void {
    setError(null);
    setSettings((current) => (current === null ? current : { ...current, graphLayout: layout }));
    window.electronAPI.setGraphLayout(layout).then(showSaved, showSaveError);
  }

  // Shows the choice at once, then shows what the main process saved, or the error.
  function changeDefaultModel(kind: DefaultModelKind, model: Model | null): void {
    setError(null);
    setSettings((current) => {
      if (current === null) {
        return current;
      }
      return { ...current, defaultModels: { ...current.defaultModels, [kind]: model } };
    });

    window.electronAPI.setDefaultModel(kind, model).then(showSaved, showSaveError);
  }

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  function renderSection(): JSX.Element | null {
    if (settings === null) {
      return null;
    }
    switch (sectionId) {
      case 'general':
        return (
          <GeneralSection
            graphLayout={settings.graphLayout}
            onGraphLayoutChange={changeGraphLayout}
          />
        );
      case 'models':
        return (
          <ModelsSection defaultModels={settings.defaultModels} onChange={changeDefaultModel} />
        );
      case 'connectors':
        return <ConnectorsSection onError={setError} />;
    }
  }

  const section = SECTIONS.find((candidate) => candidate.id === sectionId) ?? SECTIONS[0];

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[28rem] gap-0 p-0 sm:max-w-2xl">
        <nav className="flex w-44 shrink-0 flex-col gap-1 border-r bg-muted/40 p-2">
          <DialogTitle className="px-2 py-1.5">Settings</DialogTitle>
          {SECTIONS.map((candidate) => {
            const Icon = candidate.icon;
            const active = candidate.id === sectionId;
            return (
              <button
                key={candidate.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
                  active && 'bg-accent font-medium',
                )}
                onClick={() => setSectionId(candidate.id)}
              >
                <Icon className="size-4" />
                {candidate.title}
              </button>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
          <DialogHeader>
            <h2 className="text-base font-medium">{section.title}</h2>
            <DialogDescription>{section.description}</DialogDescription>
          </DialogHeader>

          {renderSection()}

          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
