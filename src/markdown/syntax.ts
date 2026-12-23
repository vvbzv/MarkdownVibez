import type { MarkdownConfig } from '@lezer/markdown';
import { calloutSyntax } from './callout';
import { commentSyntax } from './comment';
import { embedSyntax } from './embed';
import { footnoteSyntax } from './footnote';
import { frontmatterSyntax } from './frontmatter';
import { mathSyntax } from './math';
import { tagSyntax } from './tag';

/** Lezer Markdown extensions for Obsidian syntax. */
export const obsidianSyntax: MarkdownConfig[] = [
  calloutSyntax,
  mathSyntax,
  commentSyntax,
  tagSyntax,
  footnoteSyntax,
  frontmatterSyntax,
  embedSyntax,
];
