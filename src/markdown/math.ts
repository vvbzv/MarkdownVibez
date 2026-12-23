import type { MarkdownConfig } from '@lezer/markdown';
import type { BlockContext, InlineContext } from '@lezer/markdown';
import { documentInput } from './shared';

function findBlockMath(
  cx: BlockContext,
  line: import('@lezer/markdown').Line,
): { start: number; end: number } | null {
  if (line.next !== 36 /* $ */ || line.text.charCodeAt(line.pos + 1) !== 36) return null;
  const input = documentInput(cx);
  if (!input) return null;
  const start = cx.lineStart + line.pos;
  const doc = input.read(start, input.length);
  const relativeClose = doc.indexOf('$$', 2);
  if (relativeClose < 0) return null;
  const end = start + relativeClose + 2;
  const lineEndOffset = doc.indexOf('\n', relativeClose + 2);
  const tail = doc.slice(relativeClose + 2, lineEndOffset < 0 ? undefined : lineEndOffset);
  if (tail.trim() !== '') return null;
  return { start, end };
}

function isSpace(ch: number): boolean {
  return ch === 32 || ch === 9 || ch === 13 || ch === 10;
}

function isDigit(ch: number): boolean {
  return ch >= 48 && ch <= 57;
}

/**
 * `BlockMath`: a `$$...$$` block, single-line or spanning lines.
 * `InlineMath`: `$...$` following Pandoc's rules (no space after the opener,
 * no space before the closer, no digit right after the closer).
 */
export const mathSyntax: MarkdownConfig = {
  defineNodes: [{ name: 'BlockMath', block: true }, 'InlineMath'],
  parseBlock: [
    {
      name: 'BlockMath',
      before: 'HorizontalRule',
      parse(cx, line) {
        const range = findBlockMath(cx, line);
        if (!range) return false;
        const { start, end } = range;
        // Advance past the line holding the closing fence.
        let guard = 0;
        while (cx.lineStart + line.text.length < end && guard++ < 100000) {
          if (!cx.nextLine()) break;
        }
        cx.nextLine();
        cx.addElement(cx.elt('BlockMath', start, end));
        return true;
      },
      endLeaf(_cx, line) {
        return line.next === 36 && line.text.charCodeAt(line.pos + 1) === 36;
      },
    },
  ],
  parseInline: [
    {
      name: 'InlineMath',
      before: 'Emphasis',
      parse(cx: InlineContext, next: number, pos: number): number {
        if (next !== 36 /* $ */) return -1;
        if (cx.char(pos + 1) === 36) return -1; // handled as block math
        const afterOpen = cx.char(pos + 1);
        if (afterOpen === -1 || isSpace(afterOpen)) return -1;
        for (let i = pos + 1; i < cx.end; i++) {
          const ch = cx.char(i);
          if (ch === 10) return -1; // inline math stays on one line
          if (ch !== 36 /* $ */) continue;
          if (isSpace(cx.char(i - 1)) || isDigit(cx.char(i + 1)) || i === pos + 1) continue;
          return cx.addElement(cx.elt('InlineMath', pos, i + 1));
        }
        return -1;
      },
    },
  ],
};
