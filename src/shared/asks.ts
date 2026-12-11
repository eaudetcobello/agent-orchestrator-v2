import type { Ask } from './types';

/** One line that says what an agent asks, such as "Asks for /repos/api" or "Asks: Which library?". */
export function askSummary(ask: Ask): string {
  if (ask.kind === 'connector') {
    return `Requests ${ask.connector} · ${ask.operation}`;
  }
  if (ask.kind === 'folder') {
    return `Asks for ${ask.path}`;
  }

  const [first, ...others] = ask.questions;
  const more = others.length === 0 ? '' : ` (+${others.length} more)`;
  return `Asks: ${first?.question ?? 'a question'}${more}`;
}
