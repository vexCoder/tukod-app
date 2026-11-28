import type {Usage} from '../types';

/** How a turn's usage is stored: four plain columns, any of them empty. */
export interface UsageColumns {
  contextUsed: number | null;
  contextSize: number | null;
  costAmount: number | null;
  costCurrency: string | null;
}

export function usageToColumns(usage: Usage | null): UsageColumns {
  return {
    contextUsed: usage?.contextUsed ?? null,
    contextSize: usage?.contextSize ?? null,
    costAmount: usage?.cost?.amount ?? null,
    costCurrency: usage?.cost?.currency ?? null,
  };
}

/** Usage needs both context columns; a cost needs both cost columns. */
export function usageFromColumns(columns: UsageColumns): Usage | null {
  const {contextUsed, contextSize, costAmount, costCurrency} = columns;
  if (contextUsed === null || contextSize === null) return null;
  return {
    contextUsed,
    contextSize,
    cost:
      costAmount === null || costCurrency === null
        ? null
        : {amount: costAmount, currency: costCurrency},
  };
}
