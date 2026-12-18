import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Checkbox, Flex, Form, theme } from 'antd';
import { Controller } from 'react-hook-form';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { TextField } from '../components/TextField';
import { customerApi, useCustomers } from '../hooks/useCustomers';
import type { CreateCustomerRequest, Customer, UpdateCustomerRequest } from '../lib/api/client';
import {
  type CustomerValues,
  createCustomerRequest,
  customerDefaults,
  customerFields,
  customerSchema,
  updateCustomerRequest,
} from '../lib/customerForm';
import { messages } from '../lib/messages';

const text = messages.customers;
const route = getRouteApi('/shell/sales/customers');

function CustomerFields({ form: { control } }: MasterFieldsProps<Customer, CustomerValues>) {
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
      <Controller
        name="withholds_pph23"
        control={control}
        render={({ field }) => (
          <Form.Item extra={text.withholdsPph23Help}>
            <Checkbox
              checked={field.value}
              onChange={(event) => {
                field.onChange(event.target.checked);
              }}
            >
              {text.withholdsPph23Label}
            </Checkbox>
          </Form.Item>
        )}
      />
    </>
  );
}

const customers: MasterRecordDeclaration<
  Customer,
  CustomerValues,
  CreateCustomerRequest,
  Omit<UpdateCustomerRequest, 'version'>
> = {
  entity: 'customers',
  api: customerApi,
  text,
  permissions: 'customer',
  idPrefix: 'customer',
  searchable: true,
  codeLocked: true,
  columns: [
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
      title: text.withholdsPph23Label,
      key: 'withholds_pph23',
      render: (_, { withholds_pph23 }) =>
        withholds_pph23 ? text.withholdsPph23Yes : text.withholdsPph23No,
    },
  ],
  resolver: () => zodResolver(customerSchema),
  defaults: customerDefaults,
  fields: customerFields,
  toCreate: createCustomerRequest,
  toUpdate: updateCustomerRequest,
  Fields: CustomerFields,
};

export function CustomersPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <MasterRecordPage
      master={customers}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useCustomers(search)}
    />
  );
}
