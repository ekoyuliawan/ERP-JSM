import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi, linkOptions } from '@tanstack/react-router';
import { useState } from 'react';

import { CheckboxField } from '../components/CheckboxField';
import { ChoiceLine } from '../components/ChoiceLine';
import { CreditDialog, CustomerCreditButton } from '../components/CustomerCreditButton';
import { CustomerDebts } from '../components/PartyDebts';
import { nameColumn } from '../components/documentColumns';
import {
  EditMasterPage,
  type MasterPageDeclaration,
  NewMasterPage,
} from '../components/MasterFormPage';
import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterPages, PagedMasterList } from '../components/MasterRecordPage';
import type { MasterListDeclaration } from '../components/MasterList';
import { MoreActions } from '../components/MoreActions';
import { SelectField } from '../components/SelectField';
import { TaxIdentityFields } from '../components/TaxIdentityFields';
import { TextField } from '../components/TextField';
import {
  customerApi,
  customerQuery,
  useCustomerFormOptions,
  useCustomers,
} from '../hooks/useCustomers';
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
const recordRoute = getRouteApi('/shell/sales/customers/$customerId');

function CustomerIdentity({ form: { control } }: MasterFieldsProps<Customer, CustomerValues>) {
  return (
    <>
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
    </>
  );
}

const vatCollectorChoices = [
  { value: 'NONE', label: text.vatCollectorNone },
  { value: 'GOVERNMENT', label: text.vatCollectorGovernment },
  { value: 'OTHER', label: text.vatCollectorOther },
];

/** The Payment Term is chosen from the active ones once their choices load. */
function CustomerBilling({
  form: { control },
  record,
}: MasterFieldsProps<Customer, CustomerValues>) {
  const options = useCustomerFormOptions();
  // On one line: on a line of its own Pemungut PPN lay below the fold of a laptop, where Simpan
  // stays in sight, and a government Pelanggan could be saved as none (#667).
  return (
    <ChoiceLine
      first={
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
      }
      wide={
        <SelectField
          control={control}
          idPrefix="customer"
          name="vat_collector"
          label={text.vatCollectorLabel}
          extra={text.vatCollectorHelp}
          options={vatCollectorChoices}
        />
      }
      last={
        <CheckboxField
          control={control}
          idPrefix="customer"
          name="withholds_pph23"
          heading={messages.masterPage.tax}
          label={text.withholdsPph23Label}
          note={text.withholdsPph23Help}
        />
      }
    />
  );
}

/** Kredit Pelanggan, under the page's one button for what is rarely the next step. */
function CustomerActions({ record }: { record: Customer }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <MoreActions
        label={messages.masterPage.moreActions}
        actions={[
          {
            key: 'credit',
            label: text.creditAction,
            onSelect: () => {
              setOpen(true);
            },
          },
        ]}
      />
      {open && (
        <CreditDialog
          customer={record}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

const list: MasterListDeclaration<Customer> = {
  text,
  permissions: 'customer',
  idPrefix: 'customer',
  searchable: true,
  columns: [
    nameColumn<Customer>('npwp', text.npwpLabel, ({ npwp }) => npwp ?? text.noNpwp, {
      width: 'taxId',
      yields: 2,
    }),
    nameColumn<Customer>('payment_term', text.paymentTermColumn, (c) => c.payment_term.name, {
      width: 'reference',
      yields: 1,
    }),
    {
      key: 'withholds_pph23',
      title: text.withholdsPph23Label,
      width: 'reference',
      yields: 3,
      render: ({ withholds_pph23 }) =>
        withholds_pph23 ? text.withholdsPph23Yes : text.withholdsPph23No,
    },
  ],
  rowActions: (customer, tabIndex) => (
    <CustomerCreditButton customer={customer} tabIndex={tabIndex} />
  ),
};

const pages: MasterPages<Customer> = {
  create: linkOptions({ to: '/sales/customers/new' }),
  record: ({ id }) =>
    linkOptions({ to: '/sales/customers/$customerId', params: { customerId: id } }),
};

const page: MasterPageDeclaration<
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
  list: (search) => linkOptions({ to: '/sales/customers', ...(search && { search }) }),
  record: customerQuery,
  resolver: () => zodResolver(customerSchema),
  defaults: customerDefaults,
  fields: customerFields,
  opening: ['code', 'name'],
  toCreate: createCustomerRequest,
  toUpdate: updateCustomerRequest,
  Identity: CustomerIdentity,
  Billing: CustomerBilling,
  Actions: CustomerActions,
  Figures: CustomerDebts,
};

export function CustomersPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <PagedMasterList
      master={list}
      pages={pages}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useCustomers(search)}
    />
  );
}

export function NewCustomerPage() {
  return <NewMasterPage page={page} />;
}

export function EditCustomerPage() {
  return <EditMasterPage page={page} id={recordRoute.useParams().customerId} />;
}
