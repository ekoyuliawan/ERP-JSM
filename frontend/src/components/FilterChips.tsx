import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { Button } from 'antd';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { messages } from '../lib/messages';
import styles from './FilterChips.module.css';

const text = messages.documentList;

/** A filter that narrows the list: what it is of, what it is set to, and how it is lifted. */
export interface ActiveFilter {
  key: string;
  label: string;
  value: string;
  onRemove: () => void;
}

interface FilterChipsProps {
  filters: readonly ActiveFilter[];
  onClear: () => void;
  /** The id of the button that sets filters, which takes the focus of a chip that goes. */
  focusTo: string;
}

/** The filters that narrow a list, each lifted by itself or all at once; nothing while none does. */
export function FilterChips({ filters, onClear, focusTo }: FilterChipsProps) {
  const keepFocus = useKeepFocusInPage();
  return (
    filters.length > 0 && (
      <div className={styles.row}>
        <ul className={styles.chips} aria-label={text.filtersOn}>
          {filters.map((filter) => (
            <Chip key={filter.key} filter={filter} focusTo={focusTo} />
          ))}
        </ul>
        <span ref={keepFocus}>
          <Button type="link" size="small" className={styles.clear ?? ''} onClick={onClear}>
            {text.clear}
          </Button>
        </span>
      </div>
    )
  );
}

function Chip({ filter, focusTo }: { filter: ActiveFilter; focusTo: string }) {
  const keepFocus = useKeepFocusInPage(focusTo);
  const said = text.filterValue(filter.label, filter.value);
  return (
    <li ref={keepFocus} className={styles.chip}>
      <span className={styles.said} title={said}>
        {said}
      </span>
      <Button
        type="text"
        size="small"
        shape="circle"
        className={styles.remove ?? ''}
        icon={<XIcon aria-hidden size="1em" />}
        aria-label={text.removeFilter(said)}
        onClick={filter.onRemove}
      />
    </li>
  );
}
