// Obsidian-style link parsing, resolution and rewriting on raw Markdown text.
// Rewrites only replace the target span of a link; every other byte is left alone.

import { basename, dirname, isNoteName, normalizePath, relativePath } from './paths';
import type { WorkspacePath } from './types';

export interface LinkRecord {
  kind: 'wikilink' | 'markdown';
  embed: boolean;
  /** Span of the whole link in the note text. */
  start: number;
  end: number;
  /** Target as written, trimmed; for markdown links this excludes any `#fragment`. */
  target: string;
  /** Span of `target` inside the text, for a minimal replacement. */
  targetStart: number;
  targetEnd: number;
  hasPath: boolean;
  /** Markdown only: the link path was wrapped in `<...>`. */
  angle: boolean;
  /** Markdown only: the link path started with `./`. */
  dotSlash: boolean;
}

interface Range {
  start: number;
  end: number;
}

/** Inline code span ranges within a single line; links never touch code. */
function inlineCodeRanges(line: string): Range[] {
  const ranges: Range[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] !== '`') {
      i++;
      continue;
    }
    let run = 0;
    while (i + run < line.length && line[i + run] === '`') run++;
    const close = findBacktickRun(line, i + run, run);
    if (close === -1) {
      i += run;
      continue;
    }
    ranges.push({ start: i, end: close + run });
    i = close + run;
  }
  return ranges;
}

function findBacktickRun(line: string, from: number, len: number): number {
  let i = from;
  while (i < line.length) {
    if (line[i] !== '`') {
      i++;
      continue;
    }
    let run = 0;
    while (i + run < line.length && line[i + run] === '`') run++;
    if (run === len) return i;
    i += run;
  }
  return -1;
}

function inRanges(ranges: Range[], pos: number): boolean {
  for (const r of ranges) {
    if (pos >= r.start && pos < r.end) return true;
    if (r.start > pos) break;
  }
  return false;
}

/** Find every wikilink, embed and inline markdown link on one line (outside inline code). */
export function findLinks(line: string): LinkRecord[] {
  const skipped = inlineCodeRanges(line);
  const links: LinkRecord[] = [];

  // Wikilinks and embeds: `![[target#heading|label]]`, `[[target]]`.
  const wiki = /!?\[\[([^\]\n]+?)\]\]/g;
  for (let m = wiki.exec(line); m !== null; m = wiki.exec(line)) {
    const start = m.index;
    if (inRanges(skipped, start)) continue;
    const innerStart = start + m[0].indexOf('[[') + 2;
    const inner = m[1];
    const pipe = inner.indexOf('|');
    const beforePipe = pipe === -1 ? inner : inner.slice(0, pipe);
    const hash = beforePipe.indexOf('#');
    const rawTarget = hash === -1 ? beforePipe : beforePipe.slice(0, hash);
    const lead = rawTarget.length - rawTarget.trimStart().length;
    // In tables the pipe is escaped as `\|`; the backslash is not part of the target.
    const trimmed = rawTarget.trimEnd();
    const target = trimmed.endsWith('\\') ? trimmed.slice(0, -1) : trimmed;
    const targetStart = innerStart + lead;
    const targetEnd = targetStart + target.length;
    if (target === '') continue;
    links.push({
      kind: 'wikilink',
      embed: m[0].startsWith('!'),
      start,
      end: start + m[0].length,
      target,
      targetStart,
      targetEnd,
      hasPath: target.includes('/'),
      angle: false,
      dotSlash: false,
    });
  }

  // Inline markdown links: `[text](url)`, `![alt](url)`, optional `<url>` and title.
  const md = /!?\[([^\]\n]*)\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+("[^"\n]*"|'[^'\n]*'))?\s*\)/g;
  for (let m = md.exec(line); m !== null; m = md.exec(line)) {
    const start = m.index;
    if (inRanges(skipped, start)) continue;
    const rawUrl = m[2];
    const angle = rawUrl.startsWith('<') && rawUrl.endsWith('>');
    const urlStartInMatch = m[0].indexOf(rawUrl);
    const url = angle ? rawUrl.slice(1, -1) : rawUrl;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) || url.startsWith('#') || url.startsWith('/')) continue;
    const hash = url.indexOf('#');
    const pathPart = hash === -1 ? url : url.slice(0, hash);
    if (pathPart === '') continue;
    const dotSlash = pathPart.startsWith('./');
    const target = dotSlash ? pathPart.slice(2) : pathPart;
    const targetStart = start + urlStartInMatch + (angle ? 1 : 0) + (dotSlash ? 2 : 0);
    links.push({
      kind: 'markdown',
      embed: m[0].startsWith('!'),
      start,
      end: start + m[0].length,
      target,
      targetStart,
      targetEnd: targetStart + target.length,
      hasPath: target.includes('/'),
      angle,
      dotSlash,
    });
  }

  links.sort((a, b) => a.start - b.start);
  return links;
}

