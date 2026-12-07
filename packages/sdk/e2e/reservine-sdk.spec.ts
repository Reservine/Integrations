import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import type { ReservineMembershipsData } from '../src/contract';

const expectedTenantOrigin = 'https://mytimegym.reservine.me';

/** The page's place in its own history (Chromium's Navigation API): the booking's entry is one above the host's. */
const historyIndex = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { navigation: { currentEntry: { index: number } } }).navigation.currentEntry.index);

test.describe('Reservine SDK playground', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('registers the custom element and opens the expected tenant iframe', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'Plain-HTML desktop journey');

    const generatedButton = page.getByTestId('generated-button');

    await expect
      .poll(() => page.evaluate(() => customElements.get('reservine-button')?.name))
      .toBeTruthy();
    await expect(generatedButton.getByRole('button', { name: 'Book a visit' })).toBeVisible();

    await generatedButton.getByRole('button', { name: 'Book a visit' }).click();

    const iframe = page.locator('iframe[title="Reservine"]');
    await expect(iframe).toHaveCount(1);
    await expect
      .poll(async () => new URL((await iframe.getAttribute('src')) ?? 'about:blank').origin)
      .toBe(expectedTenantOrigin);
  });

  test('loads the built CDN artifact as a standalone browser integration', async ({ page }) => {
    await page.evaluate(() => {
      document.body.replaceChildren();
    });
    await page.addScriptTag({ url: '/dist/cdn/sdk.js' });

    await expect
      .poll(() => page.evaluate(() => Boolean(customElements.get('reservine-button'))))
      .toBe(true);

    await page.evaluate(() => {
      const element = document.createElement('reservine-button');
      element.setAttribute('partner', 'mytimegym');
      element.setAttribute('text', 'Book from CDN');
      document.body.appendChild(element);
    });
    const button = page.locator('reservine-button');
    await expect(button.getByRole('button', { name: 'Book from CDN' })).toBeVisible();
    await button.getByRole('button', { name: 'Book from CDN' }).click();

    const iframe = page.locator('iframe[title="Reservine"]');
    await expect(iframe).toHaveCount(1);
    await expect
      .poll(async () => new URL((await iframe.getAttribute('src')) ?? 'about:blank').origin)
      .toBe(expectedTenantOrigin);
  });

  test('supports controlled desktop modal open, close, Escape, the dimmed page, back, events, and focus restoration', async (
    { page },
    testInfo
  ) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'Desktop-modal journey');

    const url = page.url();
    const hostIndex = await historyIndex(page);
    const openControl = page.getByTestId('open-controlled');
    const wrappedButton = page.getByTestId('wrapped-button');
    const state = page.getByTestId('open-state');
    // A desktop with a mouse keeps the SDK 1.5 modal, never the full-screen overlay.
    const dialog = page.getByRole('dialog', { name: 'Reservine booking' });

    await openControl.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close modal' })).toBeFocused();
    await expect(state).toHaveText('open');
    await expect(page.locator('[data-reservine-overlay]')).toHaveCount(0);

    await wrappedButton.evaluate((element: HTMLElement & { close: () => void }) => element.close());
    await expect(dialog).toBeHidden();
    await expect(state).toHaveText('closed');

    await openControl.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(state).toHaveText('closed');
    await expect(openControl).toBeFocused();

    await openControl.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog).toBeHidden();
    await expect(state).toHaveText('closed');

    // Back closes it and stays on the page.
    await openControl.click();
    await expect(dialog).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(dialog).toBeHidden();
    await expect(state).toHaveText('closed');
    expect(page.url()).toBe(url);
    await expect.poll(() => historyIndex(page)).toBe(hostIndex);
  });

  test('reliably attaches the booking iframe for controlled desktop open', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'Desktop-modal journey');

    await page.goto('about:blank');
    await page.addScriptTag({ path: 'dist/cdn/sdk.js' });
    await page.evaluate(() => {
      const element = document.createElement('reservine-button');
      element.dataset.testid = 'built-controlled-button';
      element.setAttribute('partner', 'mytimegym');
      document.body.appendChild(element);
    });
    const button = page.getByTestId('built-controlled-button');
    await expect.poll(() => button.evaluate((element) => typeof (element as { open?: unknown }).open)).toBe('function');
    await button.evaluate((element) => (element as HTMLElement & { open: () => void }).open());

    await expect(page.getByRole('dialog', { name: 'Reservine booking' })).toBeVisible();
    await expect(page.locator('iframe[title="Reservine"]')).toHaveAttribute(
      'src',
      /^https:\/\/mytimegym\.reservine\.me\//
    );
  });

  test('three buttons on a desktop page each open and close the modal, and the page scrolls after', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'Desktop-modal journey');

    await page.evaluate(() => {
      for (const label of ['First', 'Second', 'Third']) {
        const element = document.createElement('reservine-button');
        element.setAttribute('partner', 'mytimegym');
        element.setAttribute('text', `${label} booking`);
        document.querySelector('main')?.prepend(element);
      }
    });
    const dialog = page.getByRole('dialog', { name: 'Reservine booking' });

    for (const label of ['First', 'Second', 'Third']) {
      await page.getByRole('button', { name: `${label} booking` }).click();
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCount(1);
      await dialog.getByRole('button', { name: 'Close modal' }).click();
      await expect(dialog).toBeHidden();
    }

    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
    await page.getByTestId('open-controlled').click();
    await expect(page.getByTestId('open-state')).toHaveText('open');
  });

  test.describe('on a touch tablet', () => {
    test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

    test('opens the full-screen overlay, not the modal, even at desktop width', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chromium', 'One Chromium tablet emulation');

      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      await page.getByTestId('wrapped-trigger').tap();

      const dialog = page.getByRole('dialog', { name: 'Booking' });
      await expect(dialog).toBeVisible();
      await expect(page.getByRole('dialog', { name: 'Reservine booking' })).toHaveCount(0);
      await expect
        .poll(async () => {
          const box = await dialog.boundingBox();
          return box ? [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] : null;
        })
        .toEqual([0, 0, 1180, 820]);

      await dialog.getByRole('button', { name: 'Close and return to the page' }).tap();
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId('open-state')).toHaveText('closed');
    });
  });

  test('opens a full-screen overlay on phones and closes it with the close control', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    const wrappedButton = page.getByTestId('wrapped-button');
    const state = page.getByTestId('open-state');

    await wrappedButton.getByTestId('wrapped-trigger').click();

    const dialog = page.getByRole('dialog', { name: 'Booking' });
    const closeButton = dialog.getByRole('button', { name: 'Close and return to the page' });
    const iframe = page.locator('iframe[title="Reservine"]');
    await expect(closeButton).toBeVisible();
    await expect(iframe).toHaveCount(1);
    await expect(iframe).toHaveAttribute('src', /^https:\/\/mytimegym\.reservine\.me\//);
    await expect(state).toHaveText('open');

    const viewport = page.viewportSize();
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box && viewport ? [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] : null;
      })
      .toEqual([0, 0, viewport?.width, viewport?.height]);

    await closeButton.click();
    await expect(closeButton).toBeHidden();
    await expect(iframe).toHaveCount(0);
    await expect(state).toHaveText('closed');
  });

  test('closes on back without leaving the page, and keeps the history clean after the close control', async (
    { page },
    testInfo
  ) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    const url = page.url();
    const hostState = await page.evaluate(() => history.state as unknown);
    const hostIndex = await historyIndex(page);
    const trigger = page.getByTestId('wrapped-trigger');
    const dialog = page.getByRole('dialog', { name: 'Booking' });
    const state = page.getByTestId('open-state');

    await trigger.click();
    await expect(dialog).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(dialog).toBeHidden();
    await expect(state).toHaveText('closed');
    expect(page.url()).toBe(url);

    await trigger.click();
    await expect(dialog).toBeVisible();
    // The booking's entry carries the host's own state, as the host wrote it.
    expect(await historyIndex(page)).toBe(hostIndex + 1);
    expect(await page.evaluate(() => history.state as unknown)).toEqual(hostState);
    await dialog.getByRole('button', { name: 'Close and return to the page' }).click();
    await expect(dialog).toBeHidden();
    // The close control took the overlay's own history entry back off.
    await expect.poll(() => historyIndex(page)).toBe(hostIndex);
    expect(page.url()).toBe(url);
  });

  // `page.goBack()` is the browser's own traversal (DevTools history navigation), not a script on
  // the page. It steps to the previous entry directly, so Chrome's Back-button rule that skips
  // entries pushed without a user gesture, Android's back key and iOS edge-swipe are not modelled.
  test('closes on the browser\'s own Back without leaving the page, opened by a tap', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    const dialog = page.getByRole('dialog', { name: 'Booking' });
    const state = page.getByTestId('open-state');

    await page.getByTestId('wrapped-trigger').tap();
    await expect(dialog).toBeVisible();
    const url = page.url();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(state).toHaveText('closed');
    expect(page.url()).toBe(url);
  });

  test('closes on the browser\'s own Back without leaving the page, opened by the host as the page loads', async (
    { page },
    testInfo
  ) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    // The host opens it from a script as the page loads (an adapter's `open` prop), never from a
    // tap. Whether the page counts as activated is not asserted: `page.goBack()` does not apply
    // Chrome's skip of entries pushed without a gesture (above), and the harness itself can mark
    // a fresh page activated, which made that precondition flaky.
    await page.addInitScript(() => {
      const openWhenReady = () => {
        const element = document.querySelector('[data-testid="wrapped-button"]') as
          | (HTMLElement & { open(): void })
          | null;
        // The element renders its trigger once its component is up; open() before that is lost.
        if (!element?.shadowRoot?.querySelector('button')) return void setTimeout(openWhenReady, 20);
        element.open();
      };
      void customElements.whenDefined('reservine-button').then(openWhenReady);
    });
    await page.goto('/?opened-by-host');
    const dialog = page.getByRole('dialog', { name: 'Booking' });
    await expect(dialog).toBeVisible();
    const url = page.url();
    await page.goBack();
    await expect(dialog).toBeHidden();
    expect(page.url()).toBe(url);
  });

  test('hands back the host\'s own inline overflow and gutter declarations with their !important', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    await page.evaluate(() => {
      document.documentElement.setAttribute('style', 'overflow-y: scroll !important; scrollbar-gutter: stable !important');
      document.body.setAttribute('style', 'overflow: auto !important');
    });
    // A host stylesheet rule with !important must not outrank the lock either.
    await page.addStyleTag({ content: 'html { overflow-y: scroll !important; } body { overflow-y: auto !important; }' });
    const declarations = () =>
      page.evaluate(() =>
        [
          [document.documentElement, ['overflow-x', 'overflow-y', 'scrollbar-gutter']],
          [document.body, ['overflow-x', 'overflow-y']]
        ].flatMap(([element, properties]) =>
          (properties as string[]).map((property) => {
            const style = (element as HTMLElement).style;
            return `${property}: ${style.getPropertyValue(property)} ${style.getPropertyPriority(property)}`.trim();
          })
        )
      );
    const before = await declarations();
    expect(before).toEqual([
      'overflow-x:',
      'overflow-y: scroll important',
      'scrollbar-gutter: stable important',
      'overflow-x: auto important',
      'overflow-y: auto important'
    ]);

    const trigger = page.getByTestId('wrapped-trigger');
    await trigger.click();
    const closeButton = page.getByRole('button', { name: 'Close and return to the page' });
    await expect(closeButton).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).toBe('hidden');
    expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe('hidden');

    await closeButton.click();
    await expect(closeButton).toBeHidden();
    expect(await declarations()).toEqual(before);
  });

  test('hands back a host overflow shorthand written with var() as the host wrote it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    await page.evaluate(() => {
      document.body.setAttribute('style', '--page-overflow: auto; overflow: var(--page-overflow) !important');
    });
    // A var() shorthand reads back whole while its longhands read as empty.
    const declaration = () =>
      page.evaluate(() => {
        const style = document.body.style;
        return {
          overflow: `${style.getPropertyValue('overflow')} ${style.getPropertyPriority('overflow')}`.trim(),
          longhands: [style.getPropertyValue('overflow-x'), style.getPropertyValue('overflow-y')],
          computed: getComputedStyle(document.body).overflowY
        };
      });
    const before = await declaration();
    expect(before).toEqual({ overflow: 'var(--page-overflow) important', longhands: ['', ''], computed: 'auto' });

    const trigger = page.getByTestId('wrapped-trigger');
    await trigger.click();
    const closeButton = page.getByRole('button', { name: 'Close and return to the page' });
    await expect(closeButton).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe('hidden');

    await closeButton.click();
    await expect(closeButton).toBeHidden();
    expect(await declaration()).toEqual(before);
  });

  test('keeps the page scroll and hands the host its <html> and <body> styles back', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    await page.addStyleTag({ content: 'html { scroll-behavior: smooth !important; } body { padding-bottom: 200vh; }' });
    const trigger = page.getByTestId('wrapped-trigger');
    await trigger.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const before = await page.evaluate(() => Math.round(window.scrollY));
    expect(before).toBeGreaterThan(100);
    const styles = () =>
      page.evaluate(() => [document.documentElement.getAttribute('style'), document.body.getAttribute('style')]);
    const stylesBefore = await styles();

    await trigger.click();
    const closeButton = page.getByRole('button', { name: 'Close and return to the page' });
    await expect(closeButton).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(before);

    await page.getByTestId('wrapped-button').evaluate((element: HTMLElement & { close: () => void }) => element.close());
    await expect(closeButton).toBeHidden();
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(before);
    expect(await styles()).toEqual(stylesBefore);
  });

  test('three buttons on one page each open and close, and the page stays tappable after', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Phone journey');

    await page.evaluate(() => {
      for (const label of ['First', 'Second', 'Third']) {
        const element = document.createElement('reservine-button');
        element.setAttribute('partner', 'mytimegym');
        element.setAttribute('text', `${label} booking`);
        document.querySelector('main')?.prepend(element);
      }
    });
    const dialog = page.getByRole('dialog', { name: 'Booking' });

    for (const label of ['First', 'Second', 'Third']) {
      await page.getByRole('button', { name: `${label} booking` }).click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Close and return to the page' }).click();
      await expect(dialog).toBeHidden();
    }

    await expect(page.locator('[data-reservine-overlay]')).toHaveCount(0);
    // A host control under where the overlay was takes the tap.
    await page.getByTestId('open-controlled').click();
    await expect(page.getByTestId('open-state')).toHaveText('open');
  });

  test('reserves one typical card row while loading, so the plans replace it without a shift', async ({ page }) => {
    const typicalPlan: ReservineMembershipsData = {
      tenant: { slug: 'skeleton-check', name: 'Skeleton Check', locale: 'en', currency: 'CZK' },
      theme: null,
      branches: [],
      plans: [
        {
          id: 1,
          name: 'Pro',
          description: 'Unlimited classes',
          price: 1490,
          currency_code: 'CZK',
          duration_months: 12,
          duration_days: null,
          kind: 'subscription',
          uses_per_voucher: 0,
          usage_per: null,
          branch_id: null
        }
      ]
    };
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('https://api.reservine.me/api/widget/skeleton-check/memberships', async (route) => {
      await released;
      await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { data: typicalPlan } });
    });
    await page.evaluate(() => {
      const element = document.createElement('reservine-memberships');
      element.setAttribute('partner', 'skeleton-check');
      element.dataset.testid = 'skeleton-check';
      document.body.prepend(element);
    });
    const root = page.getByTestId('skeleton-check').locator('.rm-root');
    const heightInRem = () =>
      root.evaluate(
        (element) =>
          element.getBoundingClientRect().height / parseFloat(getComputedStyle(document.documentElement).fontSize)
      );

    await expect(root.locator('[aria-busy="true"]')).toBeVisible();
    const skeleton = await heightInRem();
    release();
    await expect(root.locator('[data-plan-id]')).toHaveCount(1);

    expect(await heightInRem()).toBeCloseTo(skeleton, 1);
    // The reservation the docs publish: reservine-memberships:not(:defined) { min-height: 16.3125rem }
    expect(skeleton).toBeCloseTo(16.3125, 2);
  });

  test('exposes the package version on the ReservineSDK browser global', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'A build constant needs one browser');

    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    await page.goto('about:blank');
    await page.addScriptTag({ path: 'dist/cdn/sdk.js' });

    const exposed = await page.evaluate(
      () => (window as Window & { ReservineSDK?: { version?: unknown } }).ReservineSDK?.version
    );
    expect(exposed).toBe(version);
  });
});
