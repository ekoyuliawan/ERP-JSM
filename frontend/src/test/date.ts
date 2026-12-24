import type userEvent from '@testing-library/user-event';

/**
 * Replaces what an isian tanggal holds with `typed` (hari, bulan, tahun, e.g. "1/12/2026") and
 * accepts it with Enter, which leaves the focus there and sends no form.
 */
export async function typeDate(
  user: ReturnType<typeof userEvent.setup>,
  input: HTMLElement,
  typed: string,
) {
  await user.clear(input);
  await user.type(input, `${typed}{Enter}`);
}
