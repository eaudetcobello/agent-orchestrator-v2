import { type JSX, useEffect, useState } from 'react';
import { MODELS } from '../shared/types';
import type { AppSettings, Model, ModelKind } from '../shared/types';
import { errorMessage } from '@/lib/errors';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

type SettingsDialogProps = {
  onClose(): void;
};

type ModelRowProps = {
  kind: ModelKind;
  model: Model | null;
  onChange(kind: ModelKind, model: Model | null): void;
};

const MODEL_NAMES: Record<Model, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };

const KIND_LABELS: Record<ModelKind, { title: string; hint: string }> = {
  research: { title: 'Research model', hint: 'Research runs and chats' },
  work: { title: 'Work model', hint: 'Work runs' },
};

// The Select value of the Claude Code default, since Select values cannot be null.
const CLAUDE_DEFAULT_VALUE = 'claude-default';

// One default model choice: its label on the left, the model on the right.
function ModelRow({ kind, model, onChange }: ModelRowProps): JSX.Element {
  const label = KIND_LABELS[kind];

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
          <SelectItem value={CLAUDE_DEFAULT_VALUE}>Claude Code default</SelectItem>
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

// The settings of the app, shared by every project. Each change saves at once.
export function SettingsDialog({ onClose }: SettingsDialogProps): JSX.Element {
  // Null while the settings load.
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.electronAPI.getSettings().then(setSettings, (loadError: unknown) => {
      setError(errorMessage(loadError));
    });
  }, []);

  // Shows the choice at once, then shows what the main process saved, or the error.
  function changeDefaultModel(kind: ModelKind, model: Model | null): void {
    setError(null);
    setSettings((current) => {
      if (current === null) {
        return current;
      }
      return { ...current, defaultModels: { ...current.defaultModels, [kind]: model } };
    });

    window.electronAPI.setDefaultModel(kind, model).then(setSettings, (saveError: unknown) => {
      setError(errorMessage(saveError));
      window.electronAPI.getSettings().then(setSettings, console.error);
    });
  }

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  const kinds: ModelKind[] = ['research', 'work'];

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Shared by every project. Changes save at once.</DialogDescription>
        </DialogHeader>

        <section className="grid gap-3">
          <div>
            <h3 className="text-xs font-medium text-muted-foreground uppercase">Default models</h3>
            <p className="text-xs text-muted-foreground">
              Used by every task whose model is Default.
            </p>
          </div>
          {settings &&
            kinds.map((kind) => (
              <ModelRow
                key={kind}
                kind={kind}
                model={settings.defaultModels[kind]}
                onChange={changeDefaultModel}
              />
            ))}
        </section>

        {error && <p className="text-xs text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
