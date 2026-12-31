import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { useScreenShortcutLists, useScreenShortcuts } from '../hooks/useScreenShortcuts';
import { messages } from '../lib/messages';
import { ScreenShortcutsContext, type ShortcutList } from '../lib/shortcuts';
import { HelpPanel } from './HelpPanel';

const form: ShortcutList = {
  title: 'Form uji',
  shortcuts: [{ keys: ['Ctrl S'], does: 'Simpan' }],
};
const help = [{ question: 'Tanya uji?', answer: 'Jawaban uji.' }];

function Screen() {
  useScreenShortcuts(form);
  return null;
}

function Shell({ answers = help }: { answers?: typeof help }) {
  const [lists, add] = useScreenShortcutLists();
  const [onForm, setOnForm] = useState(true);
  return (
    <ScreenShortcutsContext value={add}>
      {onForm && <Screen />}
      <HelpPanel
        help={answers}
        screenLists={lists}
        onClose={() => {
          setOnForm(false);
        }}
      />
    </ScreenShortcutsContext>
  );
}

function titles() {
  return screen.getAllByRole('region').map((region) => region.querySelector('h3')?.textContent);
}

describe('panel Bantuan', () => {
  it('menulis tanya jawab halaman, lalu pintasan layar selama layarnya tampil', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    expect(titles()).toEqual([messages.help.here, form.title, messages.shortcuts.anywhere]);
    const answers = screen.getByRole('region', { name: messages.help.here });
    expect(within(answers).getByText('Tanya uji?')).toBeInTheDocument();
    expect(within(answers).getByText('Jawaban uji.')).toBeInTheDocument();

    // The close button takes the screen off.
    await user.click(screen.getByRole('button', { name: messages.help.close }));

    expect(titles()).toEqual([messages.help.here, messages.shortcuts.anywhere]);
  });

  it('tanpa tanya jawab hanya menulis pintasan', () => {
    render(<Shell answers={[]} />);

    expect(titles()).toEqual([form.title, messages.shortcuts.anywhere]);
  });
});

describe('mencari di Bantuan', () => {
  it('menyaring tanya jawab dan pintasan, dan menemukan jawaban halaman lain', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const search = screen.getByRole('searchbox', { name: messages.help.search });

    await user.type(search, 'uji');
    expect(screen.getByText('Jawaban uji.')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'Ekspor Excel');
    expect(screen.queryByText('Jawaban uji.')).not.toBeInTheDocument();
    // Another page's answer says whose it is.
    const elsewhere = screen.getByRole('region', { name: messages.help.elsewhere });
    expect(within(elsewhere).getByRole('term')).toHaveTextContent('LaporanBisa dibawa ke Excel?');

    // Every word typed, in any order.
    await user.clear(search);
    await user.type(search, 'hapus draf');
    expect(screen.getByText('Draf tidak dipakai lagi?')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent(messages.help.nothingFound);
    expect(screen.queryAllByRole('region')).toHaveLength(0);

    // Esc empties the search first; Bantuan stays.
    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(screen.getByText('Jawaban uji.')).toBeInTheDocument();
  });

  it('menyebut tiap pertanyaan halaman lain sekali saja', async () => {
    const user = userEvent.setup();
    render(<Shell />);

    await user.type(
      screen.getByRole('searchbox', { name: messages.help.search }),
      'Salah sesudah diposting',
    );

    expect(screen.getAllByRole('term')).toHaveLength(1);
  });

  it('mencari di semua daftar tanya jawab yang ada', () => {
    const said = Object.values(messages.help)
      .filter((each) => typeof each !== 'string')
      .flatMap((each) => Object.values(each));
    const searched = messages.helpPages.flatMap(({ asks }) => [...asks]);

    expect(said.filter((entry) => !searched.includes(entry))).toEqual([]);
  });
});
