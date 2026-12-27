import { Flex, theme } from 'antd';
import type { Control, FieldPathByValue, FieldValues } from 'react-hook-form';

import { TextField } from './TextField';

interface TaxIdentityFieldsProps<Values extends FieldValues> {
  control: Control<Values>;
  /** Makes the inputs' ids unique on the page, e.g. "customer". */
  idPrefix: string;
  names: {
    npwp: FieldPathByValue<Values, string>;
    nitku: FieldPathByValue<Values, string>;
  };
  text: { npwpLabel: string; npwpHelp: string; nitkuLabel: string; nitkuHelp: string };
}

/** The NPWP and NITKU of a party, side by side, with what each takes. */
export function TaxIdentityFields<Values extends FieldValues>({
  control,
  idPrefix,
  names,
  text,
}: TaxIdentityFieldsProps<Values>) {
  const { token } = theme.useToken();
  return (
    <>
      <Flex gap={token.marginSM}>
        <TextField control={control} idPrefix={idPrefix} name={names.npwp} label={text.npwpLabel} />
        <TextField
          control={control}
          idPrefix={idPrefix}
          name={names.nitku}
          label={text.nitkuLabel}
        />
      </Flex>
      <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>
        {text.npwpHelp} {text.nitkuHelp}
      </p>
    </>
  );
}
