import { DotsThreeVerticalIcon } from '@phosphor-icons/react/dist/csr/DotsThreeVertical';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, Dropdown } from 'antd';
import { useRef } from 'react';

import type { Destination } from '../lib/sourceDocuments';
import styles from './MoreActions.module.css';

interface NamedAction {
  key: string;
  label: string;
  danger?: boolean;
}

/** An action that opens a page: its item is a link, so it opens in a new tab like any other. */
export interface LinkAction extends NamedAction {
  link: Destination;
}

/** An action that does something here, such as opening a dialog. */
interface SelectAction extends NamedAction {
  onSelect: () => void;
}

export type MoreAction = LinkAction | SelectAction;

/** The actions of a page that are rarely the next step, under one button (Klasik, #263). */
export function MoreActions({ label, actions }: { label: string; actions: readonly MoreAction[] }) {
  const navigate = useNavigate();
  const trigger = useRef<HTMLButtonElement>(null);
  if (actions.length === 0) {
    return null;
  }
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      menu={{
        items: actions.map((action) => ({
          key: action.key,
          // AntD stretches a link over its whole item.
          label:
            'link' in action ? (
              <Link {...action.link} className={styles.link}>
                {action.label}
              </Link>
            ) : (
              action.label
            ),
          danger: action.danger ?? false,
          onClick: ({ domEvent }) => {
            const onKeyboard = domEvent.type === 'keydown';
            // With Ctrl, Cmd or Shift the browser opens the focused link elsewhere, as for a click.
            if (
              'link' in action &&
              onKeyboard &&
              domEvent.target instanceof HTMLAnchorElement &&
              (domEvent.ctrlKey || domEvent.metaKey || domEvent.shiftKey)
            ) {
              return;
            }
            // The item closes with its menu: a dialog it opens takes the button to give the focus
            // back to (useReturnFocus).
            trigger.current?.focus();
            if ('onSelect' in action) {
              action.onSelect();
            } else if (onKeyboard) {
              // Enter on the item reaches no link, and Enter on the link would also click it:
              // both go from here, once.
              domEvent.preventDefault();
              void navigate(action.link);
            }
          },
        })),
      }}
    >
      <Button ref={trigger} icon={<DotsThreeVerticalIcon aria-hidden />} iconPlacement="end">
        {label}
      </Button>
    </Dropdown>
  );
}
