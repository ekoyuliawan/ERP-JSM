import { Checkbox, Spin, Table, type TableColumnsType, Typography } from 'antd';
import { type Control } from 'react-hook-form';

import { useDropUnoffered } from '../hooks/useDropUnoffered';
import type { InvoiceHandoverFormOptions } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { useController } from '../lib/formController';
import type { HandoverValues } from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import { OptionsFailed } from './CheckboxGroupField';
import type { FailableQuery } from './LoadedContent';
import { ReportName } from './ReportTable';
import { RequiredMark } from './RequiredMark';
import { ReportSheet, growClass } from './ReportSheet';
import { codeClass, pageTableLook, wholeClass } from './pageTable';
import styles from './HandoverDocumentsField.module.css';

const text = messages.invoiceHandovers;

type HandedInvoice = InvoiceHandoverFormOptions['invoices'][number];

interface HandoverDocumentsFieldProps {
  control: Control<HandoverValues>;
  /** None while they are still to be loaded, or no Pelanggan is chosen. */
  invoices: HandedInvoice[] | undefined;
  minorUnit: number;
  query: FailableQuery;
  /** Said in place of the table while there is nothing to choose from. */
  note: string | undefined;
}

/**
 * The documents a Tanda Terima hands over, one line each with its checkbox. A failed save focuses
 * the first.
 */
export function HandoverDocumentsField({
  control,
  invoices,
  minorUnit,
  query,
  note,
}: HandoverDocumentsFieldProps) {
  const { field, fieldState } = useController({ name: 'invoice_ids', control });
  const chosen = field.value;
  useDropUnoffered(
    chosen,
    invoices?.map(({ id }) => ({ value: id })),
    field.onChange,
  );
  const help = fieldState.error?.message;
  const toggle = (id: string, ticked: boolean) => {
    field.onChange(ticked ? [...chosen, id] : chosen.filter((value) => value !== id));
  };
  const helpId = 'invoice-handover-invoice_ids-help';
  const extraId = 'invoice-handover-invoice_ids-extra';
  const columns: TableColumnsType<HandedInvoice> = [
    {
      title: <span className={styles.hidden}>{text.chooseColumn}</span>,
      key: 'ticked',
      width: 64,
      render: (_, { id, kind, number, invoice_date, total }, index) => (
        <Checkbox
          {...(index === 0 ? { ref: field.ref } : {})}
          aria-label={text.invoiceOption(
            text.kind[kind],
            number,
            formatDate(invoice_date),
            formatAmount(total, minorUnit),
          )}
          aria-invalid={help !== undefined}
          checked={chosen.includes(id)}
          onChange={(event) => {
            toggle(id, event.target.checked);
          }}
          onBlur={field.onBlur}
        />
      ),
    },
    {
      title: text.kindColumn,
      key: 'kind',
      render: (_, { kind }) => <span className={wholeClass}>{text.kind[kind]}</span>,
    },
    {
      title: text.invoiceColumn,
      key: 'number',
      className: growClass,
      render: (_, { number }) => (
        <ReportName>
          <span className={codeClass}>{number}</span>
        </ReportName>
      ),
    },
    {
      title: text.invoiceDateColumn,
      key: 'date',
      render: (_, { invoice_date }) => (
        <span className={wholeClass}>{formatDate(invoice_date)}</span>
      ),
    },
    {
      title: text.amountColumn,
      key: 'amount',
      align: 'right',
      render: (_, { total }) => <Amount shown={formatAmount(total, minorUnit)} />,
    },
  ];
  return (
    <div
      role="group"
      aria-label={text.invoicesLabel}
      aria-describedby={help === undefined ? extraId : `${extraId} ${helpId}`}
      className={styles.documents}
    >
      <div className={styles.head}>
        <h2 className={styles.title}>
          {text.invoicesLabel}
          <RequiredMark />
        </h2>
        <Typography.Text type="secondary" id={extraId}>
          {text.invoicesHelp}
        </Typography.Text>
        {help !== undefined && (
          <Typography.Text type="danger" id={helpId}>
            {help}
          </Typography.Text>
        )}
        <OptionsFailed query={query} message={text.invoicesFailed} />
      </div>
      {note !== undefined ? (
        <Typography.Paragraph type="secondary" className={styles.note ?? ''}>
          {note}
        </Typography.Paragraph>
      ) : invoices === undefined ? (
        query.error === null && <Spin size="small" />
      ) : (
        <ReportSheet label={text.invoicesLabel}>
          <Table<HandedInvoice>
            rowKey="id"
            columns={columns}
            dataSource={invoices}
            pagination={false}
            scroll={{ x: true }}
            {...pageTableLook}
            onRow={({ id }) => ({
              onClick: ({ target }) => {
                // The box answers for itself.
                if (target instanceof Element && target.closest('label') === null) {
                  toggle(id, !chosen.includes(id));
                }
              },
            })}
          />
        </ReportSheet>
      )}
    </div>
  );
}
