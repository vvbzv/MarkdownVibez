import type { EditorState } from '@codemirror/state';
import { readOnlyFacet } from '@atomic-editor/editor';

/**
 * Set of line numbers that should reveal raw syntax: lines overlapping a
 * selection while the editor is focused and not read-only. Empty in Reading
 * Mode so everything stays rendered.
 */
export function activeLines(state: EditorState, hasFocus: boolean): Set<number> {
  const lines = new Set<number>();
  if (!hasFocus || state.facet(readOnlyFacet)) return lines;
  const doc = state.doc;
  for (const range of state.selection.ranges) {
    const first = doc.lineAt(range.from).number;
    const last = doc.lineAt(range.to).number;
    for (let n = first; n <= last; n++) lines.add(n);
  }
  return lines;
}

/** Whether a range overlaps any active line (inclusive of line boundaries). */
export function rangeIsActive(
  state: EditorState,
  lines: Set<number>,
  from: number,
  to: number,
): boolean {
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(Math.max(from, to - 1)).number;
  for (let n = first; n <= last; n++) if (lines.has(n)) return true;
  return false;
}
