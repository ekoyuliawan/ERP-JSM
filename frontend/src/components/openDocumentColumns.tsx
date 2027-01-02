import type { FunctionComponent } from 'react';

import type { Currency } from '../lib/api/client';
import { ColumnSum } from './ColumnSum';
import type { PickColumn } from './PickGrid';

/** What these columns need of what every cell is given. */
interface Listed<Candidate> {
  currency: Currency;
  /** Whether the list is in: without it there is no count or sum of it. */
  isListed: boolean;
  candidates: readonly Candidate[];
}

type CellOf<Shared, Row> = FunctionComponent<Shared & { row: Row; no: number }>;

/**
 * The columns a grid of open documents begins with, such as the open invoices of a Penerimaan: the
 * document, counted at the foot, when it falls due, and what is left of it, summed at the foot.
 */
export function openDocumentColumns<Candidate, Shared extends Listed<Candidate>, Row>({
  name,
  due,
  outstanding,
}: {
  name: {
    title: string;
    Cell: CellOf<Shared, Row>;
    count: (length: number) => string;
    roomy?: boolean;
  };
  due: { title: string; Cell: CellOf<Shared, Row> };
  outstanding: {
    title: string;
    Cell: CellOf<Shared, Row>;
    sumLabel: string;
    total: (candidates: readonly Candidate[]) => string;
  };
}): PickColumn<Shared, Row>[] {
  return [
    {
      key: 'name',
      title: name.title,
      holds: 'name',
      roomy: name.roomy === true,
      Cell: name.Cell,
      Foot: ({ candidates, isListed }) => (isListed ? name.count(candidates.length) : null),
    },
    { key: 'due', title: due.title, holds: 'date', Cell: due.Cell },
    {
      key: 'outstanding',
      title: outstanding.title,
      holds: 'amount',
      reads: true,
      Cell: outstanding.Cell,
      Foot: ({ candidates, currency, isListed }) =>
        isListed && (
          <ColumnSum
            label={outstanding.sumLabel}
            amount={outstanding.total(candidates)}
            currency={currency}
          />
        ),
    },
  ];
}
