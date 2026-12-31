import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { DotsThreeVerticalIcon } from '@phosphor-icons/react/dist/csr/DotsThreeVertical';
import { Link, useRouter } from '@tanstack/react-router';
import { Button, Dropdown, type MenuProps } from 'antd';
import { type ReactNode, useRef } from 'react';

import type { Destination } from '../lib/sourceDocuments';
import { menuOverflow } from '../theme';
import styles from './MoreActions.module.css';

interface NamedAction {
  key: string;
  label: string;
  danger?: boolean;
  /** The heading it stands under; actions of one heading stand together. */
  group?: string | undefined;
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

type MenuClick = Parameters<NonNullable<MenuProps['onClick']>>[0];
type MenuItem = NonNullable<MenuProps['items']>[number];

/**
 * Actions under one button (#263): those of a page that are rarely the next step, or, with
 * `primary`, the several ways to take it.
 */
export function MoreActions({
  label,
  actions,
  primary = false,
  icon = <DotsThreeVerticalIcon aria-hidden />,
}: {
  label: string;
  actions: readonly MoreAction[];
  primary?: boolean;
  icon?: ReactNode;
}) {
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  if (actions.length === 0) {
    return null;
  }
  const itemOf = (action: MoreAction) => ({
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
    onClick: ({ domEvent }: MenuClick) => {
      // The item closes with its menu: a dialog it opens takes the button to give the focus
      // back to (useReturnFocus).
      trigger.current?.focus();
      if ('onSelect' in action) {
        action.onSelect();
      } else if (domEvent.type === 'keydown') {
        // Enter on the item reaches no link, and Enter on the link would also click it:
        // both go from here, once. With Ctrl, Cmd or Shift, to a tab of its own.
        domEvent.preventDefault();
        if (domEvent.ctrlKey || domEvent.metaKey || domEvent.shiftKey) {
          window.open(router.buildLocation(action.link).href, '_blank', 'noopener');
        } else {
          void router.navigate(action.link);
        }
      }
    },
  });
  const groups = new Map<string | undefined, MoreAction[]>();
  for (const action of actions) {
    groups.set(action.group, [...(groups.get(action.group) ?? []), action]);
  }
  const items = Array.from(groups).flatMap(([group, members]): MenuItem[] =>
    group === undefined
      ? members.map(itemOf)
      : [{ type: 'group', key: group, label: group, children: members.map(itemOf) }],
  );
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      autoAdjustOverflow={menuOverflow}
      // Headings take room: a wide window sets them side by side, so no choice is under the edge.
      {...(groups.size > 1 && { classNames: { root: styles.grouped ?? '' } })}
      menu={{
        items,
      }}
    >
      <Button
        ref={trigger}
        icon={icon}
        iconPlacement={primary ? 'start' : 'end'}
        {...(primary && { type: 'primary' })}
      >
        {label}
        {primary && <CaretDownIcon aria-hidden />}
      </Button>
    </Dropdown>
  );
}
