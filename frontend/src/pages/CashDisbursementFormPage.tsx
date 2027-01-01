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
import { cashDisbursementFormApi } from '../hooks/useCashDisbursements';
import type {
  CashMovementFormOptions,
  CashDisbursement,
  CashDisbursementInput,
} from '../lib/api/client';
import {
  type CashDisbursementValues,
  cashDisbursementFields,
  cashDisbursementInput,
  cashDisbursementSchema,
  cashDisbursementValues,
  emptyLine,
  newCashDisbursementValues,
} from '../lib/cashDisbursementForm';
import { messages } from '../lib/messages';
import { cashDisbursements } from '../lib/sourceDocuments';

const text = messages.cashDisbursements;
const editRoute = getRouteApi('/shell/cash-bank/disbursements/$cashDisbursementId/edit');

type PartProps = DocumentPartProps<
  CashDisbursement,
  CashMovementFormOptions,
  CashDisbursementValues
>;

function DisbursementHeader(props: PartProps) {
  const { form, idPrefix } = props;
  return (
    <CashMovementHeader
      {...props}
      text={text}
      counterparty={
        <TextField
          control={form.control}
          idPrefix={idPrefix}
          name="payee"
          label={text.payeeLabel}
        />
      }
    />
  );
}

const columns = cashMovementColumns<CashDisbursementValues>(text);

/** The total that leaves the Rekening Kas/Bank, in the bar. */
function NetTotal(props: PartProps) {
  return <CashMovementNetTotal {...props} text={text} positiveSide="DEBIT" />;
}

const cashDisbursementForm: DocumentFormDeclaration<
  CashDisbursement,
  CashMovementFormOptions,
  CashDisbursementValues,
  CashDisbursementInput
> = {
  document: cashDisbursements,
  text,
  idPrefix: 'cash-disbursement',
  fetchOptions: cashDisbursementFormApi.fetchOptions,
  create: cashDisbursementFormApi.create,
  update: cashDisbursementFormApi.update,
  resolver: (currency) => zodResolver(cashDisbursementSchema(currency)),
  defaults: (current, day) =>
    current === undefined ? newCashDisbursementValues(day) : cashDisbursementValues(current),
  fields: cashDisbursementFields,
  toInput: cashDisbursementInput,
  emptyLine,
  held: (current) => [
    current.cash_account,
    ...current.lines.flatMap((line) => [line.account, line.cost_center]),
  ],
  focusFirstEmpty: ['cash_account_id', 'document_date'],
  useStanding: ({ form }) => useCashMovementStanding(form, 'DEBIT', text),
  dropsBlankLines: true,
  needsLine: { field: 'account_id', message: text.accountRequired },
  Header: DisbursementHeader,
  framed: { columns, Total: NetTotal },
};

export function NewCashDisbursementPage() {
  return <DocumentFormPage form={cashDisbursementForm} />;
}

export function EditCashDisbursementPage() {
  const { cashDisbursementId } = editRoute.useParams();
  return <DocumentFormPage form={cashDisbursementForm} id={cashDisbursementId} />;
}
