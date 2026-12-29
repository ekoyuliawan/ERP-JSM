import {
  type WindowSize,
  cellPaddingInlineAt,
  compactRowsThemeAt,
  contentThemeAt,
  lineGridThemeAt,
  listWidthsAt,
  windowQueries,
} from '../theme';
import { useMediaQuery } from './useMediaQuery';

/**
 * The hook of a theme, or a part of one, that follows the size of the window. One theme is made per size: AntD works
 * its styles out anew for each object it is given.
 */
function sizedHook<Sized>(themeAt: (size: WindowSize) => Sized) {
  const themes = new Map<string, Sized>();
  return function useSized(): Sized {
    const size: WindowSize = {
      short: useMediaQuery(windowQueries.short),
      below1240: useMediaQuery(windowQueries.below1240),
      below1366: useMediaQuery(windowQueries.below1366),
      from1680: useMediaQuery(windowQueries.from1680),
    };
    const key = JSON.stringify(size);
    const theme = themes.get(key) ?? themeAt(size);
    themes.set(key, theme);
    return theme;
  };
}

/** The theme of the application for the window as it is now. */
export const useContentTheme = sizedHook(contentThemeAt);

/** The theme of a document's line grid. */
export const useLineGridTheme = sizedHook(lineGridThemeAt);

/** How wide the columns of a list are. */
export const useListWidths = sizedHook(listWidthsAt);

/** What a cell of a table keeps at its sides. */
export const useCellPaddingInline = sizedHook(cellPaddingInlineAt);

/** The theme of a list whose rows the User set closer. */
export const useCompactRowsTheme = sizedHook(compactRowsThemeAt);
