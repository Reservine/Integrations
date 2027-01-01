<script context="module" lang="ts">
  /**
   * The ONE booking open on this page. A page has one booking at a time: opening another
   * closes this one first, so only one window ever answers Escape and holds focus.
   */
  let activeBooking: { id: symbol; handOver: () => HTMLElement | null } | null = null;
</script>

<script lang="ts">
  /**
   * The ONE booking surface shared by `<reservine-button>` and `<reservine-memberships>`,
   * around the `allow="payment"` iframe. Two forms, chosen when it opens:
   *
   * - a desktop with a mouse (at least 1024px wide, no touch screen) gets the classic
   *   centred modal (`components/modal`), unchanged since SDK 1.5: its own look, close
   *   control, Escape, backdrop, focus and body scroll lock;
   * - everything else (phones, tablets, touch laptops, narrow windows) gets a full-screen
   *   overlay with ONE bar: the embedded app's own, which has the window's close control in it.
   *   The overlay's header (close control + title) stands in its place while the app loads and
   *   on a page that draws no bar (a bank's). No drawer, no drag: the iframe swallows every
   *   touch, so nothing but the header could ever move a sheet.
   *
   * Both share the open/close lifecycle here: one booking per page (opening another closes
   * this one) and the embedded app's Close. Neither touches the host page's history: the
   * browser's or the OS's back leaves the page, as it did in SDK 1.5.
   * The overlay also owns its enter and exit motion (the exit plays before it unmounts), focus
   * in and back, and the counted page scroll lock. The typed iframe-message gate, the
   * zoom-adjusted font size and the document-level styles live here too. Elements decide WHAT
   * url to load (`buildUrl`) and WHAT to do with element-specific messages (`onMessage`).
   */
  import { onDestroy, onMount, tick } from 'svelte';

  import * as Modal from './components/modal';
  import { overlayCopy } from './overlay/overlay-copy';
  import { lockPageScroll } from './overlay/scroll-lock';
  import { reservineButtonStyles } from './reservine-button.constants';
  import { getAdjustedFontSize } from './utils/reservine-integration.utils';
  import { IntegrationConstants, ResConsole } from './reservine.constants';

  /** Builds the iframe url; called on every open so late prop changes are honoured. */
  export let buildUrl: (adjustedFontSize?: number) => string;
  export let opened: boolean = false;
  export let disableUseOfAdjustedFontSize: boolean = false;
  /** Called whenever the open state flips (the element re-dispatches it on its host). */
  export let onOpenChange: (open: boolean) => void = () => {};
  /** Messages from the shell's own frame that the shell does not handle itself (a purchase). */
  export let onMessage: ((data: unknown) => void) | undefined = undefined;
  /** Render the built-in trigger button (`slot="trigger"`); elements with their own CTAs pass false. */
  export let withTrigger: boolean = true;
  export let triggerClass: string = '';
  export let triggerStyle: string = '';
  /** The header title (the venue); empty shows the localized "Booking". */
  export let title: string = '';
  /** The header copy's language; empty follows the page's `<html lang>`. */
  export let locale: string = '';

  /** `closing` keeps the overlay mounted while its exit plays; taps already reach the page. */
  type Phase = 'closed' | 'open' | 'closing';

  /**
   * Who draws the overlay's bar. `loading`: the header stands over the top of the full-height
   * frame, exactly where the app's bar will be, so nothing moves when it gives way. `app`: the
   * app draws it and the header is gone. `header`: the page in the frame draws none, so the
   * header keeps its own room above it.
   */
  type Bar = 'loading' | 'app' | 'header';

  /** A page that loaded this long ago and draws no bar is not going to (a slow phone starts the app in 3 s). */
  const BAR_GRACE_MS = 6000;
  /** The longest the header may stand over the frame after an open, a page that never finishes loading included. */
  const BAR_WAIT_MS = 12000;

  /** The exit is ≤ 200ms; past this the overlay unmounts even if no animation reported its end. */
  const EXIT_FALLBACK_MS = 400;

  let phase: Phase = 'closed';
  let iframeSrc = '';
  let root: HTMLDivElement | undefined;
  let frame: HTMLIFrameElement | undefined;
  let closeButton: HTMLButtonElement | undefined;
  let triggerButton: HTMLButtonElement | undefined;
  /**
   * Where focus goes back when the booking closes: what had focus when it opened, or, when it
   * replaced another booking, what opened that one. The overlay restores it; the modal restores
   * focus itself and keeps this only to hand it over.
   */
  let opener: HTMLElement | null = null;
  let releaseScroll: (() => void) | null = null;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let bar: Bar = 'loading';
  let barTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the header stops waiting for the app's word (`BAR_WAIT_MS` after the open). */
  let barDeadline = 0;
  /** Counts opens: each has an iframe of its own, so a word from the last one's page is never taken for its own. */
  let openRun = 0;
  /** Counts exits and opens: an exit's late animation end unmounts only if nothing came after it. */
  let exitRun = 0;
  let destroyed = false;
  /** The classic modal (a desktop with a mouse) instead of the full-screen overlay; set while closed. */
  let useModal = false;
  /** The modal's iframe: mounted into the modal's portal outside every shadow root, gone on close. */
  let modalIframe: HTMLIFrameElement | undefined;
  const bookingId = Symbol('reservine-booking');
  const leaveActive = (): void => {
    if (activeBooking?.id === bookingId) activeBooking = null;
  };
  /**
   * Another booking opens: close this one completely (scroll, focus, its close event) and
   * answer where focus should go back to when the next one closes. The modal's own controls
   * leave the page only on its next update, so what holds focus right now is no answer.
   */
  const handOver = (): HTMLElement | null => {
    const target = opener;
    hide();
    return target;
  };
  const connected = (element: HTMLElement | null | undefined): HTMLElement | null =>
    element?.isConnected ? element : null;

  const titleId = `reservine-overlay-title-${Math.random().toString(36).slice(2, 10)}`;

  $: copy = overlayCopy(locale);
  $: heading = title.trim() || copy.booking;

  // The element's `opened` property (and every adapter's `open` prop) drives the same lifecycle.
  // It changes `phase` from inside a reactive statement, so the template reads `phase` itself:
  // a `$:` value derived from it would already have run this flush and stay stale.
  $: syncOpened(opened);

  // Closing, the overlay is out of the way at once for keyboards and assistive tech while its
  // exit plays; a reopen during the exit takes it back. (Set as an attribute: engines without
  // the `inert` property, and jsdom, still see it.)
  $: root?.toggleAttribute('inert', phase === 'closing');

  export function open(): void {
    show();
  }

  export function close(): void {
    hide();
  }

  export function currentOrigin(): string {
    try {
      return new URL(iframeSrc).origin;
    } catch {
      return '';
    }
  }

  function syncOpened(next: boolean): void {
    if (next && phase !== 'open') show();
    else if (!next && phase === 'open') hide();
  }

  /**
   * A desktop with a mouse gets the classic modal; touch and narrow screens get the overlay.
   * Any coarse pointer counts, not only the primary one: a touch laptop whose trackpad is its
   * primary pointer is a touch device too. A desktop with only a mouse has none.
   */
  function detectDevice(): void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      useModal = false;
      return;
    }
    const isDesktopSize = window.matchMedia('(min-width: 1024px)').matches;
    const isTouchDevice = window.matchMedia('(any-pointer: coarse)').matches;
    useModal = isDesktopSize && !isTouchDevice;
  }

  function show(): void {
    if (phase === 'open' || destroyed || typeof document === 'undefined') return;
    // One booking per page: the one open now finishes its close before this one starts.
    let handedOpener: HTMLElement | null = null;
    if (activeBooking && activeBooking.id !== bookingId) {
      handedOpener = activeBooking.handOver();
      // Its close listener may have opened a booking itself (this one included): that later
      // open stands, and this one gives way rather than leave two open. (The listener ran
      // inside handOver(), so `phase` may have changed under the narrowing above.)
      if ((phase as Phase) === 'open' || destroyed) return;
      if (activeBooking) {
        if (opened) {
          opened = false;
          onOpenChange(false);
        }
        return;
      }
    }
    clearTimeout(exitTimer);
    exitRun += 1;
    // An overlay still playing its exit reopens as itself.
    if (phase === 'closed') detectDevice();

    injectMainStyles();
    // Every open starts the booking fresh at the url the element asks for now (its plan,
    // service and font size), a reopen during the overlay's exit included.
    iframeSrc = nextIframeSrc();
    openRun += 1;
    bar = 'loading';
    barDeadline = performance.now() + BAR_WAIT_MS;
    waitForBar(BAR_WAIT_MS);
    opener = connected(handedOpener) ?? focusedElement() ?? triggerButton ?? null;
    // The modal locks the body scroll itself, as it always has.
    if (!useModal) releaseScroll ??= lockPageScroll();
    activeBooking = { id: bookingId, handOver };
    phase = 'open';

    if (!opened) opened = true;
    onOpenChange(true);
    if (useModal) return;
    void tick().then(() => {
      if (phase === 'open') closeButton?.focus({ preventScroll: true });
    });
  }

  /**
   * Every close goes through here: the control, Escape, the modal's dimmed page (the
   * full-screen overlay has no backdrop: it covers the whole page), the embedded app's
   * `reservine-close`, the element's `close()` and `opened = false`. The page is handed back
   * at once (scroll, focus, taps); the overlay goes inert and only its exit motion outlives this call.
   * The close event goes out last, once the close is complete: a listener that opens another
   * booking finds this one fully closed.
   */
  function hide(): void {
    if (phase !== 'open') return;
    leaveActive();
    clearTimeout(barTimer);

    let focusTarget: HTMLElement | null = null;
    let run = exitRun;
    if (useModal) {
      // The modal closes at once (no exit motion); its content hands back focus and the scroll.
      phase = 'closed';
      opener = null;
      removeModalIframe();
    } else {
      phase = 'closing';
      releaseScroll?.();
      releaseScroll = null;

      // Focus goes back where it came from; if that has left the page, to this element's trigger.
      focusTarget = connected(opener) ?? connected(triggerButton);
      opener = null;

      run = exitRun += 1;
      void tick().then(() => awaitExit(run));
    }

    if (opened) opened = false;
    onOpenChange(false);

    // Focus moves only once the close is committed and announced, so a focus handler that reopens
    // this booking opens a new one rather than one this close then shuts; and not at all if a
    // close listener already reopened it.
    if (focusTarget && phase === 'closing' && run === exitRun) focusTarget.focus({ preventScroll: true });
  }

  /** Unmounts once every exit animation has finished; at once where nothing animates (or no WAAPI). */
  function awaitExit(run: number): void {
    if (run !== exitRun || phase !== 'closing') return;
    const animations = root?.getAnimations?.({ subtree: true }) ?? [];
    if (animations.length === 0) {
      finishClose(run);
      return;
    }
    exitTimer = setTimeout(() => finishClose(run), EXIT_FALLBACK_MS);
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => finishClose(run));
  }

  /** Ends exit `run`; a later open or exit owns the overlay (and its timer) by then, so a stale run does nothing. */
  function finishClose(run: number): void {
    if (run !== exitRun || phase !== 'closing') return;
    clearTimeout(exitTimer);
    phase = 'closed';
  }

  /** The modal's slot lives in its portal outside the shadow DOM, so the iframe is built by hand. */
  function mountModalIframe(slotContent: Element): void {
    if (!modalIframe) {
      modalIframe = document.createElement('iframe');
      modalIframe.title = 'Reservine';
      modalIframe.allow = 'payment';
      modalIframe.style.cssText = 'width: 100%!important; height: 100%!important; border: none!important;background:black';

      const wrapper = document.createElement('div');
      wrapper.style.cssText = 'width: 100%!important; height: 100%!important;';
      wrapper.appendChild(modalIframe);
      slotContent.appendChild(wrapper);
    }

    modalIframe.src = iframeSrc;
  }

  function removeModalIframe(): void {
    if (!modalIframe) return;
    modalIframe.parentNode?.parentNode?.removeChild(modalIframe.parentNode);
    modalIframe = undefined;
  }

  const handleModalOpenChange = (isOpen: boolean): void => {
    if (isOpen) show();
    else hide();
  };

  /** The focused element, through open shadow roots (a trigger inside an element's shadow). */
  function focusedElement(): HTMLElement | null {
    let active: Element | null = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active instanceof HTMLElement && active !== document.body ? active : null;
  }

  function nextIframeSrc(): string {
    const adjustedFontSize = getAdjustedFontSize(IntegrationConstants.baseFontSize);
    updateVariableStyles(adjustedFontSize);

    const useAdjustedFontSize =
      adjustedFontSize !== IntegrationConstants.baseFontSize && !disableUseOfAdjustedFontSize;

    if (useAdjustedFontSize) {
      console.log(
        `%cReservine%c will use adjusted font size: %c${adjustedFontSize}px`,
        `color: ${ResConsole.blue}; font-weight: bold;`,
        'color: inherit;',
        `color: ${ResConsole.yellow}; font-weight: bold;`
      );
      console.log(
        `%cReservine:%c You can disable the use of adjusted font size by setting '%cdisableUseOfAdjustedFontSize%c' to '%ctrue%c'.`,
        `color: ${ResConsole.blue}; font-weight: bold;`,
        'color: inherit;',
        `color: ${ResConsole.green}; font-weight: bold;`,
        'color: inherit;',
        `color: ${ResConsole.yellow}; font-weight: bold;`,
        'color: inherit;'
      );
      return withAppBar(buildUrl(adjustedFontSize));
    }

    console.log(
      `%cReservine%c will use default font size: %c${IntegrationConstants.baseFontSize}px`,
      `color: ${ResConsole.blue}; font-weight: bold;`,
      'color: inherit;',
      `color: ${ResConsole.yellow}; font-weight: bold;`
    );
    return withAppBar(buildUrl());
  }

  /** Only the overlay hands its bar over: the modal has no bar, its close control stands outside. */
  function withAppBar(src: string): string {
    if (useModal) return src;
    try {
      const url = new URL(src);
      url.searchParams.set(IntegrationConstants.reservineBar, IntegrationConstants.reservineBarApp);
      return url.toString();
    } catch {
      return src;
    }
  }

  // --- the overlay's one bar ------------------------------------------------------

  /** The app says whether it draws the window's bar right now. */
  function handBar(drawn: boolean): void {
    clearTimeout(barTimer);
    const held = document.activeElement === closeButton;
    bar = drawn ? 'app' : 'header';
    // The header leaves with its close control: focus goes on to the page that has one now.
    if (drawn && held) frame?.focus({ preventScroll: true });
  }

  /** A page that draws no bar never says so (a bank's, an older app): the header takes its room. */
  function handleFrameLoad(): void {
    if (bar === 'loading') waitForBar(Math.min(BAR_GRACE_MS, barDeadline - performance.now()));
  }

  /** The header waits this long for the app's word, then takes its own room. */
  function waitForBar(ms: number): void {
    clearTimeout(barTimer);
    barTimer = setTimeout(() => {
      if (bar === 'loading') bar = 'header';
    }, ms);
  }

  // --- the iframe's messages ------------------------------------------------------

  /**
   * Every message must come from this shell's own frame, not only its origin: another
   * same-origin Reservine frame on the page (a second widget, the booking button) must not
   * close a window it does not sit in or set off its purchase redirect. And only while the
   * booking is open: the overlay's frame outlives the close by its exit, and a purchase it
   * posts then must not redirect a page the visitor has already returned to.
   */
  const handleMessage = (event: MessageEvent<unknown>) => {
    if (phase !== 'open') return;
    const origin = currentOrigin();
    if (!origin || event.origin !== origin) return;
    const ownFrame = useModal ? modalIframe : frame;
    if (!ownFrame?.contentWindow || event.source !== ownFrame.contentWindow) return;

    const message = parseReservineMessage(event.data);
    if (!message) return;

    // The embedded app has its own "Close" action (after a purchase): it cannot reach the
    // host's overlay, so it asks and the shell closes exactly as its own control does.
    if (message.type === IntegrationConstants.reservineClose) {
      hide();
      return;
    }

    if (message.type === IntegrationConstants.reservineBar) {
      if (!useModal) handBar(message.drawn);
      return;
    }

    onMessage?.(message);
  };

  type ReservineMembershipPurchasedMessage = {
    type: typeof IntegrationConstants.reservineMembershipPurchased;
    orderId: number;
    planId: number;
  };
  type ReservineCloseMessage = { type: typeof IntegrationConstants.reservineClose };
  type ReservineBarMessage = { type: typeof IntegrationConstants.reservineBar; drawn: boolean };
  type ReservineMessage = ReservineMembershipPurchasedMessage | ReservineCloseMessage | ReservineBarMessage;

  const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

  const finiteNumber = (value: unknown): number | null => {
    const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    return Number.isFinite(number) ? number : null;
  };

  /**
   * Only messages the Reservine app is known to post get through: a plain object
   * with a `reservine-` typed name whose payload matches that type's schema.
   * Unknown types and malformed payloads are dropped before `onMessage`, and so is the app's
   * `reservine-navigation`: every open starts the booking fresh, so where it was is never kept.
   */
  const parseReservineMessage = (value: unknown): ReservineMessage | null => {
    if (!isPlainObject(value)) return null;
    const type = value.type;
    if (typeof type !== 'string' || !type.startsWith('reservine-')) return null;

    if (type === IntegrationConstants.reservineClose) return { type };

    if (type === IntegrationConstants.reservineBar) {
      return typeof value.drawn === 'boolean' ? { type, drawn: value.drawn } : null;
    }

    if (type === IntegrationConstants.reservineMembershipPurchased) {
      const orderId = finiteNumber(value.orderId);
      const planId = finiteNumber(value.planId);
      return orderId !== null && planId !== null ? { type, orderId, planId } : null;
    }

    return null;
  };

  // --- page listeners -------------------------------------------------------------

  // The modal answers Escape and traps focus itself; these two are the overlay's.
  const handleKeydown = (event: KeyboardEvent) => {
    if (phase === 'open' && !useModal && event.key === 'Escape') {
      event.preventDefault();
      hide();
    }
  };

  /**
   * The focus trap: focus that leaves the overlay (Tab past the iframe, Shift+Tab) comes back to
   * the close control, or to the app that draws it.
   */
  const handleFocusIn = (event: FocusEvent) => {
    if (phase !== 'open' || useModal || !root?.isConnected) return;
    const target = event.target;
    if (target instanceof Node && root.contains(target)) return;
    (bar === 'app' ? frame : closeButton)?.focus({ preventScroll: true });
  };

  /** Moves the overlay to `<body>`: out of the element's shadow root and any host stacking context. */
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      }
    };
  }

  /** The form follows the window while closed; an open one never swaps under the visitor. */
  const handleResize = () => {
    if (phase === 'closed') detectDevice();
  };

  onMount(() => {
    injectMainStyles();
    detectDevice();
    window.addEventListener('message', handleMessage);
    window.addEventListener('keydown', handleKeydown);
    window.addEventListener('resize', handleResize);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeydown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  });

  // Removed while open (a host route change, an SPA re-render): hand everything back.
  onDestroy(() => {
    destroyed = true;
    leaveActive();
    clearTimeout(exitTimer);
    clearTimeout(barTimer);
    releaseScroll?.();
    releaseScroll = null;
    removeModalIframe();
  });

  // --- document styles ------------------------------------------------------------

  const injectMainStyles = () => {
    if (typeof document === 'undefined') return;
    const existing = document.getElementById('reservine-button-styles');
    if (existing) {
      // An older SDK on the same page left its drawer styles: this release's overlay needs its own.
      if (existing.textContent !== reservineButtonStyles) existing.textContent = reservineButtonStyles;
      return;
    }
    const styleElement = document.createElement('style');
    styleElement.id = 'reservine-button-styles';
    styleElement.textContent = reservineButtonStyles;
    document.head.appendChild(styleElement);
  };

  const updateVariableStyles = (adjustedFontSize: number) => {
    let variableStyleElement = document.getElementById('reservine-variable-styles');

    if (!variableStyleElement) {
      variableStyleElement = document.createElement('style');
      variableStyleElement.id = 'reservine-variable-styles';
      document.head.appendChild(variableStyleElement);
    }

    const currentFontSize = variableStyleElement.getAttribute('data-adjusted-font-size');
    if (currentFontSize !== adjustedFontSize.toString()) {
      variableStyleElement.textContent = `:root { --reservine-font-size: ${adjustedFontSize}px; }`;
      variableStyleElement.setAttribute('data-adjusted-font-size', adjustedFontSize.toString());
    }
  };