export interface NoteLink {
  /** 1-based line number. */
  line: number;
  /** The line's text without its line ending. */
  lineText: string;
  link: LinkRecord;
}

export interface LineChunk {
  /** 1-based line number. */
  line: number;
  content: string;
  eol: string;
  /** True when inside a fenced code block (including the fence lines). */
  fenced: boolean;
}

/** Split text into lines, preserving each line's exact ending and tracking fenced code. */
export function splitLinesWithFences(text: string): LineChunk[] {
  const chunks: LineChunk[] = [];
  let fence: { char: string; len: number } | null = null;
  let pos = 0;
  let lineNo = 1;
  while (pos < text.length) {
    let lineEnd = pos;
    while (lineEnd < text.length && text[lineEnd] !== '\n' && text[lineEnd] !== '\r') lineEnd++;
    const content = text.slice(pos, lineEnd);
    let eolEnd = lineEnd;
    if (text[eolEnd] === '\r' && text[eolEnd + 1] === '\n') eolEnd += 2;
    else if (eolEnd < text.length) eolEnd += 1;
    const eol = text.slice(lineEnd, eolEnd);
    let fenced = false;
    if (fence) {
      fenced = true;
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(content);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) fence = null;
    } else {
      const open = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(content);
      if (open) {
        fence = { char: open[1][0], len: open[1].length };
        fenced = true;
      }
    }
    chunks.push({ line: lineNo, content, eol, fenced });
    pos = eolEnd;
    lineNo++;
  }
  return chunks;
}

/** Every link in a note with its 1-based line number, ignoring fenced code and inline code. */
export function findNoteLinks(text: string): NoteLink[] {
  const out: NoteLink[] = [];
  for (const chunk of splitLinesWithFences(text)) {
    if (chunk.fenced) continue;
    for (const link of findLinks(chunk.content)) {
      out.push({ line: chunk.line, lineText: chunk.content, link });
    }
  }
  return out;
}

function noteStemLower(path: string): string {
  const name = basename(path);
  return (isNoteName(name) ? name.slice(0, -3) : name).toLowerCase();
}

function rankCandidates(candidates: WorkspacePath[], fromPath: string): WorkspacePath | null {
  if (candidates.length === 0) return null;
  const fromDir = dirname(fromPath);
  let best = candidates[0];
  let bestSame = dirname(best) === fromDir;
  for (const c of candidates.slice(1)) {
    const same = dirname(c) === fromDir;
    if (same !== bestSame) {
      if (same) {
        best = c;
        bestSame = true;
      }
      continue;
    }
    if (c.length !== best.length) {
      if (c.length < best.length) best = c;
      continue;
    }
    if (c < best) best = c;
  }
  return best;
}

/** Resolve a wikilink/embed target (`#heading`, `|label` already stripped) against workspace paths. */
export function resolveWikiTarget(
  target: string,
  fromPath: string,
  paths: readonly WorkspacePath[],
): WorkspacePath | null {
  const t = target.trim();
  if (t === '') return null;
  const lower = t.toLowerCase();
  const candidates: WorkspacePath[] = [];

  if (t.includes('/')) {
    const clean = normalizePath(t);
    if (clean === null) return null;
    const cleanLower = clean.toLowerCase();
    const fromDir = dirname(fromPath).toLowerCase();
    for (const p of paths) {
      const pLower = p.toLowerCase();
      const stemLower = pLower.endsWith('.md') ? pLower.slice(0, -3) : pLower;
      if (stemLower === cleanLower || pLower === cleanLower) {
        candidates.push(p);
        continue;
      }
      // Path targets may also be written relative to the linking note's folder.
      if (fromDir !== '') {
        const rel = `${fromDir}/${cleanLower}`;
        if (stemLower === rel || pLower === rel) candidates.push(p);
      }
    }
    return rankCandidates(candidates, fromPath);
  }

  for (const p of paths) {
    if (noteStemLower(p) === lower) {
      candidates.push(p);
      continue;
    }
    // Attachments (and notes written with `.md`) match by full file name.
    if (basename(p).toLowerCase() === lower) candidates.push(p);
  }
  return rankCandidates(candidates, fromPath);
}

