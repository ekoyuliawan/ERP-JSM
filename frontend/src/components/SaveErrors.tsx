import { Alert, theme } from 'antd';
import { type ReactNode, useState } from 'react';

import { ServerValidationError } from '../lib/api/errors';
import { asSentence } from '../lib/serverErrors';
import { BankReconciliationLink } from './BankReconciliationLink';
import { FailureMessage } from './FailureMessage';
import { RefusalFixes } from './RefusalFixes';
import { refusalAlert } from './RefusalAlert';

interface SaveErrorsProps {
  error: Error | null;
  /** Fields the form shows its own errors on; server errors on any other field show here. */
  fields: readonly string[];
  conflictMessage: string;
  failedMessage: string;
  /** Given for an action, which the User may have walked away from (useActionFocus). */
  mayFocus?: (() => boolean) | undefined;
}

/**
 * Why a save failed, shown above the form it belongs to. It takes the focus, unless the error
 * names a field of the form, which takes it instead (placeServerErrors).
 */
export function SaveErrors({
  error,
  fields,
  conflictMessage,
  failedMessage,
  mayFocus,
}: SaveErrorsProps) {
  const { token } = theme.useToken();
  const style = { marginBottom: token.marginMD };
  const namesField = () =>
    error instanceof ServerValidationError &&
    error.fields.some(({ field }) => fields.includes(field));
  // Judged once, as the error arrives: a line removed later takes its fields with it, and the
  // message that then lists its error must not pull the focus from where the User is.
  const [judged, setJudged] = useState(() => ({ error, onForm: namesField() }));
  if (judged.error !== error) {
    setJudged({ error, onForm: namesField() });
  }
  if (error === null) {
    return null;
  }
  let alerts: ReactNode = refusalAlert(error, conflictMessage, style);
  if (alerts === null && error instanceof ServerValidationError) {
    alerts = error.fields
      .filter(({ field }) => !fields.includes(field))
      .map((refused) => (
        <Alert
          key={`${refused.field}-${refused.reconciliation_id ?? ''}`}
          type="error"
          showIcon
          style={style}
          title={asSentence(refused.message)}
          description={
            refused.reconciliation_id === undefined ? (
              <RefusalFixes fields={[refused]} />
            ) : (
              <BankReconciliationLink id={refused.reconciliation_id} />
            )
          }
        />
      ));
  }
  alerts ??= <Alert type="error" showIcon style={style} title={failedMessage} />;
  return (
    <FailureMessage failure={judged.onForm ? undefined : error} mayFocus={mayFocus}>
      {alerts}
    </FailureMessage>
  );
}
