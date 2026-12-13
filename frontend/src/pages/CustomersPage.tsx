import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Flex,
  Form,
  Input,
  Modal,
  Radio,
  Spin,
  Table,
  Tag,
  theme,
  type TableColumnsType,
} from 'antd';
import { getRouteApi } from '@tanstack/react-router';
import { useState } from 'react';
import { type Control, Controller, useForm } from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { TextField } from '../components/TextField';
import { useMe } from '../hooks/useAuth';
import { useCreateCustomer, useCustomers, useUpdateCustomer } from '../hooks/useCustomers';
import type { Customer } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  type CustomerValues,
  createCustomerRequest,
  customerDefaults,
  customerSchema,
  newCustomerDefaults,
  updateCustomerRequest,
} from '../lib/customerForm';
import { customerPageSize, customerStatuses } from '../lib/customerSearch';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.customers;
const route = getRouteApi('/shell/sales/customers');

export function CustomersPage() {
  return (
    <RequirePermission permission="customer.read">
      <CustomersContent />
    </RequirePermission>
  );
}

/** Which Customer the dialog is open for: a new one, or an existing one. */
type Dialog = { mode: 'create' } | { mode: 'edit'; customer: Customer };

function CustomersContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = useCustomers(search);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [saved, setSaved] = useState(false);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={text.loadFailed} />;
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  const canCreate = can(me.data, 'customer.create');
  const canUpdate = can(me.data, 'customer.update');
  const open = (next: Dialog) => {
    setSaved(false);
    setDialog(next);
  };
  const close = () => {
    setDialog(null);
  };
  const onSaved = () => {
    setDialog(null);
    setSaved(true);
  };

  const columns: TableColumnsType<Customer> = [
    { title: text.codeLabel, dataIndex: 'code', key: 'code' },
    { title: text.nameLabel, dataIndex: 'name', key: 'name' },
    { title: text.npwpLabel, key: 'npwp', render: (_, { npwp }) => npwp ?? text.noNpwp },
    {
      title: text.paymentTermColumn,
      key: 'payment_term',
      align: 'end',
      render: (_, { payment_term_days }) => text.paymentTerm(payment_term_days),
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { is_active }) =>
        is_active ? <Tag color="success">{text.active}</Tag> : <Tag>{text.inactive}</Tag>,
    },
  ];
  if (canUpdate) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      render: (_, customer) => (
        <Button
          size="small"
          onClick={() => {
            open({ mode: 'edit', customer });
          }}
        >
          {text.edit}
        </Button>
      ),
    });
  }
  const filtered = search.status !== 'all' || search.q !== '';

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        canCreate && (
          <Button
            type="primary"
            onClick={() => {
              open({ mode: 'create' });
            }}
          >
            {text.add}
          </Button>
        )
      }
    >
      {saved && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.saved}
        />
      )}
      <Flex align="center" gap={token.marginSM} wrap style={{ marginBottom: token.marginMD }}>
        <Input.Search
          // A new URL, such as the browser's back button, resets what is typed to it.
          key={search.q}
          aria-label={text.searchLabel}
          placeholder={text.searchPlaceholder}
          defaultValue={search.q}
          allowClear
          style={{ maxWidth: 320 }}
          onSearch={(typed) => {
            // A different search has different pages, so it starts from the first.
            void navigate({ search: (prev) => ({ ...prev, q: typed.trim(), page: 1 }) });
          }}
        />
        <span id="customer-status-filter">{text.filterLabel}</span>
        <Radio.Group
          aria-labelledby="customer-status-filter"
          optionType="button"
          value={search.status}
          onChange={(event) => {
            const status = customerStatuses.find((candidate) => candidate === event.target.value);
            if (status !== undefined) {
              void navigate({ search: (prev) => ({ ...prev, status, page: 1 }) });
            }
          }}
          options={customerStatuses.map((status) => ({
            value: status,
            label: text.filter[status],
          }))}
        />
      </Flex>
      <Table<Customer>
        rowKey="id"
        columns={columns}
        dataSource={query.data.items}
        loading={query.isFetching}
        locale={{ emptyText: filtered ? text.emptyFiltered : text.empty }}
        pagination={{
          current: search.page,
          pageSize: customerPageSize,
          total: query.data.total,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: (page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          },
        }}
      />
      {dialog?.mode === 'create' && <CustomerCreator onClose={close} onSaved={onSaved} />}
      {dialog?.mode === 'edit' && (
        <CustomerEditor
          key={dialog.customer.id}
          customer={dialog.customer}
          onClose={close}
          onSaved={onSaved}
        />
      )}
    </Card>
  );
}

