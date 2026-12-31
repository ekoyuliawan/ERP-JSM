import { Alert, Button, Descriptions, Flex, Spin, Table, type TableColumnsType, theme } from 'antd';
import { Fragment, useId, useState } from 'react';

import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { useFocusOnMount } from '../hooks/useFocusOnMount';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { useScrollRegion } from '../hooks/useScrollRegion';
import type { CreditSource, Customer, CustomerCredit } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { ReadValue } from './ReadValue';
import { Dialog } from './Dialog';
import { LoadFailed } from './LoadFailed';
import { rowActionClass, wholeClass } from './pageTable';

const text = messages.customers;

type CreditCustomer = Pick<Customer, 'id' | 'name'>;

function sourceColumns(minorUnit: number): TableColumnsType<CreditSource> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    {
      title: text.creditSourceColumn,
      key: 'number',
      render: (_, { number }) => <span className={wholeClass}>{number}</span>,
    },
    {
      title: text.creditKindColumn,
      key: 'kind',
      render: (_, { kind }) => <span className={wholeClass}>{text.creditSourceKind[kind]}</span>,
    },
    {
      title: text.creditDateColumn,
      key: 'date',
      render: (_, { document_date }) => (
        <span className={wholeClass}>{formatDate(document_date)}</span>
      ),
    },
    // What is left comes first of the amounts: in sight before any scrolling.
    {
      title: text.creditLeftColumn,
      key: 'available',
      align: 'right',
      render: (_, { available }) => money(available),
    },
    {
      title: text.creditAmountColumn,
      key: 'amount',
      align: 'right',
      render: (_, { amount }) => money(amount),
    },
    {
      title: text.creditUsedColumn,
      key: 'used',
      align: 'right',
      render: (_, { used }) => money(used),
    },
    {
      title: text.creditUsedByColumn,
      key: 'uses',
      // The column that gives way: each document with its amount is one line of it.
      render: (_, { uses }) =>
        uses.length === 0
          ? text.creditNotUsed
          : uses.map(({ document_id, number, amount }, index) => (
              <Fragment key={document_id}>
                {index > 0 && ', '}
                <span className={wholeClass}>
                  {number} ({money(amount)})
                </span>
              </Fragment>
            )),
    },
  ];
}

function CreditBody({ credit }: { credit: CustomerCredit }) {
  const { token } = theme.useToken();
  const scrollRegion = useScrollRegion(text.creditAction);
  const minorUnit = credit.currency.minor_unit;
  if (credit.sources.length === 0) {
    return <Alert type="info" showIcon title={text.creditEmpty} />;
  }
  return (
    <Flex vertical gap={token.margin}>
      <Descriptions column={1} size="small" colon={false}>
        <Descriptions.Item label={text.creditAvailableLabel}>
          <ReadValue aria-label={text.creditAvailableLabel}>
            {formatAmount(credit.available, minorUnit)}
          </ReadValue>
        </Descriptions.Item>
      </Descriptions>
      <div ref={scrollRegion}>
        <Table<CreditSource>
          rowKey="document_id"
          columns={sourceColumns(minorUnit)}
          dataSource={credit.sources}
          pagination={false}
          // Words turn to a second line before the table asks to be scrolled.
          scroll={{ x: true }}
          size="small"
        />
      </div>
    </Flex>
  );
}

/** Reads the credit once its dialog is open, so a list of Pelanggan asks for none of them. */
export function CreditDialog({
  customer,
  onClose,
}: {
  customer: CreditCustomer;
  onClose: () => void;
}) {
  const credit = useCustomerCredit(customer.id);
  const failure = useLoadFailure(credit);
  useReturnFocus();
  const closeId = useId();
  // The close button at the head comes first in the dialog, but opening it lands on the foot's.
  const focusClose = useFocusOnMount();
  // Coba lagi leaves with the message once it succeeds: the focus stays in the dialog.
  const keepFocus = useKeepFocusInPage(closeId);
  let body = (
    <Flex justify="center">
      <Spin />
    </Flex>
  );
  if (failure !== null) {
    body = (
      <div ref={keepFocus}>
        <LoadFailed message={text.creditFailed} retry={[credit]} />
      </div>
    );
  } else if (credit.data !== undefined) {
    body = <CreditBody credit={credit.data} />;
  }
  return (
    <Dialog
      open
      wide="credit"
      title={text.creditTitle(customer.name)}
      onCancel={onClose}
      footer={
        <Button id={closeId} ref={focusClose} onClick={onClose}>
          {text.creditClose}
        </Button>
      }
    >
      {body}
    </Dialog>
  );
}

/** The action of a Pelanggan's row that opens its Kredit Pelanggan: where it came from and who used it. */
export function CustomerCreditButton({
  customer,
  tabIndex,
}: {
  customer: CreditCustomer;
  tabIndex?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="link"
        className={rowActionClass}
        {...(tabIndex !== undefined && { tabIndex })}
        aria-label={text.creditTitle(customer.name)}
        onClick={() => {
          setOpen(true);
        }}
      >
        {text.creditAction}
      </Button>
      {open && (
        <CreditDialog
          customer={customer}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
