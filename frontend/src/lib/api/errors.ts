import type { ErrorCode, FieldError } from './client';

/** The server refused the request: the User's Permissions changed after /me was loaded. */
export class PermissionDeniedError extends Error {
  constructor() {
    super('Tidak memiliki Izin');
    this.name = 'PermissionDeniedError';
  }
}

/** The record was saved by someone else after the version this change was based on. */
export class VersionConflictError extends Error {
  constructor() {
    super('Data sudah diubah orang lain');
    this.name = 'VersionConflictError';
  }
}

/** A Fiscal Period close or reopen broke the order periods are closed in. */
export class FiscalPeriodOutOfOrderError extends Error {
  constructor() {
    super('Urutan tutup/buka Periode Fiskal dilanggar');
    this.name = 'FiscalPeriodOutOfOrderError';
  }
}

/** What the request named does not exist, e.g. a deleted draft. */
export class NotFoundError extends Error {
  constructor() {
    super('Tidak ditemukan');
    this.name = 'NotFoundError';
  }
}

export class ServerValidationError extends Error {
  readonly fields: FieldError[];

  constructor(fields: FieldError[]) {
    super('Input ditolak server');
    this.name = 'ServerValidationError';
    this.fields = fields;
  }
}

/**
 * Turns a failed API response into the error the UI reacts to, so every hook maps the
 * shared statuses the same way. `subject` names what was requested, for unexpected statuses.
 */
export function failureOf(
  response: Response,
  problem: { code?: ErrorCode; errors?: FieldError[] } | undefined,
  subject: string,
): Error {
  switch (response.status) {
    case 403:
      return new PermissionDeniedError();
    case 404:
      return new NotFoundError();
    case 409:
      return problem?.code === 'FISCAL_PERIOD_OUT_OF_ORDER'
        ? new FiscalPeriodOutOfOrderError()
        : new VersionConflictError();
    case 422:
      return new ServerValidationError(problem?.errors ?? []);
    default:
      return new Error(`Status ${subject} tidak dikenali: ${String(response.status)}`);
  }
}
