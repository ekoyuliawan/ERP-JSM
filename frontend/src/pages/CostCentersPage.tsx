import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { TextField } from '../components/TextField';
import { costCenterApi, useCostCenters } from '../hooks/useCostCenters';
import type {
  CostCenter,
  CreateCostCenterRequest,
  UpdateCostCenterRequest,
} from '../lib/api/client';
import {
  type CostCenterValues,
  costCenterDefaults,
  costCenterFields,
  costCenterSchema,
  createCostCenterRequest,
  updateCostCenterRequest,
} from '../lib/costCenterForm';
import { messages } from '../lib/messages';

const text = messages.costCenters;
const route = getRouteApi('/shell/finance/cost-centers');

function CostCenterFields({ form }: MasterFieldsProps<CostCenter, CostCenterValues>) {
  return (
    <TextField control={form.control} idPrefix="cost-center" name="name" label={text.nameLabel} />
  );
}

const costCenters: MasterRecordDeclaration<
  CostCenter,
  CostCenterValues,
  CreateCostCenterRequest,
  Omit<UpdateCostCenterRequest, 'version'>
> = {
  entity: 'costCenters',
  api: costCenterApi,
  text,
  permissions: 'cost_center',
  idPrefix: 'cost-center',
  searchable: false,
  codeLocked: true,
  columns: [
    { title: text.codeLabel, dataIndex: 'code', key: 'code' },
    { title: text.nameLabel, dataIndex: 'name', key: 'name' },
  ],
  resolver: () => zodResolver(costCenterSchema),
  defaults: costCenterDefaults,
  fields: costCenterFields,
  toCreate: createCostCenterRequest,
  toUpdate: updateCostCenterRequest,
  Fields: CostCenterFields,
};

export function CostCentersPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <MasterRecordPage
      master={costCenters}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useCostCenters(search)}
    />
  );
}
