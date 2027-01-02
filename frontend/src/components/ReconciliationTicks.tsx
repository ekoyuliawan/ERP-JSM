import { Checkbox } from 'antd';

import { useRowStop } from '../hooks/useRowStops';
import { messages } from '../lib/messages';
import styles from './ReconciliationTicks.module.css';

const text = messages.bankReconciliations;

/** The box of a line: its row's one stop of the Tab key, which the arrows move from. */
export function LineTick({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean, withShift: boolean) => void;
}) {
  return (
    <Checkbox
      {...useRowStop(id)}
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(event) => {
        onChange(event.target.checked, event.nativeEvent.shiftKey);
      }}
    />
  );
}

/**
 * The head of the column of boxes: ticks every line shown, or unticks them once all are. Half
 * ticked where only some are.
 */
export function ShownTick({
  total,
  matched,
  disabled,
  onChange,
}: {
  /** How many lines are shown, and how many of those are ticked. */
  total: number;
  matched: number;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const all = total > 0 && matched === total;
  return (
    // The word stands beside the box, not in its label, where the tab Cocok has the same one.
    <span className={styles.head}>
      <Checkbox
        className={styles.box ?? ''}
        aria-label={text.tickShown(total)}
        checked={all}
        indeterminate={matched > 0 && !all}
        disabled={disabled || total === 0}
        onChange={() => {
          onChange(!all);
        }}
      />
      {text.tickedColumn}
    </span>
  );
}
