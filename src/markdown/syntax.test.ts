import { describe, expect, it } from 'vitest';
import { GFM, parser } from '@lezer/markdown';
import type { SyntaxNode } from '@lezer/common';
import { obsidianSyntax } from './index';

const extended = parser.configure([GFM, obsidianSyntax]);

interface Found {
  name: string;
  from: number;
  to: number;
  text: string;
}

function nodesIn(source: string, names: string | string[]): Found[] {
  const wanted = new Set(Array.isArray(names) ? names : [names]);
  const tree = extended.parse(source);
  const found: Found[] = [];
  tree.iterate({
    enter(node) {
      if (wanted.has(node.name)) {
        found.push({
          name: node.name,
          from: node.from,
          to: node.to,
          text: source.slice(node.from, node.to),
        });
      }
    },
  });
  return found;
}

function named(source: string, name: string): Found[] {
  return nodesIn(source, name);
}

function first(source: string, name: string): Found {
  const list = named(source, name);
  expect(list.length, `expected ${name} in ${JSON.stringify(source)}`).toBeGreaterThan(0);
  return list[0];
}

describe('Callout syntax', () => {
  it('parses a callout with title and body', () => {
    const source = '> [!note] My title\n> line one\n> line two\n\noutside';
    const callout = first(source, 'Callout');
    expect(callout.from).toBe(0);
    expect(callout.text).toBe('> [!note] My title\n> line one\n> line two');
    const mark = first(source, 'CalloutMark');
    expect(mark.text).toBe('[!note] My title');
    expect(callout.text).toContain('line two');
  });

  it('accepts fold markers and case-insensitive types', () => {
    expect(first('> [!Warning]- Be careful\n> body', 'CalloutMark').text).toBe(
      '[!Warning]- Be careful',
    );
    expect(first('> [!TIP]+ Expanded\n> body', 'CalloutMark').text).toBe('[!TIP]+ Expanded');
    const types = [
      'note',
      'abstract',
      'summary',
      'tldr',
      'info',
      'todo',
      'tip',
      'hint',
      'important',
      'success',
      'check',
      'done',
      'question',
      'help',
      'faq',
      'warning',
      'caution',
      'attention',
      'failure',
      'fail',
      'missing',
      'danger',
      'error',
      'bug',
      'example',
      'quote',
      'cite',
      'unknown-type',
    ];
    for (const type of types) {
      const source = `> [!${type}] Title\n> body`;
      expect(named(source, 'Callout'), `type ${type}`).toHaveLength(1);
    }
  });

  it('parses a bare callout with no title and nested callouts', () => {
    expect(first('> [!note]\n> body', 'CalloutMark').text).toBe('[!note]');
    const nested = '> [!note] Outer\n> > [!tip] Inner\n> > body';
    const callouts = named(nested, 'Callout');
    expect(callouts).toHaveLength(2);
    expect(callouts[0].text).toContain('Outer');
    expect(callouts[1].text).toContain('Inner');
  });

  it('does not treat ordinary blockquotes or links as callouts', () => {
    expect(named('> just a quote\n> more', 'Callout')).toHaveLength(0);
    expect(named('> [link](url) text', 'Callout')).toHaveLength(0);
    expect(named('> [!note no closing bracket', 'Callout')).toHaveLength(0);
    // `[!note]` must be the first thing on the line.
    expect(named('> text [!note] mid', 'Callout')).toHaveLength(0);
  });

  it('parses a callout inside a list', () => {
    const source = '- item\n  > [!info] Nested list callout\n  > body';
    expect(named(source, 'Callout')).toHaveLength(1);
  });
});

