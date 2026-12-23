// Reading and writing note text without losing the file's byte order mark or line ending.

const BOM = '\uFEFF';

export interface NoteFormat {
  /** Whether the file on disk starts with a UTF-8 byte order mark. */
  bom: boolean;
  /** The note's dominant line ending on disk. */
  eol: '\n' | '\r\n';
}

export interface ParsedDiskText {
  format: NoteFormat;
  /** Text with LF line endings and no BOM: what the editor shows. */
  text: string;
}

/** Decode UTF-8 bytes keeping a leading BOM as U+FEFF so it survives a round trip. */
export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(bytes);
}

export function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Split exact disk text into its format (BOM, dominant EOL) and LF editor text. */
export function parseDiskText(diskText: string): ParsedDiskText {
  const bom = diskText.startsWith(BOM);
  const body = bom ? diskText.slice(1) : diskText;
  let crlf = 0;
  let lf = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\n') continue;
    if (i > 0 && body[i - 1] === '\r') crlf++;
    else lf++;
  }
  // A tie keeps LF.
  const eol: NoteFormat['eol'] = crlf > lf ? '\r\n' : '\n';
  const text = body.replace(/\r\n?/g, '\n');
  return { format: { bom, eol }, text };
}

/** Restore a note's BOM and line ending onto editor text (LF) to get exact disk text. */
export function serializeDiskText(text: string, format: NoteFormat): string {
  const lf = text.replace(/\r\n?/g, '\n');
  const body = format.eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf;
  return (format.bom ? BOM : '') + body;
}
