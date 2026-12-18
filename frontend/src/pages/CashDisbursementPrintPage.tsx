import { getRouteApi } from '@tanstack/react-router';
import { Flex, Table, type TableColumnsType, theme } from 'antd';

import { PrintedPage } from '../components/PrintedPage';
import {
  CompanyLetterhead,
  PrintedSourceDocument,
  VoidedStamp,
} from '../components/PrintedSourceDocument';
import type { CashDisbursement, CashDisbursementLine, Me } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { cashDisbursements } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.cashDisbursementPrint;
const route = getRouteApi('/print/cash-bank/disbursements/$cashDisbursementId');
const signers = [text.preparedBy, text.approvedBy, text.receivedBy];

export function CashDisbursementPrintPage() {
  const { cashDisbursementId } = route.useParams();
  return (
    <PrintedSourceDocument document={cashDisbursements} id={cashDisbursementId} text={text}>
      {(disbursement, company) => <Voucher disbursement={disbursement} company={company} />}
    </PrintedSourceDocument>
  );
}

function lineColumns(minorUnit: number): TableColumnsType<CashDisbursementLine> {
  const amountOn = (line: CashDisbursementLine, side: CashDisbursementLine['side']) =>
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

interface VoucherProps {
  disbursement: CashDisbursement;
  company: Me['company'];
}

/** The Bukti Kas Keluar kept with the payment: A4 portrait, from the posted document. */
function Voucher({ disbursement, company }: VoucherProps) {
  const { token } = theme.useToken();
  const minorUnit = disbursement.currency.minor_unit;
  const { cash_account: cashAccount } = disbursement;
  const heading = [
    { label: text.numberLabel, value: disbursement.number ?? disbursement.draft_code },
    { label: text.dateLabel, value: formatDate(disbursement.document_date) },
    {
      label: text.cashAccountLabel,
      value: messages.documentForm.refLabel(cashAccount.code, cashAccount.name),
    },
    ...(disbursement.payee === undefined
      ? []
      : [{ label: text.payeeLabel, value: disbursement.payee }]),
    ...(disbursement.reference === undefined
      ? []
      : [{ label: text.referenceLabel, value: disbursement.reference }]),
    ...(disbursement.notes === undefined
      ? []
      : [{ label: text.notesLabel, value: disbursement.notes }]),
  ];
  return (
    <PrintedPage orientation="portrait">
      <CompanyLetterhead company={company} />
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {disbursement.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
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
      <Table<CashDisbursementLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={disbursement.lines}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={5}>
              {text.netTotalLabel}
            </Table.Summary.Cell>
            <Table.Summary.Cell index={5} align="right">
              {formatAmount(disbursement.net_total, minorUnit)}
            </Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
      {disbursement.currency.code === 'IDR' && (
        <p style={{ marginTop: token.marginMD, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(disbursement.net_total))}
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