</script>

{#if withTrigger}
  <button
    bind:this={triggerButton}
    type="button"
    class={triggerClass}
    style={triggerStyle}
    aria-haspopup="dialog"
    aria-expanded={phase === 'open'}
    on:click={() => show()}
  >
    <slot name="trigger" />
  </button>
{/if}

{#if useModal}
  <Modal.Root open={phase === 'open'} onOpenChange={handleModalOpenChange}>
    <Modal.Content onContentReady={mountModalIframe} />
  </Modal.Root>
{:else if phase !== 'closed'}
  <div
    bind:this={root}
    use:portal
    class="r-ov"
    data-reservine-overlay=""
    data-state={phase}
    data-bar={bar}
  >
    <div
      class="r-ov-panel"
      role="dialog"
      aria-modal={phase === 'open' ? 'true' : undefined}
      aria-labelledby={titleId}
    >
      <div class="r-ov-header">
        <button
          bind:this={closeButton}
          type="button"
          class="r-ov-close"
          aria-label={copy.closeLabel}
          data-reservine-overlay-close=""
          on:click={() => hide()}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div class="r-ov-title" id={titleId}>{heading}</div>
      </div>
      <div class="r-ov-body">
        {#key openRun}
          <iframe bind:this={frame} title="Reservine" allow="payment" src={iframeSrc} on:load={handleFrameLoad}></iframe>
        {/key}
      </div>
    </div>
  </div>
{/if}
