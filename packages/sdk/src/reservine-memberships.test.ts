import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReservineMembershipsData, ReservineMembershipsElement } from './contract';
import { RESERVINE_MEMBERSHIP_PURCHASED_EVENT } from './contract';

vi.mock('./utils/reservine-integration.utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./utils/reservine-integration.utils')>()),
  navigateTopWindow: vi.fn()
}));

const { navigateTopWindow } = await import('./utils/reservine-integration.utils');

const DTO: ReservineMembershipsData = {
  tenant: { slug: 'fitflow', name: 'FitFlow Studios', locale: 'cs', currency: 'CZK' },
  theme: {
    light: { primary: '#2563eb', 'base-100': '#ffffff' },
    dark: { primary: '#93c5fd', 'base-100': '#0b0d10' }
  },
  branches: [{ id: 3, name: 'Centrum' }],
  plans: [
    {
      id: 12,
      name: 'Pro',
      description: 'Unlimited classes',
      price: 1490,
      currency_code: 'CZK',
      duration_months: 12,
      kind: 'subscription',
      uses_per_voucher: 0,
      usage_per: null,
      branch_id: null
    },
    {
      id: 7,
      name: '10 vstupů',
      description: null,
      price: 2900,
      currency_code: 'CZK',
      duration_months: 6,
      kind: 'one_time',
      uses_per_voucher: 10,
      usage_per: null,
      branch_id: 3
    }
  ]
};

/** Day-based plans: the API sends `duration_months: 0` beside `duration_days`. */
const DAY_DTO: ReservineMembershipsData = {
  ...DTO,
  plans: [
    { ...DTO.plans[0], id: 31, duration_months: 0, duration_days: 14, uses_per_voucher: 8 },
    { ...DTO.plans[0], id: 32, duration_months: 0, duration_days: 1, uses_per_voucher: 2 },
    { ...DTO.plans[0], id: 33, duration_months: 0, duration_days: 3, uses_per_voucher: 5 },
    { ...DTO.plans[1], id: 34, duration_months: 0, duration_days: 10 }
  ]
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const flush = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

const nbsp = (value: string | null | undefined) => (value ?? '').replace(/[  ]/g, ' ').trim();

const shadow = (element: HTMLElement) => element.shadowRoot as ShadowRoot;

const checklist = (element: HTMLElement, planId: number) =>
  Array.from(shadow(element).querySelectorAll(`[data-plan-id="${planId}"] .rm-facts li`), (row) =>
    row.textContent?.trim()
  );

const priceSuffix = (element: HTMLElement, planId: number) =>
  shadow(element).querySelector(`[data-plan-id="${planId}"] .rm-suffix`)?.textContent?.trim();

const appendElement = (attributes: Record<string, string>) => {
  const element = document.createElement('reservine-memberships') as ReservineMembershipsElement;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  document.body.appendChild(element);
  return element;
};

const mountElement = async (attributes: Record<string, string>) => {
  const element = appendElement(attributes);
  await flush();
  return element;
};

const iframeSrc = () => new URL(document.querySelector<HTMLIFrameElement>('iframe[title="Reservine"]')?.src ?? 'about:blank');

const checkoutWindow = () => document.querySelector<HTMLIFrameElement>('iframe[title="Reservine"]')?.contentWindow ?? null;

/** The checkout's purchase message: from its own frame and origin unless another source is given. */
const purchasedMessage = (
  element: HTMLElement,
  orderId = 501,
  planId = 12,
  source: Window | null = checkoutWindow()
) => {
  const origin = iframeSrc().origin;
  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source,
      data: { type: 'reservine-membership-purchased', orderId, planId }
    })
  );
};

