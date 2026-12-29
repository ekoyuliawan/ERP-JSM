import type { ThemeConfig } from 'antd';

import { type WindowSize, contentThemeAt, lineGridThemeAt, windowQueries } from '../theme';
import { useMediaQuery } from './useMediaQuery';

/**
 * The hook of a theme that follows the size of the window. One theme is made per size: AntD works
 * its styles out anew for each object it is given.
 */
function themeHook(themeAt: (size: WindowSize) => ThemeConfig) {
  const themes = new Map<string, ThemeConfig>();
  return function useSizedTheme(): ThemeConfig {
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
export const useContentTheme = themeHook(contentThemeAt);

/** The theme of a document's line grid. */
export const useLineGridTheme = themeHook(lineGridThemeAt);
