import {
  Alert,
  Button,
  Descriptions,
  Flex,
  Modal,
  Spin,
  Table,
  type TableColumnsType,
  theme,
} from 'antd';
import { useState } from 'react';

import { useCustomerCredit } from '../hooks/useCustomerCredit';
import type { CreditSource, Customer, CustomerCredit } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';

const text = messages.customers;

type CreditCustomer = Pick<Customer, 'id' | 'name'>;

function sourceColumns(minorUnit: number): TableColumnsType<CreditSource> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    { title: text.creditSourceColumn, dataIndex: 'number', key: 'number' },
    {
      title: text.creditKindColumn,
      key: 'kind',
      render: (_, { kind }) => text.creditSourceKind[kind],
    },
    {
      title: text.creditDateColumn,
      key: 'date',
      render: (_, { document_date }) => formatDate(document_date),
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
      title: text.creditLeftColumn,
      key: 'available',
      align: 'right',
      render: (_, { available }) => money(available),
    },
    {
      title: text.creditUsedByColumn,
      key: 'uses',
      render: (_, { uses }) =>
        uses.length === 0
          ? text.creditNotUsed
          : uses.map(({ number, amount }) => `${number} (${money(amount)})`).join(', '),
    },
  ];
}

function CreditBody({ credit }: { credit: CustomerCredit }) {
  const { token } = theme.useToken();
  const minorUnit = credit.currency.minor_unit;
  if (credit.sources.length === 0) {
    return <Alert type="info" showIcon title={text.creditEmpty} />;
  }
  return (
    <Flex vertical gap={token.margin}>
      <Descriptions column={1} size="small">
        <Descriptions.Item label={text.creditAvailableLabel}>
          <output aria-label={text.creditAvailableLabel}>
            {formatAmount(credit.available, minorUnit)}
          </output>
        </Descriptions.Item>
      </Descriptions>
      <Table<CreditSource>
        rowKey="document_id"
        columns={sourceColumns(minorUnit)}
        dataSource={credit.sources}
        pagination={false}
        scroll={{ x: 'max-content' }}
        size="small"
      />
    </Flex>
  );
}

/** Reads the credit once its dialog is open, so a list of Pelanggan asks for none of them. */
function CreditDialog({ customer, onClose }: { customer: CreditCustomer; onClose: () => void }) {
  const credit = useCustomerCredit(customer.id);
  let body = (
    <Flex justify="center">
      <Spin />
    </Flex>
  );
  if (credit.isError) {
    body = <Alert type="error" showIcon title={text.creditFailed} />;
  } else if (credit.data !== undefined) {
    body = <CreditBody credit={credit.data} />;
  }
  return (
    <Modal
      open
      width={760}
      title={text.creditTitle(customer.name)}
      closable={false}
      onCancel={onClose}
      footer={<Button onClick={onClose}>{text.creditClose}</Button>}
    >
      {body}
    </Modal>
  );
}

/** The action of a Pelanggan's row that opens its Kredit Pelanggan: where it came from and who used it. */
export function CustomerCreditButton({ customer }: { customer: CreditCustomer }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="link"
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
