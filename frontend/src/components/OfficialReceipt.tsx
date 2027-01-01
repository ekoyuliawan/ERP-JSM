import { Flex, theme } from 'antd';

import type { Currency, Me } from '../lib/api/client';
import { formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive } from '../lib/money';
import { runningWords } from '../lib/printRunning';
import { spellsRupiah } from '../lib/salesInvoicePrint';
import { terbilangRupiah } from '../lib/terbilang';
import { CompanySignature } from './CompanySignature';
import { PrintedPage } from './PrintedPage';
import { VoucherHeading } from './PrintedSourceDocument';

const text = messages.officialReceipt;

interface OfficialReceiptProps {
  company: Me['company'];
  /** The document the Kuitansi is printed from, which lends it its number. */
  source: { label: string; number: string };
  receivedFrom: string;
  currency: Currency;
  amount: string;
  /** PPN the Pelanggan pays to the state, which `amount` leaves out and the Kuitansi says so. */
  ppnCollected?: string;
  /** Untuk pembayaran, one line each. */
  purpose: readonly string[];
  date: string;
  /** Says the Kuitansi holds only once the money is in. */
  awaitingFunds: boolean;
}

/** A Kuitansi (GLOSSARY: Official Receipt) on A4 upright: a print, not a document of its own. */
export function OfficialReceipt(props: OfficialReceiptProps) {
  const { company, source, currency, amount, ppnCollected, date } = props;
  const { token } = theme.useToken();
  const facts = [
    { label: source.label, value: source.number },
    // With no signing city the signature block names no date, so it is stated here.
    ...(company.signing_city === undefined
      ? [{ label: text.dateLabel, value: formatLongDate(date) }]
      : []),
    { label: text.receivedFromLabel, value: props.receivedFrom },
    ...(spellsRupiah(props) ? [{ label: text.inWordsLabel, value: terbilangRupiah(amount) }] : []),
    { label: text.purposeLabel, value: props.purpose.join('\n') },
  ];
  return (
    <PrintedPage
      orientation="portrait"
      company={company}
      running={runningWords(`${text.runningTitle} ${source.number}`, props.receivedFrom)}
    >
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0, textAlign: 'center' }}>
        {text.title}
      </h1>
      <VoucherHeading items={facts} />
      {/* The nominal and the signature over it are never parted by a page break. */}
      <div style={{ breakInside: 'avoid' }}>
        <div
          style={{
            display: 'inline-block',
            padding: `${String(token.paddingXS)}px ${String(token.padding)}px`,
            border: `2px solid ${token.colorText}`,
            fontSize: token.fontSizeHeading4,
            fontWeight: token.fontWeightStrong,
          }}
        >
          <span style={{ position: 'absolute', left: -10000 }}>{text.amountLabel} </span>
          <span>{text.amount(currency.code, formatAmount(amount, currency.minor_unit))}</span>
        </div>
        {ppnCollected !== undefined && isPositive(ppnCollected) && (
          <p>
            {text.ppnExcluded(
              text.amount(currency.code, formatAmount(ppnCollected, currency.minor_unit)),
            )}
          </p>
        )}
        {props.awaitingFunds && <p style={{ fontStyle: 'italic' }}>{text.awaitingFunds}</p>}
        <Flex justify="end" align="end" gap={token.marginLG}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              // A long signatory or company name must not squeeze the box the Meterai is stuck in.
              flexShrink: 0,
              width: '30mm',
              height: '22mm',
              border: `1px dashed ${token.colorText}`,
              marginBottom: token.marginLG,
            }}
          >
            {text.stampDuty}
          </div>
          <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <CompanySignature company={company} date={date} />
          </div>
        </Flex>
      </div>
    </PrintedPage>
  );
}
