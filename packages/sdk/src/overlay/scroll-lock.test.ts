import { afterEach, describe, expect, it } from 'vitest';

import { lockPageScroll, SCROLL_LOCK_ATTRIBUTE } from './scroll-lock';

const html = () => document.documentElement;
const declaration = (style: CSSStyleDeclaration, property: string) => [
  style.getPropertyValue(property),
  style.getPropertyPriority(property)
];

describe('the page scroll lock', () => {
  afterEach(() => {
    html().removeAttribute('style');
    document.body.removeAttribute('style');
  });

  it('locks with !important, so a host stylesheet rule written with !important cannot keep the page scrolling', () => {
    const release = lockPageScroll();
    try {
      for (const element of [html(), document.body]) {
        for (const property of ['overflow', 'overflow-x', 'overflow-y']) {
          expect(declaration(element.style, property)).toEqual(['hidden', 'important']);
        }
      }
    } finally {
      release();
    }
    expect(html().getAttribute('style')).toBeNull();
    expect(document.body.getAttribute('style')).toBeNull();
  });

  it('hands back a lone inline overflow-y: scroll !important with its priority', () => {
    html().style.setProperty('overflow-y', 'scroll', 'important');

    const release = lockPageScroll();
    expect(html().style.getPropertyValue('overflow-y')).toBe('hidden');
    release();

    expect(declaration(html().style, 'overflow-y')).toEqual(['scroll', 'important']);
    expect(declaration(html().style, 'overflow-x')).toEqual(['', '']);
    expect(html().hasAttribute(SCROLL_LOCK_ATTRIBUTE)).toBe(false);
  });

  it('hands back a complete overflow: auto !important on the body with its priority', () => {
    document.body.style.setProperty('overflow', 'auto', 'important');

    const release = lockPageScroll();
    expect(document.body.style.getPropertyValue('overflow-y')).toBe('hidden');
    release();

    expect(declaration(document.body.style, 'overflow')).toEqual(['auto', 'important']);
  });

  it('hands back a host overflow shorthand written with var() as one unit', () => {
    document.body.style.setProperty('overflow', 'var(--page-overflow)', 'important');
    const written = declaration(document.body.style, 'overflow');

    const release = lockPageScroll();
    expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');
    release();

    expect(declaration(document.body.style, 'overflow')).toEqual(written);
  });

  it.each([
    ['the modal (body only) first, released first', false, [0, 1]],
    ['the modal first, released last', false, [1, 0]],
    ['the overlay first, released first', true, [0, 1]],
    ['the overlay first, released last', true, [1, 0]]
  ] as const)(
    'is one lock for the modal and the overlay: %s hands the host body back once',
    (_, overlayFirst, releaseOrder) => {
      document.body.style.setProperty('overflow', 'auto');
      const modal = () => lockPageScroll({ root: false });
      const overlay = () => lockPageScroll();
      const releases = overlayFirst ? [overlay(), modal()] : [modal(), overlay()];
      expect(html().hasAttribute(SCROLL_LOCK_ATTRIBUTE)).toBe(true);

      releases[releaseOrder[0]]();
      // The other holder is still open: the body stays locked.
      expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');
      releases[releaseOrder[1]]();

      expect(declaration(document.body.style, 'overflow')).toEqual(['auto', '']);
      expect(html().getAttribute('style')).toBeNull();
      expect(html().hasAttribute(SCROLL_LOCK_ATTRIBUTE)).toBe(false);
    }
  );

  it('locks only the body for the modal: no <html> lock and no gutter', () => {
    const release = lockPageScroll({ root: false });
    expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');
    expect(html().getAttribute('style')).toBeNull();
    expect(html().hasAttribute(SCROLL_LOCK_ATTRIBUTE)).toBe(false);
    release();
    expect(document.body.getAttribute('style')).toBeNull();
  });

  it('leaves no style attribute on a page that had none, after several holders release in any order', () => {
    const releases = [lockPageScroll(), lockPageScroll(), lockPageScroll()];
    releases[1]();
    releases[0]();
    expect(html().hasAttribute(SCROLL_LOCK_ATTRIBUTE)).toBe(true);
    releases[2]();

    expect(html().getAttribute('style')).toBeNull();
    expect(document.body.getAttribute('style')).toBeNull();
  });
});
