import gitDiffParser from 'gitdiff-parser';
import type { Change, File } from 'gitdiff-parser';
import { changesLabel } from '../shared/changes';
import type { ChangesPick, ChangesReference, LineRange, TaskChanges } from '../shared/types';
import { WORKTREES_DIR, worktreeNames } from './worktree';

/** The longest diff, in characters, sent to the agent with a message about all the changes. */
export const CHAT_DIFF_MAX = 200_000;

/** What a changes chat message carries: the label the chat shows before its text (null when nothing was picked), the context the agent gets, and whether the agent may edit the changes (true for an unmerged branch, whose worktree it edits). */
export type ChangesContext = {
  label: string | null;
  context: string;
  editable: boolean;
};

/** Reads the changes a reference names with `readChanges` (given the merge commit, or null for the unmerged branch), then builds the label and agent context of its message. */
export async function referenceContext(
  reference: ChangesReference,
  readChanges: (mergeCommit: string | null) => Promise<TaskChanges>,
): Promise<ChangesContext> {
  const mergeCommit = reference.source.kind === 'merge' ? reference.source.commit : null;
  const changes = await readChanges(mergeCommit);
  return changesContext(changes, reference.pick);
}

/** The label and agent context of a changes chat message about these changes and what the user picked in them. Throws when the picked file or lines are not in the diff. */
export function changesContext(changes: TaskChanges, pick: ChangesPick | null): ChangesContext {
  const source = sourceText(changes);
  const editable = changes.merge === null;

  if (pick === null) {
    return { label: null, context: source, editable };
  }
  if (pick.kind === 'all') {
    return {
      label: changesLabel(pick, changes.branch),
      context: `${source}\n\n${allChangesText(changes)}`,
      editable,
    };
  }

  const file = findFile(changes.diff, pick.path);
  const picked = pickedChanges(file, pick.newLines, pick.oldLines);
  if (picked.length === 0) {
    throw new Error(`The selected lines are no longer in the changes of ${pick.path}.`);
  }

  const label = changesLabel(pick, changes.branch);
  return { label, context: `${source}\n\n${selectionText(file, picked, label)}`, editable };
}

/** Which changes the message is about, where their files are, and whether the agent may edit them: the task worktree of an unmerged branch, which it edits and commits to, or the project for a merge, which it only reads. */
function sourceText(changes: TaskChanges): string {
  if (changes.merge === null) {
    const folder = `${WORKTREES_DIR}/${worktreeNames(changes.taskId, '').dir}`;
    return [
      `This message is about the changes of branch ${changes.branch}, not merged yet.`,
      `Their files are in the worktree \`${folder}\` of the project.`,
      `You may edit them: change files in that worktree only, and commit each change there on branch ${changes.branch}.`,
    ].join(' ');
  }

  const commit = changes.merge.commit.slice(0, 10);
  return [
    `This message is about the changes that merge commit ${commit} brought from branch ${changes.branch}.`,
    'They are merged: their files are in the project, and the worktree of the task is gone.',
    'You cannot edit them: describe a change instead.',
  ].join(' ');
}

/** The commits and the diff of all the changes, cut at CHAT_DIFF_MAX characters. */
function allChangesText(changes: TaskChanges): string {
  const cut = changes.diff.length > CHAT_DIFF_MAX;
  const diff = cut ? changes.diff.slice(0, CHAT_DIFF_MAX) : changes.diff;
  const commits = changes.commits.map((subject) => `- ${subject}`).join('\n');

  const parts = [
    'The user asks about all these changes.',
    '',
    'Their commits, oldest first:',
    commits || '(none)',
    '',
    'Their diff:',
    '```diff',
    diff,
    '```',
  ];
  if (cut) {
    parts.push(`The diff is cut at ${CHAT_DIFF_MAX} characters. Read the files for the rest.`);
  }

  return parts.join('\n');
}

/** The selected lines of one file, then the whole diff of the file. */
function selectionText(file: File, picked: Change[], label: string): string {
  // gitdiff-parser types a renamed file with line changes as 'modify', so the paths tell.
  const renamed = file.type !== 'add' && file.type !== 'delete' && file.oldPath !== file.newPath;
  const from = renamed ? ` (renamed from ${file.oldPath})` : '';
  const deleted = file.type === 'delete' ? ' (deleted)' : '';

  return [
    `The user selected these lines of ${filePath(file)}${from}${deleted} (${label}):`,
    '```diff',
    picked.map(diffLine).join('\n'),
    '```',
    '',
    'The whole diff of this file:',
    '```diff',
    fileDiffText(file),
    '```',
  ].join('\n');
}

/** The path a file has after the changes, or before them for a deleted file. */
function filePath(file: File): string {
  return file.type === 'delete' ? file.oldPath : file.newPath;
}

/** The file of the diff at that path. Throws when the diff has none. */
function findFile(diff: string, path: string): File {
  const files = gitDiffParser.parse(diff);
  const file = files.find((candidate) => filePath(candidate) === path);
  if (file === undefined) {
    throw new Error(`${path} is no longer in the changes.`);
  }
  return file;
}

/** The line number of a change in the new file, null for a removed line. */
function newLineNumber(change: Change): number | null {
  if (change.type === 'insert') {
    return change.lineNumber;
  }
  return change.type === 'normal' ? change.newLineNumber : null;
}

/** The line number of a change in the old file, null for an added line. */
function oldLineNumber(change: Change): number | null {
  if (change.type === 'delete') {
    return change.lineNumber;
  }
  return change.type === 'normal' ? change.oldLineNumber : null;
}

function inRange(line: number | null, range: LineRange | null): boolean {
  return line !== null && range !== null && line >= range.first && line <= range.last;
}

/** The changes of a file, in diff order, whose new line is in `newLines` or whose old line is in `oldLines`. */
function pickedChanges(
  file: File,
  newLines: LineRange | null,
  oldLines: LineRange | null,
): Change[] {
  const changes = file.hunks.flatMap((hunk) => hunk.changes);

  function isPicked(change: Change): boolean {
    return inRange(newLineNumber(change), newLines) || inRange(oldLineNumber(change), oldLines);
  }

  return changes.filter(isPicked);
}

/** One change as a unified diff line: its mark (+, - or space) then its text. */
function diffLine(change: Change): string {
  if (change.type === 'insert') {
    return `+${change.content}`;
  }
  if (change.type === 'delete') {
    return `-${change.content}`;
  }
  return ` ${change.content}`;
}

/** The unified diff of one file, rebuilt from its hunks. */
function fileDiffText(file: File): string {
  const hunks = file.hunks.map((hunk) => {
    const lines = hunk.changes.map(diffLine);
    return [hunk.content, ...lines].join('\n');
  });

  return [`--- a/${file.oldPath}`, `+++ b/${file.newPath}`, ...hunks].join('\n');
}
