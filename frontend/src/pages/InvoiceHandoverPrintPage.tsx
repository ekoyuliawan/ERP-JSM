import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Table, type TableColumnsType, theme } from 'antd';

import { Forbidden } from '../components/Forbidden';
import { LoadFailed } from '../components/LoadFailed';
import { PrintedLoading, PrintedName, PrintedNotice, PrintedPage } from '../components/PrintedPage';
import { PrintedTotals, VoidedStamp, VoucherHeading } from '../components/PrintedSourceDocument';
import { RequirePermission } from '../components/RequirePermission';
import { useMe } from '../hooks/useAuth';
import { useInvoiceHandover } from '../hooks/useInvoiceHandovers';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import type { InvoiceHandover, InvoiceHandoverInvoice, Me } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { handoverEnclosures } from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { runningWords } from '../lib/printRunning';

const text = messages.invoiceHandoverPrint;
const page = messages.invoiceHandovers;
const route = getRouteApi('/print/sales/invoice-handovers/$invoiceHandoverId');

export function InvoiceHandoverPrintPage() {
  const { invoiceHandoverId } = route.useParams();
  return (
    <RequirePermission permission="invoice_handover.read">
      <LoadedHandover id={invoiceHandoverId} />
    </RequirePermission>
  );
}

function LoadedHandover({ id }: { id: string }) {
  const query = useInvoiceHandover(id);
  const me = useMe();
  const failure = useLoadFailure(query);
  usePageSubject(query.data === undefined ? undefined : page.detailTitle(query.data.number));
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (failure !== null) {
    const gone = failure instanceof NotFoundError;
    return (
      <PrintedNotice title={text.title}>
        <LoadFailed message={gone ? text.notFound : text.loadFailed} retry={gone ? [] : [query]} />
      </PrintedNotice>
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return <PrintedLoading title={text.title} />;
  }
  return <PrintedHandover handover={query.data} company={me.data.company} />;
}

function columns(minorUnit: number): TableColumnsType<InvoiceHandoverInvoice> {
  return [
    { title: text.lineNumberLabel, key: 'no', render: (_, __, index) => index + 1 },
    { title: page.kindColumn, key: 'kind', render: (_, { kind }) => text.kind[kind] },
    {
      title: page.invoiceColumn,
      key: 'number',
      render: (_, { number, status }) =>
        status === 'VOIDED' ? `${number} ${text.voidedInvoice}` : number,
    },
    {
      title: page.invoiceDateColumn,
      key: 'date',
      render: (_, { invoice_date }) => formatDate(invoice_date),
    },
    {
      title: page.dueDateColumn,
      key: 'due-date',
      render: (_, { due_date }) => formatDate(due_date),
    },
    {
      title: page.taxInvoiceColumn,
      key: 'tax-invoice',
      render: (_, { tax_invoice_number }) => <PrintedName>{tax_invoice_number}</PrintedName>,
    },
    {
      title: page.amountColumn,
      key: 'amount',
      align: 'right',
      render: (_, { total }) => formatAmount(total, minorUnit),
    },
  ];
}

/** The Tanda Terima the Customer signs and stamps: A4 portrait. */
function PrintedHandover({
  handover,
  company,
}: {
  handover: InvoiceHandover;
  company: Me['company'];
}) {
  const { token } = theme.useToken();
  const minorUnit = handover.currency.minor_unit;
  return (
    <PrintedPage
      orientation="portrait"
      company={company}
      running={runningWords(
        `${text.runningTitle} ${handover.number}`,
        handover.customer.name,
        handover.status === 'CANCELLED' && text.cancelled,
      )}
    >
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {handover.status === 'CANCELLED' && <VoidedStamp>{text.cancelled}</VoidedStamp>}
      <VoucherHeading
        items={[
          { label: text.numberLabel, value: handover.number },
          { label: text.dateLabel, value: formatDate(handover.handover_date) },
          { label: text.customerLabel, value: handover.customer.name },
          { label: text.addressLabel, value: handover.billing_address },
        ]}
      />
      <Table<InvoiceHandoverInvoice>
        rowKey="id"
        aria-label={text.invoicesTitle}
        columns={columns(minorUnit)}
        dataSource={handover.invoices}
        pagination={false}
        scroll={{ x: true }}
      />
      <PrintedTotals
        id="invoice-handover-print-total"
        title={text.totalsTitle}
        rows={[{ label: page.totalLabel, amount: handover.total, due: true }]}
        minorUnit={minorUnit}
      />
      <Enclosures handover={handover} />
      {handover.notes !== undefined && <p>{text.notes(handover.notes)}</p>}
      <Signers handover={handover} />
    </PrintedPage>
  );
}

/** Every Kelengkapan with its box, ticked or not, so the Customer can check the bundle. */
function Enclosures({ handover }: { handover: InvoiceHandover }) {
  const { token } = theme.useToken();
  return (
    <section aria-labelledby="invoice-handover-enclosures" style={{ marginTop: token.marginMD }}>
      <h2
        id="invoice-handover-enclosures"
        style={{ fontSize: token.fontSize, fontWeight: token.fontWeightStrong, margin: 0 }}
      >
        {text.enclosuresTitle}
      </h2>
      <Flex component="ul" wrap gap={token.marginLG} style={{ listStyle: 'none', padding: 0 }}>
        {handoverEnclosures.map((value) => {
          const ticked = handover.enclosures.includes(value);
          return (
            <Flex component="li" key={value} align="center" gap={token.marginXS}>
              {/* Not a Flex: AntD hides an empty one, and an unticked box is empty. */}
              <span
                role="img"
                aria-label={ticked ? text.ticked : text.notTicked}
                style={{
                  display: 'inline-grid',
                  placeItems: 'center',
                  width: 14,
                  height: 14,
                  border: `1px solid ${token.colorText}`,
                }}
              >
                {ticked && <CheckIcon aria-hidden size={12} />}
              </span>
              {page.enclosure[value]}
            </Flex>
          );
        })}
      </Flex>
      {handover.other_enclosures !== undefined && (
        <p style={{ margin: 0 }}>{text.otherEnclosures(handover.other_enclosures)}</p>
      )}
    </section>
  );
}

/** The two sides of the handover, each with room to sign and stamp. */
function Signers({ handover }: { handover: InvoiceHandover }) {
  const { token } = theme.useToken();
  const signers = [
    { role: text.handedOverBy, name: '', date: formatDate(handover.handover_date) },
    {
      role: text.receivedBy,
      name: handover.receipt?.recipient_name ?? '',
      date: handover.receipt === undefined ? '' : formatDate(handover.receipt.received_date),
    },
  ];
  return (
    <Flex
      justify="space-between"
      gap={token.marginXL}
      style={{ marginTop: token.marginLG, breakInside: 'avoid' }}
    >
      {signers.map(({ role, name, date }) => (
        <div key={role} style={{ flex: 1 }}>
          <div style={{ fontWeight: token.fontWeightStrong }}>{role}</div>
          <div style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>
            {text.signatureAndStamp}
          </div>
          <div style={{ height: 80, borderBottom: `1px solid ${token.colorText}` }} />
          <dl
            style={{
              display: 'grid',
              gridTemplateColumns: 'auto 1fr',
              columnGap: token.marginSM,
              margin: 0,
              marginTop: token.marginXS,
            }}
          >
            <dt>{text.signerName}</dt>
            <dd style={{ margin: 0 }}>{name}</dd>
            <dt>{text.signerDate}</dt>
            <dd style={{ margin: 0 }}>{date}</dd>
          </dl>
        </div>
      ))}
    </Flex>
  );
}
