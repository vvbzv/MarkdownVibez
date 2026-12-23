import { el } from './dom';
import type { CodeFontChoice, PageWidthChoice, Settings, TextFontChoice, ThemeChoice } from './settings';

export interface SettingsDialogOptions {
  settings: Settings;
  onChange(next: Settings): void;
  onClose(): void;
}

/** Opens the settings dialog and applies changes live; resolves when closed. */
export function openSettingsDialog(options: SettingsDialogOptions): Promise<void> {
  return new Promise((resolve) => {
    let current: Settings = { ...options.settings };
    const dialog = el('dialog', { class: 'mv-dialog', 'aria-labelledby': 'mv-settings-title' });
    const title = el('h2', { id: 'mv-settings-title', class: 'mv-dialog-title' }, ['Settings']);

    const update = (patch: Partial<Settings>): void => {
      current = { ...current, ...patch };
      options.onChange(current);
    };

    const textSelect = el('select', { class: 'mv-select', name: 'textFont' }, [
      el('option', { value: 'sans' }, ['System sans']),
      el('option', { value: 'serif' }, ['System serif']),
      el('option', { value: 'rounded' }, ['Rounded']),
      el('option', { value: 'mono' }, ['Monospace']),
      el('option', { value: 'custom' }, ['Installed font name']),
    ]);
    textSelect.value = current.textFont;
    const customText = el('input', {
      class: 'mv-input',
      type: 'text',
      name: 'customText',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'e.g. Georgia',
      value: current.customText,
    });
    customText.value = current.customText;
    const customTextRow = el('label', { class: 'mv-field', hidden: current.textFont !== 'custom' }, [
      el('span', { class: 'mv-field-label' }, ['Installed text font name']),
      customText,
      el('span', { class: 'mv-field-hint' }, ['Type the name of a font installed on this computer.']),
    ]);
    textSelect.addEventListener('change', () => {
      const value = textSelect.value as TextFontChoice;
      customTextRow.hidden = value !== 'custom';
      update({ textFont: value });
    });
    customText.addEventListener('input', () => update({ customText: customText.value.trim() }));

    const codeSelect = el('select', { class: 'mv-select', name: 'codeFont' }, [
      el('option', { value: 'mono' }, ['System mono']),
      el('option', { value: 'custom' }, ['Installed font name']),
    ]);
    codeSelect.value = current.codeFont;
    const customCode = el('input', {
      class: 'mv-input',
      type: 'text',
      name: 'customCode',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'e.g. JetBrains Mono',
      value: current.customCode,
    });
    customCode.value = current.customCode;
    const customCodeRow = el('label', { class: 'mv-field', hidden: current.codeFont !== 'custom' }, [
      el('span', { class: 'mv-field-label' }, ['Installed code font name']),
      customCode,
    ]);
    codeSelect.addEventListener('change', () => {
      const value = codeSelect.value as CodeFontChoice;
      customCodeRow.hidden = value !== 'custom';
      update({ codeFont: value });
    });
    customCode.addEventListener('input', () => update({ customCode: customCode.value.trim() }));

    const range = el('input', {
      class: 'mv-range',
      type: 'range',
      name: 'fontSize',
      min: '12',
      max: '28',
      step: '1',
      value: String(current.fontSize),
    });
    range.value = String(current.fontSize);
    const rangeValue = el('output', { class: 'mv-range-value', for: 'mv-font-size' }, [`${current.fontSize} px`]);
    range.id = 'mv-font-size';
    range.addEventListener('input', () => {
      const size = Number(range.value);
      rangeValue.textContent = `${size} px`;
      update({ fontSize: size });
    });

    const widthSelect = el('select', { class: 'mv-select', name: 'pageWidth' }, [
      el('option', { value: 'narrow' }, ['Narrow']),
      el('option', { value: 'normal' }, ['Normal']),
      el('option', { value: 'wide' }, ['Wide']),
      el('option', { value: 'full' }, ['Full window']),
    ]);
    widthSelect.value = current.pageWidth;
    widthSelect.addEventListener('change', () => update({ pageWidth: widthSelect.value as PageWidthChoice }));

    const themeSelect = el('select', { class: 'mv-select', name: 'theme' }, [
      el('option', { value: 'system' }, ['Follow system']),
      el('option', { value: 'light' }, ['Light']),
      el('option', { value: 'dark' }, ['Dark']),
    ]);
    themeSelect.value = current.theme;
    themeSelect.addEventListener('change', () => update({ theme: themeSelect.value as ThemeChoice }));

    const grid = el('div', { class: 'mv-settings-grid' }, [
      el('label', { class: 'mv-field' }, [
        el('span', { class: 'mv-field-label' }, ['Text font']),
        textSelect,
      ]),
      customTextRow,
      el('label', { class: 'mv-field' }, [
        el('span', { class: 'mv-field-label' }, ['Code font']),
        codeSelect,
      ]),
      customCodeRow,
      el('div', { class: 'mv-field' }, [
        el('label', { class: 'mv-field-label', for: 'mv-font-size' }, ['Text size']),
        el('div', { class: 'mv-range-row' }, [range, rangeValue]),
      ]),
      el('label', { class: 'mv-field' }, [
        el('span', { class: 'mv-field-label' }, ['Page width']),
        widthSelect,
      ]),
      el('label', { class: 'mv-field' }, [
        el('span', { class: 'mv-field-label' }, ['Theme']),
        themeSelect,
      ]),
    ]);

    const closeButton = el('button', { type: 'button', class: 'btn btn-primary' }, ['Done']);
    const finish = (): void => {
      dialog.close();
      dialog.remove();
      options.onClose();
      resolve();
    };
    closeButton.addEventListener('click', finish);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finish();
    });

    dialog.append(title, grid, el('div', { class: 'mv-dialog-actions' }, [closeButton]));
    document.body.append(dialog);
    dialog.showModal();
    textSelect.focus();
  });
}
