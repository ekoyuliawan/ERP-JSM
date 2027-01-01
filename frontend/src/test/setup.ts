/// <reference types="node" />
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { createRequire } from 'node:module';
import { createElement, type FunctionComponent, useId } from 'react';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { server } from './server';

// The first render in each file evaluates AntD and every page while the other files run in
// parallel, which can pass the 1s default under load; a real failure still fails, only later.
configure({
  asyncUtilTimeout: 5000,
  // A query by text asks for what is seen. A list says its number of results a second time, to
  // screen readers only (src/test/resultCount.ts reads that).
  defaultIgnore: 'script, style, [data-result-count]',
});

// In tests, AntD gives every dialog title, tooltip and popover the one id "test-id". A dialog is
// named by the first element with the id of its title, so a tooltip left in the page (jsdom never
// ends its leaving motion) renamed the dialog opened after it, but only in a run slow enough for
// the tooltip to show (#785). Tooltips and popovers therefore get React's own ids. Nothing else
// does: AntD's stack of what Escape closes is keyed by this id too, and a closed dialog that never
// finishes leaving would then keep the Escape for itself.
const require = createRequire(import.meta.url);
const tooltip = require('@rc-component/tooltip') as {
  default: FunctionComponent<{ id?: string }>;
};
const RcTooltip = tooltip.default;
tooltip.default = function IdentifiedTooltip(props) {
  const id = useId();
  return createElement(RcTooltip, { ...props, id: props.id ?? id });
};

// jsdom lacks these browser APIs; AntD's responsive components and the router call them.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }),
});
window.scrollTo = () => undefined;
Element.prototype.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;
class NoopResizeObserver {
  observe() {
    return undefined;
  }
  unobserve() {
    return undefined;
  }
  disconnect() {
    return undefined;
  }
}
Object.defineProperty(window, 'ResizeObserver', { writable: true, value: NoopResizeObserver });

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});
