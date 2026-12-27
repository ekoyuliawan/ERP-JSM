import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { CheckboxField } from '../components/CheckboxField';
import { CustomerCreditButton } from '../components/CustomerCreditButton';
import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { textColumn } from '../components/listColumns';
import { SelectField } from '../components/SelectField';
import { TaxIdentityFields } from '../components/TaxIdentityFields';
import { TextField } from '../components/TextField';
import { customerApi, useCustomerFormOptions, useCustomers } from '../hooks/useCustomers';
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
import { paymentTermChoices } from '../lib/paymentTermForm';

const text = messages.customers;
const route = getRouteApi('/shell/sales/customers');

/** The Payment Term is chosen from the active ones once their choices load. */
function CustomerFields({
  form: { control },
  record,
}: MasterFieldsProps<Customer, CustomerValues>) {
  const options = useCustomerFormOptions();
  return (
    <>
      <TextField
        control={control}
        idPrefix="customer"
        name="name"
        label={text.nameLabel}
        required
      />
      <TaxIdentityFields
        control={control}
        idPrefix="customer"
        names={{ npwp: 'npwp', nitku: 'nitku' }}
        text={text}
      />
      <TextField
        control={control}
        idPrefix="customer"
        name="billing_address"
        label={text.billingAddressLabel}
        multiline
        required
      />
      <SelectField
        control={control}
        idPrefix="customer"
        name="payment_term_id"
        label={text.paymentTermLabel}
        placeholder={text.paymentTermPlaceholder}
        extra={text.paymentTermHelp}
        options={paymentTermChoices(options.data?.payment_terms, record?.payment_term)}
        source={{ query: options, failedMessage: text.optionsFailed }}
        required
      />
      <CheckboxField
        control={control}
        idPrefix="customer"
        name="withholds_pph23"
        label={text.withholdsPph23Label}
        note={text.withholdsPph23Help}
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
    { title: text.npwpLabel, key: 'npwp', render: (_, { npwp }) => npwp ?? text.noNpwp },
    textColumn<Customer>('payment_term', text.paymentTermColumn, (c) => c.payment_term.name),
    {
      title: text.withholdsPph23Label,
      key: 'withholds_pph23',
      render: (_, { withholds_pph23 }) =>
        withholds_pph23 ? text.withholdsPph23Yes : text.withholdsPph23No,
    },
  ],
  rowActions: (customer) => <CustomerCreditButton customer={customer} />,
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
