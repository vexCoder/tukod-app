import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {TestCaseRow, WorkItemTag} from './TestCaseRow';

const DONE = '#4cb782';
const FAILED = '#e5534b';
const FG = '#e6e6e8';
const MUTED = '#8a8b91';
const FAINT = '#5a5b61';

const mark = () => page.getByRole('img').element();

describe('TestCaseRow', () => {
  it('shows its mark, number, what it checks and, faint after, what should happen', async () => {
    await render(
      <TestCaseRow
        number={1}
        text="Builds the consent URL"
        expected="Has the client id, the scopes and a state"
        status="passed"
      />,
    );

    await expect.element(page.getByRole('img', {name: 'Passed'})).toBeVisible();
    expect(styleOf(mark()).color).toBe(rgb(DONE));
    const number = page.getByText('T1', {exact: true}).element();
    expect(styleOf(number).fontFamily).toContain('Iosevka');
    expect(styleOf(number).color).toBe(rgb(FAINT));
    expect(
      styleOf(page.getByText('Builds the consent URL').element()).color,
    ).toBe(rgb(FG));
    const expected = page
      .getByText('· Has the client id, the scopes and a state')
      .element();
    expect(styleOf(expected).color).toBe(rgb(FAINT));
  });

  it('says why it failed in red under it, its mark red', async () => {
    await render(
      <TestCaseRow
        number={3}
        text="Keeps tokens out of the logs"
        status="failed"
        note="The access token shows in a debug line"
      />,
    );

    await expect.element(page.getByRole('img', {name: 'Failed'})).toBeVisible();
    expect(styleOf(mark()).color).toBe(rgb(FAILED));
    const note = page
      .getByText('The access token shows in a debug line')
      .element();
    expect(styleOf(note).color).toBe(rgb(FAILED));
    expect(styleOf(note).fontFamily).toContain('Iosevka');
    expect(note.getBoundingClientRect().top).toBeGreaterThan(
      page
        .getByText('Keeps tokens out of the logs')
        .element()
        .getBoundingClientRect().bottom,
    );
  });

  it('mutes what it checks until it is tested, its note muted when it didn’t fail', async () => {
    await render(
      <TestCaseRow
        number={4}
        text="Retries once on a 5xx"
        status="untested"
        note="Not run yet: no network in the sandbox"
      />,
    );

    await expect
      .element(page.getByRole('img', {name: 'Not tested yet'}))
      .toBeVisible();
    expect(styleOf(mark()).color).toBe(rgb(FAINT));
    expect(
      styleOf(page.getByText('Retries once on a 5xx').element()).color,
    ).toBe(rgb(MUTED));
    expect(
      styleOf(
        page.getByText('Not run yet: no network in the sandbox').element(),
      ).color,
    ).toBe(rgb(MUTED));
  });

  it('shakes its mark once as it fails, but not when it shows already failed', async () => {
    const screen = await render(
      <TestCaseRow number={3} text="Keeps tokens out" status="failed" />,
    );
    expect(styleOf(mark()).animationName).toBe('none');

    await screen.rerender(
      <TestCaseRow number={3} text="Keeps tokens out" status="untested" />,
    );
    await screen.rerender(
      <TestCaseRow number={3} text="Keeps tokens out" status="failed" />,
    );

    expect(styleOf(mark()).animationName).toBe('shake');
  });

  it('pops its new mark in as it is recorded, but not on first show', async () => {
    const screen = await render(
      <TestCaseRow number={1} text="Builds the URL" status="untested" />,
    );
    expect(styleOf(mark()).transitionDuration).toBe('0s');

    await screen.rerender(
      <TestCaseRow number={1} text="Builds the URL" status="passed" />,
    );

    expect(styleOf(mark()).transitionProperty).toContain('scale');
    expect(styleOf(mark()).transitionDuration).toBe('0.08s');
  });

  it('opens to all of what should happen and what the agent said, where it is asked to', async () => {
    await render(
      <TestCaseRow
        number={1}
        text="Builds the consent URL"
        expected="Has the client id"
        note="Checked in Chromium"
        status="passed"
        opens
        tag={<WorkItemTag number={2} render={<a href="#w2" />} />}
      />,
    );
    const row = page.getByRole('button', {name: /Builds the consent URL/});
    // Closed, only a failure says why.
    await expect
      .element(page.getByText('Checked in Chromium'))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('link', {name: 'W2'}))
      .toHaveAttribute('href', '#w2');

    await row.click();

    await expect
      .element(page.getByText('Expected: Has the client id'))
      .toBeVisible();
    await expect.element(page.getByText('Checked in Chromium')).toBeVisible();
    await expect
      .element(page.getByText('· Has the client id'))
      .not.toBeVisible();
  });

  it('says why one failed without being opened, once', async () => {
    await render(
      <TestCaseRow
        number={3}
        text="Refuses another state"
        expected="It stops"
        note="It signed in"
        status="failed"
        opens
      />,
    );

    await expect.element(page.getByText('It signed in')).toBeVisible();
    await page.getByRole('button').click();
    await expect.element(page.getByText('Expected: It stops')).toBeVisible();
    expect(page.getByText('It signed in').elements()).toHaveLength(1);
  });

  it('stays inside its row however long it is, what should happen going first', async () => {
    await render(
      <div style={{width: 400}}>
        <TestCaseRow
          number={1}
          text={'long words '.repeat(20)}
          expected="It stops"
          status="untested"
          opens
          tag={<WorkItemTag number={2} render={<a href="#w2" />} />}
        />
      </div>,
    );

    const tag = page.getByRole('link', {name: 'W2'}).element();
    expect(tag.getBoundingClientRect().right).toBeLessThanOrEqual(
      tag.closest('div[style]')!.getBoundingClientRect().right,
    );
  });
});
