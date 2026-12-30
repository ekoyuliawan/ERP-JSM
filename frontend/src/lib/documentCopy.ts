import type { Ref } from './documentForm';
import { messages } from './messages';

/**
 * What a copy of a document leaves empty because its form no longer offers it, gathered as the
 * copy is made: `idIfOffered` gives each ref's id or "", and `emptied` names what was lost.
 * `labels` are the fields by kind, in the order of the form's columns.
 */
export function lostRefs(labels: readonly string[]) {
  // Each record no longer offered, with the lines that lose it.
  const lost = new Map<string, { label: string; ref: Ref; lines: number[] }>();
  const inOrder = () =>
    [...lost.values()].sort((a, b) => labels.indexOf(a.label) - labels.indexOf(b.label));
  return {
    idIfOffered: (
      offered: readonly { id: string }[],
      label: string,
      ref: Ref | undefined,
      line: number,
    ): string => {
      if (ref === undefined || offered.some(({ id }) => id === ref.id)) {
        return ref?.id ?? '';
      }
      const entry = lost.get(ref.id) ?? { label, ref, lines: [] };
      entry.lines.push(line);
      lost.set(ref.id, entry);
      return '';
    },
    emptied: (said: (label: string, name: string, lines: string) => string) =>
      inOrder().map(({ label, ref, lines }) =>
        said(label, messages.documentForm.refLabel(ref.code, ref.name), lines.join(', ')),
      ),
    /** The lines that lose their `label`, in order. */
    linesLosing: (label: string) =>
      inOrder()
        .filter((entry) => entry.label === label)
        .flatMap(({ lines }) => lines)
        .sort((a, b) => a - b),
  };
}
