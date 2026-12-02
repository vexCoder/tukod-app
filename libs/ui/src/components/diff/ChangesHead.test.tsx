import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {ChangesHead} from './ChangesHead';

const AMBER = '#e4b64b';
const FAINT = '#5a5b61';
const MUTED = '#8a8b91';

/** The head, by its element: inside a page's main, a header is no landmark. */
const head = () => page.elementLocator(document.querySelector('header')!);

describe('ChangesHead', () => {
  it('heads a work item with its number, title, column and totals', async () => {
    await render(
      <ChangesHead
        kind="item"
        number={1}
        title="Google OAuth client"
        column={{name: 'Done', color: 'green'}}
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
      .toHaveTextContent('W1Google OAuth clientDone3 files · +1,247 −418');
    expect(page.getByRole('button', {name: /Send/}).elements()).toEqual([]);
  });

  it('counts a work item’s review notes, and sends them', async () => {
    const onSend = vi.fn<() => void>();
    await render(
      <ChangesHead
        kind="item"
        number={1}
        title="Google OAuth client"
        files={1}
        added={2}
        removed={1}
        notes={1}
        onSend={onSend}
      />,
    );

    await expect
      .element(head())
      .toHaveTextContent('W1Google OAuth client1 file · +2 −11 noteSend to W1');
    await page.getByRole('button', {name: 'Send to W1'}).click();
    expect(onSend).toHaveBeenCalledOnce();
  });

  it('says who works on a work item now, by an amber dot', async () => {
    await render(
      <ChangesHead
        kind="item"
        number={3}
        title="Callback route"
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

  it('heads the whole task with what it is against, in mono', async () => {
    await render(
      <ChangesHead
        kind="whole"
        files={7}
        added={1315}
        removed={422}
        line="TUK-12's combined folder, against where it started"
      />,
    );

    await expect
      .element(page.getByRole('heading', {name: 'Whole task'}))
      .toBeVisible();
    await expect
      .element(head())
      .toHaveTextContent(
        "Whole task7 files · +1,315 −422TUK-12's combined folder, against where it started",
      );
    const line = page
      .getByText("TUK-12's combined folder, against where it started")
      .element();
    expect(styleOf(line).color).toBe(rgb(FAINT));
    expect(styleOf(line).fontFamily).toContain('Iosevka');
  });

  it('heads what no work item made', async () => {
    await render(
      <ChangesHead
        kind="loose"
        files={2}
        added={14}
        removed={0}
        line="Changes in TUK-12's combined folder that no work item made."
      />,
    );

    await expect
      .element(page.getByRole('heading', {name: 'Not from a work item'}))
      .toBeVisible();
    const line = page
      .getByText("Changes in TUK-12's combined folder that no work item made.")
      .element();
    expect(styleOf(line).color).toBe(rgb(MUTED));
  });
});
