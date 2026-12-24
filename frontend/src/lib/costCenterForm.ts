import { z } from 'zod';

import type { CostCenter, CreateCostCenterRequest, UpdateCostCenterRequest } from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';

const text = messages.costCenters;

// The code never changes once created: a change shows it and only sends the name and status.
export const costCenterSchema = z.object({
  code: z.string().trim().min(1, { error: text.codeRequired }),
  name: documentText('short', text.nameRequired),
  is_active: z.boolean(),
});

export type CostCenterValues = z.infer<typeof costCenterSchema>;

export const costCenterFields = ['code', 'name', 'is_active'] as const;

export function costCenterDefaults(costCenter: CostCenter | undefined): CostCenterValues {
  return costCenter === undefined
    ? { code: '', name: '', is_active: true }
    : { code: costCenter.code, name: costCenter.name, is_active: costCenter.is_active };
}

export function createCostCenterRequest({ code, name }: CostCenterValues): CreateCostCenterRequest {
  return { code, name };
}

export function updateCostCenterRequest({
  name,
  is_active,
}: CostCenterValues): Omit<UpdateCostCenterRequest, 'version'> {
  return { name, is_active };
}
