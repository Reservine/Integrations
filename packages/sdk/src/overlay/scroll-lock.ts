/**
 * The host page's scroll lock while a booking overlay is open.
 *
 * `overflow: hidden` on `<html>` and `<body>` (iOS Safari honours it since 16), never
 * `position: fixed` on the body: a pinned body that is not handed back leaves the whole
 * host page frozen and untappable. Every overlay on the page shares one counted lock, so
 * three `<reservine-button>`s each holding and releasing in any order hand the page back
 * exactly once, with the inline styles it had before.
 */

interface SavedStyles {
  htmlOverflow: string;
  bodyOverflow: string;
  htmlScrollbarGutter: string;
}

export const SCROLL_LOCK_ATTRIBUTE = 'data-reservine-scroll-lock';

let holders = 0;
let saved: SavedStyles | null = null;

/** Locks the page scroll; returns the release. Releasing twice is a no-op. */
export function lockPageScroll(): () => void {
  if (typeof document === 'undefined') return () => {};

  const html = document.documentElement;
  const body = document.body;

  if (holders === 0) {
    // The classic scrollbar disappears with overflow: hidden; keep its gutter so the page does not jump.
    const scrollbarWidth = window.innerWidth - html.clientWidth;
    saved = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      htmlScrollbarGutter: html.style.scrollbarGutter
    };
    if (scrollbarWidth > 0) html.style.scrollbarGutter = 'stable';
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    html.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
  }
  holders += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders > 0 || !saved) return;

    html.style.overflow = saved.htmlOverflow;
    body.style.overflow = saved.bodyOverflow;
    html.style.scrollbarGutter = saved.htmlScrollbarGutter;
    for (const element of [html, body]) {
      if (element.getAttribute('style') === '') element.removeAttribute('style');
    }
    html.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
    saved = null;
  };
}
