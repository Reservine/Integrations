# @reservine/sdk

The official typed SDK for embedding Reservine booking and membership checkout: two Svelte custom elements, with React, Vue, Svelte, and Angular adapters.

The package is not published to npm yet, so the adapters cannot be installed from there; sites load `https://cdn.reservine.io/sdk/v1.js`.

## Public API

Every adapter exposes the same typed configuration. Use `partner` for the tenant slug, or `reservationUrl` for an absolute booking URL. `branch`, `service`, and `employee` preselect the booking target; `text`, `appearance`, `size`, `width`, `color`, and `borderRadius` control presentation; `showGallery` controls gallery visibility; and `open` controls the booking surface declaratively.

React exposes typed `open()` and `close()` methods through its ref. Vue, Svelte, and Angular expose the same methods on their component instance. All adapters report changes through their native `openChange` callback/event.

## React

```tsx
import { useRef } from 'react';
import { ReservineButton, type ReservineButtonHandle } from '@reservine/sdk/react';

const button = useRef<ReservineButtonHandle>(null);

<ReservineButton
  ref={button}
  partner="mytimegym"
  text="Book now"
  onOpenChange={(open) => console.log(open)}
/>;

button.current?.open();
```

## Vue

```vue
<script setup lang="ts">
import { ReservineButton } from '@reservine/sdk/vue';
</script>

<template>
  <ReservineButton :config="{ partner: 'mytimegym', text: 'Book now' }" />
</template>
```

## Svelte

```svelte
<script lang="ts">
  import ReservineButton from '@reservine/sdk/svelte';
</script>

<ReservineButton config={{ partner: 'mytimegym', text: 'Book now' }} />
```

## Angular

Import the standalone `ReservineButtonComponent`, then use:

```html
<reservine-booking-button
  [config]="{ partner: 'mytimegym', text: 'Book now' }"
  (openChange)="handleOpenChange($event)"
></reservine-booking-button>
```

## Plain HTML

The compatible `v1` channel automatically receives non-breaking releases. Exact release paths remain available for pinned deployments.

```html
<script defer src="https://cdn.reservine.io/sdk/v1.js"></script>
<reservine-button partner="mytimegym" text="Book now"></reservine-button>
```

`window.ReservineSDK.version` reports the release the page is running (for example `1.1.1`).

## The booking modal and overlay

On a desktop with a mouse (at least 1024px wide, no touch screen) the booking and the membership checkout open in the same centred modal as before 1.6.0, unchanged.

Since SDK 1.6.0 every touch device (phones, tablets, touch laptops) and every narrower window gets a full-screen overlay instead of the drawer: the whole screen at any width, safe-area aware. Since SDK 1.7.0 that window has one bar, the booking's own, with the close control in it: the SDK opens the app with `reservine-bar=app`, shows a slim header (a close control and the title, the venue for memberships) in that bar's place while the app loads, and fades it out once the app says it has drawn its bar. On a page that draws none, such as a bank's, the header comes back and keeps its own room above it, so there is always a way out. The overlay slides up and fades in, and plays a quicker exit before it unmounts; under `prefers-reduced-motion` it only fades. The form is chosen when the booking opens.

Both close on their close control, Escape and the embedded app's own Close. The modal also closes on a click on the dimmed page; the full-screen overlay covers the whole page and has no backdrop. Neither adds an entry to the page's history, as in 1.5: the browser's or the OS's back (Android back, iOS swipe-back) leaves the page with the booking open, it does not close it. Escape is heard while focus is on the window's own controls: once focus is inside the booking frame its keys stay there, and the close control still closes it (the modal's dimmed page too). Every open starts the booking fresh at the element's current plan, service and font size; where the visitor was inside the booking is never kept. Only the element's own iframe is heard, and only while the window is open: another Reservine frame on the page cannot close it or report a purchase to it. A page has one booking open at a time: opening another element closes the one that is open. In the overlay, focus moves in, stays there, and returns to the control that opened it. The page scroll is locked with `overflow: hidden !important`, on `<body>` for the modal as before and on `<html>` and `<body>` for the overlay. It is one lock shared by every modal and overlay on the page: the first to open saves the host's own inline styles and the last to close hands them back, including when an element is removed while open.

## Memberships widget

`<reservine-memberships>` renders the tenant's membership plans as cards inside your own page and opens the Reservine checkout (login, billing, Apple/Google Pay, saved cards, 3DS) when a visitor clicks Buy.

**Prerequisite:** register your website's domain in Reservine › Settings › Public profile › Domains. The widget API only answers registered origins (unregistered ones get a `domain_not_registered` hint instead of cards), and the same registration enables Apple Pay on your domain.

Configuration, shared by every adapter:

