import { z } from 'zod';

import { messages } from './messages';

const text = messages.costCenters;

export const newCostCenterSchema = z.object({
  code: z.string().trim().min(1, { error: text.codeRequired }),
  name: z.string().trim().min(1, { error: text.nameRequired }),
});

export type NewCostCenterValues = z.infer<typeof newCostCenterSchema>;

// The code never changes once created, so an edit only carries the name and status.
export const costCenterChangeSchema = z.object({
  name: z.string().trim().min(1, { error: text.nameRequired }),
  is_active: z.boolean(),
});

export type CostCenterChangeValues = z.infer<typeof costCenterChangeSchema>;
