/**
 * What Cetak of a report waits for: nothing goes to paper while the report is loading, and none
 * at all once it could not be loaded or cannot be asked for, such as for an inverted range.
 */
export function printStanding(data: unknown, unavailable: boolean) {
  if (unavailable) {
    return 'withheld' as const;
  }
  return data === undefined ? ('loading' as const) : undefined;
}
