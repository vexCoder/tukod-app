import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {LoginsBanner} from './LoginsBanner';

const banner = () =>
  page.getByRole('region', {name: 'Logins to other computers'});

describe('LoginsBanner', () => {
  it('counts them and says tasks go without, for one and for more', async () => {
    const {rerender} = await render(
      <LoginsBanner count={3} onChoose={() => {}} onLeaveOut={() => {}} />,
    );
    await expect
      .element(banner())
      .toHaveTextContent(
        '3 logins in .env connect to other computers.New tasks go without them.ChooseKeep them out',
      );

    await rerender(
      <LoginsBanner count={1} onChoose={() => {}} onLeaveOut={() => {}} />,
    );
    await expect
      .element(banner())
      .toHaveTextContent(
        '1 login in .env connects to another computer.New tasks go without it.ChooseKeep it out',
      );
  });

  it('goes on by its two ways', async () => {
    const onChoose = vi.fn<() => void>();
    const onLeaveOut = vi.fn<() => void>();
    await render(
      <LoginsBanner count={3} onChoose={onChoose} onLeaveOut={onLeaveOut} />,
    );

    await page.getByRole('button', {name: 'Choose'}).click();
    expect(onChoose).toHaveBeenCalledOnce();
    expect(onLeaveOut).not.toHaveBeenCalled();
    await page.getByRole('button', {name: 'Keep them out'}).click();
    expect(onLeaveOut).toHaveBeenCalledOnce();
  });
});