/** Resolve an inline markdown link path (relative to the linking note's folder). */
export function resolveMarkdownTarget(
  target: string,
  fromPath: string,
  paths: readonly WorkspacePath[],
): WorkspacePath | null {
  const clean = normalizePath(`${dirname(fromPath)}/${target}`);
  if (clean === null) return null;
  const lower = clean.toLowerCase();
  for (const p of paths) {
    const pLower = p.toLowerCase();
    if (pLower === lower) return p;
    if (pLower.endsWith('.md') && pLower.slice(0, -3) === lower) return p;
  }
  return null;
}

/** Resolve any link record from a note; returns the workspace path it points at. */
export function resolveLinkRecord(
  link: LinkRecord,
  fromPath: string,
  paths: readonly WorkspacePath[],
): WorkspacePath | null {
  return link.kind === 'wikilink'
    ? resolveWikiTarget(link.target, fromPath, paths)
    : resolveMarkdownTarget(link.target, fromPath, paths);
}

/** True when `path` is `root` itself or inside the folder `root`. */
export function isWithin(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

export interface MoveMapping {
  from: WorkspacePath;
  to: WorkspacePath;
}

function movedPath(resolvedPath: string, mapping: MoveMapping): string {
  return mapping.to + resolvedPath.slice(mapping.from.length);
}

/**
 * Compute the new target text for a link in a note that is at `newNotePath` (after a move).
 * Returns null when the link stays as written. Preserves the link's form: bare vs
 * path-qualified, `.md` suffix, `./`, fragment and label untouched (they are outside the span).
 */
export function computeLinkRewrite(
  link: LinkRecord,
  notePath: WorkspacePath,
  newNotePath: WorkspacePath,
  resolvedPath: WorkspacePath,
  mapping: MoveMapping,
): string | null {
  const moved = isWithin(resolvedPath, mapping.from);
  if (link.kind === 'wikilink') {
    if (!moved) return null;
    const newTargetPath = movedPath(resolvedPath, mapping);
    const newIsNote = isNoteName(basename(newTargetPath));
    const hadMd = link.target.toLowerCase().endsWith('.md');
    let replacement: string;
    if (link.hasPath) {
      replacement = newIsNote && !hadMd ? newTargetPath.slice(0, -3) : newTargetPath;
    } else {
      const name = basename(newTargetPath);
      replacement = newIsNote && !hadMd ? name.slice(0, -3) : name;
    }
    return replacement === link.target ? null : replacement;
  }

  const targetPath = moved ? movedPath(resolvedPath, mapping) : resolvedPath;
  if (!moved && notePath === newNotePath) return null;
  const rel = relativePath(dirname(newNotePath), targetPath);
  let replacement = rel;
  if (link.target.includes('%')) replacement = encodeURI(replacement);
  return replacement === link.target ? null : replacement;
}

/**
 * Rewrite all links in `text` that are affected by `mapping`. Only target spans change;
 * everything else, including BOM, CRLF or mixed line endings, is byte-identical.
 */
export function rewriteLinksInText(
  text: string,
  notePath: WorkspacePath,
  newNotePath: WorkspacePath,
  pathsBefore: readonly WorkspacePath[],
  mapping: MoveMapping,
): string {
  let out = '';
  for (const chunk of splitLinesWithFences(text)) {
    if (chunk.fenced) {
      out += chunk.content + chunk.eol;
      continue;
    }
    const links = findLinks(chunk.content);
    let content = chunk.content;
    for (let i = links.length - 1; i >= 0; i--) {
      const link = links[i];
      const resolved = resolveLinkRecord(link, notePath, pathsBefore);
      if (resolved === null) continue;
      const replacement = computeLinkRewrite(link, notePath, newNotePath, resolved, mapping);
      if (replacement === null) continue;
      content = content.slice(0, link.targetStart) + replacement + content.slice(link.targetEnd);
    }
    out += content + chunk.eol;
  }
  return out;
}
