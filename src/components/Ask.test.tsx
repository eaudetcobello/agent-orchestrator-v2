import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ConnectorApprovals } from './ApprovedFoldersDialog';
import { AskCard } from './Ask';

function render(account: string | null): string {
  return renderToStaticMarkup(
    <AskCard
      ask={{
        id: 'ask',
        kind: 'connector',
        connector: 'GitHub',
        operation: 'read_issue',
        parameters: '{"number":2}',
        reason: 'Review feedback',
        account,
      }}
      onAnswer={() => {}}
    />,
  );
}

it('offers project approval only for a verified account', () => {
  const unknown = render(null);
  expect(unknown).toContain('Allow once');
  expect(unknown).toContain('Deny');
  expect(unknown).not.toContain('Always allow');
  const known = render('alice');
  expect(known).toContain('Always allow for this project');
  expect(known).toContain('alice');
  expect(known).toContain('read_issue');
  expect(known).toContain('Review feedback');
});

it('shows the account and operation next to the project revocation action', () => {
  const grant = { connector: 'GitHub', account: 'alice', operation: 'read_issue' };
  const html = renderToStaticMarkup(<ConnectorApprovals grants={[grant]} revoke={() => {}} />);
  expect(html).toContain('GitHub · read_issue');
  expect(html).toContain('alice');
  expect(html).toContain('Revoke');
});