| Prop | Meaning |
| --- | --- |
| `partner` | Tenant slug (required). |
| `plan` | Render only this plan's card (a single-plan call to action). |
| `branch` | Scope plans to a branch; omitted = default branch + tenant-wide plans. |
| `locale` | `cs`, `en` or `sk`; defaults to the page language, then the tenant locale. |
| `theme` | `light`, `dark`, or `auto` (follows `prefers-color-scheme`). Cards inherit the tenant's Reservine palette by default. |
| `primary`, `radius`, `font` | Host overrides: brand hex, corner radius, font family (`inherit` adopts the page font). Forwarded into the checkout. |
| `successUrl` | After a successful purchase, close the checkout and navigate the top window here. Without it the success view stays open. |
| `buyText` | Buy button label override. |
| `apiUrl` | API origin override (defaults to the production API). |

Every adapter emits `openChange` (checkout opened/closed) and `purchased` with `{ orderId, planId }`; the plain element dispatches the same as the DOM events `reservine-open-change` and `reservine-membership-purchased`. For fine-grained styling set `--reservine-*` custom properties on the element; they win over both the tenant palette and the props.

Since SDK 1.5.0 the checkout can close itself: after a purchase its own Close button asks the host and the modal or overlay closes, firing the same open-change event. Nothing to configure.

Day-based plans (a 14-day pass) show their period in days since SDK 1.2.0: "Valid for 14 days", and a day subscription prices and counts uses per period ("/ 14 days", "8 uses every 14 days"). Earlier SDKs omit the validity row for day plans and still price a day subscription per month.

Slovak card copy (`locale="sk"`, or a page with `lang="sk-SK"`) ships since SDK 1.3.0: "Platí 14 dní", "8 použití každých 14 dní", "Kúpiť". Earlier SDKs render a Slovak page in the tenant language, or English.

Since SDK 1.4.0 each plan is a wallet-pass card in the material the tenant picked for it (classic plastic in the brand or an accent colour, brushed silver, black metal or gold; gold loops a slow glare, static under `prefers-reduced-motion`), with the tenant's short eyebrow line and the full description. A plan sold both as a subscription and as a one-time purchase is one card with a Subscription · One-time switch, and Buy opens the checkout on the picked billing. When the tenant sorts plans into groups, filter chips and headed shelves list them in the tenant's order, ungrouped plans last. Older API servers that do not send these fields get classic, ungrouped cards.

While plans load, the element shows one row of card-sized placeholders, `16.3125rem` tall. Reserve that height before the SDK script runs so the page never shifts:

```css
reservine-memberships:not(:defined) { display: block; min-height: 16.3125rem; }
```

### React

```tsx
import { useRef } from 'react';
import { ReservineMemberships, type ReservineMembershipsHandle } from '@reservine/sdk/react';

const memberships = useRef<ReservineMembershipsHandle>(null);

<ReservineMemberships
  ref={memberships}
  partner="mytimegym"
  plan={12}
  theme="dark"
  primary="#e11d48"
  radius="16px"
  font="inherit"
  successUrl="https://example.com/thanks"
  onPurchased={({ orderId, planId }) => console.log(orderId, planId)}
/>;

memberships.current?.open(12);
```

### Vue

```vue
<script setup lang="ts">
import { ReservineMemberships } from '@reservine/sdk/vue';
</script>

<template>
  <ReservineMemberships
    :config="{ partner: 'mytimegym', branch: 3, theme: 'auto', successUrl: '/thanks' }"
    @purchased="({ orderId, planId }) => track(orderId, planId)"
  />
</template>
```

### Svelte

```svelte
<script lang="ts">
  import { ReservineMemberships } from '@reservine/sdk/svelte';
</script>

<ReservineMemberships
  config={{ partner: 'mytimegym', plan: 12, primary: '#e11d48' }}
  onPurchased={(detail) => console.log(detail)}
/>
```

### Angular

Import the standalone `ReservineMembershipsComponent`, then use:

```html
<reservine-membership-plans
  [config]="{ partner: 'mytimegym', plan: 12, radius: '16px', successUrl: '/thanks' }"
  (purchased)="handlePurchased($event)"
></reservine-membership-plans>
```

### Plain HTML

```html
<script defer src="https://cdn.reservine.io/sdk/v1.js"></script>
<reservine-memberships partner="mytimegym"></reservine-memberships>

<reservine-memberships
  partner="mytimegym"
  plan="12"
  theme="dark"
  primary="#e11d48"
  radius="16px"
  font="inherit"
  success-url="https://example.com/thanks"
></reservine-memberships>

<script>
  document.querySelector('reservine-memberships')
    .addEventListener('reservine-membership-purchased', (event) => {
      console.log(event.detail.orderId, event.detail.planId);
    });
</script>
```
