/**
 * The host page's ONE scroll lock, shared by every booking surface on the page.
 *
 * `overflow: hidden`, never `position: fixed` on the body: a pinned body that is not handed
 * back leaves the whole host page frozen and untappable. The classic modal locks `<body>`
 * only, as it did in SDK 1.5; the full-screen overlay also locks `<html>` (iOS Safari honours
 * it since 16). Each element is counted on its own: its first holder snapshots the host's
 * inline declarations and its last holder hands them back, so modals and overlays opening and
 * closing in any order, or removed while open, give the page back exactly once.
 */

/** The inline declarations the lock overwrites; release puts each back as the host wrote it. */
const OVERFLOW = 'overflow';
const OVERFLOW_LONGHANDS = ['overflow-x', 'overflow-y'] as const;
const GUTTER = 'scrollbar-gutter';

interface SavedDeclaration {
  value: string;
  priority: string;
}

type Snapshot = Record<string, SavedDeclaration>;

interface ElementLock {
  holders: number;
  snapshot: Snapshot;
}

export const SCROLL_LOCK_ATTRIBUTE = 'data-reservine-scroll-lock';

const locks = new Map<HTMLElement, ElementLock>();

const read = (style: CSSStyleDeclaration, property: string): SavedDeclaration => ({
  value: style.getPropertyValue(property),
  priority: style.getPropertyPriority(property)
});

const write = (style: CSSStyleDeclaration, property: string, { value, priority }: SavedDeclaration) => {
  if (value) style.setProperty(property, value, priority);
  else style.removeProperty(property);
};

/**
 * Puts the overflow back exactly. A shorthand the host wrote reads back whole (`auto !important`,
 * `hidden scroll`, `var(--page-overflow)`) and goes back as one unit: a `var()` shorthand's
 * longhands read as empty, and replaying them would erase it. Without one, each longhand
 * returns on its own with its own `!important`, or not at all. (The lock's own longhands go
 * first, so the shorthand also comes back whole where an engine keeps the two apart.)
 */
const restoreOverflow = (style: CSSStyleDeclaration, snapshot: Snapshot) => {
  const shorthand = snapshot[OVERFLOW];
  if (shorthand.value) {
    for (const property of OVERFLOW_LONGHANDS) style.removeProperty(property);
    style.setProperty(OVERFLOW, shorthand.value, shorthand.priority);
    return;
  }
  style.removeProperty(OVERFLOW);
  for (const property of OVERFLOW_LONGHANDS) write(style, property, snapshot[property]);
};

const acquire = (element: HTMLElement, properties: readonly string[], apply: () => void) => {
  const lock = locks.get(element);
  if (lock) {
    lock.holders += 1;
    return;
  }
  const snapshot: Snapshot = {};
  for (const property of properties) snapshot[property] = read(element.style, property);
  locks.set(element, { holders: 1, snapshot });
  apply();
};

const release = (element: HTMLElement) => {
  const lock = locks.get(element);
  if (!lock) return;
  lock.holders -= 1;
  if (lock.holders > 0) return;
  locks.delete(element);

  const { style } = element;
  restoreOverflow(style, lock.snapshot);
  if (lock.snapshot[GUTTER]) write(style, GUTTER, lock.snapshot[GUTTER]);
  if (element === document.documentElement) element.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
  if (element.getAttribute('style') === '') element.removeAttribute('style');
};

const hideOverflow = (style: CSSStyleDeclaration) => {
  // Writing an inline declaration replaces the host's, its `!important` included; release puts it back.
  // The shorthand and then each longhand: a host's lone `overflow-y: scroll !important` is replaced too.
  // Written `!important`: an inline important declaration outranks a host stylesheet's
  // `html { overflow-y: scroll !important }`, which would otherwise keep the page scrolling.
  for (const property of [OVERFLOW, ...OVERFLOW_LONGHANDS]) style.setProperty(property, 'hidden', 'important');
};

/**
 * Locks the page scroll; returns the release. Releasing twice is a no-op.
 * `root: false` locks `<body>` alone (the classic modal); the default also locks `<html>`.
 */
export function lockPageScroll({ root = true }: { root?: boolean } = {}): () => void {
  if (typeof document === 'undefined') return () => {};

  const html = document.documentElement;
  const body = document.body;
  const elements: HTMLElement[] = [];

  if (root) {
    // Measured before anything is hidden: the classic scrollbar's width, kept as a gutter so the page does not jump.
    const scrollbarWidth = window.innerWidth - html.clientWidth;
    acquire(html, [OVERFLOW, ...OVERFLOW_LONGHANDS, GUTTER], () => {
      if (scrollbarWidth > 0) html.style.setProperty(GUTTER, 'stable');
      hideOverflow(html.style);
      html.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    });
    elements.push(html);
  }
  acquire(body, [OVERFLOW, ...OVERFLOW_LONGHANDS], () => hideOverflow(body.style));
  elements.push(body);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const element of elements) release(element);
  };
}
