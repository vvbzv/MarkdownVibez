import { describe, expect, it } from 'vitest';
import { createFakeFs } from './fake-fs';
import { parseDiskText, serializeDiskText } from './format';
import { openWorkspace } from './workspace';
import type { WorkspaceApi } from './types';

async function open(files: Record<string, string | Uint8Array>, folders: string[] = []): Promise<{
  ws: WorkspaceApi;
  fs: ReturnType<typeof createFakeFs>;
}> {
  const fs = createFakeFs({ files, folders });
  const ws = await openWorkspace(fs);
  return { ws, fs };
}

async function expectReject(p: Promise<unknown>, pattern: RegExp): Promise<void> {
  await expect(p).rejects.toThrow(pattern);
}

describe('format: BOM and line endings', () => {
  const cases: {
    name: string;
    disk: string;
    bom: boolean;
    eol: '\n' | '\r\n';
    text: string;
  }[] = [
    { name: 'plain LF', disk: 'a\nb\n', bom: false, eol: '\n', text: 'a\nb\n' },
    { name: 'plain CRLF', disk: 'a\r\nb\r\n', bom: false, eol: '\r\n', text: 'a\nb\n' },
    { name: 'BOM LF', disk: '\uFEFFa\nb\n', bom: true, eol: '\n', text: 'a\nb\n' },
    { name: 'BOM CRLF', disk: '\uFEFFa\r\nb\r\n', bom: true, eol: '\r\n', text: 'a\nb\n' },
    { name: 'mixed, CRLF dominant', disk: 'a\r\nb\r\nc\n', bom: false, eol: '\r\n', text: 'a\nb\nc\n' },
    { name: 'mixed, LF dominant', disk: 'a\r\nb\nc\n', bom: false, eol: '\n', text: 'a\nb\nc\n' },
    { name: 'BOM mixed', disk: '\uFEFFa\r\nb\nc\r\n', bom: true, eol: '\r\n', text: 'a\nb\nc\n' },
    { name: 'empty', disk: '', bom: false, eol: '\n', text: '' },
    { name: 'lone CR normalized', disk: 'a\rb\r', bom: false, eol: '\n', text: 'a\nb\n' },
  ];

  it.each(cases)('$name parses to expected format and editor text', (c) => {
    const parsed = parseDiskText(c.disk);
    expect(parsed.format).toEqual({ bom: c.bom, eol: c.eol });
    expect(parsed.text).toBe(c.text);
  });

  it.each(cases.filter((c) => !c.name.includes('mixed') && c.name !== 'lone CR normalized'))(
    '$name round-trips byte-exactly',
    (c) => {
      const parsed = parseDiskText(c.disk);
      expect(serializeDiskText(parsed.text, parsed.format)).toBe(c.disk);
    },
  );

  it('mixed endings serialize with the dominant ending and original BOM', () => {
    const parsed = parseDiskText('\uFEFFa\r\nb\nc\r\n');
    expect(serializeDiskText(parsed.text, parsed.format)).toBe('\uFEFFa\r\nb\r\nc\r\n');
  });
});

