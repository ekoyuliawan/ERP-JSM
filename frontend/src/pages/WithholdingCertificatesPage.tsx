import { getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Button,
  Card,
  Flex,
  Form,
  Input,
  Popconfirm,
  Select,
  Table,
  Tag,
  Typography,
  theme,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';

import { Forbidden } from '../components/Forbidden';
import { LoadFailed } from '../components/LoadFailed';
import { ReceiveWithholdingCertificatesDialog } from '../components/ReceiveWithholdingCertificatesDialog';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { UnreceivedWithholdingCertificatesReport } from '../components/UnreceivedWithholdingCertificatesReport';
import { useMe } from '../hooks/useAuth';
import {
  useCancelWithholdingReceipt,
  useWithholdingCertificateFilterOptions,
  useWithholdingCertificates,
} from '../hooks/useWithholdingCertificates';
import type { WithholdingCertificate } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { hasOwnData, listRows, loadFailed } from '../lib/queryState';
import {
  type WithholdingCertificateSearch,
  isWithholdingFiltered,
  isWithholdingRangeValid,
  reportAsOf,
  withholdingCertificatePageSize,
  withholdingCertificateStatusFilters,
} from '../lib/withholdingCertificateSearch';

const text = messages.withholdingCertificates;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/sales/withholding-certificates');

const statusOptions = withholdingCertificateStatusFilters.map((status) => ({
  value: status,
  label: status === 'all' ? text.allStatuses : text.statuses[status],
}));

const statusColors: Record<WithholdingCertificate['status'], string> = {
  PENDING: 'warning',
  RECEIVED: 'success',
  CORRECTION_PENDING: 'processing',
};

function columns(minorUnit: number): TableColumnsType<WithholdingCertificate> {
  return [
    {
      title: text.withheldDateLabel,
      key: 'withheld-date',
      render: (_, { withheld_date }) => formatDate(withheld_date),
    },
    {
      title: text.customerLabel,
      key: 'customer',
      render: (_, { customer }) => refLabel(customer.code, customer.name),
    },
    {
      title: text.paymentLabel,
      key: 'payment',
      render: (_, { customer_payment }) => customer_payment.number,
    },
    { title: text.invoiceLabel, key: 'invoice', render: (_, { invoice }) => invoice.number },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, { amount }) => formatAmount(amount, minorUnit),
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { status }) => <Tag color={statusColors[status]}>{text.statuses[status]}</Tag>,
    },
    {
      title: text.numberLabel,
      key: 'number',
      render: (_, { number, previous_numbers }) => (
        <>
          {number ?? ''}
          {previous_numbers.map((previous) => (
            <div key={`${previous.number}-${previous.received_date}`}>
              <Typography.Text type="secondary">
                {text.previousNumber(previous.number, formatDate(previous.received_date))}
              </Typography.Text>
            </div>
          ))}
        </>
      ),
    },
    {
      title: text.receivedDateLabel,
      key: 'received-date',
      render: (_, { received_date }) => (received_date === null ? '' : formatDate(received_date)),
    },
  ];
}

export function WithholdingCertificatesPage() {
  return (
    <RequirePermission permission="withholding_certificate.read">
      <WithholdingCertificates />
    </RequirePermission>
  );
}

