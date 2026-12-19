import { Flex, type TableColumnsType, theme } from 'antd';

import type { CashMovementLine, Me } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { terbilangRupiah } from '../lib/terbilang';
import { type CashMovement, CashMovementLinesTable, type Counterparty } from './CashMovementDetail';
import { PrintedPage } from './PrintedPage';
import { CompanyLetterhead, VoidedStamp } from './PrintedSourceDocument';

/** The words of a printed voucher; each document's print messages hold them under these names. */
export interface CashMovementVoucherText {
  title: string;
  numberLabel: string;
  dateLabel: string;
  cashAccountLabel: string;
  referenceLabel: string;
  notesLabel: string;
  lineNumberLabel: string;
  accountLabel: string;
  costCenterLabel: string;
  descriptionLabel: string;
  debitLabel: string;
  creditLabel: string;
  netTotalLabel: string;
  inWords: (words: string) => string;
  voided: string;
}

function lineColumns(
  text: CashMovementVoucherText,
  minorUnit: number,
): TableColumnsType<CashMovementLine> {
  const amountOn = (line: CashMovementLine, side: CashMovementLine['side']) =>
    line.side === side ? formatAmount(line.amount, minorUnit) : '';
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account }) => messages.documentForm.refLabel(account.code, account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) => cost_center?.code ?? '',
    },
    { title: text.descriptionLabel, dataIndex: 'description', key: 'description' },
    {
      title: text.debitLabel,
      key: 'debit',
      align: 'right',
      render: (_, line) => amountOn(line, 'DEBIT'),
    },
    {
      title: text.creditLabel,
      key: 'credit',
      align: 'right',
      render: (_, line) => amountOn(line, 'CREDIT'),
    },
  ];
}

interface CashMovementVoucherProps<Movement extends CashMovement> {
  movement: Movement;
  company: Me['company'];
  text: CashMovementVoucherText;
  counterparty: Counterparty<Movement>;
  /** Who signs the voucher, left to right. */
  signers: readonly string[];
}

/** The Bukti Kas Keluar or Kas Masuk kept with the movement: A4 portrait, from the posted document. */
export function CashMovementVoucher<Movement extends CashMovement>({
  movement,
  company,
  text,
  counterparty,
  signers,
}: CashMovementVoucherProps<Movement>) {
  const { token } = theme.useToken();
  const minorUnit = movement.currency.minor_unit;
  const { cash_account: cashAccount } = movement;
  const party = counterparty.of(movement);
  const heading = [
    { label: text.numberLabel, value: movement.number ?? movement.draft_code },
    { label: text.dateLabel, value: formatDate(movement.document_date) },
    {
      label: text.cashAccountLabel,
      value: messages.documentForm.refLabel(cashAccount.code, cashAccount.name),
    },
    ...(party === undefined ? [] : [{ label: counterparty.label, value: party }]),
    ...(movement.reference === undefined
      ? []
      : [{ label: text.referenceLabel, value: movement.reference }]),
    ...(movement.notes === undefined ? [] : [{ label: text.notesLabel, value: movement.notes }]),
  ];
  return (
    <PrintedPage orientation="portrait">
      <CompanyLetterhead company={company} />
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {movement.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <dl
        style={{
          display: 'grid',
          gridTemplateColumns: 'auto 1fr',
          columnGap: token.marginSM,
          margin: `${String(token.marginMD)}px 0`,
        }}
      >
        {heading.map(({ label, value }) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd style={{ margin: 0, whiteSpace: 'pre-line' }}>{value}</dd>
          </div>
        ))}
      </dl>
      <CashMovementLinesTable
        movement={movement}
        columns={lineColumns(text, minorUnit)}
        netTotalLabel={text.netTotalLabel}
      />
      {movement.currency.code === 'IDR' && (
        <p style={{ marginTop: token.marginMD, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(movement.net_total))}
        </p>
      )}
      <Flex justify="space-between" gap={token.marginLG} style={{ marginTop: token.marginLG }}>
        {signers.map((role) => (
          <div key={role} style={{ flex: 1, textAlign: 'center' }}>
            <div>{role}</div>
            {/* Room for the signature. */}
            <div style={{ height: 80 }} />
            <div style={{ borderTop: `1px solid ${token.colorText}` }} />
          </div>
        ))}
      </Flex>
    </PrintedPage>
  );
}
