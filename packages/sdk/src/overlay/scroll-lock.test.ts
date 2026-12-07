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