function WithholdingCertificates() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const [selected, setSelected] = useState<string[]>([]);
  const [receiving, setReceiving] = useState<'receipt' | 'correction' | null>(null);
  const rangeValid = isWithholdingRangeValid(search);
  const query = useWithholdingCertificates(search, rangeValid);
  const options = useWithholdingCertificateFilterOptions();
  const cancel = useCancelWithholdingReceipt();

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  // A different filter or page shows different rows, so what was ticked is let go of.
  const onSearch = (change: Partial<WithholdingCertificateSearch>) => {
    setSelected([]);
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const onFilter = (change: Partial<WithholdingCertificateSearch>) => {
    onSearch({ ...change, page: 1 });
  };
  const canUpdate = me.data !== undefined && can(me.data, 'withholding_certificate.update');
  const none = selected.length === 0;
  // What the server takes: a first Bukti Potong for those not yet received, a corrected one for those waiting for it.
  // Only the rows of this page are known; the server refuses the rest.
  const chosen = (query.data?.items ?? []).filter(({ id }) => selected.includes(id));
  const anyWaiting = chosen.some(({ status }) => status === 'CORRECTION_PENDING');
  const allWaiting = chosen.every(({ status }) => status === 'CORRECTION_PENDING');
  const idPrefix = 'withholding-certificate';
  const failed = loadFailed(query);

  return (
    <Flex vertical gap={token.marginMD}>
      <Card
        title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
        extra={
          canUpdate && (
            <Flex align="center" gap="small">
              {!none && <span>{text.selectedCount(selected.length)}</span>}
              <Popconfirm
                title={text.cancelReceipt}
                description={text.cancelConfirm(selected.length)}
                okText={text.cancelReceipt}
                cancelText={text.cancel}
                disabled={none}
                onConfirm={() => {
                  cancel.mutate(selected, {
                    onSuccess: () => {
                      setSelected([]);
                    },
                  });
                }}
              >
                <Button disabled={none} loading={cancel.isPending}>
                  {text.cancelReceipt}
                </Button>
              </Popconfirm>
              <Button
                disabled={none || !allWaiting}
                onClick={() => {
                  setReceiving('correction');
                }}
              >
                {text.receiveCorrection}
              </Button>
              <Button
                type="primary"
                disabled={none || anyWaiting}
                onClick={() => {
                  setReceiving('receipt');
                }}
              >
                {text.receive}
              </Button>
            </Flex>
          )
        }
      >
        <Form layout="inline" style={{ marginBottom: token.marginMD, rowGap: token.marginSM }}>
          <Form.Item label={text.customerLabel} htmlFor={`${idPrefix}-customer-filter`}>
            <Select
              id={`${idPrefix}-customer-filter`}
              aria-label={text.customerLabel}
              style={{ minWidth: 240 }}
              showSearch={{ optionFilterProp: 'label' }}
              value={search.customer_id}
              options={[
                { value: '', label: text.allCustomers },
                ...(options.data?.customers ?? []).map(({ id, code, name }) => ({
                  value: id,
                  label: refLabel(code, name),
                })),
              ]}
              onChange={(customerId: string) => {
                onFilter({ customer_id: customerId });
              }}
            />
          </Form.Item>
          <Form.Item label={text.statusLabel} htmlFor={`${idPrefix}-status-filter`}>
            <Select
              id={`${idPrefix}-status-filter`}
              aria-label={text.statusLabel}
              style={{ minWidth: 160 }}
              value={search.status}
              options={statusOptions}
              onChange={(status: WithholdingCertificateSearch['status']) => {
                onFilter({ status });
              }}
            />
          </Form.Item>
          {(
            [
              ['date_from', text.dateFromLabel],
              ['date_to', text.dateToLabel],
            ] as const
          ).map(([name, label]) => (
            <Form.Item key={name} label={label} htmlFor={`${idPrefix}-${name}`}>
              <Input
                id={`${idPrefix}-${name}`}
                type="date"
                value={search[name]}
                onChange={(event) => {
                  onFilter({ [name]: event.target.value });
                }}
              />
            </Form.Item>
          ))}
        </Form>
        {!rangeValid && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={text.invalidRange}
          />
        )}
        {failed && (
          <LoadFailed
            message={text.loadFailed}
            retry={[query]}
            style={{ marginBottom: token.marginMD }}
          />
        )}
        <SaveErrors
          error={cancel.error}
          fields={[]}
          conflictMessage={text.conflict}
          failedMessage={text.cancelFailed}
        />
        {/* A table with nothing loaded would claim there are no Bukti Potong. */}
        {(!failed || hasOwnData(query)) && (
          <Table<WithholdingCertificate>
            rowKey="id"
            columns={columns(query.data?.currency.minor_unit ?? 0)}
            dataSource={rangeValid ? listRows(query) : []}
            loading={query.isFetching}
            {...(canUpdate && {
              rowSelection: {
                selectedRowKeys: selected,
                preserveSelectedRowKeys: true,
                onChange: (keys: React.Key[]) => {
                  setSelected(keys.map(String));
                },
              },
            })}
            locale={{
              emptyText: isWithholdingFiltered(search) ? text.emptyFiltered : text.empty,
            }}
            pagination={{
              current: search.page,
              pageSize: withholdingCertificatePageSize,
              total: rangeValid ? (query.data?.total ?? 0) : 0,
              showSizeChanger: false,
              showTotal: (total) => text.total(total),
              onChange: (page) => {
                onSearch({ page });
              },
            }}
          />
        )}
      </Card>
      {receiving !== null && (
        <ReceiveWithholdingCertificatesDialog
          certificateIds={selected}
          correction={receiving === 'correction'}
          onClose={() => {
            setReceiving(null);
          }}
          onReceived={() => {
            setReceiving(null);
            setSelected([]);
          }}
        />
      )}
      <UnreceivedWithholdingCertificatesReport
        asOf={reportAsOf(search, new Date())}
        onAsOf={(asOf) => void navigate({ search: (prev) => ({ ...prev, as_of: asOf }) })}
      />
    </Flex>
  );
}
