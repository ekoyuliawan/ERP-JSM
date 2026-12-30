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
