import type { MarkdownConfig } from '@lezer/markdown';

function isTagChar(ch: number): boolean {
  return (
    (ch >= 65 && ch <= 90) || // A-Z
    (ch >= 97 && ch <= 122) || // a-z
    (ch >= 48 && ch <= 57) || // 0-9
    ch === 95 || // _
    ch === 45 || // -
    ch === 47 // /
  );
}

function isTagStartChar(ch: number): boolean {
  return (
    (ch >= 65 && ch <= 90) ||
    (ch >= 97 && ch <= 122) ||
    (ch >= 48 && ch <= 57) ||
    ch === 95
  );
}

function canPrecedeTag(ch: number): boolean {
  return ch === -1 || ch === 10 || ch === 32 || ch === 9 || ch === 13 || ch === 40 || ch === 91 || ch === 123 || ch === 60;
}

function allDigits(text: string): boolean {
  return /^[0-9]+$/.test(text);
}

/**
 * `Tag`: `#tag`, `#nested/tag`, allowing letters, digits, `_`, `-` and `/`.
 * Not all digits, not preceded by URL/word characters (so `url#frag` is not a
 * tag), and the heading marker `# ` never matches because a tag needs a
 * non-space tag character right after `#`.
 */
export const tagSyntax: MarkdownConfig = {
  defineNodes: ['Tag'],
  parseInline: [
    {
      name: 'Tag',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== 35 /* # */) return -1;
        const before = pos > 0 ? cx.char(pos - 1) : -1;
        if (!canPrecedeTag(before)) return -1;
        const first = cx.char(pos + 1);
        if (!isTagStartChar(first)) return -1;
        let end = pos + 1;
        while (end < cx.end && isTagChar(cx.char(end))) end++;
        let body = cx.slice(pos + 1, end);
        // Trim trailing slashes: `#tag/` is the tag `#tag`.
        while (body.endsWith('/')) {
          body = body.slice(0, -1);
          end--;
        }
        if (!body || allDigits(body)) return -1;
        return cx.addElement(cx.elt('Tag', pos, end));
      },
    },
  ],
};
