import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { Button, Dropdown } from 'antd';
import { useRef, useState } from 'react';

import { messages } from '../lib/messages';

const text = messages.documentForm;

/** What may be done to the line at `index` besides typing in it. */
export interface LineActions {
  /** None on a document that names each invoice or line only once. */
  copy?: ((index: number) => void) | undefined;
  insert: (index: number) => void;
  move: (from: number, to: number) => void;
}

/** The menu at the end of a line. Its button is no stop of Tab: Shift F10 opens it from any cell. */
export function LineMenu({
  index,
  isLast,
  actions,
  onRemove,
}: {
  index: number;
  isLast: boolean;
  actions: LineActions;
  onRemove: (index: number) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const { copy, insert, move } = actions;
  const items = [
    ...(copy === undefined
      ? []
      : [
          {
            key: 'copy',
            label: text.copyLine,
            act: () => {
              copy(index);
            },
          },
        ]),
    {
      key: 'insert',
      label: text.insertLine,
      act: () => {
        insert(index);
      },
    },
    {
      key: 'up',
      label: text.moveLineUp,
      disabled: index === 0,
      act: () => {
        move(index, index - 1);
      },
    },
    {
      key: 'down',
      label: text.moveLineDown,
      disabled: isLast,
      act: () => {
        move(index, index + 1);
      },
    },
    {
      key: 'remove',
      label: text.deleteLine,
      danger: true,
      act: () => {
        onRemove(index);
      },
    },
  ];
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      destroyOnHidden
      placement="bottomRight"
      open={isOpen}
      onOpenChange={setOpen}
      popupRender={(menu) => (
        <div
          role="none"
          onBlur={({ currentTarget, relatedTarget }) => {
            // The focus went elsewhere, as to the field a refused save names.
            if (relatedTarget !== null && !currentTarget.contains(relatedTarget)) {
              setOpen(false);
            }
          }}
        >
          {menu}
        </div>
      )}
      menu={{
        items: items.map(({ act, ...item }) => ({
          ...item,
          onClick: () => {
            // The item goes with its menu; what the action does then says where the focus is.
            trigger.current?.focus();
            act();
          },
        })),
      }}
    >
      <Button
        ref={trigger}
        type="text"
        icon={<DotsThreeIcon aria-hidden />}
        aria-label={text.lineMenu(index + 1)}
        aria-keyshortcuts="Shift+F10"
        tabIndex={-1}
        data-menu
      />
    </Dropdown>
  );
}
