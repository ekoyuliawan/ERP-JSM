import { within } from '@testing-library/react';
import { expect } from 'vitest';

/** Every isian named is told to be filled in and marked so; the optional ones are neither. */
export function expectRequired(
  dialog: HTMLElement,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  const marked = (label: string) =>
    within(dialog).getByText(label, { selector: 'label' }).querySelector('[data-required-mark]');
  for (const label of required) {
    expect(within(dialog).getByLabelText(label)).toBeRequired();
    expect(marked(label)).not.toBeNull();
  }
  for (const label of optional) {
    expect(within(dialog).getByLabelText(label)).not.toBeRequired();
    expect(marked(label)).toBeNull();
  }
}
