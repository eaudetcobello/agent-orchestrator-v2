import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ConnectorReport } from '../shared/types';
import { ReportSummary } from './SettingsDialog';

const NO_COUNTS: ConnectorReport['counts'] = {
  connected: 0,
  'needs-auth': 0,
  failed: 0,
  pending: 0,
  disabled: 0,
  missing: 0,
  timeout: 0,
};

function report(overrides: Partial<ConnectorReport>): ConnectorReport {
  return {
    checkedAt: '2026-12-11T15:04:05.000Z',
    outcome: 'checked',
    statuses: [],
    counts: NO_COUNTS,
    nextStep: null,
    stale: false,
    ...overrides,
  };
}

function render(value: ConnectorReport | null): string {
  return renderToStaticMarkup(<ReportSummary report={value} />);
}

it('says when nothing has been checked yet', () => {
  expect(render(null)).toContain('Not checked yet.');
});

it('shows the time and next step for a check that found no connectors', () => {
  const html = render(
    report({ outcome: 'none-enabled', nextStep: 'No connector is turned on. Turn one on above.' }),
  );
  const time = new Date('2026-12-11T15:04:05.000Z').toLocaleTimeString();
  expect(html).toContain(`Last checked at ${time}`);
  expect(html).toContain('No connector is turned on.');
});

it('shows a new time and the counts when a repeated check finds the same result', () => {
  const counts = { ...NO_COUNTS, connected: 2, timeout: 1 };
  const first = render(report({ counts }));
  const second = render(report({ counts, checkedAt: '2026-12-11T15:09:05.000Z' }));
  expect(second).toContain('2 connected · 1 timed out');
  expect(second).not.toEqual(first);
});

it('asks for a new check when the connectors changed since the last one', () => {
  expect(render(report({ stale: true }))).toContain('Connectors changed since this check.');
});
