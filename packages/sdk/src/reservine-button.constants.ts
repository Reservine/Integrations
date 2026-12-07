/**
 * The booking overlay's document-level styles (it is portaled to `<body>`, outside every
 * shadow root). Host stylesheets style bare `button`, `div` and `iframe` freely, so every
 * property the layout depends on is `!important`.
 *
 * Phones: the whole screen, a slim header (close + title) over the iframe; slides up and
 * fades in, drops and fades out quicker. From 768px: a centred panel over a dimmed
 * backdrop; scales and fades. `prefers-reduced-motion`: a fade only.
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

  .r-ov-backdrop {
    display: none !important;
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
    padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px) !important;
    background: #121417 !important;
    overflow: hidden !important;
    overscroll-behavior: contain !important;
    outline: none !important;
  }

  .r-ov-header {
    flex: none !important;
    display: grid !important;
    grid-template-columns: 1fr minmax(0, max-content) 1fr !important;
    align-items: center !important;
    gap: 0.5em !important;
    box-sizing: border-box !important;
    min-height: 3.25em !important;
    margin: 0 !important;
    padding: env(safe-area-inset-top, 0px) 0.5em 0 !important;
    background: #121417 !important;
    border-bottom: 1px solid #1e293b !important;
  }

  .r-ov-close {
    all: unset;
    justify-self: start !important;
    display: inline-flex !important;
    align-items: center !important;
    gap: 0.375em !important;
    box-sizing: border-box !important;
    min-height: 2.75em !important;
    min-width: 2.75em !important;
    margin: 0.25em 0 !important;
    padding: 0 0.875em 0 0.625em !important;
    border-radius: 999px !important;
    background: rgba(255, 255, 255, 0.08) !important;
    color: #f8fafc !important;
    font: 500 0.9375em/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif !important;
    cursor: pointer !important;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 150ms ease-out !important;
  }

  .r-ov-close:hover {
    background: rgba(255, 255, 255, 0.14) !important;
  }

  .r-ov-close:active {
    background: rgba(255, 255, 255, 0.2) !important;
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

  @media (min-width: 768px) {
    .r-ov-backdrop {
      display: block !important;
      position: fixed !important;
      inset: 0 !important;
      background: rgba(0, 0, 0, 0.55) !important;
    }

    .r-ov-panel {
      inset: 0 !important;
      width: min(75em, calc(100vw - 4em)) !important;
      height: min(56.25em, calc(100vh - 4em)) !important;
      height: min(56.25em, calc(100dvh - 4em)) !important;
      margin: auto !important;
      padding: 0 !important;
      border: 1px solid #1e293b !important;
      border-radius: 0.75em !important;
      box-shadow: 0 24px 64px -16px rgba(0, 0, 0, 0.6) !important;
    }

    .r-ov-header {
      padding: 0 0.5em !important;
    }

    .r-ov[data-state="open"] .r-ov-backdrop {
      animation: r-ov-fade-in 240ms ease-out both;
    }

    .r-ov[data-state="closing"] .r-ov-backdrop {
      animation: r-ov-fade-out 180ms ease-in both;
    }

    .r-ov[data-state="open"] .r-ov-panel {
      animation: r-ov-panel-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    .r-ov[data-state="closing"] .r-ov-panel {
      animation: r-ov-panel-out 180ms cubic-bezier(0.4, 0, 1, 1) both;
    }
  }

  @keyframes r-ov-panel-in {
    from { opacity: 0; transform: scale(0.96); }
    to { opacity: 1; transform: none; }
  }

  @keyframes r-ov-panel-out {
    from { opacity: 1; transform: none; }
    to { opacity: 0; transform: scale(0.98); }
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
    .r-ov[data-state="open"] .r-ov-panel,
    .r-ov[data-state="open"] .r-ov-backdrop {
      animation: r-ov-fade-in 160ms ease-out both !important;
    }

    .r-ov[data-state="closing"] .r-ov-panel,
    .r-ov[data-state="closing"] .r-ov-backdrop {
      animation: r-ov-fade-out 120ms ease-in both !important;
    }
  }
`;
