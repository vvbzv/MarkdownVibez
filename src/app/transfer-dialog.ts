import type { TransferFile } from '../core/transfer';
import { el } from './dom';

export type TransferChoice =
  | { kind: 'import'; files: TransferFile[] }
  | { kind: 'export' }
  | { kind: 'switch' };

/** Import, export and switch workspace. Resolves null when closed. */
export function transferDialog(workspaceName: string, inBrowser: boolean): Promise<TransferChoice | null> {
  return new Promise((resolve, reject) => {
    const dialog = el('dialog', { class: 'mv-dialog', 'aria-labelledby': 'mv-transfer-title' });
    const settle = (choice: TransferChoice | null): void => {
      dialog.close();
      dialog.remove();
      resolve(choice);
    };
    const action = (label: string, variant: 'primary' | 'quiet', run: () => void): HTMLButtonElement => {
      const button = el('button', { type: 'button', class: `btn btn-${variant}` }, [label]);
      button.addEventListener('click', run);
      return button;
    };
    // Upload inputs are a separate browser feature from the folder access that company policies block.
    const uploadInput = (attrs: Record<string, string | boolean>): HTMLInputElement => {
      const input = el('input', { type: 'file', multiple: true, hidden: true, ...attrs });
      input.addEventListener('change', () => {
        const files = Array.from(input.files ?? [], (file) => ({ path: file.webkitRelativePath || file.name, data: file }));
        if (files.length > 0) settle({ kind: 'import', files });
      });
      return input;
    };
    const folderInput = uploadInput({ webkitdirectory: true });
    const fileInput = uploadInput({});

    dialog.append(
      el('h2', { id: 'mv-transfer-title', class: 'mv-dialog-title' }, [workspaceName]),
      el('div', { class: 'mv-dialog-body' }, [
        ...(inBrowser
          ? [el('p', { class: 'mv-dialog-text' }, [
              'These notes are stored only in this browser. Clearing its site data deletes them, so export a copy often.',
            ])]
          : []),
        el('p', { class: 'mv-dialog-text' }, [
          'To import, drag notes or a folder onto this window, or use the buttons. Existing notes are never overwritten.',
        ]),
        el('div', { class: 'mv-transfer-actions' }, [
          action('Import folder', 'quiet', () => folderInput.click()),
          action('Import files', 'quiet', () => fileInput.click()),
          action('Export .zip', 'quiet', () => settle({ kind: 'export' })),
        ]),
        folderInput,
        fileInput,
      ]),
      el('div', { class: 'mv-dialog-actions' }, [
        action('Switch workspace', 'quiet', () => settle({ kind: 'switch' })),
        action('Close', 'primary', () => settle(null)),
      ]),
    );
    dialog.addEventListener('cancel', (event) => {
      // File inputs also fire a bubbling "cancel" when their window is dismissed.
      if (event.target !== dialog) return;
      event.preventDefault();
      settle(null);
    });
    dialog.addEventListener('dragover', (event) => event.preventDefault());
    dialog.addEventListener('drop', (event) => {
      event.preventDefault();
      // Entries must be taken before the first await; the browser empties the list afterwards.
      const entries = Array.from(event.dataTransfer?.items ?? [], (item) => item.webkitGetAsEntry()).filter((entry) => entry !== null);
      if (entries.length === 0) return;
      Promise.all(entries.map(readEntry)).then(
        (lists) => settle({ kind: 'import', files: lists.flat() }),
        (err: Error) => {
          dialog.close();
          dialog.remove();
          reject(new Error(`Could not read the dropped files: ${err.message}`));
        },
      );
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function readEntry(entry: FileSystemEntry): Promise<TransferFile[]> {
  if (entry.isFile) {
    const data = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return [{ path: entry.fullPath.replace(/^\//, ''), data }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const files: TransferFile[] = [];
  for (;;) {
    // Returns at most 100 entries per call, then an empty list at the end.
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return files;
    files.push(...(await Promise.all(batch.map(readEntry))).flat());
  }
}

export function downloadBlob(data: Blob, fileName: string): void {
  const url = URL.createObjectURL(data);
  el('a', { href: url, download: fileName }).click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
