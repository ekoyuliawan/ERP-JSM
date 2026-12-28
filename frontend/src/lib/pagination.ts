/**
 * Whether rows that leave a filtered list empty its last page, so that the list is to step one page
 * back. `total` is the count before they left.
 */
export function emptiesLastPage(
  { page, pageSize, total }: { page: number; pageSize: number; total: number },
  leaving: number,
): boolean {
  return page > 1 && total - leaving <= (page - 1) * pageSize;
}
