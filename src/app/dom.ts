export type AttrMap = Record<string, string | boolean | undefined>;

/** Create an element with attributes and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: AttrMap = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

const ICON_PATHS: Record<string, string[]> = {
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  note: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 13h6', 'M9 17h4'],
  attachment: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M9 8.5a1 1 0 1 0 0 2a1 1 0 1 0 0-2'],
  plus: ['M12 5v14', 'M5 12h14'],
  folderPlus: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M12 11v6', 'M9 14h6'],
  refresh: ['M20 12a8 8 0 1 1-2.4-5.7', 'M20 4v5h-5'],
  search: ['M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12', 'M20 20l-4.2-4.2'],
  settings: ['M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6', 'M4 12h2', 'M18 12h2', 'M12 4v2', 'M12 18v2', 'M6.3 6.3l1.4 1.4', 'M16.3 16.3l1.4 1.4', 'M17.7 6.3l-1.4 1.4', 'M7.7 16.3l-1.4 1.4'],
  sun: ['M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8', 'M12 2v2', 'M12 20v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M2 12h2', 'M20 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
  moon: ['M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  chevronRight: ['M9 6l6 6-6 6'],
  chevronDown: ['M6 9l6 6 6-6'],
  more: ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'],
  trash: ['M4 7h16', 'M9 7V5h6v2', 'M6 7l1 13h10l1-13'],
  edit: ['M4 20l4-1 11-11-3-3L5 16z'],
  heading: ['M6 5v14', 'M18 5v14', 'M6 12h12'],
  bold: ['M7 5h6a3.5 3.5 0 0 1 0 7H7z', 'M7 12h7a3.5 3.5 0 0 1 0 7H7z'],
  italic: ['M10 5h8', 'M6 19h8', 'M14 5l-4 14'],
  bulletList: ['M5 7h.01', 'M5 12h.01', 'M5 17h.01', 'M9 7h10', 'M9 12h10', 'M9 17h10'],
  orderedList: ['M5 5h2v4', 'M5 15h2v4', 'M9 7h10', 'M9 17h10'],
  task: ['M4 6h4v4H4z', 'M4 14h4v4H4z', 'M10 8h10', 'M10 16h10', 'M5 15.5l1 1 2-2'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1'],
  code: ['M8 8l-4 4 4 4', 'M16 8l4 4-4 4'],
  codeBlock: ['M4 5h16v14H4z', 'M9 10l-2 2 2 2', 'M15 10l2 2-2 2'],
  table: ['M4 5h16v14H4z', 'M4 10h16', 'M4 15h16', 'M10 5v14'],
  callout: ['M5 5h14v11H11l-4 3v-3H5z', 'M8 9h8', 'M8 12h5'],
  backlink: ['M10 14h4', 'M8 10H5a3 3 0 0 0 0 6h3', 'M16 10h3a3 3 0 0 1 0 6h-3', 'M9 13h6'],
  panel: ['M4 5h16v14H4z', 'M15 5v14'],
};

export type IconName = keyof typeof ICON_PATHS;

/** Inline stroke icon from the single hand-written set; always decorative. */
export function icon(name: IconName, size = 18): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const paths = ICON_PATHS[name];
  if (!paths) throw new Error(`Unknown icon: "${String(name)}"`);
  for (const d of paths) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
