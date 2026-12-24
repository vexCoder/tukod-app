import {describe, expect, it} from 'vite-plus/test';
import {
  goesAsPicture,
  MOST_BYTES,
  picturesOf,
  readPicture,
  sourceOf,
} from './pictures';

describe('readPicture', () => {
  it('reads a PNG, JPEG, GIF or WebP as its type, its bytes in base64 and its name', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'shot.png', {
      type: 'image/png',
    });

    expect(await readPicture(file)).toEqual({
      mimeType: 'image/png',
      data: 'AQID',
      name: 'shot.png',
    });
  });

  it('goes without a name it has none of, and cuts a long one', async () => {
    const named = async (name: string) =>
      (await readPicture(new File(['x'], name, {type: 'image/png'}))).name;

    expect(await named('')).toBeUndefined();
    expect(await named('a'.repeat(300))).toBe('a'.repeat(255));
  });
});

describe('goesAsPicture', () => {
  it('is a PNG, JPEG, GIF or WebP up to 10 MB', () => {
    const of = (type: string, size = 1) =>
      goesAsPicture(new File([new Uint8Array(size)], 'a', {type}));

    expect(
      ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].map(t => of(t)),
    ).toEqual([true, true, true, true]);
    expect(of('image/svg+xml')).toBe(false);
    expect(of('application/pdf')).toBe(false);
    expect(of('image/png', MOST_BYTES)).toBe(true);
    expect(of('image/png', MOST_BYTES + 1)).toBe(false);
  });
});

describe('picturesOf', () => {
  it('reads the pictures an event says it carried, leaving out anything else', () => {
    const shot = {mimeType: 'image/png', data: 'AQID', name: 'shot.png'};

    expect(
      picturesOf({text: 'hi', images: [shot, {mimeType: 'image/png'}, 'x']}),
    ).toEqual([shot]);
    expect(picturesOf({text: 'hi'})).toEqual([]);
    expect(picturesOf({images: 'nope'})).toEqual([]);
  });
});

describe('sourceOf', () => {
  it('is the picture as a data URL', () => {
    expect(sourceOf({mimeType: 'image/png', data: 'AQID'})).toBe(
      'data:image/png;base64,AQID',
    );
  });
});
