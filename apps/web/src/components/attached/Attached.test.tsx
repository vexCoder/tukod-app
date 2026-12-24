import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderComponent} from '@/testing/render-component';
import {Attached} from './Attached';

const DOT =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const plan = {name: 'plan.pdf', path: 'C:\\sent\\plan.pdf', size: 1_258_291};

describe('Attached', () => {
  it('shows the pictures and the files, and one clicked in its folder, saying when it is gone', async () => {
    const {backend} = await renderComponent(b => {
      b.sentFiles = [plan];
      return {
        ui: (
          <Attached
            images={[{mimeType: 'image/png', data: DOT}]}
            files={[plan]}
          />
        ),
      };
    });

    await expect
      .element(page.getByRole('img', {name: 'Picture 1'}))
      .toBeVisible();
    await expect.element(page.getByText('1.2 MB · pdf')).toBeVisible();
    const file = page.getByRole('button', {
      name: 'Show plan.pdf in its folder',
    });
    await file.click();
    await expect.poll(() => backend.shownInFolder).toEqual([plan.path]);
    expect(page.getByRole('alert').elements()).toEqual([]);

    backend.sentFiles = [];
    await file.click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is no file at C:\\sent\\plan.pdf anymore.');
  });
});
