import { screen } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { expect } from 'vitest';

import { messages } from '../lib/messages';

/**
 * A text cell of a line grid wraps what it holds and is still one isian: no new line gets into it,
 * Enter leaves it for the next one, and the grid's keys work from it. Starts on a form with one
 * line, and leaves it with two.
 */
export async function expectOneLineCell(
  user: ReturnType<typeof userEvent.setup>,
  cell: (line: number) => HTMLElement,
  next: () => HTMLElement,
): Promise<void> {
  await user.click(screen.getByRole('button', { name: messages.documentForm.addLine }));
  // A text area is what turns to a second line.
  expect(cell(1)).toBeInstanceOf(HTMLTextAreaElement);

  await user.click(cell(1));
  await user.paste('Jasa\r\nkebersihan\ngudang');
  await user.keyboard('{Shift>}{Enter}{/Shift}');
  expect(cell(1)).toHaveValue('Jasa kebersihan gudang');

  await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
  expect(cell(2)).toHaveFocus();
  await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
  expect(cell(1)).toHaveFocus();
  await user.keyboard('{Alt>}{Delete}{/Alt}');
  expect(cell(1)).toHaveValue('');
  await user.keyboard('{Control>}z{/Control}');
  expect(cell(1)).toHaveValue('Jasa kebersihan gudang');

  await user.click(cell(1));
  await user.keyboard('{Enter}');
  expect(next()).toHaveFocus();
  expect(cell(1)).toHaveValue('Jasa kebersihan gudang');
}
