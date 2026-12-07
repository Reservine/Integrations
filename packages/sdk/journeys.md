# Reservine SDK journeys · /e2e · base main..feat/reservine-sdk

The playground embeds real cross-origin Reservine tenant pages. Host-side tests verify element registration, user-visible overlay state, event state, and iframe URLs. Booking application internals remain the responsibility of the Reservine application suite, so these journeys are client-only rather than backend-verified.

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

## Desktop panel and controlled API · stack: web · roles: [visitor]

entry: `/` at desktop viewport

1. activate “Open programmatically” → the centred panel becomes visible and output reads `open`
2. inspect it → dialog semantics, a focused close control, and the booking iframe are present
3. close programmatically → the panel disappears and output reads `closed`
4. reopen and press Escape → it closes and focus returns to the initiating control
5. reopen and click the backdrop → it closes

testid-gaps: none
backend-silent: cross-origin booking application has no host-side verification hook
verified: client-only · spec: `e2e/reservine-sdk.spec.ts`

## Phone overlay · stack: web · roles: [visitor]

entry: `/` with mobile viewport and coarse pointer

1. activate the wrapped custom trigger → the overlay fills the viewport and output reads `open`
2. inspect it → close control and expected booking iframe are present
3. activate close → it disappears and output reads `closed`
4. reopen and go back → it closes and the URL is unchanged; after the close control the overlay's history entry is gone
5. scroll the page, open, close → the scroll position and the host's `<html>`/`<body>` styles are as before
6. three buttons on the page → each opens and closes in turn, and a host control is tappable after

testid-gaps: none
backend-silent: cross-origin booking application has no host-side verification hook
verified: client-only · spec: `e2e/reservine-sdk.spec.ts`
