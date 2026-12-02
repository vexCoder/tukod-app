import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {
  Changes,
  ItemAgent,
  Outcome,
  Properties,
  Property,
} from './WorkItemParts';

const DONE = '#4cb782';

const FAILED = '#e5534b';

const FAINT = '#5a5b61';

const MUTED = '#8a8b91';

const AMBER = '#e4b64b';

describe('Properties', () => {
  it('names each property, one under another', async () => {
    await render(
      <Properties>
        <Property label="Status">
          <p>In progress</p>
        </Property>
        <Property label="Approval">
          <p>Not approved</p>
        </Property>
      </Properties>,
    );

    const panel = page.getByRole('complementary', {name: 'Properties'});
    await expect
      .element(panel.getByRole('region', {name: 'Status'}))
      .toHaveTextContent('StatusIn progress');
    await expect
      .element(panel.getByRole('region', {name: 'Approval'}))
      .toHaveTextContent('ApprovalNot approved');
  });
});

describe('ItemAgent', () => {
  it('shows an idle agent’s bot, its name, and its conversation faint under it, inset', async () => {
    await render(
      <ul>
        <ItemAgent
          name="Build"
          working={false}
          line="idle · its conversation since 13:40"
        />
      </ul>,
    );
    const build = page.getByRole('listitem', {name: 'Build'});

    await expect
      .element(build)
      .toHaveTextContent('Buildidle · its conversation since 13:40');
    const icon = build.element().querySelector('svg')!;
    expect(icon.classList).toContain('lucide-bot');
    expect(styleOf(icon).color).toBe(rgb(MUTED));
    const line = build.getByText('idle · its conversation since 13:40');
    expect(styleOf(line.element()).color).toBe(rgb(FAINT));
    expect(styleOf(line.element()).paddingLeft).toBe('22px');
  });

  it('turns an amber loader for an agent that is working', async () => {
    await render(
      <ul>
        <ItemAgent
          name="Reviewer"
          working
          line="working · a new conversation since 14:09"
        />
      </ul>,
    );
    const reviewer = page.getByRole('listitem', {name: 'Reviewer'});

    const loader = reviewer.getByRole('img', {name: 'working'});
    await expect.element(loader).toBeVisible();
    expect(styleOf(loader.element()).color).toBe(rgb(AMBER));
    expect(loader.element().classList).toContain('animate-spin');
  });
});

describe('Outcome', () => {
  it('says what the agent did, with a green line down its side', async () => {
    await render(
      <Outcome by="Claude Code">GoogleClient refreshes tokens.</Outcome>,
    );

    const outcome = page.getByRole('region', {
      name: 'Outcome, from Claude Code',
    });
    await expect
      .element(outcome.getByText('GoogleClient refreshes tokens.'))
      .toBeVisible();
    expect(styleOf(outcome.element()).borderLeftColor).toBe(rgb(DONE));
  });
});

describe('Changes', () => {
  const FILES = [
    {
      path: 'src/google-client.ts',
      added: 2,
      removed: 1,
      hunks: [
        {
          header: '@@ -84,7 +84,9 @@ export class GoogleClient',
          lines: [
            {kind: 'context' as const, text: '  async refresh(token: Token) {'},
            {kind: 'remove' as const, text: "      grant_type: 'refresh',"},
            {kind: 'add' as const, text: "      grant_type: 'refresh_token',"},
          ],
        },
      ],
    },
    {path: 'src/index.ts', added: 2, removed: 3},
  ];

  it('counts the files and lines, and opens a file to its diff', async () => {
    await render(<Changes files={FILES} />);

    await expect.element(page.getByText('2 files · +4 −4')).toBeVisible();
    const file = page.getByRole('button', {name: /src\/google-client\.ts/});
    await expect.element(file).toHaveAttribute('aria-expanded', 'false');
    await file.click();

    const removed = page.getByText("grant_type: 'refresh',", {exact: false});
    const added = page.getByText("grant_type: 'refresh_token',", {
      exact: false,
    });
    await expect.element(added).toBeVisible();
    expect(
      sameColor(styleOf(added.element()).backgroundColor, `${DONE}14`),
    ).toBe(true);
    expect(
      sameColor(styleOf(removed.element()).backgroundColor, `${FAILED}14`),
    ).toBe(true);
  });

  it('says it follows the agent while it works, and opens the files asked', async () => {
    await render(
      <Changes
        files={FILES}
        live="Claude Code"
        open={['src/google-client.ts']}
      />,
    );

    await expect
      .element(page.getByText('updating as Claude Code works'))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: /src\/google-client\.ts/}))
      .toHaveAttribute('aria-expanded', 'true');
  });
});

