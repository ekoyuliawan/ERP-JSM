import { messages } from '../lib/messages';
import { DocumentTotals } from './DocumentTotals';

const text = messages.cashTransfers;

interface CashTransferFlowsProps {
  /** What leaves the Rekening asal, and what the Rekening tujuan receives, as exact decimals. */
  outflow: string;
  inflow: string;
  minorUnit: number;
}

/** What a Transfer Kas/Bank takes from its Rekening asal and gives its Rekening tujuan. */
export function CashTransferFlows({ outflow, inflow, minorUnit }: CashTransferFlowsProps) {
  return (
    <DocumentTotals
      rows={[
        { id: 'cash-transfer-outflow', label: text.outflowLabel, amount: outflow },
        { id: 'cash-transfer-inflow', label: text.inflowLabel, amount: inflow },
      ]}
      minorUnit={minorUnit}
    />
  );
}
