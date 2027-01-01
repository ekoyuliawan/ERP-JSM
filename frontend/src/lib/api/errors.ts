import {
  type AccrualReversalRef,
  type ErrorCode,
  type FieldError,
  type PendingDocument,
  type ReceivableMismatch,
  UnauthenticatedError,
} from './client';
import { messages } from '../messages';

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

/** A control account's mapping cannot move: its Account already has Journal Entry lines (ADR 0013). */
export class AccountMappingLockedError extends Error {
  constructor() {
    super('Pemetaan akun kontrol terkunci');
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

/** The receivables of the Customers do not add up to the balance of Piutang Usaha: no Neraca. */
export class ReceivableSubledgerMismatchError extends Error {
  readonly mismatch: ReceivableMismatch;

  constructor(mismatch: ReceivableMismatch) {
    super('Piutang per Pelanggan tidak sama dengan saldo Piutang Usaha');
    this.name = 'ReceivableSubledgerMismatchError';
    this.mismatch = mismatch;
  }
}

/** A Buku Besar was posted to while its pages were being collected for paper. */
export class LedgerChangedError extends Error {
  constructor() {
    super('Buku Besar berubah selagi dikumpulkan');
    this.name = 'LedgerChangedError';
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

/** The journal already has an accrual reversal that is not voided, which `existing` names. */
export class AccrualReversalExistsError extends Error {
  readonly existing: AccrualReversalRef;

  constructor(existing: AccrualReversalRef) {
    super('Sudah ada pembalikan');
    this.name = 'AccrualReversalExistsError';
    this.existing = existing;
  }
}

/**
 * The server refused the request for a reason the UI has no message of its own for, e.g. a
 * Journal Entry that was already reversed. Shown as a refusal with the server's reason, never as
 * a version conflict.
 */
export class RequestRejectedError extends Error {
  readonly detail: string | undefined;

  constructor(detail: string | undefined) {
    super(messages.rejected);
    this.name = 'RequestRejectedError';
    this.detail = detail;
  }
}

interface ProblemBody {
  code?: ErrorCode;
  detail?: string;
  errors?: FieldError[];
  pending_documents?: PendingDocument[];
  receivable_mismatch?: ReceivableMismatch;
  accrual_reversal?: AccrualReversalRef;
}

type ErrorOfProblem = (problem: ProblemBody, fallback: () => Error) => Error;

const validation: ErrorOfProblem = (problem) => new ServerValidationError(problem.errors ?? []);
const rejection: ErrorOfProblem = (problem) => new RequestRejectedError(problem.detail);
const unexpected: ErrorOfProblem = (_problem, fallback) => fallback();

/**
 * The error the UI reacts to for each code of the API. Keyed by every ErrorCode of the OpenAPI
 * contract, so a code added there fails `tsc` until it is mapped here.
 */
export const errorOfCode: Readonly<Record<ErrorCode, ErrorOfProblem>> = {
  INVALID_REQUEST: unexpected,
  VALIDATION_FAILED: validation,
  NOT_FOUND: () => new NotFoundError(),
  INTERNAL_ERROR: unexpected,
  UNAUTHENTICATED: () => new UnauthenticatedError(),
  INVALID_CREDENTIALS: unexpected,
  PERMISSION_DENIED: () => new PermissionDeniedError(),
  ORIGIN_REJECTED: () => new PermissionDeniedError(),
  // Reading /me again, as for any refusal, is what brings up the forced change of password.
  PASSWORD_CHANGE_REQUIRED: () => new PermissionDeniedError(),
  COMPANY_SETTINGS_VERSION_CONFLICT: () => new VersionConflictError(),
  VERSION_CONFLICT: () => new VersionConflictError(),
  FISCAL_PERIOD_OUT_OF_ORDER: () => new FiscalPeriodOutOfOrderError(),
  JOURNAL_UNBALANCED: validation,
  ACCOUNT_NOT_POSTABLE: validation,
  DIMENSION_REQUIRED: validation,
  FISCAL_PERIOD_CLOSED: validation,
  CURRENCY_NOT_SUPPORTED: validation,
  JOURNAL_ENTRY_NOT_REVERSIBLE: rejection,
  FISCAL_PERIOD_HAS_PENDING_DOCUMENTS: (problem) =>
    new FiscalPeriodHasPendingDocumentsError(problem.pending_documents ?? []),
  ACCOUNT_MAPPED: () => new AccountMappedError(),
  ACCOUNT_MAPPING_MISSING: () => new AccountMappingMissingError(),
  ACCOUNT_MAPPING_LOCKED: () => new AccountMappingLockedError(),
  CONTROL_ACCOUNT: validation,
  DOCUMENT_RECONCILED: validation,
  CASH_BALANCE_NEGATIVE: validation,
  DOCUMENT_SETTLED: validation,
  WITHHOLDING_CERTIFICATE_RECEIVED: validation,
  WITHHOLDING_CERTIFICATE_ISSUED: validation,
  WITHHOLDING_CERTIFICATE_CORRECTED: validation,
  WITHHOLDING_CORRECTION_RECEIVED: validation,
  CUSTOMER_CREDIT_INSUFFICIENT: validation,
  CUSTOMER_CREDIT_USED: validation,
  VENDOR_DEPOSIT_USED: validation,
  CUSTOMER_DEPOSIT_USED: validation,
  CREDIT_NOTE_LINE_EXCEEDED: validation,
  CREDIT_NOTE_TAX_INCOMPLETE: validation,
  APPROVAL_REQUIRED: validation,
  POSTING_OWN_SUBMISSION: validation,
  APPROVAL_OWN_SUBMISSION: validation,
  APPROVAL_NOT_REQUIRED: validation,
  ACCRUAL_REVERSAL_EXISTS: (problem, fallback) =>
    problem.accrual_reversal === undefined
      ? fallback()
      : new AccrualReversalExistsError(problem.accrual_reversal),
  ACCRUAL_REVERSAL_MISMATCH: validation,
  ACCRUAL_REVERSAL_NOT_ALLOWED: validation,
  RECEIVABLE_SUBLEDGER_MISMATCH: (problem, fallback) =>
    problem.receivable_mismatch === undefined
      ? fallback()
      : new ReceivableSubledgerMismatchError(problem.receivable_mismatch),
};

function isErrorCode(code: string): code is ErrorCode {
  return Object.hasOwn(errorOfCode, code);
}

/**
 * Turns a failed API response into the error the UI reacts to, so every hook maps the
 * problem codes the same way. `subject` names what was requested, for unexpected failures.
 */
export function failureOf(
  response: Response,
  problem: ProblemBody | undefined,
  subject: string,
): Error {
  const fallback = () => new Error(`Status ${subject} tidak dikenali: ${String(response.status)}`);
  // A Posting Engine rejection answers 422 with its first violation's code (which may be one
  // that has a status of its own elsewhere, e.g. ACCOUNT_MAPPING_MISSING): it lists every field.
  if (response.status === 422) {
    return validation(problem ?? {}, fallback);
  }
  const code: string | undefined = problem?.code;
  if (problem !== undefined && code !== undefined && isErrorCode(code)) {
    return errorOfCode[code](problem, fallback);
  }
  // No code this frontend knows, e.g. a server newer than it.
  switch (response.status) {
    case 403:
      return new PermissionDeniedError();
    case 404:
      return new NotFoundError();
    case 409:
      return new RequestRejectedError(problem?.detail);
    default:
      return fallback();
  }
}

/** One answer of the typed API client: its body on success, its problem otherwise. */
export interface ApiResult<Data> {
  data?: Data;
  error?: ProblemBody;
  response: Response;
}

/** The body of a successful answer, or the failure the UI reacts to. */
export function unwrap<Data>({ data, error, response }: ApiResult<Data>, subject: string): Data {
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, subject);
}

/** Nothing for an answer without a body (204), or the failure the UI reacts to. */
export function unwrapEmpty({ error, response }: ApiResult<unknown>, subject: string): void {
  if (response.status !== 204) {
    throw failureOf(response, error, subject);
  }
}
