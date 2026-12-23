export type EditorMode = 'live' | 'source' | 'reading';
export type ThemeChoice = 'system' | 'light' | 'dark';
export type TextFontChoice = 'sans' | 'serif' | 'rounded' | 'mono' | 'custom';
export type CodeFontChoice = 'mono' | 'custom';
export type PageWidthChoice = 'narrow' | 'normal' | 'wide' | 'full';

export interface Settings {
  textFont: TextFontChoice;
  customText: string;
  codeFont: CodeFontChoice;
  customCode: string;
  fontSize: number;
  pageWidth: PageWidthChoice;
  theme: ThemeChoice;
  mode: EditorMode;
}

export const STORAGE_KEY = 'mv-settings';

export const DEFAULT_SETTINGS: Settings = {
  textFont: 'sans',
  customText: '',
  codeFont: 'mono',
  customCode: '',
  fontSize: 17,
  pageWidth: 'normal',
  theme: 'system',
  mode: 'live',
};

const TEXT_STACKS: Record<Exclude<TextFontChoice, 'custom'>, string> = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'ui-serif, Georgia, "Times New Roman", serif',
  rounded: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif',
  mono: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
};

// 100% - 3rem keeps text off the edges when the window is smaller than the chosen width.
const PAGE_WIDTHS: Record<PageWidthChoice, string> = {
  narrow: 'min(55ch, 100% - 3rem)',
  normal: 'min(var(--editor-max), 100% - 3rem)',
  wide: 'min(110ch, 100% - 3rem)',
  full: 'calc(100% - 3rem)',
};

const MONO_STACK = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

function asChoice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function loadSettings(): Settings {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch (err) {
    throw new Error(`Stored settings are not valid JSON: ${(err as Error).message}`);
  }
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const size = typeof obj.fontSize === 'number' && obj.fontSize >= 12 && obj.fontSize <= 28 ? Math.round(obj.fontSize) : DEFAULT_SETTINGS.fontSize;
  return {
    textFont: asChoice(obj.textFont, ['sans', 'serif', 'rounded', 'mono', 'custom'] as const, DEFAULT_SETTINGS.textFont),
    customText: typeof obj.customText === 'string' ? obj.customText : '',
    codeFont: asChoice(obj.codeFont, ['mono', 'custom'] as const, DEFAULT_SETTINGS.codeFont),
    customCode: typeof obj.customCode === 'string' ? obj.customCode : '',
    fontSize: size,
    pageWidth: asChoice(obj.pageWidth, ['narrow', 'normal', 'wide', 'full'] as const, DEFAULT_SETTINGS.pageWidth),
    theme: asChoice(obj.theme, ['system', 'light', 'dark'] as const, DEFAULT_SETTINGS.theme),
    mode: asChoice(obj.mode, ['live', 'source', 'reading'] as const, DEFAULT_SETTINGS.mode),
  };
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    throw new Error(`Could not save settings: ${(err as Error).message}`);
  }
}

function cleanFontName(name: string): string {
  return name.replace(/["\\;{}]/g, '').trim();
}

export function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function effectiveTheme(settings: Settings, systemDark = systemPrefersDark()): 'light' | 'dark' {
  if (settings.theme === 'light' || settings.theme === 'dark') return settings.theme;
  return systemDark ? 'dark' : 'light';
}

export function applySettings(settings: Settings): void {
  const root = document.documentElement;
  const theme = effectiveTheme(settings);
  root.dataset.mode = theme;
  root.dataset.theme = theme;

  const textFamily =
    settings.textFont === 'custom' && cleanFontName(settings.customText)
      ? `"${cleanFontName(settings.customText)}", ${TEXT_STACKS.sans}`
      : TEXT_STACKS[settings.textFont === 'custom' ? 'sans' : settings.textFont];
  root.style.setProperty('--atomic-editor-font', textFamily);

  const codeFamily =
    settings.codeFont === 'custom' && cleanFontName(settings.customCode)
      ? `"${cleanFontName(settings.customCode)}", ${MONO_STACK}`
      : MONO_STACK;
  root.style.setProperty('--atomic-editor-font-mono', codeFamily);
  root.style.setProperty('--atomic-editor-body-size', `${settings.fontSize / 16}rem`);
  root.style.setProperty('--atomic-editor-measure', PAGE_WIDTHS[settings.pageWidth]);
}
