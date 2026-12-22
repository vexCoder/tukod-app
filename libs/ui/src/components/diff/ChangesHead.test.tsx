import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {ChangesHead} from './ChangesHead';

const AMBER = '#e4b64b';
const FAINT = '#5a5b61';

/** The head, by its element: inside a page's main, a header is no landmark. */
const head = () => page.elementLocator(document.querySelector('header')!);

describe('ChangesHead', () => {
  it('heads a work item with its colour, number, title and totals', async () => {
    await render(
      <ChangesHead
        kind="item"
        number={1}
        title="Google OAuth client"
        color="blue"
        files={3}
        added={1247}
        removed={418}
      />,
    );

    await expect
      .element(page.getByRole('heading', {name: 'Google OAuth client'}))
      .toBeVisible();
    await expect
      .element(head())
      .toHaveTextContent('W1Google OAuth client3 files · +1,247 −418');
    expect(
      head().element().querySelector('[data-color="blue"]'),
    ).not.toBeNull();
    expect(
      page.getByRole('button', {name: 'Request changes'}).elements(),
    ).toEqual([]);
  });

  it('counts the review notes, and asks for the changes they say', async () => {
    const onSend = vi.fn<() => void>();
    await render(
      <ChangesHead
        kind="item"
        number={1}
        title="Google OAuth client"
        color="blue"
        files={1}
        added={2}
        removed={1}
        notes={1}
        onSend={onSend}
      />,
    );

    await expect
      .element(head())
      .toHaveTextContent(
        'W1Google OAuth client1 file · +2 −11 noteRequest changes',
      );
    await page.getByRole('button', {name: 'Request changes'}).click();
    expect(onSend).toHaveBeenCalledOnce();
  });

  it('can ask for changes before there is any note', async () => {
    const onSend = vi.fn<() => void>();
    await render(
      <ChangesHead
        kind="whole"
        files={1}
        added={2}
        removed={1}
        onSend={onSend}
      />,
    );

    await expect
      .element(head())
      .toHaveTextContent('All changes1 file · +2 −1Request changes');
    await page.getByRole('button', {name: 'Request changes'}).click();
    expect(onSend).toHaveBeenCalledOnce();
  });

  it('says who works on a work item now, by an amber dot', async () => {
    await render(
      <ChangesHead
        kind="item"
        number={3}
        title="Callback route"
        color="pink"
        files={2}
        added={62}
        removed={4}
        live
        line="Build is working on W3. These are its changes so far."
      />,
    );

    const line = page.getByText(
      'Build is working on W3. These are its changes so far.',
    );
    await expect.element(line).toBeVisible();
    const dot = head().element().querySelector('[data-updating] > span')!;
    expect(sameColor(styleOf(dot).backgroundColor, AMBER)).toBe(true);
    expect(dot.getBoundingClientRect().width).toBe(6);
  });

  it('heads all changes with what it is against, in mono', async () => {
    await render(
      <ChangesHead
        kind="whole"
        files={7}
        added={1315}
        removed={422}
        line="Against dev, where it started"
      />,
    );

    await expect
      .element(page.getByRole('heading', {name: 'All changes'}))
      .toBeVisible();
    await expect
      .element(head())
      .toHaveTextContent(
        'All changes7 files · +1,315 −422Against dev, where it started',
      );
    const line = page.getByText('Against dev, where it started').element();
    expect(styleOf(line).color).toBe(rgb(FAINT));
    expect(styleOf(line).fontFamily).toContain('Iosevka');
  });
});
