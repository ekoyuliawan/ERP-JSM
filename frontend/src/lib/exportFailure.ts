import {
  PermissionDeniedError,
  ReceivableSubledgerMismatchError,
  ServerValidationError,
} from './api/errors';
import { messages } from './messages';
import { receivableMismatchMessage } from './receivableMismatch';

/** Why the server refused the file, as far as the User can act on it; "" for any other failure. */
function refusal(error: Error): string {
  if (error instanceof ServerValidationError) {
    return error.fields.map((f) => f.message).join('; ');
  }
  if (error instanceof ReceivableSubledgerMismatchError) {
    return receivableMismatchMessage(error.mismatch);
  }
  if (error instanceof PermissionDeniedError) {
    return messages.noPermission;
  }
  return '';
}

/** What to say of an export that failed. */
export function exportFailure(error: Error): string {
  const reason = refusal(error);
  return reason === '' ? messages.reports.exportFailed : messages.reports.exportRejected(reason);
}
