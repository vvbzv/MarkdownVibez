import { describe, expect, it } from 'vitest';
import { createFakeFs } from './fake-fs';
import { exportZip, importFiles, normalizeImport } from './transfer';
import type { DirHandle } from './types';

const file = (path: string, text: string) => ({ path, data: new Blob([text]) });

async function read(root: DirHandle, path: string): Promise<string> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part);
  return (await (await dir.getFileHandle(name)).getFile()).text();
}

describe('normalizeImport', () => {
  it.each([
    ['strips the picked folder', ['Notes/a.md', 'Notes/Sub/b.md'], ['a.md', 'Sub/b.md']],
    ['strips it when hidden files sit beside it', ['.DS_Store', 'Notes/a.md'], ['a.md']],
    ['keeps separate folders', ['A/a.md', 'B/b.md'], ['A/a.md', 'B/b.md']],
    ['keeps loose files', ['a.md', 'A/b.md'], ['a.md', 'A/b.md']],
    ['drops hidden files and folders', ['N/.obsidian/app.json', 'N/a.md', 'N/.DS_Store'], ['a.md']],
    ['handles nothing', [], []],
  ])('%s', (_name, input, expected) => {
    expect(normalizeImport(input.map((path) => file(path, ''))).map((f) => f.path)).toEqual(expected);
  });
});

describe('importFiles', () => {
  it('adds nested files byte for byte', async () => {
    const fs = createFakeFs();
    const result = await importFiles(fs, [file('A/B/n.md', '\uFEFFa\r\nb')]);
    expect(result).toEqual({ added: 1, unchanged: 0, renamed: [] });
    expect(await read(fs, 'A/B/n.md')).toBe(await new Blob(['\uFEFFa\r\nb']).text());
  });

  it('never overwrites, and importing the same files again changes nothing', async () => {
    const fs = createFakeFs({ files: { 'A/n.md': 'mine', 'A/n 2.md': 'older' } });
    const incoming = [file('A/n.md', 'theirs')];
    expect((await importFiles(fs, incoming)).renamed).toEqual(['A/n 3.md']);
    expect(await read(fs, 'A/n.md')).toBe('mine');
    expect(await read(fs, 'A/n 2.md')).toBe('older');
    expect(await read(fs, 'A/n 3.md')).toBe('theirs');
    expect(await importFiles(fs, incoming)).toEqual({ added: 0, unchanged: 1, renamed: [] });
  });
});

/** Minimal reader that follows the central directory, as unzip tools do. */
async function unzip(blob: Blob): Promise<{ path: string; crc: number; data: Uint8Array }[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  let at = view.getUint32(end + 16, true);
  return Array.from({ length: view.getUint16(end + 10, true) }, () => {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true);
    const entry = {
      path: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      crc: view.getUint32(at + 16, true),
      data: bytes.slice(start, start + size),
    };
    at += 46 + nameLength;
    return entry;
  });
}

describe('exportZip', () => {
  it('stores nested, empty, binary and non-ASCII files intact', async () => {
    const binary = Uint8Array.from({ length: 256 }, (_, i) => i);
    const files = { 'A/B/n.md': '123456789', 'empty.md': '', 'pic.bin': binary, 'บันทึก.md': 'ไทย\r\n' };
    const entries = await unzip(await exportZip(createFakeFs({ files })));
    const encode = (value: string | Uint8Array) => (typeof value === 'string' ? new TextEncoder().encode(value) : value);
    expect(Object.fromEntries(entries.map((e) => [e.path, e.data]))).toEqual(
      Object.fromEntries(Object.entries(files).map(([path, value]) => [path, encode(value)])),
    );
    // CRC-32's published check value for "123456789".
    expect(entries.find((e) => e.path === 'A/B/n.md')?.crc).toBe(0xcbf43926);
  });
});
