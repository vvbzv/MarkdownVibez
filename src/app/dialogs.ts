import { el } from './dom';

export interface DialogButton {
  label: string;
  value: string;
  variant?: 'primary' | 'danger' | 'quiet';
  /** When set, the button is disabled while the returned reason is shown. */
  disabled?: boolean;
}

export interface DialogOptions {
  title: string;
  body: Array<Node | string>;
  buttons: DialogButton[];
  /** Value returned when the user presses Escape or clicks the backdrop. */
  cancelValue: string;
}

/** Opens a native modal dialog and resolves with the chosen button value. */
export function openDialog(options: DialogOptions): Promise<string> {
  return new Promise((resolve) => {
    const dialog = el('dialog', { class: 'mv-dialog', 'aria-labelledby': 'mv-dialog-title' });
    const title = el('h2', { id: 'mv-dialog-title', class: 'mv-dialog-title' }, [options.title]);
    const body = el('div', { class: 'mv-dialog-body' }, options.body);
    const actions = el('div', { class: 'mv-dialog-actions' });

    let settled = false;
    const settle = (value: string): void => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };

    for (const button of options.buttons) {
      const variant = button.variant === 'primary' ? ' btn-primary' : button.variant === 'danger' ? ' btn-danger' : ' btn-quiet';
      const node = el('button', { type: 'button', class: `btn${variant}` }, [button.label]);
      if (button.disabled) node.disabled = true;
      node.addEventListener('click', () => settle(button.value));
      actions.append(node);
    }

    dialog.append(title, body, actions);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      settle(options.cancelValue);
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) settle(options.cancelValue);
    });
    document.body.append(dialog);
    dialog.showModal();
    const first = dialog.querySelector<HTMLElement>('input, select, textarea, button');
    first?.focus();
  });
}

export async function confirmDialog(options: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  const result = await openDialog({
    title: options.title,
    body: [el('p', { class: 'mv-dialog-text' }, [options.message])],
    buttons: [
      { label: options.cancelLabel ?? 'Cancel', value: 'cancel', variant: 'quiet' },
      { label: options.confirmLabel, value: 'confirm', variant: options.danger ? 'danger' : 'primary' },
    ],
    cancelValue: 'cancel',
  });
  return result === 'confirm';
}

export async function promptDialog(options: {
  title: string;
  label: string;
  initial?: string;
  confirmLabel: string;
  placeholder?: string;
}): Promise<string | null> {
  let input: HTMLInputElement;
  const wrap = el('label', { class: 'mv-field' }, [
    el('span', { class: 'mv-field-label' }, [options.label]),
    (input = el('input', {
      class: 'mv-input',
      type: 'text',
      name: 'value',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: options.placeholder,
      value: options.initial ?? '',
    })),
  ]);
  input.value = options.initial ?? '';
  const result = await openDialog({
    title: options.title,
    body: [wrap],
    buttons: [
      { label: 'Cancel', value: 'cancel', variant: 'quiet' },
      { label: options.confirmLabel, value: 'confirm', variant: 'primary' },
    ],
    cancelValue: 'cancel',
  });
  if (result !== 'confirm') return null;
  const value = input.value.trim();
  return value === '' ? null : value;
}

export async function conflictDialog(notePath: string): Promise<'mine' | 'theirs' | 'cancel'> {
  const result = await openDialog({
    title: 'This note changed on disk',
    body: [
      el('p', { class: 'mv-dialog-text' }, [`"${notePath}" was changed by another program after you opened it.`]),
      el('p', { class: 'mv-dialog-text mv-muted-text' }, ['Keep mine overwrites the file with your version. Load theirs replaces your unsaved text with what is on disk.']),
    ],
    buttons: [
      { label: 'Cancel', value: 'cancel', variant: 'quiet' },
      { label: 'Load theirs', value: 'theirs', variant: 'quiet' },
      { label: 'Keep mine', value: 'mine', variant: 'primary' },
    ],
    cancelValue: 'cancel',
  });
  return result === 'mine' ? 'mine' : result === 'theirs' ? 'theirs' : 'cancel';
}

export async function moveDialog(plan: { from: string; to: string; affectedNotes: string[] }): Promise<{ updateLinks: boolean } | null> {
  const count = plan.affectedNotes.length;
  let checkbox: HTMLInputElement;
  const body: Array<Node | string> = [
    el('p', { class: 'mv-dialog-text' }, [
      count === 0
        ? `Move "${plan.from}" to "${plan.to}". No notes link to it.`
        : count === 1
          ? `Move "${plan.from}" to "${plan.to}". 1 note links to it.`
          : `Move "${plan.from}" to "${plan.to}". ${count} notes link to it.`,
    ]),
  ];
  if (count > 0) {
    const list = el('ul', { class: 'mv-dialog-list' }, plan.affectedNotes.map((p) => el('li', {}, [p])));
    body.push(list);
    checkbox = el('input', { type: 'checkbox', name: 'updateLinks', checked: true });
    const label = el('label', { class: 'mv-check' }, [checkbox, el('span', {}, ['Update links in those notes'] )]);
    body.push(label);
  } else {
    checkbox = el('input', { type: 'checkbox', name: 'updateLinks' });
  }
  const result = await openDialog({
    title: 'Move item',
    body,
    buttons: [
      { label: 'Cancel', value: 'cancel', variant: 'quiet' },
      { label: 'Move', value: 'confirm', variant: 'primary' },
    ],
    cancelValue: 'cancel',
  });
  if (result !== 'confirm') return null;
  return { updateLinks: checkbox.checked };
}

export async function missingNoteDialog(notePath: string): Promise<boolean> {
  const result = await openDialog({
    title: 'Note missing on disk',
    body: [
      el('p', { class: 'mv-dialog-text' }, [`"${notePath}" is no longer on disk. Your text is still here.`]),
      el('p', { class: 'mv-dialog-text mv-muted-text' }, ['Save again creates the note at the same path and writes your text.']),
    ],
    buttons: [
      { label: 'Cancel', value: 'cancel', variant: 'quiet' },
      { label: 'Save again', value: 'confirm', variant: 'primary' },
    ],
    cancelValue: 'cancel',
  });
  return result === 'confirm';
}
