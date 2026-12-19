import { Alert, theme } from 'antd';

import { ServerValidationError } from '../lib/api/errors';
import { BankReconciliationLink } from './BankReconciliationLink';
import { refusalAlert } from './RefusalAlert';

interface SaveErrorsProps {
  error: Error | null;
  /** Fields the form shows its own errors on; server errors on any other field show here. */
  fields: readonly string[];
  conflictMessage: string;
  failedMessage: string;
}

/** Why a save failed, shown above the form it belongs to. */
export function SaveErrors({ error, fields, conflictMessage, failedMessage }: SaveErrorsProps) {
  const { token } = theme.useToken();
  const style = { marginBottom: token.marginMD };
  if (error === null) {
    return null;
  }
  const refusal = refusalAlert(error, conflictMessage, style);
  if (refusal !== null) {
    return refusal;
  }
  if (error instanceof ServerValidationError) {
    return error.fields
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
  return <Alert type="error" showIcon style={style} title={failedMessage} />;
}