interface DialogProps {
  onClose: () => void;
  onSaved: () => void;
}

const customerFields = [
  'code',
  'name',
  'npwp',
  'nitku',
  'billing_address',
  'payment_term_days',
  'is_active',
] as const;

/** The fields a User fills in on both dialogs, everything but the code and status. */
function CustomerFields({ control }: { control: Control<CustomerValues> }) {
  const { token } = theme.useToken();
  return (
    <>
      <TextField control={control} idPrefix="customer" name="name" label={text.nameLabel} />
      <Flex gap={token.marginSM}>
        <TextField control={control} idPrefix="customer" name="npwp" label={text.npwpLabel} />
        <TextField control={control} idPrefix="customer" name="nitku" label={text.nitkuLabel} />
      </Flex>
      <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>
        {text.npwpHelp} {text.nitkuHelp}
      </p>
      <TextField
        control={control}
        idPrefix="customer"
        name="billing_address"
        label={text.billingAddressLabel}
        multiline
      />
      <TextField
        control={control}
        idPrefix="customer"
        name="payment_term_days"
        label={text.paymentTermLabel}
      />
    </>
  );
}

function CustomerCreator({ onClose, onSaved }: DialogProps) {
  const { token } = theme.useToken();
  const create = useCreateCustomer();
  const { control, handleSubmit, setError } = useForm<CustomerValues>({
    resolver: zodResolver(customerSchema),
    mode: 'onTouched',
    defaultValues: newCustomerDefaults,
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await create.mutateAsync(createCustomerRequest(values));
      onSaved();
    } catch (error) {
      placeServerErrors(error, customerFields, setError);
    }
  });

  return (
    <Modal open title={text.addTitle} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors
        error={create.error}
        fields={customerFields}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      <Form
        layout="vertical"
        aria-label={text.addTitle}
        onFinish={() => void onSubmit()}
        noValidate
      >
        <TextField control={control} idPrefix="customer" name="code" label={text.codeLabel} />
        <CustomerFields control={control} />
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={create.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}

interface CustomerEditorProps extends DialogProps {
  customer: Customer;
}

function CustomerEditor({ customer, onClose, onSaved }: CustomerEditorProps) {
  const { token } = theme.useToken();
  const update = useUpdateCustomer();
  const { control, handleSubmit, setError } = useForm<CustomerValues>({
    resolver: zodResolver(customerSchema),
    mode: 'onTouched',
    defaultValues: customerDefaults(customer),
  });
  const title = text.editTitle(customer.code);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await update.mutateAsync({
        id: customer.id,
        body: updateCustomerRequest(values, customer.version),
      });
      onSaved();
    } catch (error) {
      placeServerErrors(error, customerFields, setError);
    }
  });

  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors
        error={update.error}
        fields={customerFields}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        <Form.Item label={text.codeLabel} htmlFor="customer-code" extra={text.codeFixed}>
          <Input id="customer-code" value={customer.code} disabled />
        </Form.Item>
        <CustomerFields control={control} />
        <Controller
          name="is_active"
          control={control}
          render={({ field }) => (
            <Form.Item>
              <Checkbox
                checked={field.value}
                onChange={(event) => {
                  field.onChange(event.target.checked);
                }}
              >
                {text.activeLabel}
              </Checkbox>
            </Form.Item>
          )}
        />
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={update.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