describe('reading and saving notes', () => {
  it('reads BOM/CRLF notes as LF text without BOM and keeps diskText exact', async () => {
    const disk = '\uFEFF# Title\r\n\r\nBody\r\n';
    const { ws } = await open({ 'Note.md': disk });
    const opened = await ws.readNote('Note.md');
    expect(opened.path).toBe('Note.md');
    expect(opened.text).toBe('# Title\n\nBody\n');
    expect(opened.diskText).toBe(disk);
  });

  it('saving restores the original BOM and CRLF and returns new diskText', async () => {
    const { ws, fs } = await open({ 'Note.md': '\uFEFFline one\r\nline two\r\n' });
    const opened = await ws.readNote('Note.md');
    const res = await ws.saveNote('Note.md', `${opened.text}line three\n`, opened.diskText);
    expect(res).toEqual({ ok: true, diskText: '\uFEFFline one\r\nline two\r\nline three\r\n' });
    expect(fs.readText('Note.md')).toBe('\uFEFFline one\r\nline two\r\nline three\r\n');
  });

  it('saving unchanged text writes identical bytes', async () => {
    const disk = '\uFEFFa\r\nb\r\n';
    const { ws, fs } = await open({ 'Note.md': disk });
    const opened = await ws.readNote('Note.md');
    const res = await ws.saveNote('Note.md', opened.text, opened.diskText);
    expect(res).toEqual({ ok: true, diskText: disk });
    expect(fs.readText('Note.md')).toBe(disk);
  });

  it('opening and reading a note never writes to disk', async () => {
    const { ws, fs } = await open({ 'Note.md': 'a\r\nb\r\n', 'Other.md': 'x' });
    await ws.readNote('Note.md');
    await ws.readNote('Other.md');
    expect(fs.writes).toEqual([]);
  });

  it('saveNote returns conflict without writing when disk changed', async () => {
    const { ws, fs } = await open({ 'Note.md': 'original' });
    const opened = await ws.readNote('Note.md');
    fs.putFile('Note.md', 'changed elsewhere');
    const res = await ws.saveNote('Note.md', 'mine', opened.diskText);
    expect(res).toEqual({ ok: false, reason: 'changed-on-disk', diskText: 'changed elsewhere' });
    expect(fs.readText('Note.md')).toBe('changed elsewhere');
    expect(fs.writes).toEqual([]);
  });

  it('saveNote returns missing when the file was deleted', async () => {
    const { ws } = await open({ 'Note.md': 'original' });
    const opened = await ws.readNote('Note.md');
    await ws.remove('Note.md');
    expect(await ws.saveNote('Note.md', 'mine', opened.diskText)).toEqual({ ok: false, reason: 'missing' });
  });

  it('forceSaveNote overwrites changed disk content and keeps format', async () => {
    const { ws, fs } = await open({ 'Note.md': '\uFEFFold\r\n' });
    await ws.readNote('Note.md');
    fs.putFile('Note.md', '\uFEFFchanged\r\n');
    const diskText = await ws.forceSaveNote('Note.md', 'mine\n');
    expect(diskText).toBe('\uFEFFmine\r\n');
    expect(fs.readText('Note.md')).toBe('\uFEFFmine\r\n');
  });

  it('forceSaveNote uses LF and no BOM for a brand new note', async () => {
    const { ws, fs } = await open({});
    const diskText = await ws.forceSaveNote('New.md', 'a\nb');
    expect(diskText).toBe('a\nb');
    expect(fs.readText('New.md')).toBe('a\nb');
  });
});

describe('tree', () => {
  it('lists folders first then files, case-insensitive alphabetical, and skips dot names', async () => {
    const { ws } = await open({
      'zeta.md': '',
      'Alpha.md': '',
      'beta.md': '',
      'notes/b.md': '',
      'notes/a.md': '',
      'notes/Deep/c.md': '',
      'assets/delta.png': '',
      '.obsidian/workspace.json': '{}',
      '.hidden.md': '',
      'notes/.secret/note.md': '',
      'README.txt': '',
    });
    const tree = ws.tree();
    expect(tree.kind).toBe('folder');
    expect(tree.path).toBe('');
    expect(tree.name).toBe('Workspace');
    if (tree.kind !== 'folder') throw new Error('root is not a folder');
    expect(tree.children.map((c) => `${c.kind}:${c.name}`)).toEqual([
      'folder:assets',
      'folder:notes',
      'note:Alpha.md',
      'note:beta.md',
      'attachment:README.txt',
      'note:zeta.md',
    ]);
    const notes = tree.children.find((c) => c.kind === 'folder' && c.name === 'notes');
    if (!notes || notes.kind !== 'folder') throw new Error('missing notes folder');
    expect(notes.children.map((c) => `${c.kind}:${c.name}`)).toEqual(['folder:Deep', 'note:a.md', 'note:b.md']);
    const assets = tree.children.find((c) => c.kind === 'folder' && c.name === 'assets');
    if (!assets || assets.kind !== 'folder') throw new Error('missing assets folder');
    expect(assets.children).toEqual([{ kind: 'attachment', name: 'delta.png', path: 'assets/delta.png' }]);
  });

  it('notePaths lists notes recursively sorted and excludes hidden and attachments', async () => {
    const { ws } = await open({
      'b.md': '',
      'A.md': '',
      'sub/c.md': '',
      'img.png': '',
      '.dot/d.md': '',
    });
    expect(ws.notePaths()).toEqual(['A.md', 'b.md', 'sub/c.md']);
  });

  it('refresh picks up external additions and removals', async () => {
    const { ws, fs } = await open({ 'a.md': 'a' });
    fs.putFile('b.md', 'b');
    await ws.remove('a.md');
    fs.putFile('a.md', 'back');
    await ws.refresh();
    expect(ws.notePaths()).toEqual(['a.md', 'b.md']);
  });
});

