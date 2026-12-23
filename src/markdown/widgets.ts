import { WidgetType } from '@codemirror/view';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { MarkdownHost } from './api';
import { isImageTarget, parseEmbedBody, parseEmbedSize } from './embed-util';

let mermaidSeq = 0;
const mermaidCache = new Map<string, { svg: string } | { error: string }>();

export class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
  ) {
    super();
  }

  eq(other: MathWidget): boolean {
    return other.tex === this.tex && other.display === this.display;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = this.display ? 'cm-mv-math cm-mv-math-block' : 'cm-mv-math cm-mv-math-inline';
    try {
      span.innerHTML = katex.renderToString(this.tex, {
        displayMode: this.display,
        throwOnError: false,
      });
    } catch (error) {
      span.classList.add('cm-mv-math-error');
      span.textContent = `Math error: ${error instanceof Error ? error.message : String(error)}`;
    }
    return span;
  }
}

export class CalloutHeaderWidget extends WidgetType {
  constructor(readonly title: string) {
    super();
  }

  eq(other: CalloutHeaderWidget): boolean {
    return other.title === this.title;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-mv-callout-title';
    span.textContent = this.title;
    return span;
  }
}

export class FootnoteRefWidget extends WidgetType {
  constructor(readonly id: string) {
    super();
  }

  eq(other: FootnoteRefWidget): boolean {
    return other.id === this.id;
  }

  toDOM(): HTMLElement {
    const sup = document.createElement('sup');
    sup.className = 'cm-mv-footnote-ref';
    sup.textContent = this.id;
    return sup;
  }
}

export class EmbedWidget extends WidgetType {
  constructor(
    readonly host: MarkdownHost,
    readonly body: string,
  ) {
    super();
  }

  eq(other: EmbedWidget): boolean {
    return other.body === this.body && other.host === this.host;
  }

  toDOM(): HTMLElement {
    const { target, size } = parseEmbedBody(this.body);
    const wrap = document.createElement('span');
    wrap.className = 'cm-mv-embed';
    wrap.dataset.embedTarget = target;
    const isImage = isImageTarget(target);

    if (isImage) {
      const dims = parseEmbedSize(size);
      const placeholder = document.createElement('span');
      placeholder.className = 'cm-mv-embed-missing';
      placeholder.textContent = `Image not found: ${target}`;
      this.host
        .resolveImage(target)
        .then((url) => {
          if (!wrap.isConnected) return;
          if (!url) {
            wrap.appendChild(placeholder);
            return;
          }
          const img = document.createElement('img');
          img.className = 'cm-mv-embed-image';
          img.src = url;
          img.alt = target;
          if (dims.width) img.width = dims.width;
          if (dims.height) img.height = dims.height;
          if (dims.width && !dims.height) img.style.width = `${dims.width}px`;
          wrap.appendChild(img);
        })
        .catch((error: unknown) => {
          placeholder.textContent = `Image failed: ${target} (${error instanceof Error ? error.message : String(error)})`;
          if (wrap.isConnected) wrap.appendChild(placeholder);
        });
      return wrap;
    }

    const box = document.createElement('span');
    box.className = 'cm-mv-embed-note';
    box.textContent = 'Loading note…';
    wrap.appendChild(box);
    this.host
      .readEmbeddedNote(target)
      .then((note) => {
        if (!wrap.isConnected) return;
        if (!note) {
          box.classList.add('cm-mv-embed-missing');
          box.textContent = `Note not found: ${target}`;
          return;
        }
        const lines = note.text.split('\n').slice(0, 40).join('\n');
        box.textContent = lines;
      })
      .catch((error: unknown) => {
        if (!wrap.isConnected) return;
        box.textContent = `Note failed: ${target} (${error instanceof Error ? error.message : String(error)})`;
      });
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class MermaidWidget extends WidgetType {
  constructor(readonly code: string) {
    super();
  }

  eq(other: MermaidWidget): boolean {
    return other.code === this.code;
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-mv-mermaid';
    const cached = mermaidCache.get(this.code);
    if (cached) {
      this.fill(wrap, cached);
      return wrap;
    }
    const loading = document.createElement('div');
    loading.className = 'cm-mv-mermaid-loading';
    loading.textContent = 'Rendering diagram…';
    wrap.appendChild(loading);
    const id = `mv-mermaid-${++mermaidSeq}`;
    import('mermaid')
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
        const result = await mermaid.render(id, this.code);
        return result.svg;
      })
      .then((svg) => {
        mermaidCache.set(this.code, { svg });
        if (wrap.isConnected) this.fill(wrap, { svg });
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        mermaidCache.set(this.code, { error: message });
        if (wrap.isConnected) this.fill(wrap, { error: message });
      });
    return wrap;
  }

