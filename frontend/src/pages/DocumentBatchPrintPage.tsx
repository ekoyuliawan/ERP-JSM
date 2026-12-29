import { getRouteApi } from '@tanstack/react-router';
import { PrinterIcon } from '@phosphor-icons/react/dist/csr/Printer';
import { Alert, Button, ConfigProvider, Flex, theme } from 'antd';
import { type ComponentType, useMemo, useState } from 'react';

import { Forbidden } from '../components/Forbidden';
import { useContentTheme } from '../hooks/useContentTheme';
import { useMe } from '../hooks/useAuth';
import { usePageSubject } from '../hooks/usePageSubject';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { PrintBatchContext } from '../lib/printBatch';
import { type PrintedType, documentPermission, sourceDocuments } from '../lib/sourceDocuments';
import { CashDisbursementPrint } from './CashDisbursementPrintPage';
import { CashReceiptPrint } from './CashReceiptPrintPage';
import { CreditNotePrint } from './CreditNotePrintPage';
import { CustomerDepositPrint } from './CustomerDepositPrintPage';
import { CustomerPaymentPrint } from './CustomerPaymentPrintPage';
import { SalesInvoicePrint } from './SalesInvoicePrintPage';
import { VendorPaymentPrint } from './VendorPaymentPrintPage';

const text = messages.documentList;
const route = getRouteApi('/print/documents');

/** The print of each document that has one: the same as its own page's. */
const prints: Record<PrintedType, ComponentType<{ id: string }>> = {
  SALES_INVOICE: SalesInvoicePrint,
  CUSTOMER_DEPOSIT: CustomerDepositPrint,
  CUSTOMER_PAYMENT: CustomerPaymentPrint,
  CREDIT_NOTE: CreditNotePrint,
  VENDOR_PAYMENT: VendorPaymentPrint,
  CASH_DISBURSEMENT: CashDisbursementPrint,
  CASH_RECEIPT: CashReceiptPrint,
};

/** The chosen documents of one list, printed in one go, each from a new sheet. */
export function DocumentBatchPrintPage() {
  const { type, ids } = route.useSearch();
  const { token } = theme.useToken();
  const contentTheme = useContentTheme();
  const me = useMe();
  // Documents and logo versions that have finished loading: printing sooner would miss them.
  const [settled, setSettled] = useState<readonly string[]>([]);
  const batch = useMemo(
    () => ({
      settle: (id: string) => {
        setSettled((known) => (known.includes(id) ? known : [...known, id]));
      },
    }),
    [],
  );
  const title =
    ids.length === 0 ? undefined : text.printTitle(ids.length, sourceDocuments[type].label);
  usePageSubject(title);

  if (ids.length === 0) {
    return <Alert type="warning" showIcon title={text.printNothing} />;
  }
  if (me.data !== undefined && !can(me.data, documentPermission(sourceDocuments[type], 'read'))) {
    return <Forbidden />;
  }
  const Print = prints[type];
  const logo = me.data?.company.logo_version;
  const waiting =
    ids.some((id) => !settled.includes(id)) || (logo !== undefined && !settled.includes(logo));
  return (
    <PrintBatchContext value={batch}>
      <Flex
        className="printed-batch-controls"
        justify="end"
        style={{ padding: token.paddingLG, paddingBlockEnd: 0 }}
      >
        <style>{'@media print { .printed-batch-controls { display: none !important; } }'}</style>
        {/* Not on paper, so it wears the application's look, whose text is readable. */}
        <ConfigProvider theme={contentTheme}>
          <Button
            type="primary"
            loading={waiting}
            icon={<PrinterIcon aria-hidden />}
            onClick={() => {
              window.print();
            }}
          >
            {messages.reports.print}
          </Button>
        </ConfigProvider>
      </Flex>
      {ids.map((id) => (
        <div key={id} className="printed-sheet">
          <Print id={id} />
        </div>
      ))}
      {/* On screen one rule tells where a document ends, on paper a new sheet does. */}
      {/* What says a document cannot be printed is for the screen, not for a sheet of paper. */}
      <style>{`.printed-sheet + .printed-sheet { break-before: page; }
        @media print { .printed-sheet:not(:has(.printed-portrait, .printed-landscape)) { display: none; } }
        @media screen { .printed-sheet + .printed-sheet { border-block-start: 1px dashed ${token.colorBorder}; } }`}</style>
    </PrintBatchContext>
  );
}
