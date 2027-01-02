/**
 * The booking surfaces' document-level styles (both are portaled to `<body>`, outside every
 * shadow root).
 *
 * The full-screen overlay (touch devices and narrow windows): the whole screen at every
 * width, for the embedded app, which draws the window's one bar. A slim header (title + close)
 * stands over that bar's place until the app has drawn it (`data-bar`), then fades out; on a page
 * that draws none it keeps its own room. The overlay slides up and fades in, drops and fades out
 * quicker; `prefers-reduced-motion`: a fade only. Host stylesheets style bare
 * `button`, `div` and `iframe` freely, so every property its layout depends on is `!important`.
 *
 * The classic modal (a desktop with a mouse): the `r-modal-*` rules, unchanged since SDK 1.5.
 */
export const reservineButtonStyles = `
  .r-ov {
    position: fixed !important;
    inset: 0 !important;
    z-index: 999999999 !important;
    font-size: var(--reservine-font-size, 16px) !important;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif !important;
    line-height: 1.25 !important;
    color: #f8fafc !important;
    -webkit-font-smoothing: antialiased;
  }

  .r-ov[data-state="closing"] {
    pointer-events: none !important;
  }

  .r-ov-panel {
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    right: 0 !important;
    height: 100% !important;
    height: 100dvh !important;
    display: flex !important;
    flex-direction: column !important;
    box-sizing: border-box !important;
    margin: 0 !important;
    padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px) !important;
    background: #121417 !important;
    overflow: hidden !important;
    overscroll-behavior: contain !important;
    outline: none !important;
  }

  .r-ov-header {
    position: absolute !important;
    z-index: 1 !important;
    top: env(safe-area-inset-top, 0px) !important;
    left: env(safe-area-inset-left, 0px) !important;
    right: env(safe-area-inset-right, 0px) !important;
    display: grid !important;
    grid-template-columns: 1fr minmax(0, max-content) 1fr !important;
    align-items: center !important;
    gap: 0.5em !important;
    box-sizing: border-box !important;
    height: 3.25em !important;
    margin: 0 !important;
    padding: 0 0.375em 0 1em !important;
    background: #121417 !important;
    opacity: 1;
    transition: opacity 250ms cubic-bezier(0.22, 1, 0.36, 1), visibility 0s !important;
  }

  .r-ov[data-bar="app"] .r-ov-header {
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
    transition: opacity 250ms cubic-bezier(0.22, 1, 0.36, 1), visibility 0s linear 250ms !important;
  }

  .r-ov-close {
    all: unset;
    grid-area: 1 / 3 !important;
    justify-self: end !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    box-sizing: border-box !important;
    height: 2.75em !important;
    width: 2.75em !important;
    margin: 0 !important;
    padding: 0 !important;
    border-radius: 999px !important;
    background: transparent !important;
    color: #f8fafc !important;
    cursor: pointer !important;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 150ms ease-out !important;
  }

  .r-ov-close:hover {
    background: rgba(255, 255, 255, 0.08) !important;
  }

  .r-ov-close:active {
    background: rgba(255, 255, 255, 0.14) !important;
  }

  .r-ov-close:focus-visible {
    outline: 2px solid #93c5fd !important;
    outline-offset: 2px !important;
  }

  .r-ov-close svg {
    display: block !important;
    width: 1.25em !important;
    height: 1.25em !important;
    flex: none !important;
  }

  .r-ov-title {
    grid-area: 1 / 2 !important;
    min-width: 0 !important;
    margin: 0 !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
    white-space: nowrap !important;
    text-align: center !important;
    font-size: 1em !important;
    font-weight: 600 !important;
    color: #f8fafc !important;
  }

  .r-ov-body {
    flex: 1 1 auto !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
  }

  .r-ov[data-bar="header"] .r-ov-body {
    margin-top: 3.25em !important;
  }

  .r-ov-body iframe {
    display: block !important;
    width: 100% !important;
    max-width: none !important;
    height: 100% !important;
    margin: 0 !important;
    border: none !important;
    background: #121417 !important;
  }

  .r-ov[data-state="open"] .r-ov-panel {
    animation: r-ov-sheet-in 280ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .r-ov[data-state="closing"] .r-ov-panel {
    animation: r-ov-sheet-out 200ms cubic-bezier(0.4, 0, 1, 1) both;
  }

  @keyframes r-ov-sheet-in {
    from { opacity: 0; transform: translate3d(0, 8%, 0); }
    to { opacity: 1; transform: none; }
  }

  @keyframes r-ov-sheet-out {
    from { opacity: 1; transform: none; }
    to { opacity: 0; transform: translate3d(0, 6%, 0); }
  }

  @keyframes r-ov-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes r-ov-fade-out {
    from { opacity: 1; }
    to { opacity: 0; }
  }

  @media (prefers-reduced-motion: reduce) {
    .r-ov[data-state="open"] .r-ov-panel {
      animation: r-ov-fade-in 160ms ease-out both !important;
    }

    .r-ov[data-state="closing"] .r-ov-panel {
      animation: r-ov-fade-out 120ms ease-in both !important;
    }
  }

  .r-modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 999999998;
    background-color: rgba(0, 0, 0, 0.5);
    animation: r-modal-fade-in 0.2s ease-out;
  }

  .r-modal-content {
    font-size: var(--reservine-font-size);
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 999999999;
    max-width: 75em;
    width: calc(100vw - 2em);
    height: calc(100vh - 4em);
    max-height: 56.25em;
    animation: r-modal-slide-in 0.3s ease-out;
  }

  @media (min-width: 1024px) {
    .r-modal-content {
      width: 90vw;
      height: 90vh;
    }
  }

  .r-modal-close {
    position: absolute !important;
    top: -3em !important;
    left: 0 !important;
    cursor: pointer !important;
    width: 2em !important;
    height: 2em !important;
    background-color: rgba(0, 0, 0, 0.5) !important;
    border-radius: 50% !important;
    border: none !important;
    padding: 0 !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    color: #fff !important;
    outline: none !important;
    z-index: 10 !important;
    transition: background-color 0.2s ease-in-out !important;
  }

  .r-modal-close:hover {
    background-color: rgba(0, 0, 0, 0.7) !important;
  }

  .r-modal-slot-content {
    width: 100% !important;
    height: 100% !important;
    display: flex !important;
    flex-direction: column !important;
    border-radius: 0.625em !important;
    border: 0.0625em solid #1e293b !important;
    background-color: #121417 !important;
    overflow: hidden !important;
    overscroll-behavior: contain !important;
    outline: none !important;
  }

  @keyframes r-modal-fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes r-modal-slide-in {
    from {
      opacity: 0;
      transform: translate(-50%, -48%);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%);
    }
  }
`;
