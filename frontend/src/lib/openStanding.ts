import { messages } from './messages';
import { compareAmounts, formatAmount, subtractAmounts } from './money';

const text = messages.documentForm;

interface OpenStandingOf<Open extends { id: string }, Line> {
  lines: readonly Line[];
  /** The documents open on the date; none while the list is not in, and then nothing is judged. */
  open: readonly Open[] | undefined;
  idOf: (line: Line) => string;
  nameOf: (line: Line) => string;
  /** What a line leaves of its document; below 0 when it pays more than is left. */
  remainingOf: (open: Open, line: Line) => string;
  minorUnit: number;
}

/**
 * What Ajukan refuses on the rows of a payment, for the bar to name: a document no longer open on
 * the date, before one paid more than is left. `left` is what each line of an open one leaves.
 */
export function openStanding<Open extends { id: string }, Line>({
  lines,
  open,
  idOf,
  nameOf,
  remainingOf,
  minorUnit,
}: OpenStandingOf<Open, Line>): { left: readonly string[]; lacking: string | undefined } {
  const closed: string[] = [];
  const judged: { name: string; left: string }[] = [];
  for (const line of open === undefined ? [] : lines) {
    const found = open?.find(({ id }) => id === idOf(line));
    if (found === undefined) {
      closed.push(nameOf(line));
    } else {
      judged.push({ name: nameOf(line), left: remainingOf(found, line) });
    }
  }
  const over = judged.filter(({ left }) => compareAmounts(left, '0') < 0);
  const [first] = over;
  let lacking: string | undefined;
  if (closed.length > 0) {
    lacking =
      closed.length === 1 ? text.lineNotOpen(closed[0] ?? '') : text.linesNotOpen(closed.length);
  } else if (first !== undefined) {
    const excess = formatAmount(subtractAmounts('0', first.left), minorUnit);
    lacking = text.lineOver(first.name, excess, over.length - 1);
  }
  return { left: judged.map(({ left }) => left), lacking };
}