describe('<reservine-memberships>', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    // A desktop, non-touch page; the purchase shell itself no longer asks.
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn()
    }));
    await import('./register');
  });

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ data: DTO })));
    vi.stubGlobal('fetch', fetchMock);
    document.documentElement.lang = 'en';
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.mocked(navigateTopWindow).mockClear();
    vi.unstubAllGlobals();
  });

  it('fetches the widget DTO for the partner and renders one card per plan', async () => {
    const element = await mountElement({ partner: 'fitflow' });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.reservine.me/api/widget/fitflow/memberships',
      expect.objectContaining({ credentials: 'omit' })
    );
    const cards = shadow(element).querySelectorAll('.rm-card');
    expect(cards).toHaveLength(2);
    expect(cards[0].querySelector('.rm-name')?.textContent).toBe('Pro');
    expect(cards[1].getAttribute('data-plan-kind')).toBe('one_time');
  });

  it('renders only the requested plan and a hint for an unknown one', async () => {
    const single = await mountElement({ partner: 'fitflow', plan: '7' });
    expect(shadow(single).querySelectorAll('.rm-card')).toHaveLength(1);
    expect(shadow(single).querySelector('.rm-card')?.getAttribute('data-plan-id')).toBe('7');

    const missing = await mountElement({ partner: 'fitflow', plan: '999' });
    expect(shadow(missing).querySelectorAll('.rm-card')).toHaveLength(0);
    expect(shadow(missing).querySelector('[data-reservine-state="empty"]')?.textContent).toContain(
      'not available'
    );
  });

  it('forwards branch and apiUrl into the fetch and branch into the checkout iframe url', async () => {
    const element = await mountElement({
      partner: 'fitflow',
      branch: '3',
      'api-url': 'https://api.reservine.devlp.lovinka.com/'
    });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.reservine.devlp.lovinka.com/api/widget/fitflow/memberships?branch=3'
    );

    shadow(element).querySelector<HTMLButtonElement>('[data-plan-buy="12"]')?.click();
    await flush();

    const src = iframeSrc();
    expect(src.origin).toBe('https://fitflow.reservine.me');
    expect(src.pathname).toBe('/embed/memberships/12');
    expect(src.searchParams.get('branch')).toBe('3');
    expect(src.searchParams.get('reservine-theme')).toBe('light');
    expect(src.searchParams.get('reservine-host')).toBe(window.location.origin);
  });

  it('maps tenant theme tokens to CSS variables and follows theme="dark"', async () => {
    const light = await mountElement({ partner: 'fitflow', theme: 'light' });
    const lightStyle = shadow(light).querySelector<HTMLElement>('.rm-root')?.getAttribute('style') ?? '';
    expect(lightStyle).toContain('--rm-primary: #2563eb');
    expect(lightStyle).toContain('--rm-bg: #ffffff');

    const dark = await mountElement({ partner: 'fitflow', theme: 'dark' });
    const darkRoot = shadow(dark).querySelector<HTMLElement>('.rm-root');
    expect(darkRoot?.getAttribute('data-theme')).toBe('dark');
    expect(darkRoot?.getAttribute('style')).toContain('--rm-primary: #93c5fd');
    expect(darkRoot?.getAttribute('style')).toContain('--rm-bg: #0b0d10');
  });

  it('lets primary / radius / font override the tenant tokens and forwards them to the checkout', async () => {
    const element = await mountElement({
      partner: 'fitflow',
      theme: 'dark',
      primary: '#e11d48',
      radius: '4px',
      font: 'Georgia, serif'
    });
    const style = shadow(element).querySelector<HTMLElement>('.rm-root')?.getAttribute('style') ?? '';
    expect(style).toContain('--rm-primary: #e11d48');
    expect(style).toContain('--rm-primary-content: #ffffff');
    expect(style).toContain('--rm-radius: 4px');
    expect(style).toContain('--rm-font: Georgia, serif');

    shadow(element).querySelector<HTMLButtonElement>('[data-plan-buy="7"]')?.click();
    await flush();
    const src = iframeSrc();
    expect(src.pathname).toBe('/embed/memberships/7');
    expect(src.searchParams.get('reservine-primary')).toBe('e11d48');
    expect(src.searchParams.get('reservine-theme')).toBe('dark');
  });

  it('re-emits the purchase message as a composed DOM event and stays open without successUrl', async () => {
    const element = await mountElement({ partner: 'fitflow' });
    const received: unknown[] = [];
    document.body.addEventListener(RESERVINE_MEMBERSHIP_PURCHASED_EVENT, (event) =>
      received.push((event as CustomEvent).detail)
    );

    shadow(element).querySelector<HTMLButtonElement>('[data-plan-buy="12"]')?.click();
    await flush();
    purchasedMessage(element, 501, 12);
    await flush();

    expect(received).toEqual([{ orderId: 501, planId: 12 }]);
    expect(element.opened).toBe(true);
    expect(document.querySelector('iframe[title="Reservine"]')).not.toBeNull();
    expect(navigateTopWindow).not.toHaveBeenCalled();
  });

  it('tells the checkout it can close and closes only when its own frame asks, returning focus to Buy', async () => {
    const element = await mountElement({ partner: 'fitflow' });
    const changes: unknown[] = [];
    element.addEventListener('reservine-open-change', (event) => changes.push((event as CustomEvent).detail));

    const buy = shadow(element).querySelector<HTMLButtonElement>('[data-plan-buy="12"]');
    buy?.focus();
    buy?.click();
    await flush();
    expect(iframeSrc().searchParams.get('reservine-can-close')).toBe('1');
    const origin = iframeSrc().origin;
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Reservine"]');
    const ask = (source: Window | null, from = origin) =>
      window.dispatchEvent(new MessageEvent('message', { origin: from, source, data: { type: 'reservine-close' } }));

    // A foreign origin, and another same-origin Reservine frame on the page, are not this window.
    const other = document.createElement('iframe');
    document.body.appendChild(other);
    ask(frame?.contentWindow ?? null, 'https://evil.example');
    ask(other.contentWindow);
    ask(null);
    await flush();
    expect(element.opened).toBe(true);

    ask(frame?.contentWindow ?? null);
    await flush();
    expect(element.opened).toBe(false);
    expect(changes).toEqual([{ open: true }, { open: false }]);
    expect(shadow(element).activeElement).toBe(buy);
    other.remove();
  });

  it('closes the checkout and navigates the top window when successUrl is set', async () => {
    const element = await mountElement({
      partner: 'fitflow',
      'success-url': 'https://tenant.cz/thanks'
    });
    const detailSpy = vi.fn();
    element.addEventListener(RESERVINE_MEMBERSHIP_PURCHASED_EVENT, (event) =>
      detailSpy((event as CustomEvent).detail)
    );

    element.open(12);
    await flush();
    expect(element.opened).toBe(true);

    purchasedMessage(element, 777, 12);
    await flush();

    expect(detailSpy).toHaveBeenCalledTimes(1);
    expect(detailSpy).toHaveBeenCalledWith({ orderId: 777, planId: 12 });
    expect(element.opened).toBe(false);
    expect(document.querySelector('iframe[title="Reservine"]')).toBeNull();
    expect(navigateTopWindow).toHaveBeenCalledWith('https://tenant.cz/thanks');
  });

  it('ignores a purchase its own checkout posts once the close has started, while the overlay plays its exit', async () => {
    const desktop = window.matchMedia;
    // A phone: the full-screen overlay, which keeps its iframe mounted while its exit plays.
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('pointer: coarse'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn()
    })) as unknown as typeof window.matchMedia;
    let finishExit: () => void = () => {};
    const finished = new Promise<void>((resolve) => (finishExit = resolve));
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [{ finished }] });
    try {
      const element = await mountElement({ partner: 'fitflow', 'success-url': 'https://tenant.cz/thanks' });
      const detailSpy = vi.fn();
      element.addEventListener(RESERVINE_MEMBERSHIP_PURCHASED_EVENT, (event) => detailSpy((event as CustomEvent).detail));
      element.open(12);
      await flush();
      expect(document.querySelector('[data-reservine-overlay]')).not.toBeNull();

      element.close();
      await flush();
      expect(document.querySelector<HTMLElement>('[data-reservine-overlay]')?.dataset.state).toBe('closing');
      purchasedMessage(element, 778, 12);
      await flush();

      expect(detailSpy).not.toHaveBeenCalled();
      expect(navigateTopWindow).not.toHaveBeenCalled();
      finishExit();
      await flush();
    } finally {
      delete (Element.prototype as Partial<Element>).getAnimations;
      window.matchMedia = desktop;
    }
  });

  it('loads the checkout from tenant.url when the DTO carries it and accepts purchases from that origin', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse({
          data: { ...DTO, tenant: { ...DTO.tenant, url: 'https://fitflow.reservine.devlp.lovinka.com/' } }
        })
      )
    );
    const element = await mountElement({ partner: 'fitflow' });
    const detailSpy = vi.fn();
    element.addEventListener(RESERVINE_MEMBERSHIP_PURCHASED_EVENT, (event) =>
      detailSpy((event as CustomEvent).detail)
    );

    element.open(12);
    await flush();

    const src = iframeSrc();
    expect(src.origin).toBe('https://fitflow.reservine.devlp.lovinka.com');
    expect(src.pathname).toBe('/embed/memberships/12');

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://fitflow.reservine.me',
        data: { type: 'reservine-membership-purchased', orderId: 9, planId: 12 }
      })
    );
    purchasedMessage(element, 10, 12);
    await flush();

    expect(detailSpy).toHaveBeenCalledTimes(1);
    expect(detailSpy).toHaveBeenCalledWith({ orderId: 10, planId: 12 });
  });

  it('drops same-origin messages with a foreign or missing type or a malformed payload', async () => {
    const element = await mountElement({ partner: 'fitflow', 'success-url': 'https://tenant.cz/thanks' });
    const detailSpy = vi.fn();
    element.addEventListener(RESERVINE_MEMBERSHIP_PURCHASED_EVENT, detailSpy);
    element.open(12);
    await flush();
    const origin = iframeSrc().origin;

    const rejected: unknown[] = [
      { orderId: 1, planId: 12 },
      { type: 'membership-purchased', orderId: 1, planId: 12 },
      { type: 'stripe-purchased', orderId: 1, planId: 12 },
      { type: 'reservine-membership-purchased', orderId: 'abc', planId: 12 },
      { type: 'reservine-membership-purchased', orderId: 1 },
      { type: 'reservine-membership-purchased', orderId: Infinity, planId: 12 },
      { type: 'reservine-unknown', orderId: 1, planId: 12 },
      ['reservine-membership-purchased'],
      'reservine-membership-purchased',
      null
    ];
    for (const data of rejected) {
      window.dispatchEvent(new MessageEvent('message', { origin, source: checkoutWindow(), data }));
    }
    await flush();

    expect(detailSpy).not.toHaveBeenCalled();
    expect(element.opened).toBe(true);
    expect(navigateTopWindow).not.toHaveBeenCalled();
  });

  it('gives every Buy button a distinct accessible name carrying the plan name', async () => {
    const element = await mountElement({ partner: 'fitflow', locale: 'en' });
    const names = [...shadow(element).querySelectorAll<HTMLButtonElement>('.rm-buy')].map((button) =>
      button.getAttribute('aria-label')
    );

    expect(names).toEqual(['Buy – Pro', 'Buy – 10 vstupů']);
    expect(new Set(names).size).toBe(names.length);

    const custom = await mountElement({ partner: 'fitflow', 'buy-text': 'Join now', plan: '12' });
    expect(shadow(custom).querySelector('.rm-buy')?.getAttribute('aria-label')).toBe('Join now – Pro');
  });

  it('acts on a purchase only from the open checkout\'s own frame, never another same-origin frame', async () => {
    const element = await mountElement({ partner: 'fitflow', 'success-url': 'https://tenant.cz/thanks' });
    const detailSpy = vi.fn();
    element.addEventListener(RESERVINE_MEMBERSHIP_PURCHASED_EVENT, detailSpy);
    element.open(12);
    await flush();

    // A second Reservine widget on the page shares the origin, not the checkout window.
    const other = document.createElement('iframe');
    document.body.appendChild(other);
    purchasedMessage(element, 1, 12, other.contentWindow);
    purchasedMessage(element, 1, 12, null);
    await flush();
    expect(detailSpy).not.toHaveBeenCalled();
    expect(element.opened).toBe(true);
    expect(navigateTopWindow).not.toHaveBeenCalled();

    purchasedMessage(element, 2, 12);
    await flush();
    expect(detailSpy).toHaveBeenCalledTimes(1);
    expect(navigateTopWindow).toHaveBeenCalledWith('https://tenant.cz/thanks');
  });

  it('ignores purchase messages from a foreign origin', async () => {
    const element = await mountElement({ partner: 'fitflow' });
    const detailSpy = vi.fn();
    element.addEventListener(RESERVINE_MEMBERSHIP_PURCHASED_EVENT, detailSpy);
    element.open(12);
    await flush();

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.example',
        data: { type: 'reservine-membership-purchased', orderId: 1, planId: 12 }
      })
    );
    await flush();

    expect(detailSpy).not.toHaveBeenCalled();
  });

  it('formats prices and labels in Czech and English', async () => {
    const cs = await mountElement({ partner: 'fitflow', locale: 'cs', plan: '12' });
    const csCard = shadow(cs).querySelector('.rm-card') as HTMLElement;
    expect(nbsp(csCard.querySelector('.rm-amount')?.textContent)).toBe(
      nbsp(new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', minimumFractionDigits: 0 }).format(1490))
    );
    expect(nbsp(csCard.querySelector('.rm-amount')?.textContent)).toBe('1 490 Kč');
    expect(csCard.querySelector('.rm-suffix')?.textContent?.trim()).toBe('/ měsíc');
    expect(csCard.querySelector('.rm-eyebrow')?.textContent?.trim()).toBe('Předplatné');
    expect(csCard.textContent).toContain('Platí 12 měsíců');
    expect(csCard.querySelector('.rm-buy')?.textContent?.trim()).toBe('Koupit');

    const en = await mountElement({ partner: 'fitflow', locale: 'en', plan: '7' });
    const enCard = shadow(en).querySelector('.rm-card') as HTMLElement;
    expect(nbsp(enCard.querySelector('.rm-amount')?.textContent)).toBe('CZK 2,900');
    expect(enCard.querySelector('.rm-suffix')?.textContent?.trim()).toBe('one-time');
    expect(enCard.textContent).toContain('10 uses');
    expect(enCard.textContent).toContain('Valid for 6 months');
    expect(enCard.querySelector('.rm-buy')?.textContent?.trim()).toBe('Buy');

    const custom = await mountElement({ partner: 'fitflow', 'buy-text': 'Join now', plan: '12' });
    expect(shadow(custom).querySelector('.rm-buy')?.textContent?.trim()).toBe('Join now');
  });

  it('shows a day plan’s validity in days, with Czech den / dny / dní plurals', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: DAY_DTO })));

    const cs = await mountElement({ partner: 'fitflow', locale: 'cs' });
    expect(checklist(cs, 31)).toContain('Platí 14 dní');
    expect(checklist(cs, 32)).toContain('Platí 1 den');
    expect(checklist(cs, 33)).toContain('Platí 3 dny');
    expect(checklist(cs, 34)).toEqual(['10 použití', 'Platí 10 dní']);

    const en = await mountElement({ partner: 'fitflow', locale: 'en' });
    expect(checklist(en, 31)).toContain('Valid for 14 days');
    expect(checklist(en, 32)).toContain('Valid for 1 day');
  });

  it('counts a day subscription’s uses per renewal period instead of per month', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: DAY_DTO })));

    const cs = await mountElement({ partner: 'fitflow', locale: 'cs' });
    expect(checklist(cs, 31)).toEqual([
      '8 použití každých 14 dní',
      'Platí 14 dní',
      'Zrušíte kdykoli'
    ]);
    expect(checklist(cs, 32)).toContain('2 použití denně');
    expect(checklist(cs, 33)).toContain('5 použití každé 3 dny');

    const en = await mountElement({ partner: 'fitflow', locale: 'en' });
    expect(checklist(en, 31)).toContain('8 uses every 14 days');
    expect(checklist(en, 32)).toContain('2 uses per day');
  });

  it('prices a day subscription per its period, not per month', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: DAY_DTO })));

    const cs = await mountElement({ partner: 'fitflow', locale: 'cs' });
    expect(priceSuffix(cs, 31)).toBe('/ 14 dní');
    expect(priceSuffix(cs, 32)).toBe('/ den');
    expect(priceSuffix(cs, 33)).toBe('/ 3 dny');
    expect(priceSuffix(cs, 34)).toBe('jednorázově');

    const en = await mountElement({ partner: 'fitflow', locale: 'en' });
    expect(priceSuffix(en, 31)).toBe('/ 14 days');
    expect(priceSuffix(en, 32)).toBe('/ day');
  });

  it('renders Slovak copy with deň / dni / dní and použitie / použitia / použití plurals', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: DAY_DTO })));

    // A Slovak page (lang="sk-SK") with no explicit locale follows the page language.
    document.documentElement.lang = 'sk-SK';
    const sk = await mountElement({ partner: 'fitflow' });
    document.documentElement.lang = '';

    expect(checklist(sk, 31)).toEqual([
      '8 použití každých 14 dní',
      'Platí 14 dní',
      'Zrušíte kedykoľvek'
    ]);
    expect(checklist(sk, 32)).toContain('2 použitia denne');
    expect(checklist(sk, 33)).toContain('5 použití každé 3 dni');
    expect(checklist(sk, 34)).toEqual(['10 použití', 'Platí 10 dní']);
    expect(priceSuffix(sk, 32)).toBe('/ deň');
    expect(priceSuffix(sk, 34)).toBe('jednorazovo');
    expect(shadow(sk).querySelector('.rm-buy')?.textContent?.trim()).toBe('Kúpiť');
  });

  it('shows the domain-registration hint on 403 domain_not_registered', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse({ data: { reason: 'domain_not_registered', tenant: DTO.tenant } }, 403)
      )
    );
    const element = await mountElement({ partner: 'fitflow', locale: 'en' });

    const hint = shadow(element).querySelector('[data-reservine-state="domain-not-registered"]');
    expect(hint?.textContent).toContain('FitFlow Studios');
    expect(hint?.textContent).toContain('Settings › Public profile › Domains');
    expect(shadow(element).querySelectorAll('.rm-card')).toHaveLength(0);
  });

  it('shares one widget request between instances with the same api-url, partner and branch', async () => {
    const grid = appendElement({ partner: 'fitflow', branch: '3' });
    const single = appendElement({ partner: 'fitflow', branch: '3', plan: '7' });
    const otherBranch = appendElement({ partner: 'fitflow' });
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
      expect.arrayContaining([
        'https://api.reservine.me/api/widget/fitflow/memberships?branch=3',
        'https://api.reservine.me/api/widget/fitflow/memberships'
      ])
    );
    expect(shadow(grid).querySelectorAll('.rm-card')).toHaveLength(2);
    expect(shadow(single).querySelector('.rm-card')?.getAttribute('data-plan-id')).toBe('7');
    expect(shadow(otherBranch).querySelectorAll('.rm-card')).toHaveLength(2);
  });

  it('refresh() sends a fresh request instead of joining the one in flight', async () => {
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => {
        release = resolve;
      })
    );
    const first = appendElement({ partner: 'fitflow' });
    const second = appendElement({ partner: 'fitflow' });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    second.refresh();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(shadow(second).querySelectorAll('.rm-card')).toHaveLength(2);

    release(jsonResponse({ data: DTO }));
    await flush();
    expect(shadow(first).querySelectorAll('.rm-card')).toHaveLength(2);
  });

  it('never keeps a failed request: later instances and Retry go back to the network', async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    const first = appendElement({ partner: 'fitflow' });
    const second = appendElement({ partner: 'fitflow' });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(shadow(first).querySelector('[data-reservine-state="error"]')).not.toBeNull();
    expect(shadow(second).querySelector('[data-reservine-state="error"]')).not.toBeNull();

    const later = await mountElement({ partner: 'fitflow' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(shadow(later).querySelectorAll('.rm-card')).toHaveLength(2);

    shadow(first).querySelector<HTMLButtonElement>('[data-reservine-state="error"] button')?.click();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(shadow(first).querySelectorAll('.rm-card')).toHaveLength(2);
  });

  it('draws each plan in its finish: the accent tints classic and silver, only gold loops a glare', async () => {
    const pro = DTO.plans[0];
    const plans: ReservineMembershipsData['plans'] = [
      { ...pro, id: 1, finish: 'classic', accent: 'emerald', eyebrow: 'Nejoblíbenější' },
      { ...pro, id: 2, finish: 'classic', accent: 'amber' },
      { ...pro, id: 3, finish: 'silver', accent: 'rose' },
      { ...pro, id: 4, finish: 'black', accent: null },
      { ...pro, id: 5, finish: 'gold', accent: 'sky' }
    ];
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: { ...DTO, plans } })));
    const element = await mountElement({ partner: 'fitflow' });
    const card = (id: number) => shadow(element).querySelector(`[data-plan-id="${id}"]`) as HTMLElement;

    expect(card(1).className).toContain('rm-finish-classic');
    expect(card(1).getAttribute('style')).toBe('--rm-accent: oklch(0.6 0.14 160)');
    expect(card(1).querySelector('.rm-eyebrow')?.textContent?.trim()).toBe('Nejoblíbenější');
    expect(card(2).className).toContain('rm-ink-dark');
    expect(card(3).className).toContain('rm-finish-silver');
    expect(card(3).getAttribute('style')).toBe('--rm-tint: oklch(0.6 0.19 10)');
    expect(card(4).className).toContain('rm-finish-black');
    expect(card(5).className).toContain('rm-finish-gold');
    expect(card(5).getAttribute('style') ?? '').toBe('');
    expect([1, 3, 4, 5].map((id) => card(id).className.includes('rm-metal'))).toEqual([false, true, true, true]);
    expect(shadow(element).querySelectorAll('.rm-glare')).toHaveLength(1);
    expect(card(5).querySelector('.rm-glare')).not.toBeNull();
  });

  it('inks an accent-less classic card by the tenant primary: dark on a light primary, light on a dark one', async () => {
    const inkDark = async (theme: 'light' | 'dark') =>
      Array.from(
        shadow(await mountElement({ partner: 'fitflow', theme })).querySelectorAll('.rm-card'),
        (card) => card.classList.contains('rm-ink-dark')
      );

    expect(await inkDark('dark')).toEqual([true, true]); // #93c5fd
    expect(await inkDark('light')).toEqual([false, false]); // #2563eb
  });

  it('inks by a host CSS --reservine-primary over the prop and theme primary', async () => {
    const element = await mountElement({ partner: 'fitflow', theme: 'light', style: '--reservine-primary: #93c5fd' });
    const cards = Array.from(shadow(element).querySelectorAll('.rm-card'));

    expect(cards.map((card) => card.classList.contains('rm-ink-dark'))).toEqual([true, true]);
  });

  it('renders a plan sold both ways as one card whose switch sends billing=purchase to the checkout', async () => {
    const dual = { ...DTO.plans[0], one_time_available: true };
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: { ...DTO, plans: [dual] } })));
    const element = await mountElement({ partner: 'fitflow', locale: 'sk' });

    expect(shadow(element).querySelectorAll('.rm-card')).toHaveLength(1);
    const [subscription, once] = Array.from(
      shadow(element).querySelectorAll<HTMLButtonElement>('[data-plan-id="12"] .rm-switch button')
    );
    expect([subscription.textContent?.trim(), once.textContent?.trim()]).toEqual(['Predplatné', 'Jednorazovo']);
    expect(subscription.getAttribute('aria-pressed')).toBe('true');
    expect(priceSuffix(element, 12)).toBe('/ mesiac');

    once.click();
    await flush();
    expect(once.getAttribute('aria-pressed')).toBe('true');
    expect(priceSuffix(element, 12)).toBe('jednorazovo');
    expect(checklist(element, 12)).not.toContain('Zrušíte kedykoľvek');

    shadow(element).querySelector<HTMLButtonElement>('[data-plan-buy="12"]')?.click();
    await flush();
    expect(iframeSrc().searchParams.get('billing')).toBe('purchase');
  });

  it('shelves grouped plans in group order behind filter chips, ungrouped last; no groups, no chips', async () => {
    const groups = [
      { id: 2, name: 'Kurzy', sort_order: 0, branch_id: null },
      { id: 1, name: 'Posilovna', sort_order: 1, branch_id: null }
    ];
    const plans = [
      { ...DTO.plans[0], id: 1, group_id: 1 },
      { ...DTO.plans[0], id: 2, group_id: null },
      { ...DTO.plans[0], id: 3, group_id: 2 }
    ];
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: { ...DTO, groups, plans } })));
    const element = await mountElement({ partner: 'fitflow', locale: 'en' });
    const texts = (selector: string) =>
      Array.from(shadow(element).querySelectorAll(selector), (node) => node.textContent?.trim());
    const planIds = () =>
      Array.from(shadow(element).querySelectorAll('.rm-card'), (node) => node.getAttribute('data-plan-id'));

    expect(texts('.rm-chip')).toEqual(['All', 'Kurzy', 'Posilovna', 'More plans']);
    expect(texts('.rm-shelf-title')).toEqual(['Kurzy', 'Posilovna', 'More plans']);
    expect(planIds()).toEqual(['3', '1', '2']);

    shadow(element).querySelector<HTMLButtonElement>('[data-shelf-filter="group-1"]')?.click();
    await flush();
    expect(planIds()).toEqual(['1']);

    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: DTO })));
    const plain = await mountElement({ partner: 'fitflow' });
    expect(shadow(plain).querySelector('.rm-chips, .rm-shelf-title')).toBeNull();
    expect(shadow(plain).querySelectorAll('.rm-card')).toHaveLength(2);
  });

  it('renders an older API payload (no finish, accent, eyebrow or groups) as classic tenant-colour cards', async () => {
    const element = await mountElement({ partner: 'fitflow', locale: 'en' });
    const cards = Array.from(shadow(element).querySelectorAll<HTMLElement>('.rm-card'));

    expect(cards.map((card) => card.getAttribute('data-plan-finish'))).toEqual(['classic', 'classic']);
    expect(cards[0].getAttribute('style')).toBe('--rm-accent: var(--reservine-primary, var(--rm-primary))');
    expect(cards[0].querySelector('.rm-eyebrow')?.textContent?.trim()).toBe('Subscription');
    expect(cards[1].querySelector('.rm-once')?.textContent?.trim()).toBe('One-time');
    expect(shadow(element).querySelector('.rm-glare, .rm-switch, .rm-chips')).toBeNull();

    shadow(element).querySelector<HTMLButtonElement>('[data-plan-buy="7"]')?.click();
    await flush();
    expect(iframeSrc().searchParams.get('billing')).toBe('purchase');
  });
});