describe('Math syntax', () => {
  it('parses inline math with Pandoc rules', () => {
    const source = 'a $x^2 + y$ b';
    const math = first(source, 'InlineMath');
    expect(math.text).toBe('$x^2 + y$');
    expect(math.from).toBe(2);
    expect(first('$\\alpha$', 'InlineMath').text).toBe('$\\alpha$');
  });

  it('rejects inline near misses', () => {
    expect(named('$20-$30', 'InlineMath')).toHaveLength(0);
    expect(named('$ x$', 'InlineMath')).toHaveLength(0);
    expect(named('$x $', 'InlineMath')).toHaveLength(0);
    expect(named('$5', 'InlineMath')).toHaveLength(0);
    expect(named('$x$5', 'InlineMath')).toHaveLength(0);
    expect(named('a $x$1 b', 'InlineMath')).toHaveLength(0);
    expect(named('`$x$`', 'InlineMath')).toHaveLength(0);
    expect(named('$$\nx\n$$', 'InlineMath')).toHaveLength(0);
  });

  it('parses block math on one line and across lines', () => {
    const single = first('$$a + b$$', 'BlockMath');
    expect(single.text).toBe('$$a + b$$');
    const multi = first('before\n\n$$\nc + d\n$$\n\nafter', 'BlockMath');
    expect(multi.text).toBe('$$\nc + d\n$$');
    expect(named('before\n\n$$\nc + d\n$$\n\nafter', 'Paragraph').map((p) => p.text)).toEqual([
      'before',
      'after',
    ]);
  });

  it('does not parse unclosed or inline block math', () => {
    expect(named('$$ unclosed', 'BlockMath')).toHaveLength(0);
    expect(named('text $$x$$ more', 'BlockMath')).toHaveLength(0);
  });

  it('does not parse math inside code fences', () => {
    const source = '```\n$x$ and $$y$$\n```';
    expect(named(source, 'InlineMath')).toHaveLength(0);
    expect(named(source, 'BlockMath')).toHaveLength(0);
  });
});

describe('Comment syntax', () => {
  it('parses inline and block comments', () => {
    expect(first('before %%secret%% after', 'Comment').text).toBe('%%secret%%');
    const block = first('start\n\n%%\nhidden\nlines\n%%\n\nend', 'Comment');
    expect(block.text).toBe('%%\nhidden\nlines\n%%');
    expect(first('%%whole line%%', 'Comment').text).toBe('%%whole line%%');
  });

  it('does not parse comments inside code', () => {
    expect(named('`%% inline code %%`', 'Comment')).toHaveLength(0);
    expect(named('```\n%% fenced %%\n```', 'Comment')).toHaveLength(0);
  });

  it('does not parse an unclosed comment', () => {
    expect(named('just %% no close', 'Comment')).toHaveLength(0);
  });

  it('does not turn a line with trailing text after %% into a block comment', () => {
    const source = '%% start %% trailing';
    const comments = named(source, 'Comment');
    expect(comments).toHaveLength(1);
    expect(comments[0].text).toBe('%% start %%');
  });
});

describe('Tag syntax', () => {
  it('parses tags and nested tags', () => {
    expect(first('#tag', 'Tag').text).toBe('#tag');
    expect(first('#nested/tag-name_1', 'Tag').text).toBe('#nested/tag-name_1');
    expect(first('text #alpha and #beta', 'Tag').text).toBe('#alpha');
    expect(named('text #alpha and #beta', 'Tag').map((t) => t.text)).toEqual(['#alpha', '#beta']);
  });

  it('rejects all-digit tags', () => {
    expect(named('#123', 'Tag')).toHaveLength(0);
    expect(named('#2024/01', 'Tag').map((t) => t.text)).toEqual(['#2024/01']);
    expect(named('#12-34', 'Tag')).toHaveLength(1);
  });

  it('does not treat heading markers, URLs or code as tags', () => {
    expect(named('# Heading', 'Tag')).toHaveLength(0);
    expect(named('## Heading', 'Tag')).toHaveLength(0);
    expect(named('url#frag', 'Tag')).toHaveLength(0);
    expect(named('https://example.com/page#section', 'Tag')).toHaveLength(0);
    expect(named('`#code`', 'Tag')).toHaveLength(0);
    expect(named('```\n#fenced\n```', 'Tag')).toHaveLength(0);
    expect(named('a#b', 'Tag')).toHaveLength(0);
  });
});

describe('Footnote syntax', () => {
  it('parses footnote refs and definitions', () => {
    const source = 'Text with note[^1] here.\n\n[^1]: The definition';
    const ref = first(source, 'FootnoteRef');
    expect(ref.text).toBe('[^1]');
    expect(ref.from).toBe(source.indexOf('[^1]'));
    const def = first(source, 'FootnoteDef');
    expect(def.text).toBe('[^1]: The definition');
  });

  it('distinguishes footnote refs from links and link references', () => {
    const source = '[link](x) [^1]\n[^a]: def\n';
    expect(named(source, 'FootnoteRef').map((n) => n.text)).toEqual(['[^1]']);
    expect(named(source, 'Link')).toHaveLength(1);
    expect(named(source, 'FootnoteDef').map((n) => n.text)).toEqual(['[^a]: def']);
  });

  it('does not parse empty or spaced footnote refs', () => {
    expect(named('[] text', 'FootnoteRef')).toHaveLength(0);
    expect(named('[^] text', 'FootnoteRef')).toHaveLength(0);
    expect(named('[^a b] text', 'FootnoteRef')).toHaveLength(0);
    expect(named('`[^1]`', 'FootnoteRef')).toHaveLength(0);
  });
});

