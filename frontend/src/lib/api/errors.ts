import type { FieldError } from './client';

/** The server refused the request: the User's Permissions changed after /me was loaded. */
export class PermissionDeniedError extends Error {
  constructor() {
    super('Tidak memiliki Permission');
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

export class ServerValidationError extends Error {
  readonly fields: FieldError[];

  constructor(fields: FieldError[]) {
    super('Input ditolak server');
    this.name = 'ServerValidationError';
    this.fields = fields;
  }
}
