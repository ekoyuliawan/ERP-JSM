import { expect } from 'vitest';

/**
 * Fails on an `output` a screen reader would speak on its own as it changes: its default role,
 * status, is a live region unless `aria-live` says otherwise.
 */
export function expectSilentOutputs(): void {
  const outputs = [...document.querySelectorAll('output')];
  expect(outputs.length).toBeGreaterThan(0);
  expect(
    outputs
      .filter((output) => output.getAttribute('aria-live') !== 'off')
      .map((output) => output.outerHTML),
  ).toEqual([]);
}
