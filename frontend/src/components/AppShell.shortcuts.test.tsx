import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import idID from 'antd/locale/id_ID';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import { admin } from '../test/auth';
import { asMac, openShell } from '../test/shell';

const text = messages.shortcuts;
const journal = messages.manualJournals;

function shortcutList() {
  return screen.queryByRole('region', { name: text.anywhere });
}

/** The keys listed for what a shortcut does. */
function keysFor(does: string) {
  const list = screen.getByRole('region', { name: text.anywhere });
  return within(list).getByText(does).previousElementSibling?.textContent;
}

async function pressQuestion(user: UserEvent) {
  await user.keyboard('?');
}

describe('daftar pintasan', () => {
  it('dibuka dengan ? dan memuat pintasan yang berfungsi', async () => {
    const { user } = await openShell('/settings/company');

    await pressQuestion(user);

    expect(shortcutList()).toBeInTheDocument();
    expect(keysFor(text.search)).toBe('Ctrl K');
    expect(keysFor(text.list)).toBe('?');
    expect(keysFor(text.close)).toBe('Esc');
  });

  it('tidak dibuka selagi mengetik di isian, lalu Escape mengembalikan fokus', async () => {
    const { user } = await openShell('/finance/manual-journals/new');
    const description = await screen.findByLabelText(journal.descriptionLabel);

    await user.type(description, 'Kenapa?');
    expect(description).toHaveValue('Kenapa?');
    expect(shortcutList()).not.toBeInTheDocument();

    const save = screen.getByRole('button', { name: messages.documentForm.save });
    save.focus();
    await pressQuestion(user);
    expect(shortcutList()).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(save).toHaveFocus();
    });
  });

  it('juga dibuka dari tombol bantuan di bilah atas', async () => {
    const { user } = await openShell('/settings/company');

    await user.click(screen.getByRole('button', { name: text.title }));

    expect(shortcutList()).toBeInTheDocument();
  });

  it('juga dibuka dari menu User, lalu fokus kembali ke tombol User', async () => {
    const { user } = await openShell('/settings/company');
    const account = screen.getByRole('button', { name: new RegExp(admin.email) });

    await user.click(account);
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(text.title) }));

    expect(shortcutList()).toBeInTheDocument();
    // Escape stays with the menu, whose closing never ends in jsdom; the browser check presses it.
    await user.click(screen.getByRole('button', { name: idID.global?.close ?? '' }));
    await waitFor(() => {
      expect(account).toHaveFocus();
    });
  });
});

describe('tombol Cari di bilah atas', () => {
  it('membuka pencarian, lalu Escape mengembalikan fokus ke tombolnya', async () => {
    const { user } = await openShell('/settings/company');
    const button = screen.getByRole('button', {
      name: `${messages.search.button} ${messages.search.buttonRest} Ctrl K`,
    });

    await user.click(button);
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: messages.search.title })).toHaveFocus();
    });
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(button).toHaveFocus();
    });
  });
});

describe('daftar pintasan di Mac', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('menulis Cmd K', async () => {
    asMac();
    const { user } = await openShell('/settings/company');

    await pressQuestion(user);

    expect(keysFor(text.search)).toBe('Cmd K');
  });
});
