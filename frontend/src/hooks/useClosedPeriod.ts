import { messages } from '../lib/messages';
import { isDate } from '../lib/dates';
import { shortMonthYear } from '../lib/months';
import { useMe } from './useAuth';

/**
 * What is said of a date before the first Periode Fiskal still open, and nothing of any other. The
 * server still decides: a period may have closed since /me was read.
 */
export function useClosedPeriod() {
  const openSince = useMe().data?.open_since;
  return (date: string) =>
    openSince !== undefined && isDate(date) && date < openSince
      ? messages.date.periodClosed(shortMonthYear(openSince))
      : undefined;
}
