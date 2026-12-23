import type { MarkdownConfig } from '@lezer/markdown';

/** `![[target]]` and `![[target|size]]` embeds. */
export const embedSyntax: MarkdownConfig = {
  defineNodes: ['Embed'],
  parseInline: [
    {
      name: 'Embed',
      before: 'Image',
      parse(cx, next, pos) {
        if (next !== 33 /* ! */ || cx.char(pos + 1) !== 91 || cx.char(pos + 2) !== 91) {
          return -1;
        }
        for (let i = pos + 3; i < cx.end - 1; i++) {
          const ch = cx.char(i);
          if (ch === 10) return -1;
          if (ch === 93 /* ] */ && cx.char(i + 1) === 93) {
            const body = cx.slice(pos + 3, i);
            const target = body.split('|')[0].trim();
            if (!target) return -1;
            return cx.addElement(cx.elt('Embed', pos, i + 2));
          }
        }
        return -1;
      },
    },
  ],
};
