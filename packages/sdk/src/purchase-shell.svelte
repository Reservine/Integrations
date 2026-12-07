<script context="module" lang="ts">
  /**
   * The overlays open on this page, last opened last. Only the topmost one traps focus and
   * answers Escape: two traps would hand focus back and forth forever.
   */
  const openStack: symbol[] = [];
</script>

<script lang="ts">
  /**
   * The ONE booking surface shared by `<reservine-button>` and `<reservine-memberships>`:
   * a full-screen overlay on phones and a centred panel from 768px up, both with one header
   * (close control + title) over the portaled `allow="payment"` iframe. No drawer, no drag:
   * the iframe swallows every touch, so nothing but the header could ever move a sheet.
   *
   * It owns the open/close lifecycle: the enter and exit motion (the exit plays before the
   * overlay unmounts), focus in and back, the focus trap, the counted page scroll lock, the
   * history entry that lets back close it, Escape and the backdrop. It also holds the typed
   * iframe-message gate, the zoom-adjusted font size and the document-level styles.
   * Elements decide WHAT url to load (`buildUrl`) and WHAT to do with element-specific
   * messages (`onMessage`).
   */
  import { onDestroy, onMount, tick } from 'svelte';

  import { overlayCopy } from './overlay/overlay-copy';
  import { pushOverlayEntry, type OverlayHistoryEntry } from './overlay/overlay-history';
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
  /** Messages from the iframe origin that are not navigation messages. */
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

  /** The exit is ≤ 200ms; past this the overlay unmounts even if no animation reported its end. */
  const EXIT_FALLBACK_MS = 400;

  let phase: Phase = 'closed';
  let iframeSrc = '';
  let pendingIframeSrc = '';
  let root: HTMLDivElement | undefined;
  let frame: HTMLIFrameElement | undefined;
  let closeButton: HTMLButtonElement | undefined;
  let triggerButton: HTMLButtonElement | undefined;
  /** What had focus when the overlay opened; focus goes back there on close. */
  let opener: HTMLElement | null = null;
  let releaseScroll: (() => void) | null = null;
  let historyEntry: OverlayHistoryEntry | null = null;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;
  const stackId = Symbol('reservine-overlay');
  const isTopmost = (): boolean => openStack[openStack.length - 1] === stackId;
  const leaveStack = (): void => {
    const index = openStack.indexOf(stackId);
    if (index !== -1) openStack.splice(index, 1);
  };

  const titleId = `reservine-overlay-title-${Math.random().toString(36).slice(2, 10)}`;

  $: copy = overlayCopy(locale);
  $: heading = title.trim() || copy.booking;

  // The element's `opened` property (and every adapter's `open` prop) drives the same lifecycle.
  // It changes `phase` from inside a reactive statement, so the template reads `phase` itself:
  // a `$:` value derived from it would already have run this flush and stay stale.
  $: syncOpened(opened);

  export function open(): void {
    show();
  }

  /**
   * `navigatingAway` closes without traversing history: the caller navigates the page next,
   * and a pending back would race (and can cancel) that navigation.
   */
  export function close(options: { navigatingAway?: boolean } = {}): void {
    hide({ navigate: !options.navigatingAway });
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

  function show(): void {
    if (phase === 'open' || destroyed || typeof document === 'undefined') return;
    clearTimeout(exitTimer);

    injectMainStyles();
    iframeSrc = nextIframeSrc();
    opener = focusedElement() ?? triggerButton ?? null;
    releaseScroll ??= lockPageScroll();
    historyEntry = pushOverlayEntry();
    leaveStack();
    openStack.push(stackId);
    phase = 'open';

    if (!opened) opened = true;
    onOpenChange(true);
    void tick().then(() => {
      if (phase === 'open') closeButton?.focus({ preventScroll: true });
    });
  }

  /**
   * Every close goes through here: the control, Escape, the backdrop, back, the embedded
   * app's `reservine-close`, the element's `close()` and `opened = false`. The page is
   * handed back at once (scroll, focus, taps); only the exit motion outlives this call.
   */
  function hide({ navigate = true, fromHistory = false }: { navigate?: boolean; fromHistory?: boolean } = {}): void {
    if (phase !== 'open') return;
    phase = 'closing';
    leaveStack();

    releaseScroll?.();
    releaseScroll = null;
    const entry = historyEntry;
    historyEntry = null;
    if (!fromHistory) entry?.leave({ navigate });

    if (opened) opened = false;
    onOpenChange(false);

    const target = opener;
    opener = null;
    if (target?.isConnected) target.focus({ preventScroll: true });

    void tick().then(awaitExit);
  }

  /** Unmounts once every exit animation has finished; at once where nothing animates (or no WAAPI). */
  function awaitExit(): void {
    if (phase !== 'closing') return;
    const animations = root?.getAnimations?.({ subtree: true }) ?? [];
    if (animations.length === 0) {
      finishClose();
      return;
    }
    exitTimer = setTimeout(finishClose, EXIT_FALLBACK_MS);
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(finishClose);
  }

  function finishClose(): void {
    clearTimeout(exitTimer);
    if (phase !== 'closing') return;
    phase = 'closed';
    if (pendingIframeSrc) {
      iframeSrc = pendingIframeSrc;
      pendingIframeSrc = '';
    }
  }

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
      return buildUrl(adjustedFontSize);
    }

    console.log(
      `%cReservine%c will use default font size: %c${IntegrationConstants.baseFontSize}px`,
      `color: ${ResConsole.blue}; font-weight: bold;`,
      'color: inherit;',
      `color: ${ResConsole.yellow}; font-weight: bold;`
    );
    return buildUrl();
  }

  // --- the iframe's messages ------------------------------------------------------

  const handleMessage = (event: MessageEvent<unknown>) => {
    const origin = currentOrigin();
    if (!origin || event.origin !== origin) return;

    const message = parseReservineMessage(event.data);
    if (!message) return;

    if (message.type === IntegrationConstants.reservineNavigation) {
      const nextUrl = new URL(message.route, origin);
      if (nextUrl.origin === origin) pendingIframeSrc = nextUrl.toString();
      return;
    }

    // The embedded app has its own "Close" action (after a purchase): it cannot reach the
    // host's overlay, so it asks and the shell closes exactly as its own control does.
    // Only this shell's own frame may ask: another same-origin Reservine frame on the page (a
    // second widget, the booking button) must not close a window it does not sit in.
    if (message.type === IntegrationConstants.reservineClose) {
      if (frame?.contentWindow && event.source === frame.contentWindow) hide();
      return;
    }

    onMessage?.(message);
  };

  type ReservineNavigationMessage = {
    type: typeof IntegrationConstants.reservineNavigation;
    route: string;
  };
  type ReservineMembershipPurchasedMessage = {
    type: typeof IntegrationConstants.reservineMembershipPurchased;
    orderId: number;
    planId: number;
  };
  type ReservineCloseMessage = { type: typeof IntegrationConstants.reservineClose };
  type ReservineMessage =
    | ReservineNavigationMessage
    | ReservineMembershipPurchasedMessage
    | ReservineCloseMessage;

  const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

  const finiteNumber = (value: unknown): number | null => {
    const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    return Number.isFinite(number) ? number : null;
  };

  /**
   * Only messages the Reservine app is known to post get through: a plain object
   * with a `reservine-` typed name whose payload matches that type's schema.
   * Unknown types and malformed payloads are dropped before `onMessage`.
   */
  const parseReservineMessage = (value: unknown): ReservineMessage | null => {
    if (!isPlainObject(value)) return null;
    const type = value.type;
    if (typeof type !== 'string' || !type.startsWith('reservine-')) return null;

    if (type === IntegrationConstants.reservineNavigation) {
      return typeof value.route === 'string' ? { type, route: value.route } : null;
    }

    if (type === IntegrationConstants.reservineClose) return { type };

    if (type === IntegrationConstants.reservineMembershipPurchased) {
      const orderId = finiteNumber(value.orderId);
      const planId = finiteNumber(value.planId);
      return orderId !== null && planId !== null ? { type, orderId, planId } : null;
    }

    return null;
  };

  // --- page listeners -------------------------------------------------------------

  /** Back (browser, Android, iOS swipe) left the overlay's entry: close without touching history again. */
  const handlePopState = () => {
    if (phase !== 'open' || !historyEntry || historyEntry.isCurrent()) return;
    historyEntry = null;
    hide({ fromHistory: true });
  };

  const handleKeydown = (event: KeyboardEvent) => {
    if (phase === 'open' && isTopmost() && event.key === 'Escape') {
      event.preventDefault();
      hide();
    }
  };

  /** The focus trap: focus that leaves the overlay (Tab past the iframe, Shift+Tab) comes back to close. */
  const handleFocusIn = (event: FocusEvent) => {
    if (phase !== 'open' || !isTopmost() || !root?.isConnected) return;
    const target = event.target;
    if (target instanceof Node && root.contains(target)) return;
    closeButton?.focus({ preventScroll: true });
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

  onMount(() => {
    injectMainStyles();
    window.addEventListener('message', handleMessage);
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeydown);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeydown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  });

  // Removed while open (a host route change, an SPA re-render): hand everything back, and
  // never traverse history, which the host's router may be moving right now.
  onDestroy(() => {
    destroyed = true;
    leaveStack();
    clearTimeout(exitTimer);
    releaseScroll?.();
    releaseScroll = null;
    historyEntry?.leave({ navigate: false });
    historyEntry = null;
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

{#if phase !== 'closed'}
  <div
    bind:this={root}
    use:portal
    class="r-ov"
    data-reservine-overlay=""
    data-state={phase}
  >
    <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
    <div class="r-ov-backdrop" data-reservine-overlay-backdrop="" on:click={() => hide()}></div>
    <div class="r-ov-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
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
          <span class="r-ov-close-text">{copy.close}</span>
        </button>
        <div class="r-ov-title" id={titleId}>{heading}</div>
        <span class="r-ov-spacer" aria-hidden="true"></span>
      </div>
      <div class="r-ov-body">
        <iframe bind:this={frame} title="Reservine" allow="payment" src={iframeSrc}></iframe>
      </div>
    </div>
  </div>
{/if}
