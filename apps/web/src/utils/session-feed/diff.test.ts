import {describe, expect, it} from 'vite-plus/test';
import {diffLines} from './diff';

describe('diffLines', () => {
  it('keeps what both have, and removes and adds the rest in order', () => {
    expect(
      diffLines(
        "  const body = {\n    grant_type: 'refresh',\n  };\n",
        "  const body = {\n    grant_type: 'refresh_token',\n    refresh_token: token.refresh,\n  };\n",
      ),
    ).toEqual([
      {kind: 'context', text: '  const body = {'},
      {kind: 'remove', text: "    grant_type: 'refresh',"},
      {kind: 'add', text: "    grant_type: 'refresh_token',"},
      {kind: 'add', text: '    refresh_token: token.refresh,'},
      {kind: 'context', text: '  };'},
    ]);
  });

  it('adds every line of a new file', () => {
    expect(diffLines('', 'a\nb')).toEqual([
      {kind: 'add', text: 'a'},
      {kind: 'add', text: 'b'},
    ]);
  });
});
