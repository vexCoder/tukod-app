import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {MOST_PICTURES, usePictureDraft} from './use-picture-draft';

const png = (name: string) =>
  new File([new Uint8Array([1, 2, 3])], name, {type: 'image/png'});

let draft!: ReturnType<typeof usePictureDraft>;
let refused: string[] = [];

/** The hook for chat `key`, its pictures listed by name. */
function Draft() {
  const [key, setKey] = useState('a');
  draft = usePictureDraft(key, message => refused.push(message));
  return (
    <>
      <button onClick={() => setKey(key === 'a' ? 'b' : 'a')}>Switch</button>
      <ul aria-label="Waiting">
        {draft.files.map(f => (
          <li key={f.id}>{`${f.name} · ${f.size} · ${f.kind}`}</li>
        ))}
      </ul>
    </>
  );
}

const waiting = () =>
  page
    .getByRole('list', {name: 'Waiting'})
    .getByRole('listitem')
    .elements()
    .map(e => e.textContent);

describe('usePictureDraft', () => {
  it('keeps the pictures added for each key apart, and drops one or all', async () => {
    refused = [];
    await render(<Draft />);

    await draft.add([png('one.png'), png('two.png')]);
    await expect
      .poll(waiting)
      .toEqual(['one.png · 3 B · png', 'two.png · 3 B · png']);
    expect(draft.pictures).toEqual([
      {mimeType: 'image/png', data: 'AQID'},
      {mimeType: 'image/png', data: 'AQID'},
    ]);
    await page.getByRole('button', {name: 'Switch'}).click();
    await expect.poll(waiting).toEqual([]);
    await page.getByRole('button', {name: 'Switch'}).click();
    await expect.poll(waiting).toHaveLength(2);

    draft.remove(draft.files[0]!.id);
    await expect.poll(waiting).toEqual(['two.png · 3 B · png']);
    draft.clear();
    await expect.poll(waiting).toEqual([]);
    expect(refused).toEqual([]);
  });

  it(`refuses what isn't a picture, and any past ${MOST_PICTURES}, saying why`, async () => {
    refused = [];
    await render(<Draft />);

    await draft.add([
      new File(['<svg/>'], 'logo.svg', {type: 'image/svg+xml'}),
      ...Array.from({length: MOST_PICTURES + 1}, (_, n) => png(`${n}.png`)),
    ]);

    await expect.poll(waiting).toHaveLength(MOST_PICTURES);
    expect(refused).toEqual([
      'logo.svg isn’t a PNG, JPEG, GIF or WebP picture.',
      'Up to 8 pictures go with one message.',
    ]);
  });
});
