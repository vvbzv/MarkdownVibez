import type { MarkdownConfig } from '@lezer/markdown';

/** Matches a footnote definition line: `[^id]: text`. */
export const FOOTNOTE_DEF_RE = /^\[\^[^\]\s]+\]:/;

/** `[^id]` references and `[^id]: text` definitions. */
export const footnoteSyntax: MarkdownConfig = {
  defineNodes: ['FootnoteRef', { name: 'FootnoteDef', block: true }],
  parseBlock: [
    {
      name: 'FootnoteDef',
      before: 'LinkReference',
      parse(cx, line) {
        if (line.next !== 91 /* [ */ || line.text.charCodeAt(line.pos + 1) !== 94 /* ^ */) {
          return false;
        }
        if (!FOOTNOTE_DEF_RE.test(line.text.slice(line.pos))) return false;
        const from = cx.lineStart + line.pos;
        const to = cx.lineStart + line.text.length;
        cx.nextLine();
        cx.addElement(cx.elt('FootnoteDef', from, to));
        return true;
      },
      endLeaf(_cx, line) {
        return line.next === 91 && line.text.charCodeAt(line.pos + 1) === 94;
      },
    },
  ],
  parseInline: [
    {
      name: 'FootnoteRef',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== 91 /* [ */ || cx.char(pos + 1) !== 94 /* ^ */) return -1;
        for (let i = pos + 2; i < cx.end; i++) {
          const ch = cx.char(i);
          if (ch === 93 /* ] */) {
            if (i === pos + 2) return -1;
            return cx.addElement(cx.elt('FootnoteRef', pos, i + 1));
          }
          if (ch === 10 || ch === 32 || ch === 9 || ch === 91 || ch === 93) return -1;
        }
        return -1;
      },
    },
  ],
};