describe('create and remove', () => {
  it('createNote appends .md and creates in a folder', async () => {
    const { ws, fs } = await open({ 'folder/keep.md': '' });
    expect(await ws.createNote('folder', 'Ideas')).toBe('folder/Ideas.md');
    expect(fs.has('folder/Ideas.md')).toBe(true);
    expect(await ws.createNote('', 'Done.md')).toBe('Done.md');
    expect(ws.notePaths()).toContain('folder/Ideas.md');
    expect(fs.writes).toEqual(['folder/Ideas.md', 'Done.md']);
  });

  it('createFolder creates nested folders', async () => {
    const { ws, fs } = await open({});
    expect(await ws.createFolder('', 'Projects')).toBe('Projects');
    expect(await ws.createFolder('Projects', '2026')).toBe('Projects/2026');
    expect(fs.has('Projects/2026')).toBe(true);
  });

  const invalid: [string, string, RegExp][] = [
    ['empty', '', /empty/],
    ['spaces only', '   ', /empty/],
    ['slash', 'a/b', /cannot contain "\/"/],
    ['dot', '.', /cannot be/],
    ['dotdot', '..', /cannot be/],
  ];
  it.each(invalid)('createNote refuses %s name naming the path', async (_label, name, pattern) => {
    const { ws } = await open({});
    await expectReject(ws.createNote('', name), pattern);
  });
  it.each(invalid)('createFolder refuses %s name naming the path', async (_label, name, pattern) => {
    const { ws } = await open({});
    await expectReject(ws.createFolder('', name), pattern);
  });

  it('createNote refuses an existing note or folder, naming the path', async () => {
    const { ws } = await open({ 'Ideas.md': '', 'Dir/x.md': '' }, ['Dir']);
    await expectReject(ws.createNote('', 'Ideas'), /Ideas\.md/);
    await expectReject(ws.createNote('', 'Ideas.md'), /Ideas\.md/);
    await expectReject(ws.createFolder('', 'Dir'), /Dir/);
    await expectReject(ws.createNote('missing-folder', 'x'), /missing-folder/);
  });

  it('createFolder refuses an existing file name and existing folder', async () => {
    const { ws } = await open({ 'file.md': '' });
    await expectReject(ws.createFolder('', 'file.md'), /file\.md/);
    await expectReject(ws.createFolder('', 'file.md'), /already exists/);
  });

  it('remove deletes a note and a folder recursively', async () => {
    const { ws, fs } = await open({ 'a.md': '', 'Dir/b.md': '', 'Dir/Sub/c.md': '' });
    await ws.remove('a.md');
    expect(fs.has('a.md')).toBe(false);
    expect(ws.notePaths()).toEqual(['Dir/b.md', 'Dir/Sub/c.md']);
    await ws.remove('Dir');
    expect(fs.has('Dir')).toBe(false);
    expect(ws.notePaths()).toEqual([]);
    await expectReject(ws.remove('nothere.md'), /nothere\.md/);
  });
});

