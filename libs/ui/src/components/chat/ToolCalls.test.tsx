import {SquareTerminal} from 'lucide-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {HeldOpen, Part} from './Part';
import {
  CallFold,
  CallLine,
  ChangeDetail,
  CommandDetail,
  FileDetail,
  MarkdownDetail,
} from './ToolCalls';

describe('CallLine', () => {
  it('says what a call does with its command beside it, and opens to its detail', async () => {
    await render(
      <CallLine
        icon={SquareTerminal}
        status="done"
        says="Run the auth tests"
        verb="Ran"
        target="pnpm test"
        time="14:02"
        detail="2 passed"
      />,
    );

    const line = page.getByRole('button');
    expect(line.element().textContent).toBe('Run the auth testspnpm test');
    await expect.element(line.getByRole('img', {name: 'done'})).toBeVisible();
    await expect.element(page.getByText('14:02')).toBeVisible();
    await line.click();
    await expect.element(page.getByText('2 passed')).toBeVisible();
  });

  it('says only the verb and the command without words of its own', async () => {
    await render(
      <CallLine
        icon={SquareTerminal}
        status="failed"
        verb="Ran"
        target="grep -r token"
      />,
    );

    await expect.element(page.getByText('Ran', {exact: true})).toBeVisible();
    await expect.element(page.getByText('grep -r token')).toBeVisible();
    await expect.element(page.getByRole('img', {name: 'failed'})).toBeVisible();
    // Nothing to open.
    await expect.element(page.getByRole('button')).not.toBeInTheDocument();
  });
});

describe('CallLine, by its parts', () => {
  it('sets what it did it to apart, with the key before and the rest after', async () => {
    await render(
      <CallLine
        icon={SquareTerminal}
        status="done"
        verb="Marked"
        reference="T1"
        target="passed"
        ended="passed"
        about="of W2"
      />,
    );

    const line = page.getByText('Marked').element().parentElement!;
    expect(line.textContent).toBe('MarkedT1passedof W2');
    const colorOf = (text: string) =>
      styleOf(page.getByText(text, {exact: true}).element()).color;
    expect(colorOf('T1')).toBe(colorOf('of W2'));
    expect(colorOf('passed')).not.toBe(colorOf('Marked'));
  });

  it('says the person said no, quietly, with no mark of how it went', async () => {
    await render(
      <CallLine
        icon={SquareTerminal}
        status="refused"
        says="Delete the build"
        verb="Ran"
        target="rm -r dist"
      />,
    );

    const line = page.getByText('You said no').element().parentElement!;
    expect(line.textContent).toBe('You said noDelete the buildrm -r dist');
    await expect.element(page.getByRole('img')).not.toBeInTheDocument();
  });
});

