import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';

import {
  CashMovementHeader,
  CashMovementNetTotal,
  cashMovementColumns,
  useCashMovementStanding,
} from '../components/CashMovementFormParts';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TextField } from '../components/TextField';
import { cashReceiptFormApi } from '../hooks/useCashReceipts';
import type { CashMovementFormOptions, CashReceipt, CashReceiptInput } from '../lib/api/client';
import {
  type CashReceiptValues,
  cashReceiptFields,
  cashReceiptInput,
  cashReceiptSchema,
  cashReceiptValues,
  emptyLine,
  newCashReceiptValues,
} from '../lib/cashReceiptForm';
import { messages } from '../lib/messages';
import { cashReceipts } from '../lib/sourceDocuments';

const text = messages.cashReceipts;
const editRoute = getRouteApi('/shell/cash-bank/receipts/$cashReceiptId/edit');

type PartProps = DocumentPartProps<CashReceipt, CashMovementFormOptions, CashReceiptValues>;

function ReceiptHeader(props: PartProps) {
  const { form, idPrefix } = props;
  return (
    <CashMovementHeader
      {...props}
      text={text}
      counterparty={
        <TextField
          control={form.control}
          idPrefix={idPrefix}
          name="payer"
          label={text.payerLabel}
        />
      }
    />
  );
}

const columns = cashMovementColumns<CashReceiptValues>(text);

/** The total that enters the Rekening Kas/Bank, in the bar. */
function NetTotal(props: PartProps) {
  return <CashMovementNetTotal {...props} text={text} positiveSide="CREDIT" />;
}

const cashReceiptForm: DocumentFormDeclaration<
  CashReceipt,
  CashMovementFormOptions,
  CashReceiptValues,
  CashReceiptInput
> = {
  document: cashReceipts,
  text,
  idPrefix: 'cash-receipt',
  fetchOptions: cashReceiptFormApi.fetchOptions,
  create: cashReceiptFormApi.create,
  update: cashReceiptFormApi.update,
  resolver: (currency) => zodResolver(cashReceiptSchema(currency)),
  defaults: (current, day) =>
    current === undefined ? newCashReceiptValues(day) : cashReceiptValues(current),
  fields: cashReceiptFields,
  toInput: cashReceiptInput,
  emptyLine,
  held: (current) => [
    current.cash_account,
    ...current.lines.flatMap((line) => [line.account, line.cost_center]),
  ],
  focusFirstEmpty: ['cash_account_id', 'document_date'],
  useStanding: ({ form }) => useCashMovementStanding(form, 'CREDIT', text),
  dropsBlankLines: true,
  needsLine: { field: 'account_id', message: text.accountRequired },
  Header: ReceiptHeader,
  framed: { columns, Total: NetTotal },
};

export function NewCashReceiptPage() {
  return <DocumentFormPage form={cashReceiptForm} />;
}

export function EditCashReceiptPage() {
  const { cashReceiptId } = editRoute.useParams();
  return <DocumentFormPage form={cashReceiptForm} id={cashReceiptId} />;
}
