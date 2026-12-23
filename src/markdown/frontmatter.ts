import type { MarkdownConfig } from '@lezer/markdown';
import { documentInput } from './shared';

/**
 * `Frontmatter`: `---` YAML at the very start of the document up to the next
 * `---` line. A `---` anywhere else stays a thematic break / setext underline.
 */
export const frontmatterSyntax: MarkdownConfig = {
  defineNodes: [{ name: 'Frontmatter', block: true }],
  parseBlock: [
    {
      name: 'Frontmatter',
      before: 'LinkReference',
      parse(cx, line) {
        if (cx.lineStart !== 0 || line.next !== 45 /* - */) return false;
        if (line.text.trimEnd() !== '---') return false;
        const input = documentInput(cx);
        if (!input) return false;
        const doc = input.read(0, input.length);
        const afterOpen = doc.indexOf('\n');
        if (afterOpen < 0) return false;
        let search = afterOpen + 1;
        for (;;) {
          const lineEnd = doc.indexOf('\n', search);
          const text = (lineEnd < 0 ? doc.slice(search) : doc.slice(search, lineEnd)).trimEnd();
          if (text === '---') {
            const end = lineEnd < 0 ? doc.length : lineEnd;
            while (cx.lineStart + line.text.length < end) {
              if (!cx.nextLine()) break;
            }
            cx.nextLine();
            cx.addElement(cx.elt('Frontmatter', 0, end));
            return true;
          }
          if (lineEnd < 0) return false;
          search = lineEnd + 1;
        }
      },
    },
  ],
};
