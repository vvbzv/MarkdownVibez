import type { MarkdownConfig } from '@lezer/markdown';
import type { BlockContext, Line } from '@lezer/markdown';

/** Matches a callout's first line content after the blockquote marker. */
export const CALLOUT_MARKER_RE = /^\[!([A-Za-z][A-Za-z0-9_-]*)\]([+-]?)(?:[ \t]+(.*?))?[ \t]*$/;

/**
 * `Callout`: a blockquote whose first line is `[!type]`, optionally followed
 * by `-`/`+` (fold) and a title. `CalloutMark` covers that first-line marker
 * (including the title) so the preview can replace it with the callout header.
 */
export const calloutSyntax: MarkdownConfig = {
  defineNodes: [
    {
      name: 'Callout',
      block: true,
      composite(cx: BlockContext, line: Line): boolean {
        if (line.next !== 62 /* > */) return false;
        line.markers.push(
          cx.elt('QuoteMark', cx.lineStart + line.pos, cx.lineStart + line.pos + 1),
        );
        const after = line.text.charCodeAt(line.pos + 1) === 32 ? 2 : 1;
        line.moveBase(line.pos + after);
        return true;
      },
    },
    'CalloutMark',
  ],
  parseBlock: [
    {
      name: 'Callout',
      before: 'Blockquote',
      parse(cx, line) {
        if (line.next !== 62 /* > */) return false;
        const size = line.text.charCodeAt(line.pos + 1) === 32 ? 2 : 1;
        const contentStart = line.pos + size;
        const content = line.text.slice(contentStart).trim();
        if (!CALLOUT_MARKER_RE.test(content)) return false;
        cx.startComposite('Callout', line.pos);
        cx.addElement(cx.elt('QuoteMark', cx.lineStart + line.pos, cx.lineStart + line.pos + 1));
        cx.addElement(
          cx.elt('CalloutMark', cx.lineStart + contentStart, cx.lineStart + line.text.length),
        );
        line.moveBase(line.text.length);
        return null;
      },
    },
  ],
};
