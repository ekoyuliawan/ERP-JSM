import { theme } from 'antd';

import { listCodeMost } from '../theme';
import { useListCellPadding } from './useContentTheme';
import { useTextWidth } from './useTextWidth';

/**
 * How wide the column of codes of a list has to be for `codes`: a number holds its Rekening
 * Kas/Bank's code, which the User writes, and none may run into what stands beside it. 0 while
 * there is none to measure.
 */
export function useCodeRoom(codes: readonly string[]): number {
  const { token } = theme.useToken();
  const cellPadding = useListCellPadding();
  const width = useTextWidth(
    codes,
    `${String(token.fontWeightStrong)} ${String(token.fontSize)}px ${token.fontFamily}`,
  );
  return width === 0 ? 0 : Math.min(listCodeMost, width + 2 * cellPadding + 2);
}
