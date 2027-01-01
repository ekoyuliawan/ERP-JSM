import { Alert } from 'antd';
import type { CSSProperties, ReactElement } from 'react';

import {
  PermissionDeniedError,
  RequestRejectedError,
  VersionConflictError,
} from '../lib/api/errors';
import { messages } from '../lib/messages';
import { asSentence } from '../lib/serverErrors';

/**
 * The server's refusal of a change that the form cannot place on a field: a version conflict, a
 * Permission the User no longer holds, or a refusal the UI has no message of its own for, shown
 * with the server's reason. Null when the error is none of these.
 */
export function refusalAlert(
  error: Error,
  conflictMessage: string,
  style: CSSProperties,
): ReactElement | null {
  if (error instanceof VersionConflictError) {
    return <Alert type="warning" showIcon style={style} title={conflictMessage} />;
  }
  if (error instanceof PermissionDeniedError) {
    return <Alert type="error" showIcon style={style} title={messages.noPermission} />;
  }
  if (error instanceof RequestRejectedError) {
    return (
      <Alert
        type="error"
        showIcon
        style={style}
        title={messages.rejected}
        description={error.detail === undefined ? undefined : asSentence(error.detail)}
      />
    );
  }
  return null;
}