  private fill(wrap: HTMLElement, result: { svg: string } | { error: string }): void {
    wrap.textContent = '';
    if ('svg' in result) {
      const holder = document.createElement('div');
      holder.className = 'cm-mv-mermaid-svg';
      holder.innerHTML = result.svg;
      wrap.appendChild(holder);
    } else {
      const error = document.createElement('pre');
      error.className = 'cm-mv-mermaid-error';
      error.textContent = `Mermaid error: ${result.error}`;
      wrap.appendChild(error);
    }
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class HtmlBlockWidget extends WidgetType {
  constructor(readonly html: string) {
    super();
  }

  eq(other: HtmlBlockWidget): boolean {
    return other.html === this.html;
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-mv-html';
    wrap.innerHTML = DOMPurify.sanitize(this.html, {
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'meta', 'link', 'base'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
    });
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function formatPropertyValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return stringifyYaml(value).trim();
  } catch {
    return JSON.stringify(value);
  }
}

export class PropertiesWidget extends WidgetType {
  constructor(readonly yamlText: string) {
    super();
  }

  eq(other: PropertiesWidget): boolean {
    return other.yamlText === this.yamlText;
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-mv-properties';
    try {
      const data: unknown = parseYaml(this.yamlText);
      if (data === null || data === undefined) {
        const empty = document.createElement('div');
        empty.className = 'cm-mv-properties-empty';
        empty.textContent = 'Properties (empty)';
        wrap.appendChild(empty);
        return wrap;
      }
      if (typeof data !== 'object' || Array.isArray(data)) {
        const error = document.createElement('div');
        error.className = 'cm-mv-properties-error';
        error.textContent = 'Properties: front matter must be a YAML mapping';
        wrap.appendChild(error);
        return wrap;
      }
      const table = document.createElement('table');
      table.className = 'cm-mv-properties-table';
      const tbody = document.createElement('tbody');
      for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
        const row = document.createElement('tr');
        const keyCell = document.createElement('th');
        keyCell.textContent = key;
        const valueCell = document.createElement('td');
        valueCell.textContent = formatPropertyValue(value);
        row.appendChild(keyCell);
        row.appendChild(valueCell);
        tbody.appendChild(row);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
    } catch (error) {
      const raw = document.createElement('pre');
      raw.className = 'cm-mv-properties-raw';
      raw.textContent = this.yamlText;
      const message = document.createElement('div');
      message.className = 'cm-mv-properties-error';
      message.textContent = `Invalid YAML: ${error instanceof Error ? error.message : String(error)}`;
      wrap.appendChild(message);
      wrap.appendChild(raw);
    }
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class CopyButtonWidget extends WidgetType {
  constructor(readonly code: string) {
    super();
  }

  eq(other: CopyButtonWidget): boolean {
    return other.code === this.code;
  }

  toDOM(): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-mv-copy';
    button.textContent = 'Copy';
    button.setAttribute('aria-label', 'Copy code');
    let timer: number | undefined;
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigator.clipboard
        .writeText(this.code)
        .then(() => {
          button.textContent = 'Copied';
          if (timer !== undefined) window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            button.textContent = 'Copy';
            timer = undefined;
          }, 1500);
        })
        .catch((error: unknown) => {
          button.textContent = `Copy failed: ${error instanceof Error ? error.message : String(error)}`;
        });
    });
    return button;
  }

  ignoreEvent(): boolean {
    return true;
  }
}
