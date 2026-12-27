import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, theme } from 'antd';
import { useFormState } from 'react-hook-form';

import { CheckboxField } from '../components/CheckboxField';
import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { textColumn } from '../components/listColumns';
import { SelectField } from '../components/SelectField';
import { TaxIdentityFields } from '../components/TaxIdentityFields';
import { TextField } from '../components/TextField';
import { useVendorFormOptions, useVendors, vendorApi } from '../hooks/useVendors';
import type { CreateVendorRequest, UpdateVendorRequest, Vendor } from '../lib/api/client';
import { messages } from '../lib/messages';
import { paymentTermChoices } from '../lib/paymentTermForm';
import {
  type VendorValues,
  createVendorRequest,
  updateVendorRequest,
  vendorDefaults,
  vendorFields,
  vendorSchema,
  vendorTypes,
} from '../lib/vendorForm';

const text = messages.vendors;
const route = getRouteApi('/shell/purchasing/vendors');
const bankFields = ['bank_name', 'bank_account_number', 'bank_account_holder'] as const;

const typeOptions = vendorTypes.map((type) => ({ value: type, label: text.types[type] }));

/** The Payment Term is chosen from the active ones once their choices load. */
function VendorFields({ form: { control }, record }: MasterFieldsProps<Vendor, VendorValues>) {
  const { token } = theme.useToken();
  const options = useVendorFormOptions();
  // The PKP and bank rules read other fields, so a change to those checks them again.
  const { errors } = useFormState({ control });
  const bankErrors = bankFields.filter((field) => errors[field] !== undefined);
  return (
    <>
      <TextField control={control} idPrefix="vendor" name="name" label={text.nameLabel} required />
      <SelectField
        control={control}
        idPrefix="vendor"
        name="vendor_type"
        label={text.typeLabel}
        placeholder={text.typePlaceholder}
        options={typeOptions}
        required
      />
      <TaxIdentityFields
        control={control}
        idPrefix="vendor"
        names={{ npwp: 'npwp', nitku: 'nitku' }}
        text={text}
        npwpRevalidates={errors.is_pkp === undefined ? [] : ['is_pkp']}
      />
      <CheckboxField
        control={control}
        idPrefix="vendor"
        name="is_pkp"
        label={text.pkpLabel}
        note={text.pkpHelp}
      />
      <TextField
        control={control}
        idPrefix="vendor"
        name="address"
        label={text.addressLabel}
        multiline
      />
      <SelectField
        control={control}
        idPrefix="vendor"
        name="payment_term_id"
        label={text.paymentTermLabel}
        placeholder={text.paymentTermPlaceholder}
        extra={text.paymentTermHelp}
        options={paymentTermChoices(options.data?.payment_terms, record?.payment_term)}
        source={{ query: options, failedMessage: text.optionsFailed }}
        required
      />
      <TextField
        control={control}
        idPrefix="vendor"
        name="bank_name"
        label={text.bankNameLabel}
        revalidates={bankErrors}
      />
      <Flex gap={token.marginSM}>
        <TextField
          control={control}
          idPrefix="vendor"
          name="bank_account_number"
          label={text.accountNumberLabel}
          revalidates={bankErrors}
        />
        <TextField
          control={control}
          idPrefix="vendor"
          name="bank_account_holder"
          label={text.accountHolderLabel}
          revalidates={bankErrors}
        />
      </Flex>
      <p style={{ color: token.colorTextSecondary, marginTop: 0 }}>{text.bankHelp}</p>
    </>
  );
}

const vendors: MasterRecordDeclaration<
  Vendor,
  VendorValues,
  CreateVendorRequest,
  Omit<UpdateVendorRequest, 'version'>
> = {
  entity: 'vendors',
  api: vendorApi,
  text,
  permissions: 'vendor',
  idPrefix: 'vendor',
  searchable: true,
  codeLocked: true,
  columns: [
    textColumn<Vendor>('vendor_type', text.typeLabel, (v) => text.types[v.vendor_type]),
    { title: text.npwpLabel, key: 'npwp', render: (_, { npwp }) => npwp ?? text.noNpwp },
    {
      title: text.pkpLabel,
      key: 'is_pkp',
      render: (_, { is_pkp }) => (is_pkp ? text.pkpYes : text.pkpNo),
    },
    textColumn<Vendor>('payment_term', text.paymentTermColumn, (v) => v.payment_term.name),
  ],
  resolver: () => zodResolver(vendorSchema),
  defaults: vendorDefaults,
  fields: vendorFields,
  toCreate: createVendorRequest,
  toUpdate: updateVendorRequest,
  Fields: VendorFields,
};

export function VendorsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <MasterRecordPage
      master={vendors}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useVendors(search)}
    />
  );
}
