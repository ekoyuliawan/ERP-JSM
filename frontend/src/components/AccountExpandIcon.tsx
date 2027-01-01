import type { TableProps } from 'antd';
import type { ComponentProps } from 'react';

import type { Account } from '../lib/api/client';
import { messages } from '../lib/messages';
import styles from './AccountExpandIcon.module.css';

/** The class of a table that is a tree of Accounts. */
export const accountTreeClass = styles.tree ?? '';

/** The column of what can be done with an Account, which paper leaves empty. */
export const accountActionsClass = styles.actions ?? '';

type ExpandIcon = NonNullable<
  NonNullable<TableProps<{ account: Account }>['components']>['ExpandIcon']
>;

/**
 * The button that folds and unfolds a header of a tree of Accounts, naming its Account: AntD's own
 * gives every row the same name. It keeps AntD's classes, so it looks and lines up as before.
 */
export function AccountExpandIcon(props: ComponentProps<ExpandIcon>) {
  const icon = `${props.prefixCls}-row-expand-icon`;
  // A row without children only keeps the room of the button. The table has no expand-all one.
  if (props.type !== 'row' || !props.expandable) {
    return <span className={`${icon} ${icon}-spaced`} />;
  }
  const { record, expanded, onClick } = props;
  const name = messages.documentForm.refLabel(record.account.code, record.account.name);
  return (
    <button
      type="button"
      className={`${icon} ${icon}-${expanded ? 'expanded' : 'collapsed'}`}
      aria-label={
        expanded ? messages.accounts.collapseRow(name) : messages.accounts.expandRow(name)
      }
      aria-expanded={expanded}
      onClick={onClick}
    />
  );
}
