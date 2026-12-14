import type { ErrorCode, FieldError, PendingDocument } from './client';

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

/**
 * A Fiscal Period to close still holds documents waiting to be posted on a date in it, counted
 * per kind of document.
 */
export class FiscalPeriodHasPendingDocumentsError extends Error {
  readonly documents: PendingDocument[];

  constructor(documents: PendingDocument[]) {
    super('Periode Fiskal masih memuat dokumen yang menunggu posting');
    this.name = 'FiscalPeriodHasPendingDocumentsError';
    this.documents = documents;
  }
}

/** The change would leave an Account unfit for the event code it is mapped to. */
export class AccountMappedError extends Error {
  constructor() {
    super('Akun sedang dipakai di Pemetaan Akun');
    this.name = 'AccountMappedError';
  }
}

/** The AR_TRADE mapping cannot move: its Account already has Journal Entry lines (ADR 0013). */
export class AccountMappingLockedError extends Error {
  constructor() {
    super('Pemetaan Piutang Usaha terkunci');
    this.name = 'AccountMappingLockedError';
  }
}

/** A report or close needs an Account Mapping no one has made yet. */
export class AccountMappingMissingError extends Error {
  constructor() {
    super('Pemetaan Akun belum ditunjuk');
    this.name = 'AccountMappingMissingError';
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
  problem:
    { code?: ErrorCode; errors?: FieldError[]; pending_documents?: PendingDocument[] } | undefined,
  subject: string,
): Error {
  switch (response.status) {
    case 403:
      return new PermissionDeniedError();
    case 404:
      return new NotFoundError();
    case 409:
      switch (problem?.code) {
        case 'FISCAL_PERIOD_OUT_OF_ORDER':
          return new FiscalPeriodOutOfOrderError();
        case 'FISCAL_PERIOD_HAS_PENDING_DOCUMENTS':
          return new FiscalPeriodHasPendingDocumentsError(problem.pending_documents ?? []);
        case 'ACCOUNT_MAPPED':
          return new AccountMappedError();
        case 'ACCOUNT_MAPPING_MISSING':
          return new AccountMappingMissingError();
        case 'ACCOUNT_MAPPING_LOCKED':
          return new AccountMappingLockedError();
        default:
          return new VersionConflictError();
      }
    case 422:
      return new ServerValidationError(problem?.errors ?? []);
    default:
      return new Error(`Status ${subject} tidak dikenali: ${String(response.status)}`);
  }
}
