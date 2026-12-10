import type { ChangesPick, LineRange } from './types';

/** "Line 12" or "Lines 12-20". */
function linesName(range: LineRange): string {
  if (range.first === range.last) {
    return `Line ${range.first}`;
  }
  return `Lines ${range.first}-${range.last}`;
}

/** The label a changes chat message starts with: all the changes of the branch, or the picked lines of a file, in the new file or in the old one when all are removed. */
export function changesLabel(pick: ChangesPick, branch: string): string {
  if (pick.kind === 'all') {
    return `All the changes of ${branch}`;
  }
  if (pick.newLines !== null) {
    return `${linesName(pick.newLines)} of ${pick.path}`;
  }
  if (pick.oldLines !== null) {
    return `Removed ${linesName(pick.oldLines).toLowerCase()} of ${pick.path}`;
  }
  return pick.path;
}
