import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/** Opens the select named `label` inside `scope` and clicks the option titled `option`. */
export async function chooseOption(
  user: ReturnType<typeof userEvent.setup>,
  scope: HTMLElement,
  label: string,
  option: string,
) {
  await user.click(within(scope).getByRole('combobox', { name: label }));
  // AntD keeps every open dropdown in the DOM, so the option wanted is the last one titled so.
  const options = (await screen.findAllByTitle(option)).filter((element) =>
    element.classList.contains('ant-select-item-option'),
  );
  const target = options.at(-1);
  if (target === undefined) {
    throw new Error(`no option ${option}`);
  }
  await user.click(target);
}

/** What the select named `label` shows as chosen. */
export function chosenIn(label: string): HTMLElement {
  const select = screen.getByRole('combobox', { name: label }).closest<HTMLElement>('.ant-select');
  if (select === null) {
    throw new Error(`no select ${label}`);
  }
  return select;
}