describe('CallFold', () => {
  it('is one line until it is opened to each call, whose mark comes first', async () => {
    await render(
      <CallFold
        summary="Ran 3 commands · 41s"
        running={false}
        doing="Check the types"
        time="14:02"
      >
        <CallLine
          icon={SquareTerminal}
          status="done"
          says="Check the types"
          target="npx tsc"
          time="14:01"
        />
      </CallFold>,
    );

    const fold = page.getByRole('button', {name: /Ran 3 commands · 41s/});
    await expect.element(fold).toHaveAttribute('aria-expanded', 'false');
    // Done, it no longer says what the newest does.
    await expect
      .element(page.getByText('· Check the types'))
      .not.toBeInTheDocument();
    await fold.click();

    const says = page.getByText('Check the types');
    await expect.element(says).toBeVisible();
    const mark = page.getByRole('img', {name: 'done'}).last();
    expect(mark.element().getBoundingClientRect().right).toBeLessThan(
      says.element().getBoundingClientRect().left,
    );
    // Its own time is the fold's to tell.
    await expect.element(page.getByText('14:01')).not.toBeInTheDocument();
  });

  it('says what the newest one does while they run', async () => {
    await render(
      <CallFold
        summary="Running 2 commands, 1 tool"
        running
        doing="Write the work items"
      >
        {null}
      </CallFold>,
    );

    await expect
      .element(page.getByRole('img', {name: 'running'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('button'))
      .toHaveTextContent('Running 2 commands, 1 tool· Write the work items');
  });

  it('is open while it is held, then as the person left it', async () => {
    const fold = (...held: string[]) => (
      <HeldOpen value={new Set(held)}>
        <Part id="fold-1">
          <CallFold summary="Ran 3 commands" running={false}>
            inside
          </CallFold>
        </Part>
      </HeldOpen>
    );
    const screen = await render(fold('fold-1'));
    await expect.element(page.getByText('inside')).toBeVisible();

    await screen.rerender(fold('fold-2'));
    await expect.element(page.getByText('inside')).not.toBeInTheDocument();
  });
});

describe('CommandDetail', () => {
  it('shows a command and its output in blocks of their own, each to copy', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    await render(
      <CommandDetail command={'pnpm test\n&& ls'} output="2 passed" />,
    );

    const [command, output] = page.getByRole('figure').elements();
    expect(command!.querySelector('figcaption')!.textContent).toBe('command');
    expect(command!.querySelector('pre')!.textContent).toBe('pnpm test&& ls');
    expect(output!.querySelector('figcaption')!.textContent).toBe('output');
    expect(output!.querySelector('pre')!.textContent).toBe('2 passed');
    for (const copy of page.getByRole('button', {name: 'Copy code'}).all()) {
      await copy.click();
    }
    expect(writeText.mock.calls.map(([text]) => text)).toEqual([
      'pnpm test\n&& ls',
      '2 passed',
    ]);
    writeText.mockRestore();
  });

  it('keeps long output short, scrolling both ways, with its head in place', async () => {
    await render(
      <div className="w-dock">
        <CommandDetail
          command="ls"
          output={Array.from(
            {length: 200},
            (_, n) => `${n} ${'x'.repeat(200)}`,
          ).join('\n')}
        />
      </div>,
    );

    const lines = page
      .getByRole('figure')
      .last()
      .element()
      .querySelector('pre')!;
    expect(lines.clientHeight).toBeLessThanOrEqual(320);
    expect(lines.scrollHeight).toBeGreaterThan(1000);
    expect(lines.scrollWidth).toBeGreaterThan(lines.clientWidth);
    expect(styleOf(lines).overflowY).toBe('auto');
    expect(styleOf(lines).overflowX).toBe('auto');
  });

  it('shows no output for a command that printed none', async () => {
    await render(<CommandDetail command="true" output="" />);

    expect(page.getByRole('figure').elements()).toHaveLength(1);
  });

  it('colours the command, and lets a long one go on under itself', async () => {
    await render(
      <div className="w-dock">
        <CommandDetail
          command={`cd apps && echo "${'x'.repeat(300)}"`}
          output=""
        />
      </div>,
    );

    const lines = page.getByRole('figure').element().querySelector('pre')!;
    await expect
      .poll(() => lines.querySelector('[data-role=string]')?.textContent)
      .toContain('xxx');
    expect(lines.scrollWidth).toBe(lines.clientWidth);
  });
});

describe('FileDetail', () => {
  it('numbers the lines as in the file, and copies them without', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    await render(
      <FileDetail path={'src\\a.ts'} text={'const a = 1;\nlet b;'} from={9} />,
    );

    const figure = page.getByRole('figure').element();
    expect(
      [...figure.querySelectorAll('[data-line-number]')].map(n =>
        n.getAttribute('data-line-number'),
      ),
    ).toEqual(['9', '10']);
    await expect
      .poll(() => figure.querySelector('[data-role=key]')?.textContent)
      .toBe('const');
    await page.getByRole('button', {name: 'Copy code'}).click();
    expect(writeText.mock.calls).toEqual([['const a = 1;\nlet b;']]);
    writeText.mockRestore();
  });
});

describe('ChangeDetail', () => {
  it('shows what went and what came, coloured, a gap where lines are left out, and copies the new lines', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    await render(
      <ChangeDetail
        path="src/a.ts"
        lines={[
          {kind: 'context', text: 'const a = 1;'},
          {kind: 'remove', text: 'let b;'},
          {kind: 'add', text: 'var b;'},
          null,
          {kind: 'add', text: 'return b;'},
        ]}
      />,
    );

    const figure = page.getByRole('figure').element();
    const keys = () =>
      [...figure.querySelectorAll('[data-role=key]')].map(k => k.textContent);
    await expect.poll(keys).toEqual(['const', 'let', 'var', 'return']);
    expect(figure.querySelector('code')!.textContent).toBe(
      'const a = 1;−let b;+var b;⋯+return b;',
    );
    await page.getByRole('button', {name: 'Copy code'}).click();
    expect(writeText.mock.calls).toEqual([
      ['const a = 1;\nvar b;\n\nreturn b;'],
    ]);
    writeText.mockRestore();
  });
});

describe('MarkdownDetail', () => {
  it('reads another tool’s text as Markdown, its fences as code', async () => {
    await render(
      <MarkdownDetail
        text={'- **TUK-12**: Google auth\n\n```ts\nlet a;\n```'}
      />,
    );

    await expect.element(page.getByRole('listitem')).toBeVisible();
    expect(
      page.getByRole('figure').element().querySelector('pre')!.textContent,
    ).toBe('let a;');
  });
});
