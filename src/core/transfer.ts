import { basename, dirname, splitExtension } from './paths';
import type { DirHandle, FileHandle, WorkspacePath } from './types';

export interface TransferFile {
  path: WorkspacePath;
  data: Blob;
}

export interface ImportResult {
  added: number;
  /** Already present with the same content. */
  unchanged: number;
  /** Paths written under a new name because a different file already had theirs. */
  renamed: WorkspacePath[];
}

/** Drops hidden files such as .obsidian/, and the picked folder's own name when every file is inside it. */
export function normalizeImport(files: TransferFile[]): TransferFile[] {
  const visible = files.filter((file) => !file.path.split('/').some((part) => part.startsWith('.')));
  const top = visible[0]?.path.split('/')[0];
  if (top === undefined || !visible.every((file) => file.path.startsWith(`${top}/`))) return visible;
  return visible.map((file) => ({ ...file, path: file.path.slice(top.length + 1) }));
}

/** Copies files into `root`. Never overwrites: a different file with the same name is added as "name 2". */
export async function importFiles(root: DirHandle, files: TransferFile[]): Promise<ImportResult> {
  const result: ImportResult = { added: 0, unchanged: 0, renamed: [] };
  for (const file of files) {
    try {
      let dir = root;
      const folder = dirname(file.path);
      for (const part of folder === '' ? [] : folder.split('/')) {
        dir = await dir.getDirectoryHandle(part, { create: true });
      }
      const name = basename(file.path);
      const { stem, ext } = splitExtension(name);
      const data = new Uint8Array(await file.data.arrayBuffer());
      let target = name;
      let existing = await findFile(dir, target);
      for (let n = 2; existing && !(await hasContent(existing, data)); n += 1) {
        target = `${stem} ${n}${ext}`;
        existing = await findFile(dir, target);
      }
      if (existing) {
        result.unchanged += 1;
        continue;
      }
      const writable = await (await dir.getFileHandle(target, { create: true })).createWritable();
      await writable.write(data);
      await writable.close();
      if (target === name) result.added += 1;
      else result.renamed.push(folder === '' ? target : `${folder}/${target}`);
    } catch (err) {
      throw new Error(`Could not import "${file.path}": ${(err as Error).message}`);
    }
  }
  return result;
}

async function findFile(dir: DirHandle, name: string): Promise<FileHandle | null> {
  try {
    return await dir.getFileHandle(name);
  } catch (err) {
    if ((err as Error).name === 'NotFoundError') return null;
    throw err;
  }
}

async function hasContent(handle: FileHandle, data: Uint8Array): Promise<boolean> {
  const file = await handle.getFile();
  if (file.size !== data.length) return false;
  const bytes = new Uint8Array(await file.arrayBuffer());
  return bytes.every((byte, i) => byte === data[i]);
}

/** Every file in the folder as one .zip, including hidden ones. */
export async function exportZip(root: DirHandle): Promise<Blob> {
  const files: { path: string; data: Uint8Array<ArrayBuffer>; modified: Date }[] = [];
  const walk = async (dir: DirHandle, prefix: string): Promise<void> => {
    for await (const entry of dir.values()) {
      const path = prefix + entry.name;
      if (entry.kind === 'directory') {
        await walk(entry, `${path}/`);
      } else {
        const file = await entry.getFile();
        files.push({ path, data: new Uint8Array(await file.arrayBuffer()), modified: new Date(file.lastModified) });
      }
    }
  };
  await walk(root, '');
  return buildZip(files);
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// shortcut: stored uncompressed and without ZIP64, so 65,535 files and 4 GB at most; upgrade if someone hits the error below.
function buildZip(files: { path: string; data: Uint8Array<ArrayBuffer>; modified: Date }[]): Blob {
  const local: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let centralSize = 0;
  for (const { path, data, modified } of files) {
    const name = new TextEncoder().encode(path);
    // The 26 bytes shared by the local and central headers, from "version needed" to "extra length".
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true);
    common.setUint16(2, 0x0800, true); // names are UTF-8
    common.setUint16(6, (modified.getHours() << 11) | (modified.getMinutes() << 5) | (modified.getSeconds() >> 1), true);
    common.setUint16(8, (Math.max(modified.getFullYear() - 1980, 0) << 9) | ((modified.getMonth() + 1) << 5) | modified.getDate(), true);
    common.setUint32(10, crc32(data), true);
    common.setUint32(14, data.length, true);
    common.setUint32(18, data.length, true);
    common.setUint16(22, name.length, true);
    const shared = new Uint8Array(common.buffer);

    const localHeader = new Uint8Array(30);
    localHeader.set([0x50, 0x4b, 3, 4]);
    localHeader.set(shared, 4);
    local.push(localHeader, name, data);

    const centralHeader = new Uint8Array(46);
    centralHeader.set([0x50, 0x4b, 1, 2, 20, 0]);
    centralHeader.set(shared, 6);
    new DataView(centralHeader.buffer).setUint32(42, offset, true);
    central.push(centralHeader, name);

    offset += 30 + name.length + data.length;
    centralSize += 46 + name.length;
  }
  if (files.length > 0xffff || offset + centralSize > 0xffffffff) {
    throw new Error(`Too much to export as one .zip: ${files.length} files, ${offset} bytes`);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...central, end.buffer], { type: 'application/zip' });
}
