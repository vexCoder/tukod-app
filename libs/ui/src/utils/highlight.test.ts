import {describe, expect, it} from 'vite-plus/test';
import {highlight, languageOf, MAX_HIGHLIGHTED} from './highlight';

/** The code's parts that have a role, line by line, as `role:text`. */
async function rolesOf(code: string, language: string) {
  const lines = await highlight(code, language);
  return lines!.map(line =>
    line.flatMap(({role, text}) => (role ? [`${role}:${text}`] : [])),
  );
}

describe('languageOf', () => {
  it('goes by the file’s extension, or its whole name', () => {
    expect(languageOf('src/index.ts')).toBe('ts');
    expect(languageOf('src/App.TSX')).toBe('tsx');
    expect(languageOf('docker/Dockerfile')).toBe('dockerfile');
    expect(languageOf('.github/workflows/ci.yml')).toBe('yml');
  });

  it('knows no language for the rest', () => {
    expect(languageOf('LICENSE')).toBeNull();
    expect(languageOf('public/logo.png')).toBeNull();
    expect(languageOf('src.ts/notes')).toBeNull();
  });
});

describe('highlight', () => {
  it('tells keywords, strings, functions, types and comments apart, and leaves the rest', async () => {
    expect(
      await rolesOf(
        [
          'async refresh(token: Token) {',
          '  // Google keeps the old one valid for a week.',
          "  const kind = 'refresh_token';",
          '  return this.save(token, 30);',
          '}',
        ].join('\n'),
        'ts',
      ),
    ).toEqual([
      ['key:async', 'fn:refresh', 'type:Token'],
      ['comment:// Google keeps the old one valid for a week.'],
      ['key:const', "string:'refresh_token'"],
      ['key:return', 'key:this', 'fn:save'],
      [],
    ]);
  });

  it('keeps every character of every line, in order', async () => {
    const code = 'const a = `one\n\n  ${two} three`;\n\tb();\n';

    const lines = await highlight(code, 'ts');

    expect(lines!.map(l => l.map(t => t.text).join('')).join('\n')).toBe(code);
  });

  it('knows a string or comment that began lines before', async () => {
    expect(
      await rolesOf('/*\n * const\n */\nlet a = `b\nlet c`;', 'ts'),
    ).toEqual([
      ['comment:/*'],
      ['comment: * const'],
      ['comment: */'],
      ['key:let', 'string:`b'],
      ['string:let c`'],
    ]);
  });

  it('colours the other languages inside a file', async () => {
    const [line] = await rolesOf('<script>const a = 1;</script>', 'html');

    expect(line).toContain('key:const');
  });

  it('tells a key of JSON from its value', async () => {
    expect(await rolesOf('{"id": "J1", "done": false}', 'json')).toEqual([
      ['fn:"id"', 'string:"J1"', 'fn:"done"', 'key:false'],
    ]);
  });

  it('marks a diff’s added and removed lines', async () => {
    expect(await rolesOf('-one\n+two\n three', 'diff')).toEqual([
      ['removed:-one'],
      ['added:+two'],
      [],
    ]);
  });

  it('leaves a language it doesn’t know, and code too long, plain', async () => {
    expect(await highlight('let a;', 'klingon')).toBeNull();
    expect(await highlight('a'.repeat(MAX_HIGHLIGHTED + 1), 'ts')).toBeNull();
  });

  it('gives the page a turn between one piece of code and the next', async () => {
    const order: string[] = [];
    await highlight('let a;', 'ts');

    const both = Promise.all([
      highlight('let a;', 'ts').then(() => order.push('one')),
      highlight('let b;', 'ts').then(() => order.push('two')),
    ]);
    setTimeout(() => order.push('the page'));
    await both;

    expect(order.slice(0, 2)).toContain('the page');
  });
});
