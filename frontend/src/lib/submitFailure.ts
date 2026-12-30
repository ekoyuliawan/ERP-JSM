import { UnauthenticatedError } from './api/client';
import {
  NotFoundError,
  PermissionDeniedError,
  RequestRejectedError,
  ServerValidationError,
  VersionConflictError,
} from './api/errors';
import { messages } from './messages';
import { lineOfField } from './serverErrors';

const text = messages.documentList;

/** Why one of the chosen Draf was not submitted, as a sentence without its document. */
export function submitFailureReason(
  error: unknown,
  lineError: (line: number, message: string) => string,
): string {
  if (error instanceof ServerValidationError) {
    return error.fields
      .map(({ field, message }) => {
        const line = lineOfField(field);
        return line === undefined ? message : lineError(line, message);
      })
      .join('; ');
  }
  if (error instanceof VersionConflictError) {
    return text.submitConflict;
  }
  if (error instanceof UnauthenticatedError) {
    return text.submitSessionEnded;
  }
  if (error instanceof PermissionDeniedError) {
    return messages.noPermission;
  }
  if (error instanceof NotFoundError) {
    return text.submitGone;
  }
  if (error instanceof RequestRejectedError) {
    return error.detail ?? messages.rejected;
  }
  return text.submitRefused;
}
