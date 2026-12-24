import { DotsThreeVerticalIcon } from '@phosphor-icons/react/dist/csr/DotsThreeVertical';
import { Button, Dropdown } from 'antd';
import { useRef } from 'react';

export interface MoreAction {
  key: string;
  label: string;
  danger?: boolean;
  onSelect: () => void;
}

/** The actions of a page that are rarely the next step, under one button (Klasik, #263). */
export function MoreActions({ label, actions }: { label: string; actions: readonly MoreAction[] }) {
  const trigger = useRef<HTMLButtonElement>(null);
  if (actions.length === 0) {
    return null;
  }
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      menu={{
        items: actions.map(({ key, label: name, danger = false, onSelect }) => ({
          key,
          label: name,
          danger,
          onClick: () => {
            // The item closes with its menu: a dialog it opens takes the button to give the focus
            // back to (useReturnFocus).
            trigger.current?.focus();
            onSelect();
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
