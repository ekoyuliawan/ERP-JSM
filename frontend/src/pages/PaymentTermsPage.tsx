import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, theme } from 'antd';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { TextField } from '../components/TextField';
import { paymentTermApi, usePaymentTerms } from '../hooks/usePaymentTerms';
import type { PaymentTermFields, UpdatePaymentTermRequest } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  type PaymentTermRecord,
  type PaymentTermValues,
  createPaymentTermRequest,
  discountText,
  netText,
  paymentTermDefaults,
  paymentTermFields,
  paymentTermSchema,
  updatePaymentTermRequest,
} from '../lib/paymentTermForm';

const text = messages.paymentTerms;
const route = getRouteApi('/shell/sales/payment-terms');

/** The Net days, then the optional early-payment discount; the name is the master's code. */
function PaymentTermFieldsView({
  form: { control },
  record,
}: MasterFieldsProps<PaymentTermRecord, PaymentTermValues>) {
  const { token } = theme.useToken();
  return (
    <>
      <TextField
        control={control}
        idPrefix="payment-term"
        name="net_days"
        label={text.netDaysLabel}
      />
      <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.netDaysHelp}</p>
      <Flex gap={token.marginSM}>
        <TextField
          control={control}
          idPrefix="payment-term"
          name="discount_percent"
          label={text.discountPercentLabel}
        />
        <TextField
          control={control}
          idPrefix="payment-term"
          name="discount_days"
          label={text.discountDaysLabel}
        />
      </Flex>
      <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.discountHelp}</p>
      {record !== undefined && (
        <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.numbersFixed}</p>
      )}
    </>
  );
}

const paymentTerms: MasterRecordDeclaration<
  PaymentTermRecord,
  PaymentTermValues,
  PaymentTermFields,
  Omit<UpdatePaymentTermRequest, 'version'>
> = {
  entity: 'paymentTerms',
  api: paymentTermApi,
  text,
  permissions: 'payment_term',
  idPrefix: 'payment-term',
  searchable: false,
  // The name is the code and may be corrected; the server keeps it unique.
  codeLocked: false,
  columns: [
    { title: text.codeLabel, dataIndex: 'code', key: 'code' },
    { title: text.netColumn, key: 'net', render: (_, term) => netText(term) },
    { title: text.discountColumn, key: 'discount', render: (_, term) => discountText(term) },
  ],
  resolver: () => zodResolver(paymentTermSchema),
  defaults: paymentTermDefaults,
  fields: paymentTermFields,
  toCreate: createPaymentTermRequest,
  toUpdate: updatePaymentTermRequest,
  Fields: PaymentTermFieldsView,
};

export function PaymentTermsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <MasterRecordPage
      master={paymentTerms}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={usePaymentTerms(search)}
    />
  );
}
