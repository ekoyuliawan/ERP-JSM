import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Form, Input, theme } from 'antd';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { TextField } from '../components/TextField';
import { taxCodeApi, useTaxCodes } from '../hooks/useTaxCodes';
import type { CreateTaxCodeRequest, TaxCode, UpdateTaxCodeRequest } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  type TaxCodeValues,
  createTaxCodeRequest,
  dppOf,
  newTaxCodeSchema,
  taxCodeChangeSchema,
  taxCodeDefaults,
  taxCodeFields,
  updateTaxCodeRequest,
} from '../lib/taxCodeForm';
import { percentOfRate } from '../lib/taxRate';

const text = messages.taxCodes;
const route = getRouteApi('/shell/finance/tax-codes');

/** The name, then the DPP ratio and rates: typed on a new Tax Code, shown locked on a change. */
function TaxCodeFields({ form: { control }, record }: MasterFieldsProps<TaxCode, TaxCodeValues>) {
  const { token } = theme.useToken();
  const name = (
    <TextField control={control} idPrefix="tax-code" name="name" label={text.nameLabel} required />
  );
  if (record !== undefined) {
    return (
      <>
        {name}
        <Flex gap={token.marginSM}>
          <Form.Item label={text.dppLabel} htmlFor="tax-code-dpp">
            <Input id="tax-code-dpp" value={dppOf(record)} disabled />
          </Form.Item>
          <Form.Item label={text.ppnRateLabel} htmlFor="tax-code-ppn">
            <Input id="tax-code-ppn" value={percentOfRate(record.ppn_rate)} disabled />
          </Form.Item>
          <Form.Item label={text.pph23RateLabel} htmlFor="tax-code-pph23">
            <Input id="tax-code-pph23" value={percentOfRate(record.pph23_rate)} disabled />
          </Form.Item>
        </Flex>
        <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.ruleFixed}</p>
      </>
    );
  }
  return (
    <>
      {name}
      <Flex gap={token.marginSM}>
        <TextField
          control={control}
          idPrefix="tax-code"
          name="dpp_numerator"
          label={text.dppNumeratorLabel}
          required
        />
        <TextField
          control={control}
          idPrefix="tax-code"
          name="dpp_denominator"
          label={text.dppDenominatorLabel}
          required
        />
      </Flex>
      <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.dppHelp}</p>
      <Flex gap={token.marginSM}>
        <TextField
          control={control}
          idPrefix="tax-code"
          name="ppn_rate"
          label={text.ppnRateLabel}
          required
        />
        <TextField
          control={control}
          idPrefix="tax-code"
          name="pph23_rate"
          label={text.pph23RateLabel}
          required
        />
      </Flex>
      <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.ruleLater}</p>
    </>
  );
}

const taxCodes: MasterRecordDeclaration<
  TaxCode,
  TaxCodeValues,
  CreateTaxCodeRequest,
  Omit<UpdateTaxCodeRequest, 'version'>
> = {
  entity: 'taxCodes',
  api: taxCodeApi,
  text,
  permissions: 'tax_code',
  idPrefix: 'tax-code',
  searchable: false,
  codeLocked: true,
  columns: [
    { key: 'dpp', title: text.dppLabel, width: 'reference', render: dppOf },
    {
      key: 'ppn',
      title: text.ppnColumn,
      width: 'count',
      align: 'right',
      render: ({ ppn_rate }) => text.percent(percentOfRate(ppn_rate)),
    },
    {
      key: 'pph23',
      title: text.pph23Column,
      width: 'count',
      align: 'right',
      render: ({ pph23_rate }) => text.percent(percentOfRate(pph23_rate)),
    },
  ],
  resolver: (record) => zodResolver(record === undefined ? newTaxCodeSchema : taxCodeChangeSchema),
  defaults: taxCodeDefaults,
  fields: taxCodeFields,
  toCreate: createTaxCodeRequest,
  toUpdate: updateTaxCodeRequest,
  Fields: TaxCodeFields,
};

export function TaxCodesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <MasterRecordPage
      master={taxCodes}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useTaxCodes(search)}
    />
  );
}
