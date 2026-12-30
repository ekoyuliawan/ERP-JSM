import type { Control, FieldPathByValue, FieldValues } from 'react-hook-form';

import { type CollectedPreview, fakturPajakCode } from '../lib/vatCollector';
import { CheckboxField, CheckboxRoom } from './CheckboxField';

/**
 * PPN dipungut Pelanggan, on a bill with PPN of a Pelanggan who collects it, or one already chosen
 * for another: the User may undo it.
 */
export function PpnCollectedChoice<Values extends FieldValues>({
  control,
  name,
  idPrefix,
  preview: { collector, hasPpn, collected },
  text,
}: {
  control: Control<Values>;
  name: FieldPathByValue<Values, boolean | null>;
  idPrefix: string;
  preview: CollectedPreview;
  text: { ppnCollectedChoiceLabel: string; fakturCodeNote: (code: string) => string };
}) {
  if (collector === 'NONE' && !collected) {
    return null;
  }
  if (!hasPpn) {
    return <CheckboxRoom />;
  }
  const code = fakturPajakCode(collector);
  return (
    <CheckboxField
      control={control}
      idPrefix={idPrefix}
      name={name}
      label={text.ppnCollectedChoiceLabel}
      checked={collected}
      beside
      note={collected && code !== undefined ? text.fakturCodeNote(code) : undefined}
    />
  );
}
