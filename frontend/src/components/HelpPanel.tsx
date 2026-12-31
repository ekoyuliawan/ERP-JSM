import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { Button, Drawer, Input, Typography } from 'antd';
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react';

import { useReturnFocus } from '../hooks/useReturnFocus';
import { messages } from '../lib/messages';
import type { HelpEntry } from '../lib/pageHelp';
import { type ShortcutList, shortcutsAnywhere } from '../lib/shortcuts';
import styles from './HelpPanel.module.css';

const text = messages.help;

interface Content {
  /** The questions about the page open now. */
  help: readonly HelpEntry[];
  /** The shortcuts of the screen open now, listed before those that work everywhere. */
  screenLists: readonly ShortcutList[];
}

/** Focus goes to Bantuan as it opens, so it is read and Esc closes it. */
function takeFocus(panel: HTMLElement | null) {
  panel?.focus({ preventScroll: true });
}

const panelId = 'bantuan';

/** Whether Bantuan lies over a field or button of the page, or over the end of it. */
export function isUnderHelp(control: Element): boolean {
  const panel = document.getElementById(panelId)?.getBoundingClientRect();
  // A form's bar lies over Bantuan, and a box that scrolls is reached to be scrolled.
  if (panel === undefined || control.closest('[data-form-bar]') || control.matches('main, div')) {
    return false;
  }
  return control.getBoundingClientRect().right > panel.left;
}

/**
 * Bantuan beside the page, or over its end in a narrower window, where it gives way to a field the
 * User goes on to under it (AppShell). Closing it gives the focus
 * back to what had it, unless the User has moved on to the page since.
 */
export function HelpPanel({ onClose, ...content }: Content & { onClose: () => void }) {
  const titleId = useId();
  useReturnFocus(undefined, true);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  };
  return (
    <aside
      ref={takeFocus}
      id={panelId}
      className={styles.panel}
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <Sections
        {...content}
        head={
          <div className={styles.head}>
            <h2 id={titleId} className={styles.title}>
              {text.title}
            </h2>
            <Button
              type="text"
              icon={<XIcon aria-hidden />}
              aria-label={text.close}
              title={text.close}
              onClick={onClose}
            />
          </div>
        }
      />
    </aside>
  );
}

/** The same on a screen with no room beside the page: over it, closed to get back to it. */
export function HelpDrawer({
  open,
  onClose,
  ...content
}: Content & { open: boolean; onClose: () => void }) {
  return (
    <Drawer
      open={open}
      title={text.title}
      placement="right"
      destroyOnHidden
      closable={{ 'aria-label': text.close }}
      onClose={onClose}
    >
      {/* The list is longer than a small screen: the keyboard scrolls it from here. */}
      <div tabIndex={0} role="group" aria-label={text.title}>
        <Sections {...content} />
      </div>
    </Drawer>
  );
}

/** An answer, and on another page's the name of the page it is about. */
type Answer = HelpEntry & { page?: string };

/** The questions of other pages that pass `asked`, each question and each answer once. */
function askedElsewhere(
  asked: (entry: HelpEntry) => boolean,
  here: readonly HelpEntry[],
): Answer[] {
  const seen = new Set(here.flatMap(({ question, answer }) => [question, answer]));
  return messages.helpPages.flatMap(({ page, asks }) =>
    asks.flatMap((entry: HelpEntry) => {
      if (seen.has(entry.question) || seen.has(entry.answer) || !asked(entry)) {
        return [];
      }
      seen.add(entry.question).add(entry.answer);
      return [{ ...entry, page }];
    }),
  );
}

function Sections({ help, screenLists, head }: Content & { head?: ReactNode }) {
  const [typed, setTyped] = useState('');
  const wanted = typed.trim().toLocaleLowerCase('id');
  // Every word typed, in any order: "hapus draf" finds "Pilih Hapus di halaman Draf itu".
  const holds = (...said: readonly string[]) => {
    const all = said.join(' ').toLocaleLowerCase('id');
    return wanted.split(/\s+/).every((word) => all.includes(word));
  };
  const asked = (entry: HelpEntry) => holds(entry.question, entry.answer);
  const here = help.filter(asked);
  // Another page's questions come only to a search: they are not about this one.
  const elsewhere = wanted === '' ? [] : askedElsewhere(asked, help);
  const lists = [...screenLists, shortcutsAnywhere()]
    .map((list) => ({
      ...list,
      shortcuts: list.shortcuts.filter(({ does, keys }) => holds(does, ...keys)),
    }))
    .filter((list) => list.shortcuts.length > 0);
  const nothing = here.length === 0 && elsewhere.length === 0 && lists.length === 0;
  // Esc empties the search before it closes Bantuan.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && typed !== '') {
      event.stopPropagation();
      setTyped('');
    }
  };
  return (
    <>
      <div className={styles.top}>
        {head}
        <Input
          className={styles.search ?? ''}
          type="search"
          allowClear
          aria-label={text.search}
          placeholder={text.search}
          prefix={<MagnifyingGlassIcon aria-hidden />}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <Typography.Paragraph role="status" type="secondary" className={styles.nothing ?? ''}>
        {nothing && text.nothingFound}
      </Typography.Paragraph>
      {here.length > 0 && <Answers title={text.here} help={here} />}
      {elsewhere.length > 0 && <Answers title={text.elsewhere} help={elsewhere} />}
      {lists.map((list) => (
        <Shortcuts key={list.title} list={list} />
      ))}
    </>
  );
}

function Answers({ title, help }: { title: string; help: readonly Answer[] }) {
  const titleId = useId();
  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.label}>
        {title}
      </h3>
      <dl className={styles.list}>
        {help.map((entry) => (
          <div key={entry.question} className={styles.answer}>
            <dt className={styles.question}>
              {entry.page !== undefined && <span className={styles.about}>{entry.page}</span>}
              {entry.question}
            </dt>
            <dd className={styles.text}>{entry.answer}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Shortcuts({ list }: { list: ShortcutList }) {
  const titleId = useId();
  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.label}>
        {list.title}
      </h3>
      <dl className={styles.list}>
        {list.shortcuts.map((shortcut) => (
          <div key={shortcut.does} className={styles.shortcut}>
            <dt className={styles.keys}>
              {shortcut.keys.map((key) => (
                <Typography.Text key={key} keyboard>
                  {key}
                </Typography.Text>
              ))}
            </dt>
            <dd className={styles.does}>{shortcut.does}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
