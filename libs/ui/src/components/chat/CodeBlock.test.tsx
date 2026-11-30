import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {CodeBlock} from './CodeBlock';

const DONE = '#4cb782';

describe('CodeBlock', () => {
  it('shows its language, file and lines, the added ones green, and copies them', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    await render(
      <CodeBlock
        language="ts"
        path="src/google-client.ts"
        code={"const body = {\n  grant_type: 'refresh_token',\n};"}
        added={[2]}
      />,
    );

    await expect.element(page.getByText('src/google-client.ts')).toBeVisible();
    const added = page.getByText("grant_type: 'refresh_token',").element();
    expect(styleOf(added).color).toBe(rgb(DONE));
    await page.getByRole('button', {name: 'Copy code'}).click();

    expect(writeText).toHaveBeenCalledWith(
      "const body = {\n  grant_type: 'refresh_token',\n};",
    );
    await expect
      .element(page.getByRole('button', {name: 'Copied'}))
      .toBeVisible();
    writeText.mockRestore();
  });
});
