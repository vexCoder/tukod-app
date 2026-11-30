import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {TestCaseRow} from './TestCaseRow';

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
});
