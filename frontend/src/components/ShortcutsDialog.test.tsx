import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { useScreenShortcutLists, useScreenShortcuts } from '../hooks/useScreenShortcuts';
import { messages } from '../lib/messages';
import { ScreenShortcutsContext, type ShortcutList } from '../lib/shortcuts';
import { ShortcutsDialog } from './ShortcutsDialog';

const form: ShortcutList = {
  title: 'Form uji',
  shortcuts: [{ keys: ['Ctrl S'], does: 'Simpan' }],
};

function Screen() {
  useScreenShortcuts(form);
  return null;
}

function Shell() {
  const [lists, add] = useScreenShortcutLists();
  const [onForm, setOnForm] = useState(true);
  return (
    <ScreenShortcutsContext value={add}>
      {onForm && <Screen />}
      <ShortcutsDialog
        open
        screenLists={lists}
        onClose={() => {
          setOnForm(false);
        }}
        onClosed={() => undefined}
      />
    </ScreenShortcutsContext>
  );
}

function titles() {
  return screen.getAllByRole('region').map((region) => region.querySelector('h2')?.textContent);
}

describe('pintasan milik layar', () => {
  it('ditulis paling atas selama layarnya tampil', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    expect(titles()).toEqual([form.title, messages.shortcuts.anywhere]);

    // The close button takes the screen off.
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(titles()).toEqual([messages.shortcuts.anywhere]);
  });
});
