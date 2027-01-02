# Reservine SDK journeys · /e2e · base main..feat/reservine-sdk

The playground embeds real cross-origin Reservine tenant pages. Host-side tests verify element registration, user-visible modal/overlay state, event state, and iframe URLs. Booking application internals remain the responsibility of the Reservine application suite, so these journeys are client-only rather than backend-verified.

## Plain HTML custom element · stack: web · roles: [visitor]

entry: `/`

1. load both the Vite SDK playground and built `dist/cdn/sdk.js` artifact → `reservine-button` is registered
2. find the generated trigger → label is visible and actionable
3. activate it → one booking surface and one iframe appear
4. inspect iframe URL → tenant is `mytimegym.reservine.me`

testid-gaps: none
verification: controlled desktop iframe regression passed 5/5 repetitions against built `dist/cdn/sdk.js`
backend-silent: cross-origin booking application has no host-side verification hook
verified: client-only · spec: `e2e/reservine-sdk.spec.ts`

## Desktop modal and controlled API · stack: web · roles: [visitor]

entry: `/` at desktop viewport with a mouse (fine pointer)

1. activate “Open programmatically” → the classic modal (unchanged since 1.5) becomes visible and output reads `open`
2. inspect it → dialog semantics, a focused close control, and the booking iframe are present; no full-screen overlay
3. close programmatically → the modal disappears and output reads `closed`
4. reopen and press Escape → it closes and focus returns to the initiating control
5. reopen and click the dimmed page → it closes
6. after every close → the URL, the history index and the history length are as before: the modal adds no entry
7. three buttons on the page → each opens and closes the modal in turn, and the page scroll is handed back

testid-gaps: none
backend-silent: cross-origin booking application has no host-side verification hook
verified: client-only · spec: `e2e/reservine-sdk.spec.ts`

## Touch tablet overlay · stack: web · roles: [visitor]

entry: `/` at 1180×820 with touch (coarse pointer)

1. tap the wrapped custom trigger → the full-screen overlay fills the viewport, not the modal
2. tap close → it disappears and output reads `closed`

testid-gaps: none
backend-silent: cross-origin booking application has no host-side verification hook
verified: client-only · spec: `e2e/reservine-sdk.spec.ts`

## Phone overlay · stack: web · roles: [visitor]

entry: `/` with mobile viewport and coarse pointer

1. activate the wrapped custom trigger → the overlay fills the viewport and output reads `open`
2. inspect it → close control and expected booking iframe are present
3. activate close → it disappears and output reads `closed`
3a. the app posts `{ type: 'reservine-bar', drawn: true }` → the header fades out and the frame keeps the whole window; `drawn: false` → the header is back with its own room
4. open, close with the control, then with Escape → the URL, the history index, length and the host's state are as before: the overlay adds no entry
5. open, then the browser's own Back → the browser leaves the page, as with the 1.5 drawer (back is not a close route)
6. the host's inline `overflow-y: scroll !important` and gutter → handed back with their priority after the close
7. the host's inline `overflow: var(--page-overflow) !important` on `<body>` → handed back whole after the close
8. scroll the page, open, close → the scroll position and the host's `<html>`/`<body>` styles are as before
9. three buttons on the page → each opens and closes in turn, and a host control is tappable after

unit-tested only (jsdom): a reopen during the exit loads the newly asked-for booking; every reopen starts the booking fresh; a modal and an overlay open together share one scroll lock and hand the host body back once

not automated: Android's hardware back and iOS Safari's edge-swipe (both leave the page, as any back does with no booking entry)

testid-gaps: none
backend-silent: cross-origin booking application has no host-side verification hook
verified: client-only · spec: `e2e/reservine-sdk.spec.ts`
