import {describe, expect, it} from 'vite-plus/test';
import {usageFromColumns, usageToColumns} from './usage';

const empty = {
  contextUsed: null,
  contextSize: null,
  costAmount: null,
  costCurrency: null,
};

describe('usage columns', () => {
  it('stores usage with its cost in four columns', () => {
    expect(
      usageToColumns({
        contextUsed: 41000,
        contextSize: 1000000,
        cost: {amount: 0.21, currency: 'USD'},
      }),
    ).toEqual({
      contextUsed: 41000,
      contextSize: 1000000,
      costAmount: 0.21,
      costCurrency: 'USD',
    });
  });

  it('leaves the cost columns empty when there is no cost', () => {
    expect(
      usageToColumns({contextUsed: 10, contextSize: 100, cost: null}),
    ).toEqual({
      contextUsed: 10,
      contextSize: 100,
      costAmount: null,
      costCurrency: null,
    });
  });

  it('leaves every column empty when there is no usage', () => {
    expect(usageToColumns(null)).toEqual(empty);
  });

  it('reads the columns back into usage with its cost', () => {
    expect(
      usageFromColumns({
        contextUsed: 41000,
        contextSize: 1000000,
        costAmount: 0.21,
        costCurrency: 'USD',
      }),
    ).toEqual({
      contextUsed: 41000,
      contextSize: 1000000,
      cost: {amount: 0.21, currency: 'USD'},
    });
  });

  it('reads usage without a cost', () => {
    expect(
      usageFromColumns({...empty, contextUsed: 10, contextSize: 100}),
    ).toEqual({contextUsed: 10, contextSize: 100, cost: null});
  });

  it('reads no usage when the context columns are empty', () => {
    expect(usageFromColumns(empty)).toBeNull();
    expect(usageFromColumns({...empty, contextUsed: 10})).toBeNull();
  });

  it('reads no cost when half of it is missing', () => {
    expect(
      usageFromColumns({
        contextUsed: 10,
        contextSize: 100,
        costAmount: 0.5,
        costCurrency: null,
      })?.cost,
    ).toBeNull();
  });
});
