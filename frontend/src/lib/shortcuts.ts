// The keyboard shortcuts of the application. The list the "?" key opens reads them from here: a
// shortcut is added to it by the change that makes it work.
import { createContext } from 'react';

import { messages } from './messages';

const text = messages.shortcuts;

export interface Shortcut {
  /** Each a key or a chord, as printed on the keyboard. */
  keys: readonly string[];
  does: string;
}

export interface ShortcutList {
  title: string;
  shortcuts: readonly Shortcut[];
}

/** Whether shortcuts take Cmd here rather than Ctrl. */
export function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

/** Whether the key was pressed with the command key, Cmd on a Mac and Ctrl elsewhere, and no other. */
export function withCommand(event: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  const [command, other] = isMac()
    ? [event.metaKey, event.ctrlKey]
    : [event.ctrlKey, event.metaKey];
  // AltGr arrives as Ctrl with Alt, and types a character; with Shift it is another chord.
  return command && !other && !event.altKey && !event.shiftKey;
}

/** The command key as printed on the keyboard. */
function commandKey(): string {
  return isMac() ? 'Cmd' : 'Ctrl';
}

/** The chord that opens the search: as printed on the keyboard, and as ARIA writes it. */
export function searchKeys() {
  return isMac() ? { label: 'Cmd K', aria: 'Meta+K' } : { label: 'Ctrl K', aria: 'Control+K' };
}

/** The shortcuts that work on every page of the shell. */
export function shortcutsAnywhere(): ShortcutList {
  return {
    title: text.anywhere,
    shortcuts: [
      { keys: [searchKeys().label], does: text.search },
      { keys: ['?'], does: text.list },
      { keys: ['Esc'], does: text.close },
    ],
  };
}

/** Keys named on the screen they work on. */
export interface KeyHint {
  keys: string;
  does: string;
}

/**
 * The shortcuts of a document's form: its list, the hints under a line grid, and those beside
 * the save buttons. `grid` for a form whose lines are a grid, `picked` for one whose lines are
 * checked in a list instead of added, `submit` for a User who may.
 */
export function formShortcuts({
  grid,
  picked = false,
  submit,
}: {
  grid: boolean;
  picked?: boolean;
  submit: boolean;
}): {
  list: ShortcutList;
  lineHints: readonly KeyHint[];
  undoKeys: string;
  saveHints: readonly KeyHint[];
} {
  const { form } = text;
  const command = commandKey();
  const save = `${command} S`;
  const send = `${command} Enter`;
  const copy = `${command} D`;
  return {
    list: {
      title: form.title,
      shortcuts: [
        { keys: ['Enter'], does: form.enter },
        { keys: ['Shift Enter'], does: form.newLineInText },
        ...(grid
          ? [
              { keys: ['Alt ↑', 'Alt ↓'], does: form.move },
              { keys: ['Alt Delete'], does: picked ? form.uncheck : form.remove },
              ...(picked ? [{ keys: [form.spaceKey], does: form.check }] : []),
              ...(picked
                ? []
                : [
                    { keys: [copy], does: form.copyAbove },
                    { keys: ['Shift F10'], does: form.menu },
                  ]),
              { keys: [`${command} Z`], does: form.undo },
            ]
          : []),
        { keys: [save], does: form.save },
        ...(submit ? [{ keys: [send], does: form.submit }] : []),
      ],
    },
    lineHints: [
      { keys: 'Enter', does: form.next },
      ...(picked
        ? [{ keys: form.spaceKey, does: form.checkHint }]
        : [{ keys: copy, does: form.copyAboveHint }]),
      { keys: 'Alt ↑↓', does: form.moveHint },
      { keys: 'Alt Delete', does: picked ? form.uncheckHint : form.removeHint },
    ],
    undoKeys: `${command} Z`,
    saveHints: [
      { keys: save, does: form.saveHint },
      ...(submit ? [{ keys: send, does: form.submitHint }] : []),
    ],
  };
}

/**
 * The shortcuts of a form saved once, with no Draf and no lines, such as a Tanda Terima: its
 * keys are those of a document's form, and both save. `does` names what is saved.
 */
export function saveOnceShortcuts(does: string): {
  list: ShortcutList;
  saveHints: readonly KeyHint[];
} {
  const { form } = text;
  const command = commandKey();
  return {
    list: {
      title: form.title,
      shortcuts: [
        { keys: ['Enter'], does: form.enter },
        { keys: ['Shift Enter'], does: form.newLineInText },
        { keys: [`${command} S`, `${command} Enter`], does },
      ],
    },
    saveHints: [{ keys: `${command} S`, does: form.saveOnceHint }],
  };
}

/** The keys of a list of documents: its list, and the hints at its foot. */
export const listShortcuts: { list: ShortcutList; hints: readonly KeyHint[] } = {
  list: {
    title: text.rows.title,
    shortcuts: [
      { keys: ['↑', '↓'], does: text.rows.move },
      { keys: ['Home', 'End'], does: text.rows.ends },
      { keys: ['Enter'], does: text.rows.open },
    ],
  },
  hints: [
    { keys: '↑↓', does: text.rows.moveHint },
    { keys: 'Enter', does: text.rows.openHint },
  ],
};

/** The same for a list whose rows can be chosen. */
export const selectingListShortcuts: typeof listShortcuts = {
  list: {
    ...listShortcuts.list,
    shortcuts: [...listShortcuts.list.shortcuts, { keys: ['Spasi'], does: text.rows.select }],
  },
  hints: [...listShortcuts.hints, { keys: 'Spasi', does: text.rows.selectHint }],
};

/** The keys of the lines of a Rekonsiliasi Bank being ticked: its list, and the hints under them. */
export const reconciliationShortcuts: typeof listShortcuts = {
  list: {
    title: text.reconciliationRows.title,
    shortcuts: [
      { keys: ['↑', '↓'], does: text.rows.move },
      { keys: ['Home', 'End'], does: text.rows.ends },
      { keys: [text.form.spaceKey], does: text.reconciliationRows.tick },
      { keys: ['Shift Klik'], does: text.reconciliationRows.range },
    ],
  },
  hints: [
    { keys: '↑↓', does: text.rows.moveHint },
    { keys: text.form.spaceKey, does: text.reconciliationRows.tickHint },
    { keys: 'Shift Klik', does: text.reconciliationRows.rangeHint },
  ],
};

/** Where Ctrl P opens the page's own print rather than printing the screen. */
export const printShortcuts: ShortcutList = {
  title: text.print.title,
  shortcuts: [{ keys: [`${commandKey()} P`], does: text.print.whole }],
};

/** The key that moves to the search of a list that has one (#528). */
export const searchListShortcuts: ShortcutList = {
  title: text.listSearch.title,
  shortcuts: [{ keys: ['/'], does: text.listSearch.focus }],
};

/** How the screen open now tells the list which shortcuts are its own; answers how to take them back. */
export const ScreenShortcutsContext = createContext<(list: ShortcutList) => () => void>(
  () => () => undefined,
);
