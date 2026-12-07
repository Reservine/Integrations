import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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

const bookingFrame = () => document.querySelector<HTMLIFrameElement>('iframe[title="Reservine"]');

/** A booking url without the cache-buster (`_cb`) every open adds. */
const withoutCacheBuster = (src: string | null | undefined) => {
  const url = new URL(src ?? 'about:blank');
  url.searchParams.delete('_cb');
  return url.toString();
};

/** The embedded app posting to the host: from this booking's own frame unless another source is given. */
const post = (data: unknown, source: Window | null = bookingFrame()?.contentWindow ?? null) =>
  window.dispatchEvent(
    new MessageEvent('message', { origin: new URL(bookingFrame()?.src ?? 'about:blank').origin, source, data })
  );

const openChanges = (element: HTMLElement) => {
  const changes: boolean[] = [];
  element.addEventListener('reservine-open-change', (event) => changes.push((event as CustomEvent).detail.open));
  return changes;
};

/** The page's device: a viewport width and whether its primary pointer is coarse (touch). */
const setDevice = ({ width, coarse }: { width: number; coarse: boolean }) => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => {
    const minWidth = /min-width:\s*(\d+)px/.exec(query);
    const matches = minWidth ? width >= Number(minWidth[1]) : query.includes('pointer: coarse') ? coarse : false;
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    };
  }) as unknown as typeof window.matchMedia;
};

const resetPage = async () => {
  document.body.innerHTML = '';
  // Let a back the last test queued land before the next test pushes its own entry.
  await flush();
  window.history.replaceState(null, '');
  html().removeAttribute('style');
  document.body.removeAttribute('style');
  html().lang = '';
  vi.restoreAllMocks();
  delete (window as Partial<Window>).matchMedia;
  await flush();
};

