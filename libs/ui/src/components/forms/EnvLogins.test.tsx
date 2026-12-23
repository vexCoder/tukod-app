import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {EnvLogins, type EnvLoginsProps} from './EnvLogins';

const login = (
  name: string,
  fields: Partial<EnvLoginsProps['logins'][number]> = {},
) => ({name, files: ['.env'], choice: null, local: null, ...fields});

const choice = (name: string, option: string) =>
  page.getByRole('radiogroup', {name}).getByRole('radio', {name: option});
const save = () => page.getByRole('button', {name: 'Save'});

describe('EnvLogins', () => {
  it('leaves out each until it is picked, with the files it is in', async () => {
    await render(
      <EnvLogins
        logins={[login('DATABASE_URL', {files: ['.env', 'api/.env']})]}
        onSave={() => {}}
      />,
    );

    await expect.element(choice('DATABASE_URL', 'Leave out')).toBeChecked();
    await expect.element(page.getByText('.env, api/.env')).toBeVisible();
    // Never settled, so that is there to save too.
    await expect.element(save()).toBeEnabled();
  });

  it('has nothing to save while all is as it was picked', async () => {
    await render(
      <EnvLogins
        logins={[
          login('A_URL', {choice: 'allow'}),
          login('B_URL', {choice: 'local', local: 'redis://localhost'}),
        ]}
        onSave={() => {}}
      />,
    );

    await expect.element(choice('A_URL', 'Allow')).toBeChecked();
    expect(save().elements()).toEqual([]);
    await choice('A_URL', 'Leave out').click();
    await expect.element(save()).toBeVisible();
    await choice('A_URL', 'Allow').click();
    await expect.element(save()).not.toBeInTheDocument();
  });

  it('asks what goes in its place for one on this computer, and saves them all', async () => {
    const onSave = vi.fn<EnvLoginsProps['onSave']>();
    await render(
      <EnvLogins
        logins={[
          login('A_URL'),
          login('B_URL', {choice: 'local', local: 'redis://localhost'}),
        ]}
        onSave={onSave}
      />,
    );

    await choice('A_URL', 'Use a local one').click();
    await expect.element(save()).toBeDisabled();
    await page
      .getByRole('textbox', {name: 'A_URL on this computer'})
      .fill('postgres://localhost/app');
    await choice('B_URL', 'Leave out').click();
    await save().click();

    expect(onSave.mock.calls).toEqual([
      [
        [
          {name: 'A_URL', choice: 'local', local: 'postgres://localhost/app'},
          {name: 'B_URL', choice: 'leave_out', local: null},
        ],
      ],
    ]);
  });

  it('says why it was refused', async () => {
    await render(
      <EnvLogins logins={[login('A_URL')]} onSave={() => {}} error="No." />,
    );

    await expect.element(page.getByRole('alert')).toHaveTextContent('No.');
  });
});
