import { Input } from 'antd';

import styles from './PickGrid.module.css';

interface PickSearchProps {
  /** Says what is searched, such as "Cari faktur". */
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** Narrows the rows of a PickGrid that are not checked. */
export function PickSearch({ label, value, onChange }: PickSearchProps) {
  return (
    <Input
      type="search"
      size="small"
      className={styles.search ?? ''}
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}
