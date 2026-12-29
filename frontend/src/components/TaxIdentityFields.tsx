import { Col, Row, theme } from 'antd';
import type { Control, FieldPath, FieldPathByValue, FieldValues } from 'react-hook-form';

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
  /** Fields whose error the NPWP may clear, e.g. a Vendor's PKP (see TextField). */
  npwpRevalidates?: readonly FieldPath<Values>[] | undefined;
}

/** The NPWP and NITKU of a party, side by side, with what each takes. */
export function TaxIdentityFields<Values extends FieldValues>({
  control,
  idPrefix,
  names,
  text,
  npwpRevalidates,
}: TaxIdentityFieldsProps<Values>) {
  const { token } = theme.useToken();
  return (
    <Row gutter={token.marginSM}>
      <Col span={12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name={names.npwp}
          label={text.npwpLabel}
          extra={text.npwpHelp}
          revalidates={npwpRevalidates}
        />
      </Col>
      <Col span={12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name={names.nitku}
          label={text.nitkuLabel}
          extra={text.nitkuHelp}
        />
      </Col>
    </Row>
  );
}
