import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {WhereTag} from '../marks/WhereTag';
import {Message} from './Message';
import {Thread} from './Thread';

const YOU = '#17181b';

const PURPLE = '#a784e0';

describe('Message', () => {
  it('boxes yours, on the right, with where you were', async () => {
    await render(
      <Message
        kind="you"
        author="You"
        time="14:02"
        where={<WhereTag on="TUK-12" place="Board" />}
      >
        Why does refreshing a Google token fail with 401?
      </Message>,
    );

    const message = page.getByRole('article', {name: 'You at 14:02'});
    await expect.element(message.getByText('on TUK-12 · Board')).toBeVisible();
    expect(styleOf(message.element()).flexDirection).toBe('row-reverse');
    const box = message
      .getByText('Why does refreshing a Google token fail with 401?')
      .element().parentElement;
    expect(styleOf(box as Element).backgroundColor).toBe(rgb(YOU));
    expect(
      styleOf(
        page
          .getByText('Why does refreshing a Google token fail with 401?')
          .element(),
      ).fontSize,
    ).toBe('14px');
  });

  it('leaves an agent’s open, another agent’s name in purple', async () => {
    await render(
      <div>
        <Message kind="agent" author="Claude Code" time="14:04">
          T1 and T2 pass.
        </Message>
        <Message kind="other" author="Claude Code on W1" about="Auth settings">
          Keep that key.
        </Message>
      </div>,
    );

    const agent = page.getByRole('article', {name: 'Claude Code at 14:04'});
    expect(styleOf(agent.element()).flexDirection).toBe('row');
    const box = agent.getByText('T1 and T2 pass.').element().parentElement;
    expect(styleOf(box as Element).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    const other = page.getByText('Claude Code on W1', {exact: true}).element();
    expect(styleOf(other).color).toBe(rgb(PURPLE));
    await expect.element(page.getByText('Auth settings')).toBeVisible();
  });

  it('has everyone’s as a card over the whole width in a thread, yours lighter', async () => {
    await render(
      <div style={{width: 600}}>
        <Thread>
          <Message kind="you" author="You">
            Is it kept?
          </Message>
          <Message kind="agent" author="Build">
            It is.
          </Message>
        </Thread>
      </div>,
    );

    const cards = page
      .getByRole('article')
      .elements()
      .map(message => {
        const [avatar, box] = message.children;
        expect(avatar!.getBoundingClientRect().left).toBe(
          message.getBoundingClientRect().left,
        );
        expect(box!.getBoundingClientRect().width).toBe(600 - 26 - 10);
        expect(styleOf(box!).borderTopWidth).toBe('1px');
        return styleOf(box!).backgroundColor;
      });
    expect(cards[0]).toBe(rgb(YOU));
    expect(cards[1]).not.toBe(cards[0]);
  });

  it('copies its Markdown as written, from its right-click menu', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    await render(
      <Message
        kind="agent"
        author="Claude Code"
        markdown="**Done**, see `a.ts`"
      >
        Done, see a.ts
      </Message>,
    );

    await page.getByRole('article').click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Copy as Markdown'}).click();

    expect(writeText.mock.calls).toEqual([['**Done**, see `a.ts`']]);
    writeText.mockRestore();
  });
});
