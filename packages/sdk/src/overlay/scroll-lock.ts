/**
 * The host page's scroll lock while a booking overlay is open.
 *
 * `overflow: hidden` on `<html>` and `<body>` (iOS Safari honours it since 16), never
 * `position: fixed` on the body: a pinned body that is not handed back leaves the whole
 * host page frozen and untappable. Every overlay on the page shares one counted lock, so
 * three `<reservine-button>`s each holding and releasing in any order hand the page back
 * exactly once, with the inline styles it had before.
 */

/**
 * The inline declarations the lock overwrites. The shorthand comes first and its longhands
 * after: release removes or writes the shorthand, then puts each longhand back on its own,
 * so a host's lone `overflow-y: scroll !important` survives with its priority.
 */
const OVERFLOW_PROPERTIES = ['overflow', 'overflow-x', 'overflow-y'] as const;
const GUTTER_PROPERTY = 'scrollbar-gutter';

interface SavedDeclaration {
  property: string;
  value: string;
  priority: string;
}

export const SCROLL_LOCK_ATTRIBUTE = 'data-reservine-scroll-lock';

let holders = 0;
let saved: { style: CSSStyleDeclaration; declarations: SavedDeclaration[] }[] | null = null;

const save = (style: CSSStyleDeclaration, properties: readonly string[]) => ({
  style,
  declarations: properties.map((property) => ({
    property,
    value: style.getPropertyValue(property),
    priority: style.getPropertyPriority(property)
  }))
});

/** Puts each declaration back exactly: its value and its `!important`, or no declaration at all. */
const restore = ({ style, declarations }: { style: CSSStyleDeclaration; declarations: SavedDeclaration[] }) => {
  for (const { property, value, priority } of declarations) {
    if (value) style.setProperty(property, value, priority);
    else style.removeProperty(property);
  }
};

/** Locks the page scroll; returns the release. Releasing twice is a no-op. */
export function lockPageScroll(): () => void {
  if (typeof document === 'undefined') return () => {};

  const html = document.documentElement;
  const body = document.body;

  if (holders === 0) {
    // The classic scrollbar disappears with overflow: hidden; keep its gutter so the page does not jump.
    const scrollbarWidth = window.innerWidth - html.clientWidth;
    saved = [save(html.style, [...OVERFLOW_PROPERTIES, GUTTER_PROPERTY]), save(body.style, OVERFLOW_PROPERTIES)];
    // Writing an inline declaration replaces the host's, its `!important` included; release puts it back.
    if (scrollbarWidth > 0) html.style.setProperty(GUTTER_PROPERTY, 'stable');
    for (const style of [html.style, body.style]) {
      for (const property of OVERFLOW_PROPERTIES) style.setProperty(property, 'hidden');
    }
    html.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
  }
  holders += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders > 0 || !saved) return;

    for (const entry of saved) restore(entry);
    for (const element of [html, body]) {
      if (element.getAttribute('style') === '') element.removeAttribute('style');
    }
    html.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
    saved = null;
  };
}
