import { resolveMembershipLocale, type MembershipLocale } from '../utils/membership-copy.js';

/** The overlay header's copy (cs + en + sk, the SDK's languages). */
export interface OverlayCopy {
  /** The visible close label. */
  close: string;
  /** The close control's accessible name; it contains the visible label. */
  closeLabel: string;
  /** The header title when the element names no venue. */
  booking: string;
}

const COPY: Record<MembershipLocale, OverlayCopy> = {
  cs: { close: 'Zavřít', closeLabel: 'Zavřít a vrátit se na stránku', booking: 'Rezervace' },
  en: { close: 'Close', closeLabel: 'Close and return to the page', booking: 'Booking' },
  sk: { close: 'Zavrieť', closeLabel: 'Zavrieť a vrátiť sa na stránku', booking: 'Rezervácia' }
};

/** An explicit locale first, then the page's `<html lang>`, then English. */
export function overlayCopy(locale: string | null | undefined): OverlayCopy {
  const pageLang = typeof document !== 'undefined' ? document.documentElement.lang : '';
  return COPY[resolveMembershipLocale(locale, pageLang, null)];
}
