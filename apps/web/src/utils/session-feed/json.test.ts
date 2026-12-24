import {describe, expect, it} from 'vite-plus/test';
import {prettyJson} from './json';

describe('prettyJson', () => {
  it('puts each part on a line of its own', () => {
    expect(
      prettyJson(
        '{"id":"J1","done":false,"state":{"name":"To do"},"on":[1,2]}',
      ),
    ).toBe(
      [
        '{',
        '  "id": "J1",',
        '  "done": false,',
        '  "state": {',
        '    "name": "To do"',
        '  },',
        '  "on": [',
        '    1,',
        '    2',
        '  ]',
        '}',
      ].join('\n'),
    );
  });

  it('keeps every value as it came: marks in a string, long numbers, escapes, empty ones', () => {
    expect(
      prettyJson(
        '{ "a": "x, {y}: \\"z\\"", "n": 12345678901234567890, "u": "\\u00e9", "o": {}, "l": [ ] }',
      ),
    ).toBe(
      [
        '{',
        '  "a": "x, {y}: \\"z\\"",',
        '  "n": 12345678901234567890,',
        '  "u": "\\u00e9",',
        '  "o": {},',
        '  "l": []',
        '}',
      ].join('\n'),
    );
  });

  it('is nothing for text that isn’t an object or a list', () => {
    for (const text of ['Done.', '[x] done', '12', '"a"', '{"a":', '']) {
      expect(prettyJson(text)).toBeNull();
    }
  });
});
