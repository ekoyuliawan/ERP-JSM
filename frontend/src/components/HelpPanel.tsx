import { XIcon } from '@phosphor-icons/react';
import { Button, Drawer, Typography } from 'antd';
import { type KeyboardEvent, useId } from 'react';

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

function Sections({ help, screenLists }: Content) {
  return (
    <>
      {help.length > 0 && <Answers help={help} />}
      {[...screenLists, shortcutsAnywhere()].map((list) => (
        <Shortcuts key={list.title} list={list} />
      ))}
    </>
  );
}

function Answers({ help }: { help: readonly HelpEntry[] }) {
  const titleId = useId();
  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.label}>
        {text.here}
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
