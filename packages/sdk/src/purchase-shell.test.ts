import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { ReservineButtonElement } from './contract';
import { OVERLAY_HISTORY_KEY } from './overlay/overlay-history';
import { SCROLL_LOCK_ATTRIBUTE } from './overlay/scroll-lock';

const flush = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

const nextPopState = () =>
  new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));

const mountButton = async (attributes: Record<string, string> = {}) => {
  const element = document.createElement('reservine-button') as ReservineButtonElement;
  element.setAttribute('partner', 'mytimegym');
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  document.body.appendChild(element);
  await flush();
  return element;
};

const trigger = (element: HTMLElement) => element.shadowRoot?.querySelector<HTMLButtonElement>('button') ?? null;
const overlays = () => document.querySelectorAll<HTMLElement>('[data-reservine-overlay]');
const closeControl = () => document.querySelector<HTMLButtonElement>('[data-reservine-overlay-close]');
const html = () => document.documentElement;
const isLocked = () => html().hasAttribute(SCROLL_LOCK_ATTRIBUTE);
const overlayEntry = () => (window.history.state as Record<string, unknown> | null)?.[OVERLAY_HISTORY_KEY];

const openChanges = (element: HTMLElement) => {
  const changes: boolean[] = [];
  element.addEventListener('reservine-open-change', (event) => changes.push((event as CustomEvent).detail.open));
  return changes;
};

