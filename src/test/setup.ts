import "@testing-library/jest-dom";

// jsdom does not implement scrollIntoView; Radix UI's Select calls it when
// positioning the open listbox, which otherwise throws inside a passive
// effect and surfaces as an unhandled rejection in every test that opens one.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

// jsdom does not implement ResizeObserver; cmdk's Command primitive (used by
// the command palette and any other cmdk-based UI) constructs one in a
// passive effect on mount, which otherwise throws and aborts the render in
// every test that opens one.
if (typeof window.ResizeObserver === "undefined") {
  class ResizeObserverPolyfill {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.ResizeObserver = ResizeObserverPolyfill as unknown as typeof ResizeObserver;
}

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
