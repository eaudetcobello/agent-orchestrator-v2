import { type JSX, useEffect, useState } from 'react';
import { CpuIcon, type LucideIcon, SlidersHorizontalIcon } from 'lucide-react';
import { DEFAULT_MODEL_KINDS, FALLBACK_MODELS, GRAPH_LAYOUTS, MODELS } from '../shared/types';
import type { AppSettings, DefaultModelKind, GraphLayout, Model } from '../shared/types';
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

type SectionId = 'general' | 'models';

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
