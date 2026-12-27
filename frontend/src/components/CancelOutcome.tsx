import type { UseMutationResult } from '@tanstack/react-query';

import { SaveErrors } from './SaveErrors';
import { SuccessMessage } from './SuccessMessage';

interface CancelOutcomeProps {
  /** The cancelling of what was recorded on the rows ticked, by their ids. */
  cancel: Pick<UseMutationResult<unknown, Error, string[]>, 'isSuccess' | 'variables' | 'error'>;
  success: (count: number) => string;
  conflictMessage: string;
  failedMessage: string;
  mayFocus: () => boolean;
}

/** What a cancelled record on several rows said: how many, or why it was refused. */
export function CancelOutcome({
  cancel,
  success,
  conflictMessage,
  failedMessage,
  mayFocus,
}: CancelOutcomeProps) {
  return (
    <>
      {cancel.isSuccess && <SuccessMessage message={success(cancel.variables?.length ?? 0)} />}
      <SaveErrors
        error={cancel.error}
        fields={[]}
        conflictMessage={conflictMessage}
        failedMessage={failedMessage}
        mayFocus={mayFocus}
      />
    </>
  );
}
