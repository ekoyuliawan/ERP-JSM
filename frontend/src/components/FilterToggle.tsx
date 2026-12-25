import { Checkbox } from 'antd';

import { UnlabelledField } from './FilterRow';

interface FilterToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** A filter that is on or off, standing among the isian of a filter row. */
export function FilterToggle({ label, checked, onChange }: FilterToggleProps) {
  return (
    <UnlabelledField>
      <Checkbox
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      >
        {label}
      </Checkbox>
    </UnlabelledField>
  );
}
