import { type Control, useWatch } from 'react-hook-form';

import type { NominalValues } from '../lib/documentForm';
import { parseAmount } from '../lib/money';
import { TotalFigure } from './DocumentTotals';

/** The Nominal as the Total in the bar, as the document's page leads with it. */
export function NominalTotal({
  control,
  idPrefix,
  label,
  minorUnit,
}: {
  control: Control<NominalValues>;
  idPrefix: string;
  label: string;
  minorUnit: number;
}) {
  const amount = useWatch({ control, name: 'amount' });
  return (
    <TotalFigure
      id={`${idPrefix}-total`}
      label={label}
      amount={parseAmount(amount) ?? '0'}
      minorUnit={minorUnit}
    />
  );
}
