import { Alert, theme } from 'antd';

import { ServerValidationError } from '../lib/api/errors';
import { lineOfField } from '../lib/serverErrors';
import { isRefusal, RefusalAlert } from './RefusalAlert';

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
  if (isRefusal(error)) {
    return <RefusalAlert error={error} conflictMessage={conflictMessage} style={style} />;
  }
  if (error instanceof ServerValidationError) {
    return (
      <Alert
        type="error"
        showIcon
        style={style}
        title={rejectedMessage}
        description={
          <ul style={{ margin: 0, paddingInlineStart: token.paddingLG }}>
            {error.fields.map(({ field, message }, index) => {
              const line = lineOfField(field);
              // One field may break more than one rule.
              return (
                <li key={`${String(index)}-${field}`}>
                  {line === undefined ? message : lineError(line, message)}
                </li>
              );
            })}
          </ul>
        }
      />
    );
  }
  return <Alert type="error" showIcon style={style} title={failedMessage} />;
}
