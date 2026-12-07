/**
 * One history entry for the open booking, so the browser's and the OS's back (Android back,
 * iOS swipe-back) closes it instead of leaving the host page. A page has at most one booking
 * open (opening another hands this entry over), so there is never more than one such entry.
 *
 * The entry keeps the URL and the host's own `history.state` exactly as the host wrote it
 * (an object, an array, a primitive, a Date: whatever its router stores), with no marker in
 * it. Back lands on the host's entry: `popstate` fires on the page and the booking closes.
 * Closing any other way takes the entry back off, so the page's history is as it was. The
 * booking app navigates inside its iframe with its own entries; back steps through those
 * first (they never fire `popstate` on the host page), then closes the booking.
 */

/** The Navigation API where the browser has it (Chromium, Safari 26.2+, Firefox 147+). */
interface NavigationLike {
  currentEntry?: { key: string } | null;
  entries?: () => { key: string }[];
  traverseTo?: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
}

export interface OverlayHistoryEntry {
  /**
   * True while the page is still on this entry (its iframe's entries above it included).
   * Without the Navigation API it is false once left: the page's `popstate` only fires when
   * the host page itself moves off the entry, since the iframe's own steps never reach it.
   */
  isCurrent(): boolean;
  /**
   * Leaves the entry when the booking closes by any route but back. `navigate: false` never
   * traverses: for a close that a navigation away follows, and for an element removed while
   * open (the host's router may be mid-navigation); the entry stays as a copy of the host's.
   */
  leave(options?: { navigate?: boolean }): void;
}

const navigationApi = (): NavigationLike | undefined =>
  (window as Window & { navigation?: NavigationLike }).navigation;

/** Pushes the booking's entry; null when the page's history refuses it (a sandboxed or opaque document). */
export function pushOverlayEntry(): OverlayHistoryEntry | null {
  if (typeof window === 'undefined') return null;

  const navigation = navigationApi();
  const hostEntryKey = navigation?.currentEntry?.key ?? null;

  try {
    // The host's own state, verbatim: history stores a structured clone of it, as for the host's own push.
    window.history.pushState(window.history.state, '');
  } catch {
    return null;
  }

  const ownKey = navigation?.currentEntry?.key ?? null;
  const onOwnEntry = (): boolean => ownKey !== null && navigationApi()?.currentEntry?.key === ownKey;
  let left = false;

  return {
    isCurrent: () => !left && onOwnEntry(),
    leave({ navigate = true } = {}) {
      if (left) return;
      left = true;
      if (!navigate) return;

      if (ownKey !== null && hostEntryKey !== null && navigation?.traverseTo) {
        // The host navigated on top of the booking (its router pushed): leave the host's entry alone.
        if (!onOwnEntry()) return;
        // The iframe's own entries sit above ours: the Navigation API reaches the host's entry in one step.
        if (navigation.entries?.().some((entry) => entry.key === hostEntryKey)) {
          try {
            const result = navigation.traverseTo(hostEntryKey);
            result.committed.catch(() => {});
            result.finished.catch(() => {});
            return;
          } catch {
            // fall through to history.back()
          }
        }
      }
      // One step back is always safe: it never leaves the page.
      window.history.back();
    }
  };
}
