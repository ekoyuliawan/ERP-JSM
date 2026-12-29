import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Button, Dropdown } from 'antd';
import { useState } from 'react';

import { messages } from '../lib/messages';
import styles from './ErrorSteps.module.css';

const text = messages.documentForm;

export interface FormMistake {
  /** The field that is wrong; the lines as a whole when it is theirs. */
  name: string;
  /** Where it is and what is wrong, e.g. "Baris 3: Kuantitas wajib diisi". */
  said: string;
}

interface ErrorStepsProps {
  /** What a refused save still has against the form, in the order on screen; at least one. */
  mistakes: readonly FormMistake[];
  /** Puts the focus on the field that is wrong. */
  onGo: (name: string) => void;
}

/** The way through what a refused save has against the form: one at a time, or all in a list. */
export function ErrorSteps({ mistakes, onGo }: ErrorStepsProps) {
  // Its place too: once it is put right, the one after it takes that place.
  const [shown, setShown] = useState({ name: mistakes[0]?.name, at: 0 });
  const found = mistakes.findIndex(({ name }) => name === shown.name);
  const at = found < 0 ? Math.min(shown.at, mistakes.length - 1) : found;
  const mistake = mistakes[at];
  // The one shown now came in the place of one put right: the focus has not been on it yet.
  const next = found < 0 ? at : at + 1;
  const go = (to: number) => {
    const chosen = mistakes[to];
    if (chosen !== undefined) {
      setShown({ name: chosen.name, at: to });
      onGo(chosen.name);
    }
  };
  if (mistake === undefined) {
    return null;
  }
  return (
    <div role="group" aria-label={text.errorsLabel} className={styles.steps}>
      <WarningCircleIcon aria-hidden weight="fill" className={styles.icon} />
      <span className={styles.position}>{text.errorPosition(at + 1, mistakes.length)}</span>
      <Button
        type="text"
        size="small"
        icon={<CaretLeftIcon aria-hidden />}
        aria-label={text.previousError}
        disabled={at === 0}
        onClick={() => {
          go(at - 1);
        }}
      />
      <Button
        type="link"
        size="small"
        rootClassName={styles.said ?? ''}
        title={mistake.said}
        onClick={() => {
          go(at);
        }}
      >
        <span>{mistake.said}</span>
      </Button>
      <Button
        type="text"
        size="small"
        icon={<CaretRightIcon aria-hidden />}
        aria-label={text.nextError}
        disabled={next === mistakes.length}
        onClick={() => {
          go(next);
        }}
      />
      {mistakes.length > 1 && (
        <Dropdown
          trigger={['click']}
          autoFocus
          placement="topRight"
          rootClassName={styles.list ?? ''}
          menu={{
            items: mistakes.map(({ name, said }, place) => ({
              key: name,
              label: said,
              onClick: () => {
                go(place);
              },
            })),
          }}
        >
          <Button type="link" size="small">
            {text.allErrors}
          </Button>
        </Dropdown>
      )}
    </div>
  );
}
