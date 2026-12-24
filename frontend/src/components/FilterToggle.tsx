import { Checkbox, Form } from 'antd';

interface FilterToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** A filter that is on or off, standing among the isian of a filter row. */
export function FilterToggle({ label, checked, onChange }: FilterToggleProps) {
  return (
    // The blank label keeps the box level with the isian beside it, whose labels are above them.
    <Form.Item label={'\u00a0'}>
      <Checkbox
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      >
        {label}
      </Checkbox>
    </Form.Item>
  );
}
