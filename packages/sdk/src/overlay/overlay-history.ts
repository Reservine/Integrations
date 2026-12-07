/**
 * One history entry per open overlay, so the browser's and the OS's back (Android back,
 * iOS swipe-back) closes the booking instead of leaving the host page.
 *
 * The entry keeps the URL and copies the host's own `history.state` (a router's index or
 * tree stays readable) with one extra key. Back lands on the host's entry: `popstate`
 * fires and the overlay closes. Closing any other way leaves the entry the overlay pushed,
 * so the page's history is as it was. The booking app navigates inside its iframe with its
 * own entries; back steps through those first, then closes the overlay.
 */

export const OVERLAY_HISTORY_KEY = '__reservineOverlay';

/** The Navigation API where the browser has it (Chromium, Safari 26.2+, Firefox 147+). */
interface NavigationLike {
  currentEntry?: { key: string } | null;
  entries?: () => { key: string }[];
  traverseTo?: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
}

export interface OverlayHistoryEntry {
  /** True while the top-level entry is the one this overlay pushed (its iframe's entries included). */
  isCurrent(): boolean;
  /**
   * Leaves the entry when the overlay closes by any route but back. `navigate: false` only
   * strips the marker, never traverses: for a close that a navigation away follows, and for
   * an element removed while open (the host's router may be mid-navigation).
   */
  leave(options?: { navigate?: boolean }): void;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const navigationApi = (): NavigationLike | undefined =>
  (window as Window & { navigation?: NavigationLike }).navigation;

let sequence = 0;

/** The overlay tokens an entry carries: every overlay open when it was pushed, the newest last. */
const overlayTokens = (state: unknown): string[] => {
  const tokens = isPlainObject(state) ? state[OVERLAY_HISTORY_KEY] : undefined;
  return Array.isArray(tokens) ? tokens.filter((token): token is string => typeof token === 'string') : [];
};

/** Pushes the overlay's entry; null when the page's history refuses it (a sandboxed or opaque document). */
export function pushOverlayEntry(): OverlayHistoryEntry | null {
  if (typeof window === 'undefined') return null;

  sequence += 1;
  const token = `${Date.now().toString(36)}-${sequence}`;
  const hostEntryKey = navigationApi()?.currentEntry?.key ?? null;
  const hostState: unknown = window.history.state;

  try {
    // A second overlay opened over a first keeps the first's token: back from the second's
    // entry lands on the first's, which closes only the second.
    const tokens = [...overlayTokens(hostState), token];
    const state = isPlainObject(hostState)
      ? { ...hostState, [OVERLAY_HISTORY_KEY]: tokens }
      : { [OVERLAY_HISTORY_KEY]: tokens };
    window.history.pushState(state, '');
  } catch {
    return null;
  }

  let left = false;
  /** On its own entry or one above it (the iframe's, a later overlay's). */
  const isCurrent = (): boolean => !left && overlayTokens(window.history.state).includes(token);

  return {
    isCurrent,
    leave({ navigate = true } = {}) {
      const tokens = overlayTokens(window.history.state);
      const onTop = !left && tokens[tokens.length - 1] === token;
      left = true;
      // Under a later overlay that is still open, the entry stays: closing that one comes back
      // here, where nothing is open any more, and one more back reaches the host.
      if (!onTop) return;

      if (!navigate) {
        try {
          const state = { ...(window.history.state as Record<string, unknown>) };
          const rest = tokens.slice(0, -1);
          if (rest.length > 0) state[OVERLAY_HISTORY_KEY] = rest;
          else delete state[OVERLAY_HISTORY_KEY];
          window.history.replaceState(rest.length === 0 && !isPlainObject(hostState) ? hostState : state, '');
        } catch {
          // History refused the write; the entry stays a harmless duplicate of the host's.
        }
        return;
      }

      // The iframe's own entries sit above ours: the Navigation API reaches the host's entry
      // in one step. Without it, one step back is always safe (it never leaves the page).
      const navigation = navigationApi();
      if (hostEntryKey && navigation?.traverseTo && navigation.entries?.().some((entry) => entry.key === hostEntryKey)) {
        try {
          const result = navigation.traverseTo(hostEntryKey);
          result.committed.catch(() => {});
          result.finished.catch(() => {});
          return;
        } catch {
          // fall through to history.back()
        }
      }
      window.history.back();
    }
  };
}