describe('the full-screen overlay (touch at any width, or a narrow window)', () => {
  beforeAll(async () => {
    await import('./register');
  });

  beforeEach(() => setDevice({ width: 390, coarse: true }));

  afterEach(resetPage);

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

  it('closes on Escape (a hardware keyboard on a tablet)', async () => {
    const element = await mountButton();

    element.open();
    await flush();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
  });

  it.each([
    { name: 'an iPad in landscape', width: 1180, coarse: true },
    { name: 'a touch laptop', width: 1440, coarse: true },
    { name: 'a narrow mouse window', width: 800, coarse: false }
  ])('opens the full-screen overlay, never the modal, on $name', async ({ width, coarse }) => {
    setDevice({ width, coarse });
    const element = await mountButton();

    trigger(element)?.click();
    await flush();

    expect(overlays()).toHaveLength(1);
    expect(document.querySelector('[data-reservine-modal-content]')).toBeNull();
    expect(isLocked()).toBe(true);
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

  it('starts the booking fresh on every reopen, wherever the app last was and however it closed', async () => {
    const element = await mountButton();
    trigger(element)?.click();
    await flush();
    const fresh = bookingFrame()?.getAttribute('src') ?? '';
    const origin = new URL(fresh).origin;
    const closeAndReopen = async (close: () => unknown = () => closeControl()?.click()) => {
      const popped = nextPopState();
      close();
      await popped;
      await flush();
      trigger(element)?.click();
      await flush();
    };

    // Where the app says the visitor is never decides the next open.
    post({ type: 'reservine-navigation', route: `${origin}/branch/1/services` });
    await closeAndReopen();
    expect(withoutCacheBuster(bookingFrame()?.getAttribute('src'))).toBe(withoutCacheBuster(fresh));

    post({ type: 'reservine-navigation', route: `${origin}/branch/1/done` });
    await closeAndReopen(() => post({ type: 'reservine-close' }));
    expect(withoutCacheBuster(bookingFrame()?.getAttribute('src'))).toBe(withoutCacheBuster(fresh));

    // Another service opens at its own url.
    await closeAndReopen(() => {
      element.setAttribute('service', '5');
      closeControl()?.click();
    });
    expect(new URL(bookingFrame()?.getAttribute('src') ?? '').searchParams.get('service')).toBe('5');
  });

  it('loads the newly requested booking when it reopens while the last one is still playing its exit', async () => {
    let finishExit: () => void = () => {};
    const finished = new Promise<void>((resolve) => (finishExit = resolve));
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [{ finished }]
    });
    try {
      const element = await mountButton({ service: '1' });
      trigger(element)?.click();
      await flush();
      const frame = bookingFrame();

      closeControl()?.click();
      await flush();
      expect(overlays()[0].dataset.state).toBe('closing');

      element.setAttribute('service', '2');
      trigger(element)?.click();
      await flush();

      expect(overlays()).toHaveLength(1);
      expect(overlays()[0].dataset.state).toBe('open');
      expect(overlays()[0].hasAttribute('inert')).toBe(false);
      // The same overlay and iframe, now on the booking just asked for.
      expect(bookingFrame()).toBe(frame);
      expect(new URL(bookingFrame()?.getAttribute('src') ?? '').searchParams.get('service')).toBe('2');
      finishExit();
      await flush();
      expect(overlays()).toHaveLength(1);
    } finally {
      delete (Element.prototype as Partial<Element>).getAnimations;
    }
  });

  it('hands the page back at once on close: the exiting overlay is inert and no longer modal while its exit plays', async () => {
    let finishExit: () => void = () => {};
    const finished = new Promise<void>((resolve) => (finishExit = resolve));
    // jsdom has no WAAPI: give the overlay one exit animation that is still running.
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [{ finished }]
    });
    try {
      const element = await mountButton();
      trigger(element)?.focus();
      trigger(element)?.click();
      await flush();
      expect(overlays()[0].hasAttribute('inert')).toBe(false);

      closeControl()?.click();
      await flush();
      expect(overlays()).toHaveLength(1);
      expect(overlays()[0].dataset.state).toBe('closing');
      expect(overlays()[0].hasAttribute('inert')).toBe(true);
      expect(document.querySelector('[role="dialog"]')?.hasAttribute('aria-modal')).toBe(false);
      expect(element.shadowRoot?.activeElement).toBe(trigger(element));

      finishExit();
      await flush();
      expect(overlays()).toHaveLength(0);
    } finally {
      delete (Element.prototype as Partial<Element>).getAnimations;
    }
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

describe('the classic modal (a desktop with a mouse)', () => {
  const modals = () => document.querySelectorAll<HTMLElement>('[data-reservine-modal-content]');
  const modalCloses = () => document.querySelectorAll<HTMLButtonElement>('[data-reservine-modal-close]');

  beforeAll(async () => {
    await import('./register');
  });

  beforeEach(() => setDevice({ width: 1280, coarse: false }));

  afterEach(resetPage);

  it('opens the SDK 1.5 modal: its dialog, close control and iframe, no overlay and no page-wide lock', async () => {
    const element = await mountButton({ text: 'Rezervovat' });
    const changes = openChanges(element);

    trigger(element)?.click();
    await flush();

    const dialog = modals()[0];
    expect(modals()).toHaveLength(1);
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Reservine booking');
    expect(dialog.className).toBe('r-modal-content');
    expect(document.querySelector('.r-modal-overlay')).not.toBeNull();
    expect(modalCloses()[0].getAttribute('aria-label')).toBe('Close modal');
    expect(document.activeElement).toBe(modalCloses()[0]);
    const iframe = dialog.querySelector<HTMLIFrameElement>('.r-modal-slot-content iframe[title="Reservine"]');
    expect(iframe?.getAttribute('src')).toMatch(/^https:\/\/mytimegym\.reservine\.me\//);
    expect(iframe?.allow).toBe('payment');
    // Outside every shadow root, in the modal's own portal.
    expect(dialog.parentElement?.hasAttribute('data-reservine-modal-portal')).toBe(true);
    expect(overlays()).toHaveLength(0);
    // The modal's own body lock, as before: no <html> lock, no gutter.
    expect(document.body.style.overflow).toBe('hidden');
    expect(isLocked()).toBe(false);
    expect(overlayEntry()).toBeTruthy();
    expect(element.opened).toBe(true);
    expect(changes).toEqual([true]);
  });

  it.each([
    ['its close control', () => modalCloses()[0]?.click()],
    ['a click on the dimmed page', () => document.querySelector<HTMLElement>('.r-modal-overlay')?.click()],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))]
  ])('closes on %s: removes the iframe, hands the scroll back and takes its history entry off', async (_, act) => {
    const element = await mountButton();
    const changes = openChanges(element);
    trigger(element)?.click();
    await flush();
    const back = vi.spyOn(window.history, 'back');

    const popped = nextPopState();
    act();
    await flush();

    expect(modals()).toHaveLength(0);
    expect(document.querySelector('.r-modal-overlay')).toBeNull();
    expect(document.querySelector('iframe[title="Reservine"]')).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(element.opened).toBe(false);
    expect(changes).toEqual([true, false]);
    expect(back).toHaveBeenCalledTimes(1);
    await popped;
    await flush();
    expect(overlayEntry()).toBeUndefined();
    expect(changes).toEqual([true, false]);
  });

  it('closes on browser back without traversing history a second time', async () => {
    const element = await mountButton();
    trigger(element)?.click();
    await flush();
    const back = vi.spyOn(window.history, 'back');

    const popped = nextPopState();
    window.history.go(-1);
    await popped;
    await flush();

    expect(modals()).toHaveLength(0);
    expect(document.body.style.overflow).toBe('');
    expect(element.opened).toBe(false);
    expect(back).not.toHaveBeenCalled();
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
    expect(modals()).toHaveLength(0);
  });

  it('reopens with a fresh iframe each time and follows the opened property', async () => {
    const element = await mountButton();
    element.opened = true;
    await flush();
    const first = document.querySelector('iframe[title="Reservine"]');
    element.opened = false;
    await flush();
    expect(modals()).toHaveLength(0);

    element.opened = true;
    await flush();
    expect(document.querySelectorAll('iframe[title="Reservine"]')).toHaveLength(1);
    expect(document.querySelector('iframe[title="Reservine"]')).not.toBe(first);
  });

  it('starts the booking fresh when it reopens, wherever the app last was', async () => {
    const element = await mountButton();
    trigger(element)?.click();
    await flush();
    const fresh = bookingFrame()?.getAttribute('src');
    const origin = new URL(fresh ?? '').origin;

    post({ type: 'reservine-navigation', route: `${origin}/branch/1/services` });
    const popped = nextPopState();
    modalCloses()[0]?.click();
    await popped;
    await flush();
    trigger(element)?.click();
    await flush();

    expect(withoutCacheBuster(bookingFrame()?.getAttribute('src'))).toBe(withoutCacheBuster(fresh));
  });

  it.each([
    ['the modal first, closed first', 'modal', 'modal'],
    ['the modal first, closed last', 'modal', 'overlay'],
    ['the overlay first, closed first', 'overlay', 'overlay'],
    ['the overlay first, closed last', 'overlay', 'modal']
  ] as const)(
    'shares one scroll lock with a full-screen overlay on the same page (%s) and hands the host body back once',
    async (_, openedFirst, closedFirst) => {
      document.body.style.setProperty('overflow', 'auto');
      const [modalButton, overlayButton] = [await mountButton(), await mountButton()];
      const openAs = async (element: ReservineButtonElement, surface: 'modal' | 'overlay') => {
        // The surface is chosen when the booking opens: the window narrows between the two.
        setDevice(surface === 'modal' ? { width: 1280, coarse: false } : { width: 800, coarse: false });
        element.open();
        await flush();
      };
      const buttonFor = { modal: modalButton, overlay: overlayButton };
      const order = openedFirst === 'modal' ? (['modal', 'overlay'] as const) : (['overlay', 'modal'] as const);
      for (const surface of order) await openAs(buttonFor[surface], surface);
      expect(modals()).toHaveLength(1);
      expect(overlays()).toHaveLength(1);

      buttonFor[closedFirst].close();
      await flush();
      // The other one is still open: the page stays locked.
      expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');

      buttonFor[closedFirst === 'modal' ? 'overlay' : 'modal'].close();
      await flush();
      expect(modals()).toHaveLength(0);
      expect(overlays()).toHaveLength(0);
      expect(document.body.style.getPropertyValue('overflow')).toBe('auto');
      expect(isLocked()).toBe(false);
      expect(html().getAttribute('style')).toBeNull();
    }
  );

  it('lets several open modals answer Escape and hold focus only on the topmost, and keeps the body locked until the last closes', async () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    const [first, second, third] = [await mountButton(), await mountButton(), await mountButton()];
    first.open();
    await flush();
    second.open();
    await flush();
    third.open();
    await flush();
    expect(modals()).toHaveLength(3);

    const closes = modalCloses();
    expect(document.activeElement).toBe(closes[2]);
    outside.focus();
    expect(document.activeElement).toBe(closes[2]);
    closes[0].focus();
    expect(document.activeElement).toBe(closes[2]);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect([first.opened, second.opened, third.opened]).toEqual([true, true, false]);

    first.close();
    await flush();
    expect(document.body.style.overflow).toBe('hidden');
    second.close();
    await flush();
    expect(modals()).toHaveLength(0);
    expect(document.body.style.overflow).toBe('');
  });

  it('lets three buttons on one page open and close in turn', async () => {
    const buttons = [await mountButton(), await mountButton(), await mountButton()];

    for (const element of buttons) {
      trigger(element)?.click();
      await flush();
      expect(modals()).toHaveLength(1);
      expect(document.body.style.overflow).toBe('hidden');

      const popped = nextPopState();
      modalCloses()[0]?.click();
      await popped;
      await flush();
      expect(modals()).toHaveLength(0);
      expect(document.body.style.overflow).toBe('');
    }
  });

  it('cleans up when the element is removed while open, without traversing history', async () => {
    const element = await mountButton();
    element.open();
    await flush();
    const back = vi.spyOn(window.history, 'back');

    element.remove();
    await flush();

    expect(modals()).toHaveLength(0);
    expect(document.querySelector('[data-reservine-modal-portal]')).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(back).not.toHaveBeenCalled();
    expect(overlayEntry()).toBeUndefined();
  });
});