describe('link resolution', () => {
  const files = {
    'Root.md': '',
    'a/Target.md': '',
    'b/Target.md': '',
    'a/Here.md': '',
    'deep/er/Only.md': '',
    'img/photo.png': '',
    'a/photo.png': '',
    'a/Other.md': '',
    'Dup/Note.md': '',
    'Dup2/Note.md': '',
  };

  const cases: { name: string; target: string; from: string; expected: string | null }[] = [
    { name: 'case-insensitive note name', target: 'root', from: 'a/Here.md', expected: 'Root.md' },
    { name: 'prefers same folder', target: 'Target', from: 'a/Here.md', expected: 'a/Target.md' },
    { name: 'prefers same folder (b)', target: 'Target', from: 'b/X.md', expected: 'b/Target.md' },
    { name: 'shortest path wins without same-folder match', target: 'Note', from: 'Root.md', expected: 'Dup/Note.md' },
    { name: 'path-qualified target', target: 'a/Target', from: 'Root.md', expected: 'a/Target.md' },
    { name: 'path-qualified case-insensitive', target: 'A/target', from: 'Root.md', expected: 'a/Target.md' },
    { name: 'heading and label ignored', target: 'Target#Some Heading', from: 'b/X.md', expected: 'b/Target.md' },
    { name: 'label ignored', target: 'Target|showing', from: 'Root.md', expected: 'a/Target.md' },
    { name: 'attachment by full name', target: 'photo.png', from: 'Root.md', expected: 'a/photo.png' },
    { name: 'attachment same folder preferred', target: 'photo.png', from: 'a/Here.md', expected: 'a/photo.png' },
    { name: 'note with .md in target', target: 'Only.md', from: 'Root.md', expected: 'deep/er/Only.md' },
    { name: 'missing note', target: 'Nope', from: 'Root.md', expected: null },
    { name: 'missing attachment', target: 'nope.png', from: 'Root.md', expected: null },
    { name: 'empty target', target: '', from: 'Root.md', expected: null },
    { name: 'heading-only target', target: '#Heading', from: 'Root.md', expected: null },
    { name: 'escapes root', target: '../x', from: 'a/Here.md', expected: null },
  ];

  it.each(cases)('$name', async ({ target, from, expected }) => {
    const { ws } = await open(files);
    expect(ws.resolveLink(target, from)).toBe(expected);
  });

  it('resolves relative markdown-style ./ targets', async () => {
    const { ws } = await open(files);
    expect(ws.resolveLink('./Target.md', 'a/Here.md')).toBe('a/Target.md');
    expect(ws.resolveLink('./Target', 'a/Here.md')).toBe('a/Target.md');
    expect(ws.resolveLink('../Root.md', 'a/Here.md')).toBe('Root.md');
  });
});

