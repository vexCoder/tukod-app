import {describe, expect, it} from 'vite-plus/test';
import {
  type Deed,
  deedWords,
  failedWords,
  kindWords,
  wordsText,
} from './call-words';

describe('deedWords', () => {
  const said = (deed: Deed, input = {}, path?: string) => {
    const found = deedWords(deed, input, path);
    return found && [found.icon, wordsText(found.words)];
  };

  it('says what the call did and to what, and where it looked', () => {
    expect(said({act: 'search_web', to: 'oauth state'})).toEqual([
      'web',
      'Searched the web oauth state',
    ]);
    expect(said({act: 'open_page', to: 'https://www.google.com/a'})).toEqual([
      'web',
      'Opened google.com/a',
    ]);
    expect(
      said({act: 'find_files', to: '**/*.ts', in: 'W:\\tukod\\src'}),
    ).toEqual(['search', 'Looked for files **/*.ts in src']);
    expect(said({act: 'search_text', to: 'verify'})).toEqual([
      'search',
      'Searched for verify',
    ]);
    expect(said({act: 'create_file'}, {}, 'src/state.ts')).toEqual([
      'new_file',
      'Created state.ts',
    ]);
    expect(said({act: 'ask_helper', to: 'Find the check'})).toEqual([
      'helper',
      'Asked a helper Find the check',
    ]);
    expect(said({act: 'stop_command'})).toEqual([
      'stop',
      'Stopped a command it was running',
    ]);
  });

  it('names an app’s tool in words, with the one short thing it was given', () => {
    const issue = {act: 'use_app', app: 'linear', to: 'get_issue'};

    expect(said(issue, {id: 'J1210'})).toEqual([
      'app',
      'Linear Get issue J1210',
    ]);
    expect(said(issue, {id: 'J1210', full: true})).toEqual([
      'app',
      'Linear Get issue',
    ]);
    expect(said(issue, {query: 'x'.repeat(41)})).toEqual([
      'app',
      'Linear Get issue',
    ]);
  });

  it('is nothing for one it doesn’t know', () => {
    expect(said({act: 'dance'})).toBeNull();
  });
});

describe('kindWords', () => {
  const of = (
    kind: Parameters<typeof kindWords>[0],
    more: Partial<Parameters<typeof kindWords>[1]>,
  ) =>
    wordsText(
      kindWords(kind, {
        command: '',
        query: '',
        url: '',
        path: undefined,
        title: 'Its title',
        ...more,
      }),
    );

  it('says a kind’s verb with what it was about', () => {
    expect(of('execute', {command: 'ls'})).toBe('Ran ls');
    expect(of('read', {path: 'W:\\a\\b.ts'})).toBe('Read b.ts');
    expect(of('search', {query: 'verify'})).toBe('Searched for verify');
    expect(of('fetch', {url: 'http://a.dev'})).toBe('Opened a.dev');
  });

  it('is only its title when that is all there is to say', () => {
    expect(of('think', {})).toBe('Its title');
    expect(of('search', {})).toBe('Its title');
    expect(of('other', {})).toBe('Its title');
  });
});

describe('failedWords', () => {
  it('says it couldn’t, and leaves what did run and then failed', () => {
    expect(failedWords({verb: 'Created task', target: 'Sign in'})).toEqual({
      verb: 'Couldn’t create task',
      target: 'Sign in',
    });
    expect(failedWords({verb: 'Searched the web'}).verb).toBe(
      'Couldn’t search the web',
    );
    expect(failedWords({verb: 'Ran', target: 'ls'}).verb).toBe('Ran');
    expect(failedWords({verb: ''}).verb).toBe('');
  });
});
