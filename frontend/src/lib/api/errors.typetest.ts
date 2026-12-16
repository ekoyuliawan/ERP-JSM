// Compile-time proof that errorOfCode must map every ErrorCode of the OpenAPI contract: a code
// added to the contract without a mapping fails `tsc -b`. If the lock ever stopped working,
// these @ts-expect-error lines would fail instead.
import type { ErrorCode } from './client';
import { errorOfCode } from './errors';

function withoutOneCode(): Omit<typeof errorOfCode, 'JOURNAL_ENTRY_NOT_REVERSIBLE'> {
  return errorOfCode;
}
// @ts-expect-error a mapping that leaves out JOURNAL_ENTRY_NOT_REVERSIBLE is incomplete
export const incomplete: typeof errorOfCode = withoutOneCode();

// The same lock as seen from the contract: a code the mapping has no entry for.
type WithNewCode = ErrorCode | 'ALLOCATION_EXCEEDS_BALANCE';
// @ts-expect-error a new code without a mapping has no entry in errorOfCode
export const unmapped: Readonly<Record<WithNewCode, unknown>> = errorOfCode;