describe('planMove and move: link rewriting', () => {
  it('rewrites wikilink forms keeping labels and headings', async () => {
    const { ws, fs } = await open({
      'Old.md': '# Old',
      'Linking.md': [
        'plain [[Old]] here',
        'labeled [[Old|the label]] here',
        'heading [[Old#Section]] here',
        'embed ![[Old]] here',
        'path qualified [[Old|alias#H]]',
        'other [[Other]] untouched',
        '',
      ].join('\n'),
      'Other.md': '',
    });
    const plan = await ws.planMove('Old.md', 'New.md');
    expect(plan).toEqual({ from: 'Old.md', to: 'New.md', affectedNotes: ['Linking.md'] });
    const before = fs.writes.length;
    await ws.move(plan, { updateLinks: true });
    expect(fs.readText('Linking.md')).toBe(
      [
        'plain [[New]] here',
        'labeled [[New|the label]] here',
        'heading [[New#Section]] here',
        'embed ![[New]] here',
        'path qualified [[New|alias#H]]',
        'other [[Other]] untouched',
        '',
      ].join('\n'),
    );
    expect(fs.writes.slice(before)).toEqual(['New.md', 'Linking.md']);
    expect(fs.has('Old.md')).toBe(false);
  });

  it('keeps path-qualified wikilinks path-qualified', async () => {
    const { ws, fs } = await open({
      'sub/Old.md': '',
      'index.md': 'A [[sub/Old]] and [[Old]] and [[sub/Old.md]]\n',
    });
    const plan = await ws.planMove('sub/Old.md', 'sub/New.md');
    expect(plan.affectedNotes).toEqual(['index.md']);
    await ws.move(plan, { updateLinks: true });
    expect(fs.readText('index.md')).toBe('A [[sub/New]] and [[New]] and [[sub/New.md]]\n');
  });

  it('rewrites embeds for attachments with dimensions kept', async () => {
    const { ws, fs } = await open({
      'img/photo.png': 'png',
      'note.md': '![[photo.png|300]] and ![[photo.png]]\n',
    });
    const plan = await ws.planMove('img/photo.png', 'img/pic.png');
    expect(plan.affectedNotes).toEqual(['note.md']);
    await ws.move(plan, { updateLinks: true });
    expect(fs.readText('note.md')).toBe('![[pic.png|300]] and ![[pic.png]]\n');
  });

  it('recomputes relative markdown link paths and keeps ./ and angle forms', async () => {
    const { ws, fs } = await open({
      'a/note.md': [
        '[one](target.md)',
        '[two](./target.md)',
        '[three](<target.md>)',
        '![img](img.png)',
        '[title](target.md "Some title")',
        '[anchor](target.md#head)',
        '[external](https://example.com/target.md)',
        '',
      ].join('\n'),
      'a/target.md': '',
      'a/img.png': 'x',
    });
    await ws.createFolder('', 'b');
    await ws.createFolder('b', 'deep');
    const plan = await ws.planMove('a/target.md', 'b/deep/renamed.md');
    expect(plan.affectedNotes).toEqual(['a/note.md']);
    await ws.move(plan, { updateLinks: true });
    expect(fs.readText('a/note.md')).toBe(
      [
        '[one](../b/deep/renamed.md)',
        '[two](./../b/deep/renamed.md)',
        '[three](<../b/deep/renamed.md>)',
        '![img](img.png)',
        '[title](../b/deep/renamed.md "Some title")',
        '[anchor](../b/deep/renamed.md#head)',
        '[external](https://example.com/target.md)',
        '',
      ].join('\n'),
    );
  });

  it('recomputes relative links in the moved note itself', async () => {
    const { ws, fs } = await open({
      'a/note.md': '[other](../other.md) and [sib](sib.md) and [[Other]]\n',
      'a/sib.md': '',
      'other.md': '',
    });
    await ws.createFolder('', 'b');
    const plan = await ws.planMove('a/note.md', 'b/note.md');
    expect(plan.affectedNotes).toEqual(['a/note.md']);
    await ws.move(plan, { updateLinks: true });
    expect(fs.readText('b/note.md')).toBe('[other](../other.md) and [sib](../a/sib.md) and [[Other]]\n');
    expect(plan.affectedNotes).toEqual(['a/note.md']);
  });

  it('never touches links inside fenced code or inline code', async () => {
    const source = [
      'Real [[Old]] and `[[Old]]` and ``[[Old]]`` end.',
      '```md',
      '[[Old]] and [x](Old.md)',
      '```',
      '~~~',
      '[[Old]]',
      '~~~',
      'After [[Old]]',
      '',
    ].join('\n');
    const expected = [
      'Real [[New]] and `[[Old]]` and ``[[Old]]`` end.',
      '```md',
      '[[Old]] and [x](Old.md)',
      '```',
      '~~~',
      '[[Old]]',
      '~~~',
      'After [[New]]',
      '',
    ].join('\n');
    const { ws, fs } = await open({ 'Old.md': '', 'note.md': source });
    const plan = await ws.planMove('Old.md', 'New.md');
    await ws.move(plan, { updateLinks: true });
    expect(fs.readText('note.md')).toBe(expected);
  });

  it('preserves BOM and CRLF byte-exactly except the link targets when rewriting', async () => {
    const source = '\uFEFFLine [[Old]]  \r\n\r\nKeep   spaces\t\r\n';
    const expected = '\uFEFFLine [[New]]  \r\n\r\nKeep   spaces\t\r\n';
    const { ws, fs } = await open({ 'Old.md': '', 'note.md': source });
    const plan = await ws.planMove('Old.md', 'New.md');
    await ws.move(plan, { updateLinks: true });
    expect(fs.readText('note.md')).toBe(expected);
  });

  it('without updateLinks, moves the file and writes no note content', async () => {
    const { ws, fs } = await open({ 'Old.md': '', 'note.md': '[[Old]]\n' });
    const plan = await ws.planMove('Old.md', 'New.md');
    expect(plan.affectedNotes).toEqual(['note.md']);
    const before = fs.writes.length;
    await ws.move(plan, { updateLinks: false });
    expect(fs.readText('note.md')).toBe('[[Old]]\n');
    expect(fs.writes.slice(before)).toEqual(['New.md']);
    expect(fs.has('Old.md')).toBe(false);
    expect(fs.has('New.md')).toBe(true);
  });

  it('moves a folder recursively and rewrites links to notes inside it', async () => {
    const { ws, fs } = await open({
      'Old/one.md': 'link [[two]]',
      'Old/two.md': 'back [[one]] and [out](../out.md)',
      'Old/sub/three.md': 'x',
      'out.md': 'to [[one]] and [[Old/two]] and [[Old/sub/three]] and [rel](Old/two.md)',
      'untouched.md': 'no links here',
    });
    await ws.createFolder('', 'New');
    const plan = await ws.planMove('Old', 'New/Place');
    expect(plan.affectedNotes).toEqual(['Old/two.md', 'out.md']);
    await ws.move(plan, { updateLinks: true });
    expect(fs.has('Old')).toBe(false);
    expect(fs.has('New/Place/one.md')).toBe(true);
    expect(fs.has('New/Place/sub/three.md')).toBe(true);
    expect(fs.readText('New/Place/one.md')).toBe('link [[two]]');
    expect(fs.readText('New/Place/two.md')).toBe('back [[one]] and [out](../../out.md)');
    expect(fs.readText('out.md')).toBe('to [[one]] and [[New/Place/two]] and [[New/Place/sub/three]] and [rel](New/Place/two.md)');
    expect(fs.readText('untouched.md')).toBe('no links here');
    expect(plan.affectedNotes).not.toContain('untouched.md');
    expect(plan.affectedNotes).not.toContain('Old/one.md');
  });

  it('planMove validates source and destination', async () => {
    const { ws } = await open({ 'a.md': '', 'Dir/b.md': '', 'Other/c.md': '' });
    await expectReject(ws.planMove('missing.md', 'x.md'), /missing\.md/);
    await expectReject(ws.planMove('Dir', 'Dir/In'), /itself/);
    await expectReject(ws.planMove('a.md', 'Other/c.md'), /already exists/);
    await expectReject(ws.planMove('a.md', ''), /Invalid destination/);
    await expectReject(ws.planMove('a.md', 'NoFolder/x.md'), /NoFolder/);
  });
});

