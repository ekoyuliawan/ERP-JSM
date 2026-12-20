import { getRouteApi } from '@tanstack/react-router';
import { Descriptions } from 'antd';

import { CashTransferFlows } from '../components/CashTransferFlows';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CashTransfer } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { cashTransfers } from '../lib/sourceDocuments';

const text = messages.cashTransfers;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/cash-bank/transfers/$cashTransferId');

function TransferFields(transfer: CashTransfer) {
  const minorUnit = transfer.currency.minor_unit;
  const { fee_account: feeAccount, fee_cost_center: feeCostCenter } = transfer;
  return (
    <>
      <Descriptions.Item label={text.sourceLabel}>
        {refLabel(transfer.source_cash_account.code, transfer.source_cash_account.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.destinationLabel}>
        {refLabel(transfer.destination_cash_account.code, transfer.destination_cash_account.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.dateLabel}>
        {formatDate(transfer.document_date)}
      </Descriptions.Item>
      <Descriptions.Item label={text.currencyLabel}>
        {text.currencyValue(transfer.currency.code, transfer.exchange_rate)}
      </Descriptions.Item>
      <Descriptions.Item label={text.amountLabel}>
        {formatAmount(transfer.amount, minorUnit)}
      </Descriptions.Item>
      {transfer.reference !== undefined && (
        <Descriptions.Item label={text.referenceLabel}>{transfer.reference}</Descriptions.Item>
      )}
      {transfer.notes !== undefined && (
        <Descriptions.Item label={text.notesLabel}>{transfer.notes}</Descriptions.Item>
      )}
      {feeAccount !== undefined && (
        <Descriptions.Item label={text.feeAccountLabel}>
          {refLabel(feeAccount.code, feeAccount.name)}
        </Descriptions.Item>
      )}
      {transfer.fee_amount !== undefined && (
        <Descriptions.Item label={text.feeAmountLabel}>
          {formatAmount(transfer.fee_amount, minorUnit)}
        </Descriptions.Item>
      )}
      {feeCostCenter !== undefined && (
        <Descriptions.Item label={text.feeCostCenterLabel}>
          {refLabel(feeCostCenter.code, feeCostCenter.name)}
        </Descriptions.Item>
      )}
      {transfer.fee_bearer !== undefined && (
        <Descriptions.Item label={text.feeBearerLabel}>
          {text.feeBearer[transfer.fee_bearer]}
        </Descriptions.Item>
      )}
    </>
  );
}

function TransferBody(transfer: CashTransfer) {
  return (
    <CashTransferFlows
      outflow={transfer.outflow_amount}
      inflow={transfer.inflow_amount}
      minorUnit={transfer.currency.minor_unit}
      idPrefix="cash-transfer"
    />
  );
}

export function CashTransferPage() {
  const { cashTransferId } = route.useParams();
  return (
    <SourceDocumentPage
      document={cashTransfers}
      id={cashTransferId}
      fields={TransferFields}
      body={TransferBody}
    />
  );
}
