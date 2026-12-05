import {describe, expect, it} from 'vite-plus/test';
import {toSettings} from './settings';

describe('toSettings', () => {
  it('turns a choice option into a setting with its choices', () => {
    expect(
      toSettings([
        {
          id: 'model',
          name: 'Model',
          description: 'Which model to use',
          category: 'model',
          type: 'select',
          currentValue: 'opus',
          options: [
            {value: 'opus', name: 'Opus', description: 'Most capable'},
            {value: 'sonnet', name: 'Sonnet'},
          ],
        },
      ]),
    ).toEqual([
      {
        id: 'model',
        name: 'Model',
        description: 'Which model to use',
        category: 'model',
        value: 'opus',
        choices: [
          {value: 'opus', name: 'Opus', description: 'Most capable'},
          {value: 'sonnet', name: 'Sonnet', description: null},
        ],
      },
    ]);
  });

  it('flattens grouped choices into one list, in order', () => {
    const [setting] = toSettings([
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: 'b',
        options: [
          {group: 'fast', name: 'Fast', options: [{value: 'a', name: 'A'}]},
          {
            group: 'smart',
            name: 'Smart',
            options: [
              {value: 'b', name: 'B'},
              {value: 'c', name: 'C'},
            ],
          },
        ],
      },
    ]);

    expect(setting?.choices.map(c => c.value)).toEqual(['a', 'b', 'c']);
  });

  it('gives an on/off option no choices', () => {
    expect(
      toSettings([
        {id: 'fast', name: 'Fast', type: 'boolean', currentValue: true},
      ]),
    ).toEqual([
      {
        id: 'fast',
        name: 'Fast',
        description: null,
        category: null,
        value: true,
        choices: [],
      },
    ]);
  });
});
