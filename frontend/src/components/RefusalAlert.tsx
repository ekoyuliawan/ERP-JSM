import { Alert } from 'antd';
import type { CSSProperties } from 'react';

import { RequestRejectedError, VersionConflictError } from '../lib/api/errors';
import { messages } from '../lib/messages';

interface RefusalAlertProps {
  error: Error;
  conflictMessage: string;
  style: CSSProperties;
}

/**
 * The server's refusal of a change, if it was one the form cannot place on a field: a version
 * conflict, or a refusal the UI has no message of its own for, shown with the server's reason.
 */
export function RefusalAlert({ error, conflictMessage, style }: RefusalAlertProps) {
  if (error instanceof VersionConflictError) {
    return <Alert type="warning" showIcon style={style} title={conflictMessage} />;
  }
  if (error instanceof RequestRejectedError) {
    return (
      <Alert
        type="error"
        showIcon
        style={style}
        title={messages.rejected}
        description={error.detail}
      />
    );
  }
  return null;
}

/** Whether RefusalAlert has something to show for this error. */
export function isRefusal(error: Error): boolean {
  return error instanceof VersionConflictError || error instanceof RequestRejectedError;
}
