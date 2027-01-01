import { Table, type TableColumnsType, theme } from 'antd';

import type { CashMovementLine, Me } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, shownAmount } from '../lib/money';
import { runningWords } from '../lib/printRunning';
import { terbilangRupiah } from '../lib/terbilang';
import type { CashMovement, Counterparty } from './CashMovementDetail';
import { wholeClass } from './pageTable';
import { PrintedName, PrintedPage } from './PrintedPage';
import { DueFigure, SignatureRow, VoidedStamp, VoucherHeading } from './PrintedSourceDocument';

/** The words of a printed voucher; each document's print messages hold them under these names. */
export interface CashMovementVoucherText {
  title: string;
  runningTitle: string;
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
    line.side === side ? shownAmount(line.amount, minorUnit) : '';
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      // Only a posted movement is printed, and it names every Akun.
      render: (_, { account }) =>
        account !== undefined && (
          <PrintedName>{messages.documentForm.refLabel(account.code, account.name)}</PrintedName>
        ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      // A code with a dash in it, such as OPS-JKT, is read as one.
      render: (_, { cost_center }) => <span className={wholeClass}>{cost_center?.code}</span>,
    },
    {
      title: text.descriptionLabel,
      key: 'description',
      render: (_, { description }) => <PrintedName>{description}</PrintedName>,
    },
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
  /** Which of them approves in the application, so that their box can name who did. */
  approver: string;
}

/** The Bukti Kas Keluar or Kas Masuk kept with the movement: A4 portrait, from the posted document. */
export function PrintedCashMovementVoucher<Movement extends CashMovement>({
  movement,
  company,
  text,
  counterparty,
  signers,
  approver,
}: CashMovementVoucherProps<Movement>) {
  const { token } = theme.useToken();
  const minorUnit = movement.currency.minor_unit;
  const { cash_account: cashAccount } = movement;
  const party = counterparty.of(movement);
  const columns = lineColumns(text, minorUnit);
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
    <PrintedPage
      orientation="portrait"
      company={company}
      running={runningWords(
        `${text.runningTitle} ${movement.number ?? movement.draft_code}`,
        party,
        movement.status === 'VOIDED' && text.voided,
      )}
    >
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {movement.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <VoucherHeading items={heading} />
      <Table<CashMovementLine>
        rowKey="line_no"
        columns={columns}
        dataSource={movement.lines}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={columns.length - 1}>
              <DueFigure>{text.netTotalLabel}</DueFigure>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={columns.length - 1} align="right">
              <DueFigure>{formatAmount(movement.net_total, minorUnit)}</DueFigure>
            </Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
      {movement.currency.code === 'IDR' && (
        <p style={{ margin: `${String(token.marginSM)}px 0 0`, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(movement.net_total))}
        </p>
      )}
      <SignatureRow
        signers={signers}
        approval={{ role: approver, name: movement.trail.approved_by?.name }}
      />
    </PrintedPage>
  );
}
