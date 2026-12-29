import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi, linkOptions } from '@tanstack/react-router';
import { Col, Flex, Row, theme } from 'antd';
import { useFormState } from 'react-hook-form';

import { CheckboxField } from '../components/CheckboxField';
import { nameColumn } from '../components/documentColumns';
import {
  EditMasterPage,
  type MasterPageDeclaration,
  NewMasterPage,
} from '../components/MasterFormPage';
import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterPages, PagedMasterList } from '../components/MasterRecordPage';
import type { MasterListDeclaration } from '../components/MasterList';
import { VendorDebts } from '../components/PartyDebts';
import { SelectField } from '../components/SelectField';
import { TaxIdentityFields } from '../components/TaxIdentityFields';
import { TextField } from '../components/TextField';
import { useVendorFormOptions, useVendors, vendorApi, vendorQuery } from '../hooks/useVendors';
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
const recordRoute = getRouteApi('/shell/purchasing/vendors/$vendorId');
const bankFields = ['bank_name', 'bank_account_number', 'bank_account_holder'] as const;

const typeOptions = vendorTypes.map((type) => ({ value: type, label: text.types[type] }));

function VendorIdentity({ form: { control } }: MasterFieldsProps<Vendor, VendorValues>) {
  // The PKP rule reads the NPWP, so a change to it checks PKP again.
  const { errors } = useFormState({ control });
  return (
    <>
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
      <TextField
        control={control}
        idPrefix="vendor"
        name="address"
        label={text.addressLabel}
        multiline
      />
    </>
  );
}

/** The Payment Term is chosen from the active ones once their choices load. */
function VendorBilling({ form: { control }, record }: MasterFieldsProps<Vendor, VendorValues>) {
  const { token } = theme.useToken();
  const options = useVendorFormOptions();
  // The bank rules read the three fields together, so a change to one checks the others again.
  const { errors } = useFormState({ control });
  const bankErrors = bankFields.filter((field) => errors[field] !== undefined);
  return (
    <>
      <Row gutter={token.marginSM}>
        <Col span={10}>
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
        </Col>
        <Col span={14}>
          <CheckboxField
            control={control}
            idPrefix="vendor"
            name="is_pkp"
            heading={messages.masterPage.tax}
            label={text.pkpLabel}
            note={text.pkpHelp}
          />
        </Col>
      </Row>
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

const list: MasterListDeclaration<Vendor> = {
  text,
  permissions: 'vendor',
  idPrefix: 'vendor',
  searchable: true,
  columns: [
    nameColumn<Vendor>('vendor_type', text.typeLabel, (v) => text.types[v.vendor_type], {
      width: 'status',
      yields: 2,
    }),
    nameColumn<Vendor>('npwp', text.npwpLabel, ({ npwp }) => npwp ?? text.noNpwp, {
      width: 'taxId',
      yields: 3,
    }),
    {
      key: 'is_pkp',
      title: text.pkpLabel,
      width: 'count',
      yields: 4,
      render: ({ is_pkp }) => (is_pkp ? text.pkpYes : text.pkpNo),
    },
    nameColumn<Vendor>('payment_term', text.paymentTermColumn, (v) => v.payment_term.name, {
      width: 'reference',
      yields: 1,
    }),
  ],
};

const pages: MasterPages<Vendor> = {
  create: linkOptions({ to: '/purchasing/vendors/new' }),
  record: ({ id }) =>
    linkOptions({ to: '/purchasing/vendors/$vendorId', params: { vendorId: id } }),
};

const page: MasterPageDeclaration<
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
  list: (search) => linkOptions({ to: '/purchasing/vendors', ...(search && { search }) }),
  record: vendorQuery,
  resolver: () => zodResolver(vendorSchema),
  defaults: vendorDefaults,
  fields: vendorFields,
  opening: ['code', 'name'],
  toCreate: createVendorRequest,
  toUpdate: updateVendorRequest,
  Identity: VendorIdentity,
  Billing: VendorBilling,
  Figures: VendorDebts,
};

export function VendorsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <PagedMasterList
      master={list}
      pages={pages}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useVendors(search)}
    />
  );
}

export function NewVendorPage() {
  return <NewMasterPage page={page} />;
}

export function EditVendorPage() {
  return <EditMasterPage page={page} id={recordRoute.useParams().vendorId} />;
}