describe('backlinks', () => {
  it('lists each linking line, excluding self-links, and updates after save', async () => {
    const { ws } = await open({
      'Target.md': 'self [[Target]] and [[Target|again]]\n',
      'a.md': 'first [[Target]]\nline two\n[[Target#H]] and [[Target]] same line\n',
      'b.md': '![[Target]] and [md](Target.md) and [again](Target.md)\n',
      'c.md': 'nothing\n',
    });
    expect(ws.backlinks('Target.md')).toEqual([
      { path: 'a.md', line: 1, text: 'first [[Target]]' },
      { path: 'a.md', line: 3, text: '[[Target#H]] and [[Target]] same line' },
      { path: 'b.md', line: 1, text: '![[Target]] and [md](Target.md) and [again](Target.md)' },
    ]);

    // Saving a change that adds a link updates backlinks.
    const c = await ws.readNote('c.md');
    await ws.saveNote('c.md', 'now links [[Target]]\n', c.diskText);
    expect(ws.backlinks('Target.md').map((h) => h.path)).toEqual(['a.md', 'a.md', 'b.md', 'c.md']);

    // Removing the link removes the backlink.
    const a = await ws.readNote('a.md');
    await ws.saveNote('a.md', 'no links\n', a.diskText);
    expect(ws.backlinks('Target.md').map((h) => h.path)).toEqual(['b.md', 'c.md']);
  });

  it('updates backlinks after create, rename with link update, and remove', async () => {
    const { ws } = await open({ 'Target.md': '', 'L.md': '[[Target]]\n' });
    const created = await ws.createNote('', 'New');
    expect(created).toBe('New.md');
    const before = await ws.readNote('L.md');
    await ws.saveNote('L.md', '[[Target]] [[New]]\n', before.diskText);
    expect(ws.backlinks('New.md').map((h) => h.path)).toEqual(['L.md']);

    const plan = await ws.planMove('New.md', 'Renamed.md');
    expect(plan.affectedNotes).toEqual(['L.md']);
    await ws.move(plan, { updateLinks: true });
    expect(ws.backlinks('Renamed.md').map((h) => h.path)).toEqual(['L.md']);
    expect(ws.backlinks('New.md')).toEqual([]);

    await ws.remove('Renamed.md');
    expect(ws.backlinks('Renamed.md')).toEqual([]);
  });

  it('finds backlinks to attachments too', async () => {
    const { ws } = await open({ 'img/pic.png': 'x', 'note.md': '![[pic.png|200]]\n' });
    expect(ws.backlinks('img/pic.png').map((h) => h.path)).toEqual(['note.md']);
  });
});

