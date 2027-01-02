import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReservineButtonElement } from './contract';
import { SCROLL_LOCK_ATTRIBUTE } from './overlay/scroll-lock';

const flush = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

/**
 * Watches the host page's history: the booking never adds, replaces or traverses an entry, so
 * the browser's or the OS's back leaves the page, as in SDK 1.5.
 */
const watchHistory = () => {
  const length = window.history.length;
  const state: unknown = window.history.state;
  const calls = (['pushState', 'replaceState', 'back', 'forward', 'go'] as const).map((method) =>
    vi.spyOn(window.history, method)
  );
  return {
    expectUntouched() {
      expect(window.history.length).toBe(length);
      expect(window.history.state).toEqual(state);
      for (const call of calls) expect(call).not.toHaveBeenCalled();
    }
  };
};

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

/**
 * The page's device: a viewport width, whether its primary pointer is coarse (touch), and
 * whether any of its pointers is (a touch laptop whose trackpad is primary).
 */
const setDevice = ({ width, coarse, anyCoarse = coarse }: { width: number; coarse: boolean; anyCoarse?: boolean }) => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => {
    const minWidth = /min-width:\s*(\d+)px/.exec(query);
    const matches = minWidth
      ? width >= Number(minWidth[1])
      : query.includes('any-pointer: coarse')
        ? anyCoarse
        : query.includes('pointer: coarse')
          ? coarse
          : false;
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
  await flush();
  vi.restoreAllMocks();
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

  it('closes on ✕: unmounts, releases the scroll lock and returns focus', async () => {
    html().style.overflow = 'scroll';
    const element = await mountButton();
    const changes = openChanges(element);

    trigger(element)?.focus();
    trigger(element)?.click();
    await flush();
    expect(isLocked()).toBe(true);
    expect(html().style.overflow).toBe('hidden');
    expect(document.body.style.overflow).toBe('hidden');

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
  });

  it("never touches the host page's history: opening and every close leave its length and state as they were", async () => {
    window.history.replaceState({ idx: 3, key: 'host' }, '');
    const element = await mountButton();
    const history = watchHistory();

    for (const close of [
      () => closeControl()?.click(),
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
      () => post({ type: 'reservine-close' }),
      () => element.close()
    ]) {
      trigger(element)?.click();
      await flush();
      expect(element.opened).toBe(true);
      close();
      await flush();
      expect(element.opened).toBe(false);
    }

    history.expectUntouched();
  });

  it('stays open on popstate: the page moving through its history is the host’s business', async () => {
    const element = await mountButton();
    element.open();
    await flush();

    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await flush();

    expect(element.opened).toBe(true);
    expect(overlays()).toHaveLength(1);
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
    { name: 'a touch laptop whose trackpad is the primary pointer', width: 1440, coarse: false, anyCoarse: true },
    { name: 'a narrow mouse window', width: 800, coarse: false }
  ])('opens the full-screen overlay, never the modal, on $name', async ({ width, coarse, anyCoarse }) => {
    setDevice({ width, coarse, anyCoarse });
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

  describe('the one bar', () => {
    const bar = () => overlays()[0]?.getAttribute('data-bar');
    const openOverlay = async () => {
      const element = await mountButton();
      element.open();
      await flush();
      return element;
    };
    afterEach(() => vi.useRealTimers());

    it('asks the app to draw it, and stands in its place until the app has', async () => {
      await openOverlay();
      expect(new URL(bookingFrame()?.src ?? '').searchParams.get('reservine-bar')).toBe('app');
      expect(bar()).toBe('loading');
      expect(document.activeElement).toBe(closeControl());

      post({ type: 'reservine-bar', drawn: true });
      await flush();
      expect(bar()).toBe('app');
      // The header left with its close control: the app has the one that works now
      expect(document.activeElement).toBe(bookingFrame());
    });

    it('takes it back when the app stops drawing it: there is always a way out', async () => {
      await openOverlay();
      post({ type: 'reservine-bar', drawn: true });
      post({ type: 'reservine-bar', drawn: false });
      await flush();
      expect(bar()).toBe('header');

      post({ type: 'reservine-bar', drawn: true });
      await flush();
      expect(bar()).toBe('app');
    });

    it('makes its own room above a loaded page that never says it draws one', async () => {
      await openOverlay();
      vi.useFakeTimers();
      bookingFrame()?.dispatchEvent(new Event('load'));
      await vi.advanceTimersByTimeAsync(5900);
      expect(bar()).toBe('loading');
      await vi.advanceTimersByTimeAsync(200);
      expect(bar()).toBe('header');
    });

    it('stands over a page that never finishes loading for 12 seconds at most', async () => {
      const element = await mountButton();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      element.open();
      await vi.advanceTimersByTimeAsync(11900);
      expect(bar()).toBe('loading');
      await vi.advanceTimersByTimeAsync(200);
      expect(bar()).toBe('header');
    });

    it('waits no longer for a page that loads late', async () => {
      const element = await mountButton();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      element.open();
      await vi.advanceTimersByTimeAsync(8000);
      bookingFrame()?.dispatchEvent(new Event('load'));
      await vi.advanceTimersByTimeAsync(3900);
      expect(bar()).toBe('loading');
      await vi.advanceTimersByTimeAsync(200);
      expect(bar()).toBe('header');

      // The app's word still counts, however late
      post({ type: 'reservine-bar', drawn: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(bar()).toBe('app');
    });

    it('hears only a well-formed word from its own frame', async () => {
      await openOverlay();
      post({ type: 'reservine-bar', drawn: true }, window);
      post({ type: 'reservine-bar', drawn: 'yes' });
      post({ type: 'reservine-bar' });
      await flush();
      expect(bar()).toBe('loading');
    });

    it('starts over with every open', async () => {
      const element = await openOverlay();
      post({ type: 'reservine-bar', drawn: true });
      await flush();
      element.close();
      await flush();
      element.open();
      await flush();
      expect(bar()).toBe('loading');
    });

    it('brings focus that leaves the window back to the app once the app has the close control', async () => {
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      await openOverlay();
      post({ type: 'reservine-bar', drawn: true });
      await flush();

      outside.focus();
      expect(document.activeElement).toBe(bookingFrame());
    });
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

      closeControl()?.click();
      await flush();
      expect(overlays()).toHaveLength(0);
      expect(isLocked()).toBe(false);
      expect(html().getAttribute('style')).toBeNull();
    }
  });

  it('keeps one booking open per page: opening another closes the open one', async () => {
    const [first, second, third] = [await mountButton(), await mountButton(), await mountButton()];
    const history = watchHistory();
    first.open();
    await flush();
    second.open();
    await flush();
    third.open();
    await flush();

    expect([first.opened, second.opened, third.opened]).toEqual([false, false, true]);
    expect(overlays()).toHaveLength(1);
    expect(isLocked()).toBe(true);
    expect(document.activeElement).toBe(closeControl());

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect(third.opened).toBe(false);
    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
    expect(html().getAttribute('style')).toBeNull();
    history.expectUntouched();
  });

  it('keeps one booking open when a close listener of the outgoing one opens another during the handover', async () => {
    const [first, second, third] = [await mountButton(), await mountButton(), await mountButton()];
    first.addEventListener('reservine-open-change', (event) => {
      if (!(event as CustomEvent).detail.open) third.open();
    });
    first.open();
    await flush();

    second.open();
    await flush();

    // The open the listener asked for, the later one, stands; the interrupted one gives way.
    expect([first.opened, second.opened, third.opened]).toEqual([false, false, true]);
    expect(overlays()).toHaveLength(1);
    expect(trigger(second)?.getAttribute('aria-expanded')).toBe('false');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect([first.opened, second.opened, third.opened]).toEqual([false, false, false]);
    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
    expect(html().getAttribute('style')).toBeNull();
  });

  it('lets a focus handler on the trigger reopen the booking: the close is committed before focus returns', async () => {
    const element = await mountButton();
    trigger(element)?.focus();
    trigger(element)?.click();
    await flush();

    let reopened = false;
    trigger(element)?.addEventListener('focus', () => {
      if (reopened) return;
      reopened = true;
      element.open();
    });

    closeControl()?.click();
    await flush();

    // The reopen the focus handler asked for stands; the close that returned focus does not shut it.
    expect(reopened).toBe(true);
    expect(element.opened).toBe(true);
    expect(overlays()).toHaveLength(1);
  });

  it('cleans up when the element is removed while open', async () => {
    const element = await mountButton();
    element.open();
    await flush();

    element.remove();
    await flush();

    expect(overlays()).toHaveLength(0);
    expect(isLocked()).toBe(false);
  });

  it('starts the booking fresh on every reopen, wherever the app last was and however it closed', async () => {
    const element = await mountButton();
    trigger(element)?.click();
    await flush();
    const fresh = bookingFrame()?.getAttribute('src') ?? '';
    const origin = new URL(fresh).origin;
    const closeAndReopen = async (close: () => unknown = () => closeControl()?.click()) => {
      close();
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
      // The same overlay with an iframe of its own, on the booking just asked for: a word the last
      // page still had under way is not taken for this one's.
      expect(bookingFrame()).not.toBe(frame);
      expect(new URL(bookingFrame()?.getAttribute('src') ?? '').searchParams.get('service')).toBe('2');
      finishExit();
      await flush();
      expect(overlays()).toHaveLength(1);
    } finally {
      delete (Element.prototype as Partial<Element>).getAnimations;
    }
  });

  it('lets each exit unmount only itself: an earlier exit settling late never cuts a later one short', async () => {
    const exits: (() => void)[] = [];
    // jsdom has no WAAPI: every exit gets its own animation that ends when the test says so.
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [{ finished: new Promise<void>((resolve) => exits.push(resolve)) }]
    });
    try {
      const element = await mountButton();
      trigger(element)?.click();
      await flush();
      closeControl()?.click();
      await flush();
      trigger(element)?.click();
      await flush();
      closeControl()?.click();
      await flush();
      expect(exits).toHaveLength(2);
      expect(overlays()[0].dataset.state).toBe('closing');

      // The first exit settles while the second still plays: the second keeps playing.
      exits[0]();
      await flush();
      expect(overlays()).toHaveLength(1);
      expect(overlays()[0].dataset.state).toBe('closing');

      exits[1]();
      await flush();
      expect(overlays()).toHaveLength(0);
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

  it('keeps the app’s address as it was: the modal has no bar to hand over', async () => {
    const element = await mountButton();
    element.open();
    await flush();
    expect(new URL(bookingFrame()?.src ?? '').searchParams.has('reservine-bar')).toBe(false);
  });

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
    expect(element.opened).toBe(true);
    expect(changes).toEqual([true]);
  });

  it.each([
    ['its close control', () => modalCloses()[0]?.click()],
    ['a click on the dimmed page', () => document.querySelector<HTMLElement>('.r-modal-overlay')?.click()],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))]
  ])('closes on %s: removes the iframe and hands the scroll back, with the host history untouched', async (_, act) => {
    const element = await mountButton();
    const changes = openChanges(element);
    const history = watchHistory();
    trigger(element)?.click();
    await flush();

    act();
    await flush();

    expect(modals()).toHaveLength(0);
    expect(document.querySelector('.r-modal-overlay')).toBeNull();
    expect(document.querySelector('iframe[title="Reservine"]')).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(element.opened).toBe(false);
    expect(changes).toEqual([true, false]);
    history.expectUntouched();
  });

  it('stays open on popstate, as the 1.5 modal did', async () => {
    const element = await mountButton();
    element.open();
    await flush();

    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await flush();

    expect(element.opened).toBe(true);
    expect(modals()).toHaveLength(1);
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
    modalCloses()[0]?.click();
    await flush();
    trigger(element)?.click();
    await flush();

    expect(withoutCacheBuster(bookingFrame()?.getAttribute('src'))).toBe(withoutCacheBuster(fresh));
  });

  it('keeps one booking open per page: an overlay opened over the modal closes it, and the host body comes back once', async () => {
    document.body.style.setProperty('overflow', 'auto');
    const [modalButton, overlayButton] = [await mountButton(), await mountButton()];
    const history = watchHistory();
    modalButton.open();
    await flush();
    expect(modals()).toHaveLength(1);

    // The surface is chosen when the booking opens: the window narrows between the two.
    setDevice({ width: 800, coarse: false });
    overlayButton.open();
    await flush();
    expect(modalButton.opened).toBe(false);
    expect(modals()).toHaveLength(0);
    expect(overlays()).toHaveLength(1);
    expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');

    overlayButton.close();
    await flush();
    expect(overlays()).toHaveLength(0);
    expect(document.body.style.getPropertyValue('overflow')).toBe('auto');
    expect(isLocked()).toBe(false);
    expect(html().getAttribute('style')).toBeNull();
    history.expectUntouched();
  });

  it('hands focus over with the booking: an overlay opened over the modal returns focus to what opened the modal', async () => {
    const [modalButton, overlayButton] = [await mountButton(), await mountButton()];
    trigger(modalButton)?.focus();
    trigger(modalButton)?.click();
    await flush();
    expect(document.activeElement).toBe(modalCloses()[0]);

    setDevice({ width: 800, coarse: false });
    overlayButton.open();
    await flush();
    expect(document.activeElement).toBe(closeControl());

    overlayButton.close();
    await flush();
    expect(document.activeElement).toBe(modalButton);
    expect(modalButton.shadowRoot?.activeElement).toBe(trigger(modalButton));
  });

  it('returns focus to its own trigger when what opened the modal it replaced has left the page', async () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    const [modalButton, overlayButton] = [await mountButton(), await mountButton()];
    outside.focus();
    modalButton.open();
    await flush();

    setDevice({ width: 800, coarse: false });
    overlayButton.open();
    await flush();
    outside.remove();

    overlayButton.close();
    await flush();
    expect(document.activeElement).toBe(overlayButton);
    expect(overlayButton.shadowRoot?.activeElement).toBe(trigger(overlayButton));
  });

  it('keeps one modal open per page: opening another closes the open one, and the new one holds Escape and focus', async () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    const [first, second] = [await mountButton(), await mountButton()];
    first.open();
    await flush();
    second.open();
    await flush();
    expect([first.opened, second.opened]).toEqual([false, true]);
    expect(modals()).toHaveLength(1);

    const close = modalCloses()[0];
    expect(document.activeElement).toBe(close);
    outside.focus();
    expect(document.activeElement).toBe(close);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect(second.opened).toBe(false);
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

      modalCloses()[0]?.click();
      await flush();
      expect(modals()).toHaveLength(0);
      expect(document.body.style.overflow).toBe('');
    }
  });

  it('cleans up when the element is removed while open', async () => {
    const element = await mountButton();
    element.open();
    await flush();

    element.remove();
    await flush();

    expect(modals()).toHaveLength(0);
    expect(document.querySelector('[data-reservine-modal-portal]')).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });
});
