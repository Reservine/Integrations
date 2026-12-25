# Reservine Integrations

## Commands

Use Bun. `devbox run test` is the whole verification: `bun run release:verify`, then the `infra` check, test and `cdk synth`; `devbox.yaml` is the canonical topology. The dev server runs through Devbox too.

## Shared SDK architecture

`packages/sdk/src/contract.ts` is the source of truth for public widget props, events, element methods, defaults, and adapter property names. Change the contract first, then update every adapter and its parity tests in the same change.

`packages/sdk/src/purchase-shell.svelte` is the only booking surface: modal, full-screen overlay, the portaled `allow="payment"` iframe, the typed message gate, focus and the document-level styles. Both custom elements use it (`reservine-button.component.svelte`, `reservine-memberships.component.svelte`); never re-implement modal, overlay or iframe behaviour in an element. It never touches the host page's history, and it hears messages only from its own frame. React, Vue, Svelte and Angular code under `packages/sdk/src/adapters` stays a thin lifecycle, property and event bridge; never reproduce booking or purchase behaviour inside an adapter.

`packages/sdk/src/overlay/scroll-lock.ts` is the page's ONE counted scroll lock: the modal takes its body-only share (`lockPageScroll({ root: false })`), the overlay `<html>` and `<body>`; the first holder of an element saves the host's inline declarations and the last hands them back. Never write `overflow` on the host page anywhere else.

`defineReservineElements()` is SSR-safe and idempotent. Adapters render the element immediately and register it only in the browser. Frameworks expose an `open` configuration prop and `open()` / `close()` handles; the underlying custom element uses `opened` internally so its imperative `open()` method remains possible.

CDN release objects are immutable. Only `sdk/vX.js` and `sdk/canary.js` may be overwritten and invalidated. AWS infrastructure lives in `infra`; release and rollback logic lives in `.github/workflows`.
