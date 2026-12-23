// Callout type normalisation shared by the syntax and preview layers.

export type CalloutGroup =
  | 'note'
  | 'summary'
  | 'info'
  | 'todo'
  | 'tip'
  | 'success'
  | 'question'
  | 'warning'
  | 'failure'
  | 'danger'
  | 'bug'
  | 'example'
  | 'quote';

const GROUP_BY_TYPE: Record<string, CalloutGroup> = {
  note: 'note',
  abstract: 'summary',
  summary: 'summary',
  tldr: 'summary',
  info: 'info',
  todo: 'todo',
  tip: 'tip',
  hint: 'tip',
  important: 'tip',
  success: 'success',
  check: 'success',
  done: 'success',
  question: 'question',
  help: 'question',
  faq: 'question',
  warning: 'warning',
  caution: 'warning',
  attention: 'warning',
  failure: 'failure',
  fail: 'failure',
  missing: 'failure',
  danger: 'danger',
  error: 'danger',
  bug: 'bug',
  example: 'example',
  quote: 'quote',
  cite: 'quote',
};

/** Colour group for a callout type (unknown types fall back to `note`). */
export function calloutGroup(type: string): CalloutGroup {
  return GROUP_BY_TYPE[type.toLowerCase()] ?? 'note';
}

/** Default title when a callout has no custom title: the type, capitalised. */
export function calloutTitle(type: string): string {
  if (!type) return 'Note';
  return type.charAt(0).toUpperCase() + type.slice(1);
}