describe('Changes’ line numbers', () => {
  it('numbers each line from its hunk’s head: a removed line by the old file, the rest by the new', async () => {
    await render(
      <Changes
        open={['src/google-client.ts']}
        files={[
          {
            path: 'src/google-client.ts',
            added: 2,
            removed: 1,
            hunks: [
              {
                header: '@@ -84,4 +84,5 @@ export class GoogleClient',
                lines: [
                  {kind: 'context', text: '  async refresh(token: Token) {'},
                  {kind: 'remove', text: "      grant_type: 'refresh',"},
                  {kind: 'add', text: "      grant_type: 'refresh_token',"},
                  {kind: 'add', text: '      refresh_token: token.refresh,'},
                  {kind: 'context', text: '    });'},
                ],
              },
            ],
          },
        ]}
      />,
    );

    const numbers = [...document.querySelectorAll('[data-line-number]')].map(
      n => n.textContent,
    );
    expect(numbers).toEqual(['84', '85', '85', '86', '87']);
    const first = document.querySelector('[data-line-number]')!;
    expect(styleOf(first).fontSize).toBe('11px');
    expect(styleOf(first).color).toBe(rgb(FAINT));
  });

  it('leaves lines unnumbered when its head doesn’t say where it is', async () => {
    await render(
      <Changes
        open={['notes.md']}
        files={[
          {
            path: 'notes.md',
            added: 1,
            removed: 0,
            hunks: [
              {header: '@@ edit 1 @@', lines: [{kind: 'add', text: 'Hello'}]},
            ],
          },
        ]}
      />,
    );

    await expect.element(page.getByText('Hello', {exact: false})).toBeVisible();
    expect(document.querySelectorAll('[data-line-number]')).toHaveLength(0);
  });
});

describe('Changes’ lit hunks', () => {
  const at = (lines: string[], removed = false) => [
    {
      path: 'src/google-client.ts',
      added: removed ? 0 : lines.length,
      removed: removed ? lines.length : 0,
      hunks: [
        {
          header: '@@ -10,1 +10,1 @@',
          lines: lines.map(text => ({
            kind: removed ? ('remove' as const) : ('add' as const),
            text,
          })),
        },
        {
          header: '@@ -40,1 +40,1 @@',
          lines: [{kind: 'context' as const, text: 'export {}'}],
        },
      ],
    },
  ];
  const lit = () => [...document.querySelectorAll('[data-lit]')];

  it('lights nothing on first show', async () => {
    await render(<Changes open={['src/google-client.ts']} files={at(['a'])} />);

    await expect
      .element(page.getByText('export {}', {exact: false}))
      .toBeVisible();
    expect(lit()).toEqual([]);
  });

  it('lights a hunk green as it changes, then fades it back, leaving the others be', async () => {
    const screen = await render(
      <Changes open={['src/google-client.ts']} files={at(['a'])} />,
    );

    await screen.rerender(
      <Changes open={['src/google-client.ts']} files={at(['a', 'b'])} />,
    );

    await expect.poll(() => lit().length).toBe(1);
    const light = lit()[0]!;
    expect(light.parentElement!.textContent).toContain('b');
    expect(light.parentElement!.textContent).not.toContain('export {}');
    expect(sameColor(styleOf(light).backgroundColor, `${DONE}33`)).toBe(true);
    expect(Number(styleOf(light).opacity)).toBeGreaterThan(0.5);
    await expect
      .poll(() => Number(styleOf(light).opacity), {timeout: 2000})
      .toBe(0);
  });

  it('lights a hunk that only removes red', async () => {
    const screen = await render(
      <Changes open={['src/google-client.ts']} files={at(['a'], true)} />,
    );

    await screen.rerender(
      <Changes open={['src/google-client.ts']} files={at(['a', 'b'], true)} />,
    );

    await expect.poll(() => lit().length).toBe(1);
    expect(sameColor(styleOf(lit()[0]!).backgroundColor, `${FAILED}33`)).toBe(
      true,
    );
  });
});