describe('Frontmatter syntax', () => {
  it('parses YAML front matter at the start of the document', () => {
    const source = '---\ntitle: Note\ntags: [a, b]\n---\nBody';
    const fm = first(source, 'Frontmatter');
    expect(fm.from).toBe(0);
    expect(fm.text).toBe('---\ntitle: Note\ntags: [a, b]\n---');
    expect(named(source, 'Paragraph').map((n) => n.text)).toEqual(['Body']);
  });

  it('parses front matter with no body', () => {
    expect(first('---\na: 1\n---', 'Frontmatter').text).toBe('---\na: 1\n---');
  });

  it('does not parse front matter away from the document start', () => {
    const source = '\n---\na: 1\n---\n';
    expect(named(source, 'Frontmatter')).toHaveLength(0);
    const after = 'paragraph\n---\na: 1\n---\n';
    expect(named(after, 'Frontmatter')).toHaveLength(0);
  });

  it('does not parse a thematic break or unclosed block as front matter', () => {
    expect(named('---\n', 'Frontmatter')).toHaveLength(0);
    expect(named('---\nno closing fence\n', 'Frontmatter')).toHaveLength(0);
    expect(named('---\n\nSome paragraph\n', 'Frontmatter')).toHaveLength(0);
  });
});

describe('Embed syntax', () => {
  it('parses image and note embeds with optional size', () => {
    const source = '![[image.png]] and ![[image.png|300]] and ![[other|300x200]]';
    const embeds = named(source, 'Embed');
    expect(embeds.map((e) => e.text)).toEqual([
      '![[image.png]]',
      '![[image.png|300]]',
      '![[other|300x200]]',
    ]);
  });

  it('does not treat wikilinks as embeds and does not parse in code', () => {
    expect(named('[[note]]', 'Embed')).toHaveLength(0);
    expect(named('`![[note]]`', 'Embed')).toHaveLength(0);
    expect(named('```\n![[note]]\n```', 'Embed')).toHaveLength(0);
    expect(named('![[ ]]', 'Embed')).toHaveLength(0);
    expect(named('![[unclosed', 'Embed')).toHaveLength(0);
  });

  it('parses embeds alongside wikilinks in paragraphs', () => {
    const source = 'See [[Note]] and ![[Note2]]';
    expect(named(source, 'Embed').map((e) => e.text)).toEqual(['![[Note2]]']);
  });
});

describe('Interactions between syntaxes', () => {
  it('keeps all syntax nodes out of fenced code', () => {
    const source = [
      '```markdown',
      '> [!note] Callout',
      '$math$ and $$block$$',
      '%%comment%%',
      '#tag',
      '[^1]: def',
      '![[embed]]',
      '```',
    ].join('\n');
    const tree = extended.parse(source);
    const names: string[] = [];
    tree.iterate({
      enter(node: { name: string }) {
        names.push(node.name);
      },
    });
    for (const forbidden of [
      'Callout',
      'InlineMath',
      'BlockMath',
      'Comment',
      'Tag',
      'FootnoteDef',
      'Embed',
    ]) {
      expect(names, `expected ${forbidden} not to appear in fenced code`).not.toContain(forbidden);
    }
  });

  it('finds multiple syntax kinds in one document with correct ranges', () => {
    const source = '# Title\n\n> [!tip] Tip\n> body #tag\n\nMath $x$ and %%c%%\n\n---\n\n[^1]\n\n[^1]: note\n';
    const tree = extended.parse(source);
    const ranges: Record<string, string[]> = {};
    tree.iterate({
      enter(node: SyntaxNode) {
        ranges[node.name] = [...(ranges[node.name] ?? []), source.slice(node.from, node.to)];
      },
    });
    expect(ranges.CalloutMark).toEqual(['[!tip] Tip']);
    expect(ranges.Tag).toEqual(['#tag']);
    expect(ranges.InlineMath).toEqual(['$x$']);
    expect(ranges.Comment).toEqual(['%%c%%']);
    expect(ranges.FootnoteRef).toEqual(['[^1]']);
    expect(ranges.FootnoteDef).toEqual(['[^1]: note']);
  });
});
