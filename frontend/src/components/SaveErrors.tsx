import { Alert, theme } from 'antd';

import { ServerValidationError } from '../lib/api/errors';
import { isRefusal, RefusalAlert } from './RefusalAlert';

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
  if (isRefusal(error)) {
    return <RefusalAlert error={error} conflictMessage={conflictMessage} style={style} />;
  }
  if (error instanceof ServerValidationError) {
    return error.fields
      .filter(({ field }) => !fields.includes(field))
      .map(({ field, message }) => (
        <Alert key={field} type="error" showIcon style={style} title={message} />
      ));
  }
  return <Alert type="error" showIcon style={style} title={failedMessage} />;
}
