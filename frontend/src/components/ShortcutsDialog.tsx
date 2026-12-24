import { Modal, Typography } from 'antd';
import { useId } from 'react';

import { messages } from '../lib/messages';
import { type ShortcutList, shortcutsAnywhere } from '../lib/shortcuts';
import styles from './ShortcutsDialog.module.css';

interface Props {
  open: boolean;
  /** The shortcuts of the screen open now, listed first. */
  screenLists: readonly ShortcutList[];
  onClose: () => void;
  onClosed: () => void;
}

/** The list "?" opens: every shortcut that works here. */
export function ShortcutsDialog({ open, screenLists, onClose, onClosed }: Props) {
  return (
    <Modal
      open={open}
      title={messages.shortcuts.title}
      footer={null}
      destroyOnHidden
      onCancel={onClose}
      afterClose={onClosed}
    >
      {[...screenLists, shortcutsAnywhere()].map((list) => (
        <Section key={list.title} list={list} />
      ))}
    </Modal>
  );
}

function Section({ list }: { list: ShortcutList }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.title}>
        {list.title}
      </h2>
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
