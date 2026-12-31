import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { Button, Drawer, Input, Typography } from 'antd';
import { type KeyboardEvent, useId, useState } from 'react';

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
      <Sections {...content} />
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

/**
 * The questions of other pages that pass `asked`, each once: two pages that ask the same thing
 * answer it for their own documents, and the answers here do not say whose they are.
 */
function askedElsewhere(
  asked: (entry: HelpEntry) => boolean,
  here: readonly HelpEntry[],
): HelpEntry[] {
  const seen = new Set(here.map(({ question }) => question));
  return Object.values(text)
    .flatMap((said): readonly HelpEntry[] => (typeof said === 'string' ? [] : said))
    .filter((entry) => {
      const fresh = !seen.has(entry.question) && asked(entry);
      if (fresh) {
        seen.add(entry.question);
      }
      return fresh;
    });
}

function Sections({ help, screenLists }: Content) {
  const [typed, setTyped] = useState('');
  const wanted = typed.trim().toLocaleLowerCase('id');
  const holds = (...said: readonly string[]) =>
    said.some((each) => each.toLocaleLowerCase('id').includes(wanted));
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
      <Input
        className={styles.search ?? ''}
        type="search"
        aria-label={text.search}
        placeholder={text.search}
        prefix={<MagnifyingGlassIcon aria-hidden />}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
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

function Answers({ title, help }: { title: string; help: readonly HelpEntry[] }) {
  const titleId = useId();
  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.label}>
        {title}
      </h3>
      <dl className={styles.list}>
        {help.map((entry) => (
          <div key={entry.question} className={styles.answer}>
            <dt className={styles.question}>{entry.question}</dt>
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
