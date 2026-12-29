import { Alert, theme } from 'antd';

import { ServerValidationError } from '../lib/api/errors';
import { refusalAlert } from './RefusalAlert';
import { ViolationList } from './ViolationList';

interface TransitionErrorsProps {
  error: Error | null;
  /** Titles the list of everything that keeps the document from changing status. */
  rejectedMessage: string;
  failedMessage: string;
  conflictMessage: string;
  lineError: (line: number, message: string) => string;
}

/**
 * Why a status change of a document failed. A document the server rejects lists every reason
 * at once, each with the line it is on.
 */
export function TransitionErrors({
  error,
  rejectedMessage,
  failedMessage,
  conflictMessage,
  lineError,
}: TransitionErrorsProps) {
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
    return (
      <Alert
        type="error"
        showIcon
        style={style}
        title={rejectedMessage}
        description={<ViolationList fields={error.fields} lineError={lineError} />}
      />
    );
  }
  return <Alert type="error" showIcon style={style} title={failedMessage} />;
}
