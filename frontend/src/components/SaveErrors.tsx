import { Alert, theme } from 'antd';
import type { ReactNode } from 'react';

import { ServerValidationError } from '../lib/api/errors';
import { BankReconciliationLink } from './BankReconciliationLink';
import { FailureMessage } from './FailureMessage';
import { refusalAlert } from './RefusalAlert';

interface SaveErrorsProps {
  error: Error | null;
  /** Fields the form shows its own errors on; server errors on any other field show here. */
  fields: readonly string[];
  conflictMessage: string;
  failedMessage: string;
}

/**
 * Why a save failed, shown above the form it belongs to. It takes the focus, unless the error
 * names a field of the form, which takes it instead (placeServerErrors).
 */
export function SaveErrors({ error, fields, conflictMessage, failedMessage }: SaveErrorsProps) {
  const { token } = theme.useToken();
  const style = { marginBottom: token.marginMD };
  if (error === null) {
    return null;
  }
  let alerts: ReactNode = refusalAlert(error, conflictMessage, style);
  const onForm =
    error instanceof ServerValidationError &&
    error.fields.some(({ field }) => fields.includes(field));
  if (alerts === null && error instanceof ServerValidationError) {
    alerts = error.fields
      .filter(({ field }) => !fields.includes(field))
      .map(({ field, message, reconciliation_id: reconciliationId }) => (
        <Alert
          key={`${field}-${reconciliationId ?? ''}`}
          type="error"
          showIcon
          style={style}
          title={message}
          description={
            reconciliationId === undefined ? undefined : (
              <BankReconciliationLink id={reconciliationId} />
            )
          }
        />
      ));
  }
  alerts ??= <Alert type="error" showIcon style={style} title={failedMessage} />;
  return <FailureMessage failure={onForm ? undefined : error}>{alerts}</FailureMessage>;
}