describe('the booking overlay', () => {
  beforeAll(async () => {
    await import('./register');
  });

  afterEach(async () => {
    document.body.innerHTML = '';
    // Let a back the last test queued land before the next test pushes its own entry.
    await flush();
    window.history.replaceState(null, '');
    html().removeAttribute('style');
    document.body.removeAttribute('style');
    html().lang = '';
    vi.restoreAllMocks();
    await flush();
  });

  it('opens a dialog with a close control, a title and the booking iframe, and moves focus to close', async () => {
    html().lang = 'cs';
    const element = await mountButton({ text: 'Rezervovat' });
    const changes = openChanges(element);

    trigger(element)?.click();
    await flush();

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(dialog?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Rezervace');
    expect(closeControl()?.getAttribute('aria-label')).toBe('Zavřít a vrátit se na stránku');
    expect(closeControl()?.textContent?.trim()).toBe('Zavřít');
    expect(document.querySelector('iframe[title="Reservine"]')?.getAttribute('src')).toMatch(
      /^https:\/\/mytimegym\.reservine\.me\//
    );
    expect(document.activeElement).toBe(closeControl());
    expect(trigger(element)?.getAttribute('aria-expanded')).toBe('true');
    expect(element.opened).toBe(true);
    expect(changes).toEqual([true]);
    // Portaled to <body>, outside the element's shadow root.
    expect(overlays()[0].parentElement).toBe(document.body);
  });

  it('closes on ✕: unmounts, releases the scroll lock, pops its history entry and returns focus', async () => {
    html().style.overflow = 'scroll';
    const element = await mountButton();
    const changes = openChanges(element);
    const lengthBefore = window.history.length;
    const back = vi.spyOn(window.history, 'back');

    trigger(element)?.focus();
    trigger(element)?.click();
    await flush();
    expect(isLocked()).toBe(true);
    expect(html().style.overflow).toBe('hidden');
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.history.length).toBe(lengthBefore + 1);
    expect(overlayEntry()).toBeTruthy();

    const popped = nextPopState();
    closeControl()?.click();
    await flush();

    expect(overlays()).toHaveLength(0);
    expect(document.querySelector('iframe[title="Reservine"]')).toBeNull();
    expect(isLocked()).toBe(false);
    expect(html().style.overflow).toBe('scroll');
    expect(document.body.getAttribute('style')).toBeNull();
    expect(element.opened).toBe(false);
    expect(changes).toEqual([true, false]);
    expect(element.shadowRoot?.activeElement).toBe(trigger(element));
    expect(back).toHaveBeenCalledTimes(1);

    await popped;
    await flush();
    expect(overlayEntry()).toBeUndefined();
    // Back from its own entry fires popstate on a closed overlay: nothing else happens.
    expect(changes).toEqual([true, false]);
  });

  it('closes on browser / OS back without traversing history a second time', async () => {
    const element = await mountButton();
    const changes = openChanges(element);
    trigger(element)?.click();
    await flush();
    const back = vi.spyOn(window.history, 'back');

    const popped = nextPopState();
    window.history.go(-1);
    await popped;
    await flush();

    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
    expect(element.opened).toBe(false);
    expect(changes).toEqual([true, false]);
    expect(back).not.toHaveBeenCalled();
  });

  it('keeps the host router state on its entry and gives it back unchanged', async () => {
    window.history.replaceState({ idx: 3, key: 'host' }, '');
    const element = await mountButton();
    trigger(element)?.click();
    await flush();
    expect(window.history.state).toMatchObject({ idx: 3, key: 'host' });

    const popped = nextPopState();
    element.close();
    await popped;
    expect(window.history.state).toEqual({ idx: 3, key: 'host' });
  });

  it('closes on Escape and on the backdrop', async () => {
    const element = await mountButton();

    element.open();
    await flush();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);

    element.open();
    await flush();
    document.querySelector<HTMLElement>('[data-reservine-overlay-backdrop]')?.click();
    await flush();
    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
  });

  it('traps focus: focus that leaves the overlay comes back to the close control', async () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    const element = await mountButton();
    element.open();
    await flush();

    outside.focus();
    expect(document.activeElement).toBe(closeControl());
  });

  it('closes only when its own frame posts reservine-close', async () => {
    const element = await mountButton();
    element.open();
    await flush();
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Reservine"]');
    const origin = new URL(frame?.src ?? '').origin;

    window.dispatchEvent(new MessageEvent('message', { origin, source: null, data: { type: 'reservine-close' } }));
    await flush();
    expect(element.opened).toBe(true);

    window.dispatchEvent(
      new MessageEvent('message', { origin, source: frame?.contentWindow ?? null, data: { type: 'reservine-close' } })
    );
    await flush();
    expect(element.opened).toBe(false);
    expect(overlays()).toHaveLength(0);
  });

  it('lets three buttons on one page open and close in turn, and hands the page back every time', async () => {
    const buttons = [await mountButton(), await mountButton(), await mountButton()];

    for (const element of buttons) {
      trigger(element)?.click();
      await flush();
      expect(overlays()).toHaveLength(1);
      expect(isLocked()).toBe(true);

      const popped = nextPopState();
      closeControl()?.click();
      await popped;
      await flush();
      expect(overlays()).toHaveLength(0);
      expect(isLocked()).toBe(false);
      expect(html().getAttribute('style')).toBeNull();
    }
  });

  it('keeps the page locked until the last of several open overlays closes, in any order', async () => {
    const [first, second, third] = [await mountButton(), await mountButton(), await mountButton()];
    first.open();
    second.open();
    third.open();
    await flush();
    expect(overlays()).toHaveLength(3);
    // Only the topmost traps focus and answers Escape.
    const closes = document.querySelectorAll<HTMLButtonElement>('[data-reservine-overlay-close]');
    expect(document.activeElement).toBe(closes[2]);
    closes[0].focus();
    expect(document.activeElement).toBe(closes[2]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect([first.opened, second.opened, third.opened]).toEqual([true, true, false]);
    third.open();
    await flush();

    second.close();
    first.close();
    await flush();
    expect(overlays()).toHaveLength(1);
    expect(isLocked()).toBe(true);

    third.close();
    await flush();
    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
    expect(html().getAttribute('style')).toBeNull();
  });

  it('cleans up when the element is removed while open, without traversing history', async () => {
    const element = await mountButton();
    element.open();
    await flush();
    const back = vi.spyOn(window.history, 'back');

    element.remove();
    await flush();

    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
    expect(back).not.toHaveBeenCalled();
    expect(overlayEntry()).toBeUndefined();
  });

  it('follows the opened property both ways', async () => {
    const element = await mountButton();
    const changes = openChanges(element);

    element.opened = true;
    await flush();
    expect(overlays()).toHaveLength(1);

    element.opened = false;
    await flush();
    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
    expect(changes).toEqual([true, false]);
  });
});
