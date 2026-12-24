import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderComponent} from '@/testing/render-component';
import {MOST_PICTURES} from '@/utils/pictures/pictures';
import {useFileDraft} from './use-file-draft';

const png = (name: string) =>
  new File([new Uint8Array([1, 2, 3])], name, {type: 'image/png'});
const csv = (name: string) => new File(['a,b'], name, {type: 'text/csv'});
const PICTURE = {mimeType: 'image/png', data: 'AQID'};

let draft!: ReturnType<typeof useFileDraft>;
let refused: string[] = [];

/** The hook for chat `key`, its files listed by what their tiles say. */
function Draft() {
  const [key, setKey] = useState('a');
  draft = useFileDraft(key, message => refused.push(message));
  return (
    <>
      <button onClick={() => setKey(key === 'a' ? 'b' : 'a')}>Switch</button>
      <ul aria-label="Waiting">
        {draft.files.map(f => (
          <li key={f.id}>
            {[f.name, f.size, f.kind, f.preview && 'seen']
              .filter(Boolean)
              .join(' · ')}
          </li>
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

async function open() {
  refused = [];
  const {backend} = await renderComponent(() => ({ui: <Draft />}));
  await expect
    .element(page.getByRole('button', {name: 'Switch'}))
    .toBeVisible();
  return backend;
}

describe('useFileDraft', () => {
  it('takes any file: a picture to show the agent, and a copy kept of the rest', async () => {
    const backend = await open();

    draft.add([png('one.png'), csv('clients.csv'), new File([], 'LICENSE')]);
    await expect
      .poll(waiting)
      .toEqual([
        'one.png · 3 B · png · seen',
        'clients.csv · 3 B · csv',
        'LICENSE · 0 B',
      ]);

    const sent = await draft.ready();
    expect(sent.images).toEqual([PICTURE]);
    expect(sent.files).toEqual(backend.sentFiles);
    expect(sent.files.map(f => [f.name, f.size])).toEqual([
      ['clients.csv', 3],
      ['LICENSE', 0],
    ]);
    expect(refused).toEqual([]);
  });

  it('keeps what is added for each key apart, and drops one with its copy, or empties', async () => {
    const backend = await open();

    draft.add([csv('one.csv'), csv('two.csv')]);
    await expect.poll(waiting).toHaveLength(2);
    await page.getByRole('button', {name: 'Switch'}).click();
    await expect.poll(waiting).toEqual([]);
    await page.getByRole('button', {name: 'Switch'}).click();
    await expect.poll(waiting).toHaveLength(2);

    draft.remove(draft.files[0]!.id);
    await expect.poll(waiting).toEqual(['two.csv · 3 B · csv']);
    await expect
      .poll(() => backend.sentFiles.map(f => f.name))
      .toEqual(['two.csv']);
    draft.clear();
    await expect.poll(waiting).toEqual([]);
    // Sent, its copy stays.
    expect(backend.sentFiles.map(f => f.name)).toEqual(['two.csv']);
  });

  it(`sends pictures past ${MOST_PICTURES}, or of a kind agents aren't shown, as files`, async () => {
    await open();

    draft.add([
      new File(['<svg/>'], 'logo.svg', {type: 'image/svg+xml'}),
      ...Array.from({length: MOST_PICTURES + 1}, (_, n) => png(`${n}.png`)),
    ]);
    await expect.poll(waiting).toHaveLength(MOST_PICTURES + 2);

    const sent = await draft.ready();
    expect(sent.images).toHaveLength(MOST_PICTURES);
    expect(sent.files.map(f => f.name)).toEqual(['logo.svg', '8.png']);
    expect(refused).toEqual([]);
  });

  it('refuses one over 50 MB, or that can’t be read like a folder, saying why, and takes the rest', async () => {
    const backend = await open();
    const film = csv('film.mp4');
    Object.defineProperty(film, 'size', {value: 212 * 1024 * 1024});
    // As the browser does for a dropped folder.
    const folder = csv('docs');
    folder.arrayBuffer = () =>
      Promise.reject(new DOMException('Not found', 'NotFoundError'));

    draft.add([film, folder, csv('ok.csv')]);

    await expect.poll(waiting).toEqual(['ok.csv · 3 B · csv']);
    expect((await draft.ready()).files.map(f => f.name)).toEqual(['ok.csv']);
    expect(refused).toEqual([
      'film.mp4 is 212 MB. A file can be up to 50 MB.',
      'docs can’t be read. If it’s a folder, add the files in it instead.',
    ]);
    expect(backend.sentFiles.map(f => f.name)).toEqual(['ok.csv']);
  });
});
