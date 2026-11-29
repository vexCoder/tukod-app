import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {Changes, Outcome, Properties, Property} from './WorkItemParts';

const DONE = '#4cb782';
const FAILED = '#e5534b';

describe('Properties', () => {
  it('names each property, beside the page', async () => {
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
    expect(styleOf(panel.element()).position).toBe('sticky');
    await expect
      .element(panel.getByRole('region', {name: 'Status'}))
      .toHaveTextContent('StatusIn progress');
    await expect
      .element(panel.getByRole('region', {name: 'Approval'}))
      .toHaveTextContent('ApprovalNot approved');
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
