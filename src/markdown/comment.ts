import type { MarkdownConfig } from '@lezer/markdown';

import { documentInput } from './shared';

/**
 * `%%...%%` comments:
 * - a block comment (a line starting with `%%` and ending with `%%`, or a
 *   multi-line block starting with `%%` and closing at the next `%%`);
 * - inline comments inside a paragraph.
 * Code spans and fences are parsed before us, so `%%` there is never a comment.
 */
export const commentSyntax: MarkdownConfig = {
  parseBlock: [
    {
      name: 'CommentBlock',
      before: 'Blockquote',
      parse(cx, line) {
        if (line.next !== 37 /* % */ || line.text.charCodeAt(line.pos + 1) !== 37) return false;
        const start = cx.lineStart + line.pos;
        const rest = line.text.slice(line.pos);
        const single = rest.indexOf('%%', 2);
        if (single >= 0) {
          // Whole-line comment only when the closing `%%` ends the line.
          if (rest.slice(single + 2).trim() !== '') return false;
          const end = start + single + 2;
          cx.nextLine();
          cx.addElement(cx.elt('Comment', start, end));
          return true;
        }
        const input = documentInput(cx);
        if (!input) return false;
        const doc = input.read(start, input.length);
        const close = doc.indexOf('%%', 2);
        if (close < 0) return false;
        const end = start + close + 2;
        let guard = 0;
        while (cx.lineStart + line.text.length < end && guard++ < 100000) {
          if (!cx.nextLine()) break;
        }
        cx.nextLine();
        cx.addElement(cx.elt('Comment', start, end));
        return true;
      },
      endLeaf(_cx, line) {
        return line.next === 37 && line.text.charCodeAt(line.pos + 1) === 37;
      },
    },
  ],
  parseInline: [
    {
      name: 'Comment',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== 37 /* % */ || cx.char(pos + 1) !== 37) return -1;
        for (let i = pos + 2; i < cx.end - 1; i++) {
          const ch = cx.char(i);
          if (ch === 10) return -1;
          if (ch === 37 && cx.char(i + 1) === 37) {
            return cx.addElement(cx.elt('Comment', pos, i + 2));
          }
        }
        return -1;
      },
    },
  ],
};