describe('search', () => {
  it('matches case-insensitive substrings per line with 1-based line numbers', async () => {
    const { ws } = await open({
      'a.md': 'Hello world\nnothing\nWORLD again\n',
      'b.md': 'no match\n',
      'sub/c.md': 'a world\n',
    });
    expect(ws.search('world')).toEqual([
      { path: 'a.md', matches: [{ line: 1, text: 'Hello world' }, { line: 3, text: 'WORLD again' }] },
      { path: 'sub/c.md', matches: [{ line: 1, text: 'a world' }] },
    ]);
    expect(ws.search('WORLD')).toEqual(ws.search('world'));
    expect(ws.search('')).toEqual([]);
    expect(ws.search('zzz')).toEqual([]);
  });

  it('reflects saved edits in search', async () => {
    const { ws } = await open({ 'a.md': 'one\n' });
    const opened = await ws.readNote('a.md');
    await ws.saveNote('a.md', 'two needle\n', opened.diskText);
    expect(ws.search('needle')).toEqual([{ path: 'a.md', matches: [{ line: 1, text: 'two needle' }] }]);
    expect(ws.search('one')).toEqual([]);
  });
});

describe('attachments', () => {
  it('saves into top-level attachments, creating the folder, and avoids collisions', async () => {
    const { ws, fs } = await open({});
    const p1 = await ws.saveAttachment('image.png', new Blob(['a']));
    expect(p1).toBe('attachments/image.png');
    const p2 = await ws.saveAttachment('image.png', new Blob(['b']));
    expect(p2).toBe('attachments/image 1.png');
    const p3 = await ws.saveAttachment('image.png', new Blob(['c']));
    expect(p3).toBe('attachments/image 2.png');
    const p4 = await ws.saveAttachment('image 1.png', new Blob(['d']));
    expect(p4).toBe('attachments/image 1 1.png');
    expect(fs.readText('attachments/image.png')).toBe('a');
    expect(fs.readText('attachments/image 1.png')).toBe('b');
    expect(fs.readText('attachments/image 2.png')).toBe('c');
    expect(fs.readText('attachments/image 1 1.png')).toBe('d');
    const tree = ws.tree();
    if (tree.kind !== 'folder') throw new Error('root is not a folder');
    expect(tree.children.some((c) => c.kind === 'folder' && c.name === 'attachments')).toBe(true);
  });

  it('does not collide with existing files on disk in attachments/', async () => {
    const { ws } = await open({ 'attachments/photo.png': 'existing' });
    expect(await ws.saveAttachment('photo.png', new Blob(['new']))).toBe('attachments/photo 1.png');
  });

  it('refuses invalid attachment names', async () => {
    const { ws } = await open({});
    await expectReject(ws.saveAttachment('', new Blob(['x'])), /empty/);
    await expectReject(ws.saveAttachment('a/b.png', new Blob(['x'])), /cannot contain/);
  });

  it('attachmentUrl returns a cached object URL and revokes on refresh', async () => {
    const { ws } = await open({ 'attachments/pic.png': 'png' });
    const url1 = await ws.attachmentUrl('attachments/pic.png');
    const url2 = await ws.attachmentUrl('attachments/pic.png');
    expect(url1).toBeTruthy();
    expect(url2).toBe(url1);
    expect(await ws.attachmentUrl('attachments/missing.png')).toBeNull();
    await ws.refresh();
    const url3 = await ws.attachmentUrl('attachments/pic.png');
    expect(url3).toBeTruthy();
    expect(url3).not.toBe(url1);
  });
});
