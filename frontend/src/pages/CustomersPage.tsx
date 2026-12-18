import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Alert, Flex, Spin, theme } from 'antd';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { SelectField } from '../components/SelectField';
import { TextField } from '../components/TextField';
import { customerApi, useCustomerFormOptions, useCustomers } from '../hooks/useCustomers';
import type { CreateCustomerRequest, Customer, UpdateCustomerRequest } from '../lib/api/client';
import {
  type CustomerValues,
  createCustomerRequest,
  customerDefaults,
  customerFields,
  customerSchema,
  paymentTermChoices,
  updateCustomerRequest,
} from '../lib/customerForm';
import { messages } from '../lib/messages';

const text = messages.customers;
const route = getRouteApi('/shell/sales/customers');

/** The Payment Term is chosen from the active ones once their choices load. */
function CustomerFields({
  form: { control },
  record,
}: MasterFieldsProps<Customer, CustomerValues>) {
  const { token } = theme.useToken();
  const options = useCustomerFormOptions();
  let choice;
  if (options.isError) {
    choice = <Alert type="error" showIcon title={text.optionsFailed} />;
  } else if (options.data === undefined) {
    choice = (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  } else {
    choice = (
      <SelectField
        control={control}
        idPrefix="customer"
        name="payment_term_id"
        label={text.paymentTermLabel}
        placeholder={text.paymentTermPlaceholder}
        extra={text.paymentTermHelp}
        options={paymentTermChoices(options.data, record)}
      />
    );
  }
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
      {choice}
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
      render: (_, { payment_term }) => payment_term.name,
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
