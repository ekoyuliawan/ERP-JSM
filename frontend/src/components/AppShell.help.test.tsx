import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import { openShell } from '../test/shell';

const text = messages.help;
const journal = messages.manualJournals;

const panel = () => screen.queryByRole('complementary', { name: text.title });
const button = () => screen.getByRole('button', { name: text.title });

/** The questions Bantuan answers for the page open now. */
function questions() {
  const here = within(screen.getByRole('complementary', { name: text.title })).queryByRole(
    'region',
    { name: text.here },
  );
  return here === null
    ? []
    : within(here)
        .getAllByRole('term')
        .map((term) => term.textContent);
}

const asked = (entries: readonly { question: string }[]) => entries.map((entry) => entry.question);

describe('panel Bantuan di samping halaman', () => {
  it('membiarkan form tetap diisi dan disimpan selagi terbuka', async () => {
    const { user } = await openShell('/finance/manual-journals/new');
    const description = await screen.findByLabelText(journal.descriptionLabel);

    await user.click(button());

    expect(panel()).toHaveFocus();
    expect(button()).toHaveAttribute('aria-expanded', 'true');
    expect(questions()).toEqual(asked(text.form));
    await user.type(description, 'Penyusutan');
    expect(description).toHaveValue('Penyusutan');
    expect(panel()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.documentForm.save })).toBeInTheDocument();
  });

  it('dibuka juga dari baris di bawah baris-baris form, tempat tombolnya disebut', async () => {
    const { user } = await openShell('/finance/manual-journals/new');

    await user.click(
      await screen.findByRole('button', { name: messages.documentForm.shortcutsLink }),
    );

    expect(panel()).toHaveFocus();
    expect(
      within(screen.getByRole('complementary', { name: text.title })).getByRole('region', {
        name: messages.shortcuts.form.title,
      }),
    ).toBeInTheDocument();
  });

  it('ditutup dengan ? dan fokus kembali ke asalnya', async () => {
    const { user } = await openShell('/finance/manual-journals/new');
    const save = await screen.findByRole('button', { name: messages.documentForm.save });
    save.focus();

    await user.keyboard('?');
    expect(panel()).toHaveFocus();
    await user.keyboard('?');

    expect(panel()).not.toBeInTheDocument();
    expect(save).toHaveFocus();
  });

  it('tidak menarik fokus dari halaman yang sudah dipindahi', async () => {
    const { user } = await openShell('/finance/manual-journals/new');
    const description = await screen.findByLabelText(journal.descriptionLabel);
    screen.getByRole('button', { name: messages.documentForm.save }).focus();
    await user.keyboard('?');
    await user.click(description);

    await user.click(button());

    expect(panel()).not.toBeInTheDocument();
    expect(button()).toHaveFocus();
  });

  it('menjawab untuk halaman yang sedang dibuka', async () => {
    const { user, router } = await openShell('/sales/invoices');
    await user.keyboard('?');
    expect(questions()).toEqual(asked(text.list));

    await router.navigate({ to: '/finance/trial-balance' });
    await waitFor(() => {
      expect(questions()).toEqual(asked(text.report));
    });
    await router.navigate({ to: '/finance/cost-centers' });
    await waitFor(() => {
      expect(questions()).toEqual(asked(text.master));
    });
    // A page with nothing to answer lists only the shortcuts.
    await router.navigate({ to: '/settings/company' });
    await waitFor(() => {
      expect(questions()).toEqual([]);
    });
    expect(panel()).toBeInTheDocument();
  });

  it.each([
    ['/finance/accounts', text.account],
    ['/settings/roles', text.roles],
    ['/settings/roles/new', text.role],
    ['/sales/withholding-certificates', text.certificates],
    ['/cash-bank/reconciliations', text.reconciliations],
  ])('menjawab juga di %s', async (path, entries) => {
    const { user } = await openShell(path);

    await user.click(button());

    await waitFor(() => {
      expect(questions()).toEqual(asked(entries));
    });
  });

  it('tidak dibuka dengan ? di atas dialog', async () => {
    const { user } = await openShell('/finance/cost-centers');
    await user.click(await screen.findByRole('button', { name: messages.costCenters.add }));
    const dialog = await screen.findByRole('dialog');
    within(dialog).getByRole('button', { name: messages.costCenters.submit }).focus();

    await user.keyboard('?');

    expect(panel()).not.toBeInTheDocument();
  });
});

describe('panel Bantuan di bawah 1024px', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('terbuka di atas halaman sebagai laci dan bisa ditutup', async () => {
    const { user } = await openShell('/sales/invoices');

    await user.click(button());

    const drawer = await screen.findByRole('dialog', { name: text.title });
    expect(panel()).not.toBeInTheDocument();
    expect(within(drawer).getByText(text.list[0].question)).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: text.close }));
    await waitFor(() => {
      expect(button()).toHaveAttribute('aria-expanded', 'false');
    });
  });
});
