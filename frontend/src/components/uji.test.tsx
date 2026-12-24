import { screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { messages } from '../lib/messages';
import { openShell } from '../test/shell';

const text = messages.search;
const field = () => screen.getByRole('combobox', { name: text.title });
const who = () => {
  const a = document.activeElement;
  return `${a?.tagName ?? ''} role=${a?.getAttribute('role') ?? ''} cls=${a?.className ?? ''} label=${a?.getAttribute('aria-label') ?? ''}`;
};
const runs = Array.from({ length: 150 }, (_, i) => i);

async function rest(user: Awaited<ReturnType<typeof openShell>>['user']) {
  const seen: string[] = [];
  const on = () => seen.push(who());
  document.addEventListener('focusin', on);
  await user.type(field(), 'pelanggan{Enter}');
  try {
    await waitFor(
      () => {
        expect(screen.queryByRole('region', { name: messages.shortcuts.anywhere })).toBeNull();
      },
      { timeout: 1500 },
    );
  } catch {
    const f = screen.queryByRole('combobox', { name: text.title });
    throw new Error(`UJI isian=${f instanceof HTMLInputElement ? f.value : 'tertutup'} fokus=${who()} urutan=${seen.join(' > ')}`);
  } finally {
    document.removeEventListener('focusin', on);
  }
}

it.each(runs)('asli %i', async () => {
  const { user } = await openShell('/settings/company');
  await user.keyboard('?');
  await user.keyboard('{Control>}k{/Control}');
  await rest(user);
});

it.each(runs)('menunggu %i', async () => {
  const { user } = await openShell('/settings/company');
  await user.keyboard('?');
  const list = await screen.findByRole('dialog', { name: messages.shortcuts.title });
  await waitFor(() => {
    expect(list.contains(document.activeElement)).toBe(true);
  });
  await user.keyboard('{Control>}k{/Control}');
  await waitFor(() => {
    expect(field()).toHaveFocus();
  });
  expect(within(screen.getByRole('listbox')).queryAllByRole('option').length).toBeGreaterThan(0);
  await rest(user);
});
