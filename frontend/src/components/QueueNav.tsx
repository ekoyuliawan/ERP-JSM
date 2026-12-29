import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { Button, Flex } from 'antd';

import { messages } from '../lib/messages';
import styles from './QueueNav.module.css';

const text = messages.documentQueue;

/** Where a Diajukan document stands among those waiting to be posted, and the way to its neighbours. */
export function QueueNav({
  at,
  of,
  onPrevious,
  onNext,
}: {
  /** 1 is the first. */
  at: number;
  of: number;
  /** Undefined at the ends of the queue. */
  onPrevious: (() => void) | undefined;
  onNext: (() => void) | undefined;
}) {
  return (
    <Flex role="group" aria-label={text.label} align="center" gap="small">
      <span className={styles.position}>{text.position(at, of)}</span>
      <Button
        type="text"
        icon={<CaretLeftIcon aria-hidden />}
        aria-label={text.previous}
        title={text.previous}
        disabled={onPrevious === undefined}
        onClick={onPrevious}
      />
      <Button
        type="text"
        icon={<CaretRightIcon aria-hidden />}
        aria-label={text.next}
        title={text.next}
        disabled={onNext === undefined}
        onClick={onNext}
      />
    </Flex>
  );
}
